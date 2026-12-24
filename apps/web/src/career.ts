import { FIGHTER_IDS, FIGHTERS, RULES } from 'bout'
import type { BoutState, FighterId, Level } from 'bout'
import {
  addHistory, applySync, loadProgress, newProgress, nextBout, parseProgress, PROGRESS_KEY, recordTournamentBout, saveProgress, STAGES, startTournament,
} from 'tournament'
import type { BoutOutcome, BoutRecord, CurrentTournament, KeyValue, Progress, SyncResponse } from 'tournament'
import type { BoutRecord as Win } from './challenge.ts'
import type { Fight } from './game.ts'
import { hasModel } from './scene/roster.ts'

/** Пометка «схватка идёт»: по ней после закрытой вкладки видно, что схватку бросили. */
export const LIVE_KEY = 'mas.live'

/** `randomUUID` есть только по HTTPS и на localhost, а с телефона по локальной сети игру открывают по http. */
export function newId(source: Crypto = crypto): string {
  if (typeof source.randomUUID === 'function') return source.randomUUID()
  const b = source.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** `null` — браузер не даёт хранилище: игра идёт, прогресс живёт до закрытия вкладки. */
export function browserStorage(): KeyValue | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export interface CareerState {
  progress: Progress
  /** Что дала последняя записанная схватка турнира. */
  outcome: BoutOutcome | null
  /** Прошлую схватку прервала закрытая вкладка: она не состоялась, и об этом надо сказать игроку. */
  interrupted: boolean
}

const liveMark = (c: CurrentTournament): string => `${c.id}:${c.matches.length}:${c.bouts.length}`
/** Засчитанное поражение без боя: сдача. */
const FORFEIT: BoutRecord = { winner: 1, reason: 'pulled', seconds: 0, warnings: [0, 0], rules: RULES }

/** Победы идущего поединка: условия каждой восстанавливаются по схваткам, сыгранным до неё. */
const wins = (c: CurrentTournament): Win[] => c.bouts.flatMap((bout, i) => {
  if (bout.winner !== 0) return []
  const { seed, match } = nextBout({ ...c, bouts: c.bouts.slice(0, i) })
  // `| 0` — таким seed становится в игре, и таким он уходит в ссылку.
  return [{ seed: seed | 0, warnings: match.warnings, ms: Math.round(bout.seconds * 1000) }]
})

/** Прогресс игрока и ход турнира: единственное место, где они меняются и сохраняются. */
export class Career {
  private state: CareerState
  private listeners = new Set<() => void>()
  /** Схватка, которая идёт сейчас. */
  private live = ''

  constructor(
    private storage: KeyValue | null = browserStorage(),
    private available: readonly FighterId[] = FIGHTER_IDS.filter(hasModel),
  ) {
    const progress = loadProgress(storage, newId)
    // Прерванная схватка не считается: счёт прежний, начнётся она заново.
    const interrupted = progress.current !== null && this.read() === liveMark(progress.current)
    this.state = { progress, outcome: null, interrupted }
    this.mark('')
    // Сразу сохраняем, чтобы выданный deviceId не менялся от запуска к запуску.
    saveProgress(storage, this.state.progress)
    // Вторая вкладка пишет тот же прогресс целиком: берём её запись, иначе следующая наша её затрёт.
    if (storage && typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === PROGRESS_KEY && e.newValue !== null) this.reload(parseProgress(e.newValue, newId))
      })
    }
  }

  /** Прогресс из другой вкладки: уже сохранён, писать его снова незачем. */
  private reload(progress: Progress): void {
    this.state = { ...this.state, progress }
    for (const fn of this.listeners) fn()
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getSnapshot = () => this.state

  /** `false` — этим бойцом турнир начать нельзя. Незаконченный турнир заменяется. */
  start(fighter: FighterId, level: Level): boolean {
    const progress = startTournament(this.state.progress, {
      id: newId(), division: FIGHTERS[fighter].division, level, fighter,
      seed: (Math.random() * 2 ** 32) >>> 0, available: this.available, now: Date.now(),
    })
    if (!progress) return false
    this.mark('')
    this.set({ progress, outcome: null, interrupted: false })
    return true
  }

  /**
   * Следующая схватка турнира. Каждая начинается отдельным `game.play` из сохранённого:
   * так после перезагрузки счёт, предупреждения и соперник те же, что и без неё.
   */
  fight(): Fight | null {
    const c = this.state.progress.current
    if (!c) return null
    const next = nextBout(c)
    return {
      kind: 'tournament',
      fighters: [c.fighter, next.opponent],
      level: c.level,
      stage: STAGES[next.stage],
      arena: next.arena,
      match: next.match,
      seed: next.seed,
      wins: wins(c),
      onStart: () => {
        this.live = liveMark(c)
        this.mark(this.live)
        if (this.state.interrupted) this.set({ ...this.state, interrupted: false })
      },
      onBout: (_, bout) => {
        this.live = ''
        // Турнир могла сменить другая вкладка: чужому поединку этот итог не засчитываем.
        const now = this.state.progress.current
        if (now && liveMark(now) === liveMark(c)) this.record(bout)
      },
    }
  }

  record(bout: BoutState): void {
    this.write({
      winner: bout.winner, reason: bout.reason!, seconds: bout.t, warnings: [bout.warnings[0], bout.warnings[1]], rules: RULES,
    })
  }

  /** «Сдаться»: проигран весь поединок, иначе сдача была бы дешёвым способом начать схватку заново. */
  surrender(): void {
    const start = this.state.progress.current
    if (!start) return
    this.live = ''
    const before = start.matches.length
    while (this.state.progress.current?.id === start.id && this.state.progress.current.matches.length === before) {
      this.write(FORFEIT)
    }
  }

  /** Слияние с ответом сервера после переноса в аккаунт. */
  merge(response: SyncResponse, accountId: string): void {
    const { progress } = this.state
    const next = applySync(progress, response, accountId)
    // Посреди схватки турнир не подменяем: её итог достался бы другому поединку.
    const { current } = progress
    if (current && this.live === liveMark(current)) next.current = current
    this.set({ ...this.state, progress: next })
  }

  /** Турниры из аккаунта, которых на этом устройстве нет. */
  addHistory(raw: readonly unknown[], accountId: string): void {
    const progress = addHistory(this.state.progress, raw, accountId)
    if (progress !== this.state.progress) this.set({ ...this.state, progress })
  }

  /** Аккаунт удалён: записи снова ничьи и переедут в следующий. */
  disown(): void {
    this.set({ ...this.state, progress: { ...this.state.progress, owner: null } })
  }

  /** «Стереть прогресс»: всё, кроме настроек. */
  erase(): void {
    this.mark('')
    this.set({ progress: newProgress(this.state.progress.deviceId), outcome: null, interrupted: false })
  }

  private write(bout: BoutRecord): void {
    const outcome = recordTournamentBout(this.state.progress, bout, Date.now())
    if (!outcome) return
    this.set({ progress: outcome.progress, outcome, interrupted: false })
    this.mark('')
  }

  private set(state: CareerState): void {
    this.state = state
    saveProgress(this.storage, state.progress)
    for (const fn of this.listeners) fn()
  }

  private mark(value: string): void {
    try { this.storage?.setItem(LIVE_KEY, value) } catch { /* без хранилища и бросать нечего */ }
  }

  private read(): string | null {
    try { return this.storage?.getItem(LIVE_KEY) ?? null } catch { return null }
  }
}
