import { expect, it } from 'vitest'
import { createBout, createFighterAi, createRng, FIGHTER_IDS, FIGHTERS, RULES, tickBout } from '../src/index.ts'

/** Отпечаток каждого номера правил. Прежние строки не правим: по ним видно, что под старым номером был другой бой. */
const PRINTS: Record<number, string> = {
  1: '1e5d9e1',
}

/** 288 боёв: все пары каждой сетки на всех уровнях, с лишними шагами и начальными предупреждениями. */
function print(): { hash: string; reasons: Set<string> } {
  let h = 0x811c9dc5
  let n = 0
  const reasons = new Set<string>()
  const feed = (v: unknown) => {
    const text = JSON.stringify(v)
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  }
  for (const level of ['easy', 'normal', 'hard'] as const) for (const stage of [undefined, 'quarterfinal', 'final'] as const) {
    for (const a of FIGHTER_IDS) for (const b of FIGHTER_IDS) {
      if (a === b || FIGHTERS[a].division !== FIGHTERS[b].division) continue
      const seed = ++n
      const s = createBout(seed, n % 4 === 0 ? [1, 0] : [0, 0], [FIGHTERS[a].stats, FIGHTERS[b].stats])
      const ai = [createFighterAi(0, a, level, seed * 2, stage), createFighterAi(1, b, level, seed * 2 + 1, stage)] as const
      const rng = createRng(seed + 99)
      for (let tick = 0; s.phase !== 'over'; tick++) {
        const mine = { ...ai[0].decide(s) }
        const theirs = ai[1].decide(s)
        // Только после «Чэ!»: до него это фальстарт, и почти все бои кончались бы предупреждениями.
        if (s.phase === 'live' && rng() < 0.02) mine.step = rng() < 0.5 ? -1 : 1
        const events = tickBout(s, [mine, theirs])
        if (events.length) feed(events)
        if (tick % 30 === 0) feed(s)
      }
      feed(s)
      reasons.add(s.reason!)
    }
  }
  return { hash: (h >>> 0).toString(16), reasons }
}

it('бой идёт по правилам своего номера', () => {
  const { hash, reasons } = print()
  // Выборка не выродилась: бои кончаются по-разному.
  expect([...reasons]).toEqual(expect.arrayContaining(['fell', 'pulled', 'torn']))
  expect(hash, 'Бой изменился: подними RULES в src/rules.ts и допиши строку в PRINTS').toBe(PRINTS[RULES])
})
