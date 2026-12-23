import { FIGHTER_IDS, FIGHTERS } from 'bout'
import type { BoutState, FighterId, Level } from 'bout'
import {
  applySync, loadProgress, newProgress, nextBout, recordTournamentBout, saveProgress, STAGES, startTournament,
} from 'tournament'
import type { BoutOutcome, BoutRecord, CurrentTournament, KeyValue, Progress, SyncResponse } from 'tournament'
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
  /** Последней записана схватка, брошенная закрытой вкладкой: об этом надо сказать игроку. */
  interrupted: boolean
}

const liveMark = (c: CurrentTournament): string => `${c.id}:${c.matches.length}:${c.bouts.length}`
/** Засчитанное поражение без боя: сдача или брошенная схватка. */
const FORFEIT: BoutRecord = { winner: 1, reason: 'pulled', seconds: 0, warnings: [0, 0] }

/** Прогресс игрока и ход турнира: единственное место, где они меняются и сохраняются. */
export class Career {
  private state: CareerState
  private listeners = new Set<() => void>()

  constructor(
    private storage: KeyValue | null = browserStorage(),
    private available: readonly FighterId[] = FIGHTER_IDS.filter(hasModel),
  ) {
    this.state = { progress: loadProgress(storage, newId), outcome: null, interrupted: false }
    // Сразу сохраняем, чтобы выданный deviceId не менялся от запуска к запуску.
    saveProgress(storage, this.state.progress)
    this.forfeitAbandoned()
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
      fighters: [c.fighter, next.opponent],
      level: c.level,
      stage: STAGES[next.stage],
      arena: next.arena,
      score: next.match.score,
      warnings: next.match.warnings,
      seed: next.seed,
      untilWinner: true,
      onStart: () => this.mark(liveMark(c)),
      onBout: (_, bout) => this.record(bout),
      // Пустой, но нужен: по нему игра отличает турнир от свободного боя.
      onMatch: () => {},
    }
  }

  record(bout: BoutState): void {
    this.write({
      winner: bout.winner, reason: bout.reason!, seconds: bout.t, warnings: [bout.warnings[0], bout.warnings[1]],
    }, false)
  }

  /** «Сдаться»: проигран весь поединок, иначе сдача была бы дешёвым способом начать схватку заново. */
  surrender(): void {
    const start = this.state.progress.current
    if (!start) return
    const before = start.matches.length
    while (this.state.progress.current?.id === start.id && this.state.progress.current.matches.length === before) {
      this.write(FORFEIT, false)
    }
  }

  /** Слияние с ответом сервера после переноса в аккаунт. */
  merge(response: SyncResponse, accountId: string): void {
    this.set({ ...this.state, progress: applySync(this.state.progress, response, accountId) })
  }

  /** «Стереть прогресс»: всё, кроме настроек. */
  erase(): void {
    this.mark('')
    this.set({ progress: newProgress(this.state.progress.deviceId), outcome: null, interrupted: false })
  }

  /** Закрыли вкладку посреди схватки — она проиграна, иначе это бесконечные попытки. */
  private forfeitAbandoned(): void {
    const c = this.state.progress.current
    if (c && this.read() === liveMark(c)) this.write(FORFEIT, true)
  }

  private write(bout: BoutRecord, interrupted: boolean): void {
    const outcome = recordTournamentBout(this.state.progress, bout, Date.now())
    if (!outcome) return
    this.set({ progress: outcome.progress, outcome, interrupted })
    // Пометку снимаем после сохранения: обратный порядок подарил бы попытку при обрыве между ними.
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
