import { createBout, createFighterAi, createMatch, FIGHTERS, recordBout, tickBout } from 'bout'
import type { Ai, BoutEvent, BoutState, FighterId, Intent, Level, MatchState, Side, Stage } from 'bout'
import { bestBout } from './challenge.ts'
import type { BoutRecord } from './challenge.ts'
import { InputState } from './input/input.ts'
import { createLoop } from './loop.ts'
import type { ArenaId } from './scene/arenas/types.ts'
import { mirrorBout, mirrorEvent, mirrorMatch, mirrorStep } from './scene/mirror.ts'

export type Screen = 'menu' | 'bout' | 'result'
export type Mode = 'free' | 'tournament' | 'net'

/** Поединок против соперника под управлением игры. */
export interface Fight {
  /** [свой, соперник]. */
  fighters: [FighterId, FighterId]
  level: Level
  /** Стадия турнира: в финале соперник сильнее. */
  stage?: Stage
  /** Арена этого поединка; без неё — та, что выбрана в меню. */
  arena?: ArenaId
  /** Счёт, с которого продолжается поединок: [свой, соперника]. */
  score?: [number, number]
  /** При равенстве после трёх схваток идут дополнительные. */
  untilWinner?: boolean
  /** Предупреждения, с которыми продолжается поединок: [свои, соперника]. */
  warnings?: [number, number]
  /** Seed схватки; без него идёт по порядку. */
  seed?: number
  /** Уже выигранные схватки этого поединка: из них и новых выбирается лучшая. */
  wins?: BoutRecord[]
  /** Одиночная схватка (вызов): «ещё раз» повторяет её же — с тем же `seed` и предупреждениями. */
  single?: boolean
  /** Схватка началась: прозвучало «Чэ!» или кто-то его опередил. Может вызываться не раз. */
  onStart?: () => void
  /** Итог каждой схватки. */
  onBout?: (match: MatchState, bout: BoutState) => void
  /** Итог поединка; с ним поединок считается турнирным. */
  onMatch?: (match: MatchState) => void
}

/**
 * Бой, который ведёт кто-то другой (сеть): Game только отдаёт ему ввод и показывает его состояние.
 * Всё здесь — в сторонах симуляции, зеркалить для гостя не нужно. Поля названы как у
 * `createOnlineMatch` из packages/net.
 */
export interface Remote {
  /** Какой из бойцов мой. */
  side: Side
  /** По сторонам симуляции: [боец 0, боец 1]. */
  fighters: [FighterId, FighterId]
  arena?: ArenaId
  /** Нынешнее состояние; после отката это может быть другой объект. */
  readonly state: BoutState
  /** Номер схватки: по его смене Game начинает показывать новую. */
  readonly bout: number
  /** Схватка подтверждённо закончена: предсказанный конец откат ещё может отменить. */
  readonly ended: boolean
  /** Счёт по подтверждённым схваткам. `over` без `ended` — поединок отдан из-за обрыва. */
  readonly match: MatchState
  /**
   * Один тик. `take` отдаёт мой накопленный ввод: звать только когда тик действительно считается,
   * иначе нажатия пропадут, пока бой замер. События — без повторов после отката.
   */
  tick(take: () => Intent): BoutEvent[]
  /** «Дальше» на экране итога. */
  next?(): void
  /** Вышли в меню. */
  leave?(): void
}

export interface Snapshot {
  screen: Screen
  paused: boolean
  mode: Mode
  level: Level
  /** Счёт и бой — всегда с моей стороны: «я» — боец 0. */
  match: MatchState
  bout: BoutState
  /** [свой, соперник]. */
  fighters: [FighterId, FighterId]
  /** Арена поединка или null — выбранная в меню. */
  arena: ArenaId | null
  /** Самая быстрая выигранная схватка поединка; по сети всегда null. */
  best: BoutRecord | null
  stage: Stage | null
  single: boolean
}

