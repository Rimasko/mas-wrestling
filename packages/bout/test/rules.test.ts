import { expect, it } from 'vitest'
import { createBout, createFighterAi, createRng, END_REASONS, FIGHTER_IDS, FIGHTERS, LEVELS, RULES, STAGE_MULT, tickBout } from '../src/index.ts'
import type { BoutState, FighterId, Intent, Level, Stage } from '../src/index.ts'

/** Отпечаток каждого номера правил. Прежние строки не правим: по ним видно, что под старым номером был другой бой. */
const PRINTS: Record<number, string> = {
  1: 'c4298c10',
}

const IDLE: Intent = { pull: false, brace: false, jerk: false, step: 0 }

/**
 * Бои соперников во всех парах, на всех уровнях и стадиях, потом случайные нажатия и пустой бой.
 * Одних соперников мало: они не делают фальстартов, не жмут рывок раньше времени и не досиживают до конца.
 */
function print(): { hash: string; reasons: Set<string> } {
  let h = 0x811c9dc5
  let n = 0
  const reasons = new Set<string>()
  const feed = (v: unknown) => {
    const text = JSON.stringify(v)
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  }
  const fight = (s: BoutState, decide: (s: BoutState) => [Intent, Intent]) => {
    for (let tick = 0; s.phase !== 'over'; tick++) {
      const events = tickBout(s, decide(s))
      if (events.length) feed(events)
      if (tick % 30 === 0) feed(s)
    }
    feed(s)
    reasons.add(s.reason!)
  }
  const pairs = FIGHTER_IDS.flatMap((a) => FIGHTER_IDS
    .filter((b) => a !== b && FIGHTERS[a].division === FIGHTERS[b].division)
    .map((b) => [a, b] as const))
  const start = (seed: number, [a, b]: readonly [FighterId, FighterId]) =>
    createBout(seed, seed % 4 === 0 ? [1, 0] : [0, 0], [FIGHTERS[a].stats, FIGHTERS[b].stats])

  for (const level of Object.keys(LEVELS) as Level[]) for (const stage of [undefined, ...Object.keys(STAGE_MULT) as Stage[]]) {
    for (const pair of pairs) {
      const seed = ++n
      const ai = [createFighterAi(0, pair[0], level, seed * 2, stage), createFighterAi(1, pair[1], level, seed * 2 + 1, stage)] as const
      const rng = createRng(seed + 99)
      fight(start(seed, pair), (s) => {
        const mine = { ...ai[0].decide(s) }
        const theirs = ai[1].decide(s)
        // Только после «Чэ!»: до него это фальстарт, и почти все бои кончались бы предупреждениями.
        if (s.phase === 'live' && rng() < 0.02) mine.step = rng() < 0.5 ? -1 : 1
        return [mine, theirs]
      })
    }
  }
  for (const pair of pairs) {
    const rng = createRng(++n)
    const press = (held: Intent, s: BoutState): Intent => {
      if (rng() < 0.03) held.pull = rng() < 0.7
      if (rng() < 0.03) held.brace = rng() < 0.2
      const now = s.phase === 'live' || rng() < 0.05
      return { ...held, jerk: now && rng() < 0.05, step: now && rng() < 0.06 ? (rng() < 0.5 ? -1 : 1) : 0 }
    }
    const held = [{ ...IDLE }, { ...IDLE }] as const
    fight(start(n, pair), (s) => [press(held[0], s), press(held[1], s)])
  }
  fight(createBout(++n), () => [IDLE, IDLE])
  return { hash: (h >>> 0).toString(16), reasons }
}

it('бой идёт по правилам своего номера', () => {
  const { hash, reasons } = print()
  // Выборка не выродилась: встречается каждый исход.
  expect([...reasons].sort()).toEqual([...END_REASONS].sort())
  expect(hash, 'Бой изменился: подними RULES в src/rules.ts и допиши строку в PRINTS').toBe(PRINTS[RULES])
})
