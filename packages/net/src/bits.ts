import type { Intent } from 'bout'

const PULL = 1
const BRACE = 2
const JERK = 4
const LEFT = 8
const RIGHT = 16

/** Нажатия одного тика в один байт. */
export const toBits = (i: Intent): number =>
  (i.pull ? PULL : 0) | (i.brace ? BRACE : 0) | (i.jerk ? JERK : 0) | (i.step === -1 ? LEFT : i.step === 1 ? RIGHT : 0)

export const fromBits = (b: number): Intent => ({
  pull: (b & PULL) !== 0,
  brace: (b & BRACE) !== 0,
  jerk: (b & JERK) !== 0,
  step: (b & LEFT) !== 0 ? -1 : (b & RIGHT) !== 0 ? 1 : 0,
})

/** Предсказание чужих нажатий: удержания продолжаются, разовые рывок и шаг не повторяются. */
export const holdBits = (b: number): number => b & (PULL | BRACE)