const RESULT_DELAY = 1.4
const SEED_STEP = 7919
const scoreKey = (m: MatchState) => `${m.score.join(':')} ${m.round} ${m.over}`

/** Связывает бой, ввод, соперника и экраны. Про React и Three.js не знает. */
export class Game {
  readonly input = new InputState()
  onFrame: ((s: BoutState, dt: number) => void) | null = null
  onEvents = new Set<(e: BoutEvent, s: BoutState) => void>()

  private fight: Fight = { fighters: ['ayaal', 'dyuluur'], level: 'easy' }
  private remote: Remote | null = null
  private screen: Screen = 'menu'
  private seed = (Math.random() * 2 ** 31) | 0
  private match = createMatch()
  /** Состояние, которое видят сцена и экраны. Без сети оно же — сама симуляция. */
  private bout = createBout(1)
  private ai!: Ai
  private fighters = this.fight.fighters
  private afterEnd = 0
  /** Условия идущей схватки: из них складывается запись о победе. */
  private opening: Omit<BoutRecord, 'ms'> = { seed: 0, warnings: [0, 0] }
  /** Выигранные схватки нынешнего поединка. */
  private wins: BoutRecord[] = []
  /** Какая схватка и какой счёт уже показаны (только сеть). */
  private number = 0
  private score = ''
  private listeners = new Set<() => void>()
  private snapshot!: Snapshot

  readonly loop = createLoop(
    () => this.tick(),
    (dt) => {
      this.onFrame?.(this.bout, this.loop.paused ? 0 : dt)
      const { remote } = this
      const over = remote ? remote.match.over || (remote.ended && this.bout.phase === 'over') : this.bout.phase === 'over'
      if (this.screen === 'bout' && over && !this.loop.paused) {
        this.afterEnd += dt
        if (this.afterEnd >= RESULT_DELAY) this.setScreen('result')
      }
    },
  )

