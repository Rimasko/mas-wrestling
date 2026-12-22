import type { Ai, BoutState, Intent } from '../src/index.ts'

/** Модели живого игрока: видят соперника с опозданием и нажимают не чаще человека. */
type View = { x: number; stepping: boolean; lead: 0 | 1 | null }
type Plan = (me: BoutState['fighters'][0], seen: View, mem: { rest: boolean; run: number; dir: 1 | -1; calm: number }, tap: boolean) => Partial<Intent>

function human(lag: number, tapEvery: number, restAt: [number, number], plan: Plan): Ai {
  const seen: View[] = []
  const mem = { rest: false, run: 0, dir: 1 as 1 | -1, calm: 0 }
  let sinceTap = 1
  return {
    decide(s) {
      const opp = s.fighters[1]
      seen.push({ x: opp.x, stepping: opp.stepLeft > 0, lead: s.lead })
      if (seen.length > Math.round(lag * 60) + 1) seen.shift()
      const idle: Intent = { pull: false, brace: false, jerk: false, step: 0 }
      if (s.phase !== 'live' || s.t < lag) return idle
      sinceTap += 1 / 60
      const me = s.fighters[0]
      if (me.exhausted || me.stamina < restAt[0]) mem.rest = true
      if (me.stamina > restAt[1]) mem.rest = false
      const out = { ...idle, ...plan(me, seen[0], mem, sinceTap >= tapEvery) }
      if (out.step !== 0) sinceTap = 0
      return out
    },
  }
}

/** Вместо погони всегда убегает в другую сторону. */
export const runaway = () => human(0.3, 0.23, [20, 50], (me, seen, mem, tap) => {
  if (mem.rest) return { brace: true }
  const gap = seen.x - me.x
  if (seen.lead === 1 && tap && Math.abs(gap) > 0.05) return { pull: true, step: gap > 0 ? -1 : 1 }
  return { pull: true }
})

/** Играет по правилам: догоняет, отдыхает в упоре, ловит шаг рывком, сам уходит сериями. */
export const skilled = () => human(0.35, 0.17, [30, 55], (me, seen, mem, tap) => {
  const gap = seen.x - me.x
  mem.calm++
  if (seen.lead === 1 && Math.abs(gap) > 0.12) return tap ? { step: gap > 0 ? 1 : -1 } : {}
  if (mem.rest) { mem.run = 0; return { brace: true } }
  if (seen.stepping && me.jerkCooldown <= 0 && me.stamina > 30) return { pull: true, jerk: true }
  if (mem.run > 0) {
    if (tap) { mem.run--; return { pull: true, step: mem.dir } }
    return { pull: true }
  }
  if (seen.lead === null && mem.calm > 45) { mem.calm = 0; mem.run = 3; mem.dir = me.x > 0 ? -1 : 1 }
  return { pull: true }
})
