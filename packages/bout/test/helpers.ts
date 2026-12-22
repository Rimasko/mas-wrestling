import { createBout, tickBout } from '../src/index.ts'
import type { BoutEvent, BoutState, Intent } from '../src/index.ts'

export const idle: Intent = { pull: false, brace: false, jerk: false, step: 0 }
export const act = (p: Partial<Intent>): Intent => ({ ...idle, ...p })

/** Доводит бой до «Чэ!». */
export function toLive(seed = 1): BoutState {
  const s = createBout(seed)
  for (let i = 0; i < 600 && s.phase === 'ready'; i++) tickBout(s, [idle, idle])
  return s
}
export function ticks(s: BoutState, n: number, a: Intent = idle, b: Intent = idle): BoutEvent[] {
  const out: BoutEvent[] = []
  for (let i = 0; i < n; i++) out.push(...tickBout(s, [a, b]))
  return out
}
