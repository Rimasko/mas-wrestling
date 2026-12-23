import { LEAD_MIN, BOARD_HALF, DT, STEP_LEN } from './tuning.ts'
import { createRng } from './rng.ts'
import type { BoutState, Dir, Intent, Side } from './types.ts'

export type Level = 'easy' | 'normal' | 'hard'

export interface AiParams {
  /** Секунды, на которые соперник видит чужие действия с опозданием. */
  delay: number
  errorRate: number
  /** Шанс дёрнуть, когда видит чужой шаг. */
  jerkChance: number
  /** Шанс начать серию шагов в сторону. */
  sidestep: number
  /** Шанс упереться в ожидании рывка. */
  guard: number
  /** Шанс дёрнуть просто так, для давления. */
  pressure: number
  /** Шанс дёрнуть, когда видит, что соперник выдохся. */
  punish: number
  /** Насколько предугадывает, куда соперник добежит за время задержки. */
  foresight: number
  /** Уходит отдыхать ниже первого числа, возвращается выше второго. */
  rest: [number, number]
}

export const LEVELS: Record<Level, AiParams> = {
  easy: { delay: 0.5, errorRate: 0.35, jerkChance: 0.05, sidestep: 0.03, guard: 0.02, pressure: 0.015, punish: 0.06, foresight: 0, rest: [12, 40] },
  normal: { delay: 0.3, errorRate: 0.1, jerkChance: 0.45, sidestep: 0.12, guard: 0.06, pressure: 0.05, punish: 0.35, foresight: 0.5, rest: [20, 48] },
  hard: { delay: 0.2, errorRate: 0.03, jerkChance: 0.75, sidestep: 0.16, guard: 0.06, pressure: 0.06, punish: 0.5, foresight: 1, rest: [30, 55] },
}

const THINK_EVERY = 0.1
const IDLE: Intent = { pull: false, brace: false, jerk: false, step: 0 }

interface Seen {
  phase: BoutState['phase']
  x: number
  /** Метры в секунду. */
  v: number
  stepping: boolean
  bracing: boolean
  exhausted: boolean
  jerkReady: boolean
  hasLead: boolean
}

export interface Ai {
  decide(s: BoutState): Intent
}

export function createAi(side: Side, level: Level, seed: number, override: Partial<AiParams> = {}): Ai {
  const p = { ...LEVELS[level], ...override }
  const rng = createRng(seed)
  const lag = Math.round(p.delay / DT)
  const seen: Seen[] = []
  let think = 0
  let hold = { pull: false, brace: false }
  let guardLeft = 0
  let run: { dir: Dir; steps: number } = { dir: 0, steps: 0 }

  const look = (s: BoutState): Seen => {
    const opp = s.fighters[side === 0 ? 1 : 0]
    seen.push({
      phase: s.phase, x: opp.x, v: opp.dx / DT, stepping: opp.stepLeft > 0, bracing: opp.bracing, exhausted: opp.exhausted,
      jerkReady: opp.jerkCooldown <= 0, hasLead: s.lead !== null && s.lead !== side,
    })
    if (seen.length > lag + 1) seen.shift()
    return seen[0]
  }

  const planRun = (x: number): void => {
    const room = (dir: number) => Math.floor((BOARD_HALF - dir * x) / STEP_LEN + 1e-6)
    let dir: 1 | -1 = rng() < 0.5 ? -1 : 1
    if (room(dir) < 2) dir = -dir as 1 | -1
    run = { dir, steps: Math.min(room(dir), 2 + Math.floor(rng() * 3)) }
  }

  return {
    decide(s) {
      const me = s.fighters[side]
      const past = look(s)
      // «Чэ!» соперник тоже слышит с задержкой, поэтому не фальстартует.
      if (s.phase !== 'live' || past.phase !== 'live') return { ...IDLE }

      think -= DT
      if (think > 0) return { ...hold, jerk: false, step: 0 }
      think = THINK_EVERY
      guardLeft -= THINK_EVERY

      const rest = me.stepLeft > 0 ? (me.stepDir * STEP_LEN * me.stepLeft) / me.stepDur : 0
      const gap = past.x + past.v * p.delay * p.foresight - (me.x + rest)
      const canJerk = me.jerkCooldown <= 0 && me.stamina > 25 && !me.exhausted
      const pull = () => { hold = { pull: true, brace: false } }
      const brace = () => { hold = { pull: false, brace: true } }

      // Зевок: какое-то время продолжает делать то же самое.
      if (rng() < p.errorRate) {
        think = 0.2 + rng() * 0.4
        return { ...hold, jerk: false, step: 0 }
      }
      if (me.exhausted || me.stamina < p.rest[0] || (hold.brace && guardLeft <= 0 && me.stamina < p.rest[1])) {
        run.steps = 0
        brace()
        return { ...hold, jerk: false, step: 0 }
      }
      if (past.hasLead && Math.abs(gap) > LEAD_MIN) {
        run.steps = 0
        hold = { pull: false, brace: me.balance < 40 }
        return { ...hold, jerk: false, step: me.queued === 0 ? (gap > 0 ? 1 : -1) : 0 }
      }
      if (canJerk && !past.bracing && ((past.stepping && rng() < p.jerkChance) || (past.exhausted && rng() < p.punish))) {
        return { ...hold, jerk: true, step: 0 }
      }
      if (run.steps > 0) {
        pull()
        if (me.queued !== 0) return { ...hold, jerk: false, step: 0 }
        run.steps--
        return { ...hold, jerk: false, step: run.dir }
      }
      if (guardLeft > 0) return { ...hold, jerk: false, step: 0 }
      if (past.jerkReady && rng() < p.guard) {
        guardLeft = 0.4
        brace()
        return { ...hold, jerk: false, step: 0 }
      }
      if (me.stamina > 45 && rng() < p.sidestep * (past.bracing ? 3 : 1)) planRun(me.x)
      pull()
      return { ...hold, jerk: canJerk && !past.bracing && me.stamina > 50 && rng() < p.pressure, step: 0 }
    },
  }
}
