import { createAi, createBout, createMatch, recordBout, tickBout } from 'bout'
import type { Ai, BoutEvent, BoutState, Level, MatchState } from 'bout'
import { InputState } from './input/input.ts'
import { createLoop } from './loop.ts'

export type Screen = 'menu' | 'bout' | 'result'

export interface Snapshot {
  screen: Screen
  paused: boolean
  level: Level
  match: MatchState
  bout: BoutState
}

const RESULT_DELAY = 1.4

/** Связывает бой, ввод, соперника и экраны. Про React и Three.js не знает. */
export class Game {
  readonly input = new InputState()
  onFrame: ((s: BoutState, dt: number) => void) | null = null
  onEvents = new Set<(e: BoutEvent, s: BoutState) => void>()

  private level: Level = 'normal'
  private screen: Screen = 'menu'
  private seed = (Math.random() * 2 ** 31) | 0
  private match = createMatch()
  private bout = createBout(1)
  private ai: Ai = createAi(1, 'normal', 1)
  private afterEnd = 0
  private listeners = new Set<() => void>()
  private snapshot!: Snapshot

  readonly loop = createLoop(
    () => this.tick(),
    (dt) => {
      this.onFrame?.(this.bout, this.loop.paused ? 0 : dt)
      if (this.screen === 'bout' && this.bout.phase === 'over' && !this.loop.paused) {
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

  start(level: Level = this.level): void {
    this.level = level
    this.match = createMatch()
    this.nextBout()
  }

  nextBout(): void {
    if (this.match.over) this.match = createMatch()
    this.seed = (this.seed + 7919) | 0
    this.bout = createBout(this.seed, this.match.warnings)
    this.ai = createAi(1, this.level, this.seed + 1)
    this.input.releaseAll()
    this.afterEnd = 0
    this.loop.resume()
    this.setScreen('bout')
  }

  toMenu(): void {
    this.bout = createBout(1)
    this.setScreen('menu')
  }

  pause(): void {
    this.input.releaseAll()
    if (this.screen !== 'bout' || this.loop.paused) return
    this.loop.pause()
    this.publish()
  }

  resume(): void {
    this.input.releaseAll()
    this.loop.resume()
    this.publish()
  }

  private tick(): void {
    if (this.screen !== 'bout' || this.bout.phase === 'over') return
    const events = tickBout(this.bout, [this.input.take(), this.ai.decide(this.bout)])
    for (const e of events) {
      for (const fn of this.onEvents) fn(e, this.bout)
      if (e.type === 'end') {
        recordBout(this.match, this.bout)
        this.publish()
      }
    }
  }

  private setScreen(screen: Screen): void {
    this.screen = screen
    this.publish()
  }

  private publish(): void {
    this.snapshot = { screen: this.screen, paused: this.loop.paused, level: this.level, match: { ...this.match }, bout: this.bout }
    for (const fn of this.listeners) fn()
  }
}
