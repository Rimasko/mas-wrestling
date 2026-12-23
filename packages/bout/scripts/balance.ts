import { createAi, createBout, tickBout } from '../src/index.ts'
import { PAIRS, pairShare } from './pairs.ts'
import { runaway, skilled } from './players.ts'
import type { Ai, BoutState, Intent, Level } from '../src/index.ts'

type Maker = (seed: number, side: 0 | 1) => Ai
const ai = (level: Level): Maker => (seed, side) => createAi(side, level, seed)
/** Простые однообразные стратегии: ни одна не должна быть выигрышной. */
const script = (fn: (s: BoutState, n: number) => Partial<Intent>): Maker => () => {
  let n = 0
  return { decide: (s) => ({ pull: false, brace: false, jerk: false, step: 0, ...(s.phase === 'live' && s.t > 0.25 ? fn(s, n++) : {}) }) }
}
const makers: Record<string, Maker> = {
  'только тяга': script(() => ({ pull: true })),
  'только рывки': script((_, n) => ({ jerk: n % 6 === 0 })),
  'тяга и рывки': script((_, n) => ({ pull: true, jerk: n % 6 === 0 })),
  'только упор': script(() => ({ brace: true })),
  'бег туда-обратно': script((_, n) => ({ pull: true, step: n % 10 === 0 ? (Math.floor(n / 60) % 2 ? -1 : 1) : 0 })),
  'убегает от ведущего': runaway,
  'умелый игрок': skilled,
  easy: ai('easy'), normal: ai('normal'), hard: ai('hard'),
}

function duel(a: string, b: string, count = 300) {
  const wins = [0, 0]; const times: number[] = []; const reasons: Record<string, number> = {}
  for (let i = 1; i <= count; i++) {
    const s = createBout(i)
    const x = makers[a](i * 2, 0); const y = makers[b](i * 2 + 1, 1)
    while (s.phase !== 'over') tickBout(s, [x.decide(s), y.decide(s)])
    if (s.winner !== null) wins[s.winner]++
    times.push(s.t); reasons[s.reason!] = (reasons[s.reason!] ?? 0) + 1
  }
  times.sort((p, q) => p - q)
  const pct = (v: number) => `${Math.round((v / count) * 100)}%`
  console.log(`${a} – ${b}`.padEnd(28), `победы ${pct(wins[0])}/${pct(wins[1])}`.padEnd(18),
    `медиана ${times[count >> 1].toFixed(1)} с, 10–90%: ${times[Math.floor(count * 0.1)].toFixed(1)}–${times[Math.floor(count * 0.9)].toFixed(1)}`,
    Object.entries(reasons).map(([k, v]) => `${k} ${pct(v)}`).join(', '))
}
for (const l of ['easy', 'normal', 'hard']) duel(l, l)
duel('hard', 'easy'); duel('hard', 'normal'); duel('normal', 'easy')
for (const name of Object.keys(makers).slice(0, 7)) for (const l of ['easy', 'normal', 'hard']) duel(name, l)

console.log('\nПары бойцов: доля побед первого; цель 40–60%, у чемпиона до 65%')
for (const level of ['easy', 'normal', 'hard'] as const) {
  for (const [a, b] of PAIRS) console.log(`${level.padEnd(7)}${a} – ${b}`.padEnd(30), `${Math.round(pairShare(a, b, level, 1200) * 100)}%`)
}
