import {
  BOARD_HALF, EXHAUSTED_STEP_MULT, LEAD_MIN, RUN_STEP_TIME, RUN_TAP_WINDOW, STEP_LEN, STEP_TIME,
} from './tuning.ts'
import type { Dir, Fighter, FighterStats, Side } from './types.ts'

export const BASE_STATS: Readonly<FighterStats> = {
  pull: 1, jerk: 1, grip: 1, balance: 1, stamina: 1, recovery: 1, step: 1,
}

const EPS = 1e-9

export function newFighter(stats: Readonly<FighterStats> = BASE_STATS): Fighter {
  return {
    stats: { ...stats }, x: 0, dx: 0, stepDir: 0, stepLeft: 0, stepDur: STEP_TIME / stats.step, stepRun: false, lastStepDir: 0,
    queued: 0, queuedRun: false, lastTapDir: 0, sinceTap: 99,
    grip: 100, balance: 100, stamina: 100, staminaMax: 100,
    exhausted: false, jerkCooldown: 0, jerkWant: 0, pulling: false, bracing: false,
  }
}

export interface FeetResult {
  started: boolean
  hitEdge: boolean
}

export function updateFeet(f: Fighter, step: Dir, dt: number): FeetResult {
  const result: FeetResult = { started: false, hitEdge: false }
  const startX = f.x
  f.sinceTap += dt

  const start = (dir: Dir, wantRun: boolean) => {
    const run = wantRun && !f.exhausted
    if (dir * f.x >= BOARD_HALF - EPS) {
      result.hitEdge = true
      return
    }
    f.lastStepDir = f.stepDir
    f.stepDir = dir
    f.stepRun = run
    f.stepDur = ((run ? RUN_STEP_TIME : STEP_TIME) / f.stats.step) * (f.exhausted ? EXHAUSTED_STEP_MULT : 1)
    f.stepLeft = f.stepDur
    result.started = true
  }

  if (step !== 0) {
    const run = step === f.lastTapDir && f.sinceTap <= RUN_TAP_WINDOW + EPS
    f.lastTapDir = step
    f.sinceTap = 0
    if (f.stepLeft > 0) {
      f.queued = step
      f.queuedRun = run
    } else {
      start(step, run)
    }
  }

  if (f.stepLeft > 0) {
    const d = Math.min(dt, f.stepLeft)
    f.x += (f.stepDir * STEP_LEN * d) / f.stepDur
    f.x = Math.max(-BOARD_HALF, Math.min(BOARD_HALF, f.x))
    f.stepLeft -= d
    if (f.stepLeft < EPS) {
      f.stepLeft = 0
      if (f.queued !== 0) {
        const { queued, queuedRun } = f
        f.queued = 0
        start(queued, queuedRun)
      }
    }
  }

  f.dx = f.x - startX
  return result
}

/** Инициатива — у того, чьё движение увеличило сдвиг. */
export function updateLead(prev: Side | null, a: Fighter, b: Fighter, prevOffset: number): Side | null {
  const gap = a.x - b.x
  const offset = Math.abs(gap)
  if (offset < LEAD_MIN) return null
  // Отнять инициативу можно только догнав: бегство от ведущего её не даёт.
  if (prev !== null || offset <= prevOffset + EPS) return prev
  const away = Math.sign(gap)
  const byA = a.dx * away
  const byB = -b.dx * away
  if (Math.abs(byA - byB) < EPS) return prev
  return byA > byB ? 0 : 1
}