  constructor() {
    this.publish()
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getSnapshot = () => this.snapshot

  setSeed(n: number): void {
    this.seed = n
  }

  /** Свободный бой с уже выбранными бойцами. */
  start(level: Level = this.fight.level): void {
    this.play({ fighters: this.fight.fighters, level })
  }

  play(fight: Fight): void {
    this.drop()
    this.fight = fight
    this.fighters = fight.fighters
    this.wins = [...(fight.wins ?? [])]
    this.match = createMatch(fight.untilWinner)
    if (fight.score) {
      this.match.score = [...fight.score]
      this.match.round = fight.score[0] + fight.score[1]
    }
    if (fight.warnings) this.match.warnings = [...fight.warnings]
    // `begin` прибавляет шаг перед схваткой.
    if (fight.seed !== undefined) this.seed = (fight.seed - SEED_STEP) | 0
    this.begin()
  }

  watch(remote: Remote): void {
    this.drop()
    this.remote = remote
    this.wins = []
    const [a, b] = remote.fighters
    this.fighters = remote.side === 0 ? [a, b] : [b, a]
    this.loop.catchUp = true
    this.input.releaseAll()
    this.loop.resume()
    this.beginRemote()
  }

  /** Следующая схватка; после конца поединка — он же заново, с нуля. */
  nextBout(): void {
    if (this.remote) {
      this.remote.next?.()
      return
    }
    if (this.fight.single) {
      this.play(this.fight)
      return
    }
    if (this.match.over) {
      this.match = createMatch(this.fight.untilWinner)
      this.wins = []
    }
    this.begin()
  }

  toMenu(): void {
    this.drop()
    this.bout = createBout(1)
    this.setScreen('menu')
  }

  /** В сети паузы нет: только отпускаем кнопки. После конца схватки тоже: её итог уже записан, и «Сдаться» отдало бы следующий поединок. */
  pause(): void {
    this.input.releaseAll()
    if (this.remote || this.screen !== 'bout' || this.loop.paused || this.bout.phase === 'over') return
    this.loop.pause()
    this.publish()
  }

  resume(): void {
    this.input.releaseAll()
    this.loop.resume()
    this.publish()
  }

  private drop(): void {
    this.remote?.leave?.()
    this.remote = null
    this.loop.catchUp = false
  }

  private begin(): void {
    const { fighters: [me, opp], level, stage } = this.fight
    this.seed = (this.seed + SEED_STEP) | 0
    this.opening = { seed: this.seed, warnings: [...this.match.warnings] }
    this.bout = createBout(this.seed, this.match.warnings, [FIGHTERS[me].stats, FIGHTERS[opp].stats])
    this.ai = createFighterAi(1, opp, level, this.seed + 1, stage)
    this.input.releaseAll()
    this.afterEnd = 0
    this.loop.resume()
    this.setScreen('bout')
  }

  private beginRemote(): void {
    this.number = this.remote!.bout
    this.score = scoreKey(this.remote!.match)
    // Новый объект на каждую схватку, а внутри неё — один и тот же: экраны держат ссылку на него.
    this.bout = this.seen(this.remote!.state)
    // Нажатое, пока ждали соперника, не должно стать фальстартом.
    this.input.releaseAll()
    this.afterEnd = 0
    this.setScreen('bout')
  }

  private seen(s: BoutState): BoutState {
    return this.remote!.side === 0 ? { ...s } : mirrorBout(s)
  }

  private tick(): void {
    if (this.screen === 'menu') return
    if (this.remote) {
      this.tickRemote(this.remote)
      return
    }
    if (this.screen !== 'bout' || this.bout.phase === 'over') return
    const events = tickBout(this.bout, [this.input.take(), this.ai.decide(this.bout)])
    for (const e of events) {
      this.emit(e)
      if (e.type === 'go' || e.type === 'falseStart') this.fight.onStart?.()
      if (e.type === 'end') {
        recordBout(this.match, this.bout)
        if (this.bout.winner === 0) this.wins.push({ ...this.opening, ms: Math.round(this.bout.t * 1000) })
        const { onBout, onMatch } = this.fight
        const match = { ...this.match }
        this.publish()
        onBout?.(match, this.bout)
        if (match.over) onMatch?.(match)
      }
    }
  }

  private tickRemote(remote: Remote): void {
    const mine = remote.side === 0
    const events = remote.tick(() => {
      const input = this.input.take()
      return mine ? input : { ...input, step: mirrorStep(input.step) }
    })
    // Поединок, отданный из-за обрыва, меняет номер, но новой схватки за ним нет.
    if (remote.bout !== this.number && !remote.match.over) this.beginRemote()
    else Object.assign(this.bout, this.seen(remote.state))
    for (const e of events) this.emit(mine ? e : mirrorEvent(e))
    if (scoreKey(remote.match) !== this.score) {
      this.score = scoreKey(remote.match)
      this.publish()
    }
  }

  private emit(e: BoutEvent): void {
    for (const fn of this.onEvents) fn(e, this.bout)
  }

  private setScreen(screen: Screen): void {
    this.screen = screen
    this.publish()
  }

  private publish(): void {
    const { remote } = this
    const match = remote ? remote.match : this.match
    this.snapshot = {
      screen: this.screen,
      paused: this.loop.paused,
      mode: remote ? 'net' : this.fight.onMatch ? 'tournament' : 'free',
      level: this.fight.level,
      match: remote && remote.side === 1 ? mirrorMatch(match) : { ...match },
      bout: this.bout,
      fighters: this.fighters,
      arena: this.screen === 'menu' ? null : (remote ? remote.arena : this.fight.arena) ?? null,
      best: remote ? null : bestBout(this.wins),
      stage: remote ? null : this.fight.stage ?? null,
      single: !remote && !!this.fight.single,
    }
    for (const fn of this.listeners) fn()
  }
}
