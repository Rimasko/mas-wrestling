import { expect, it } from 'vitest'
import { createAi, createBout, tickBout } from '../src/index.ts'
import type { Ai, BoutState, Level } from '../src/index.ts'
import { runaway, skilled } from '../scripts/players.ts'
import { act } from './helpers.ts'

// Отпечатки сняты до появления характеристик бойцов: без них бой обязан идти тик в тик как раньше.
// rng и stats не входят: это устройство состояния, а не ход боя.
const skip = new Set(['rng', 'stats'])
function trace(pair: (seed: number) => [Ai, Ai]): string {
  let h = 0x811c9dc5
  const feed = (v: unknown) => {
    const text = JSON.stringify(v, (k, x) => (skip.has(k) ? undefined : x))
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  }
  for (let seed = 1; seed <= 12; seed++) {
    const s: BoutState = createBout(seed)
    const [a, b] = pair(seed)
    while (s.phase !== 'over') {
      feed(tickBout(s, [a.decide(s), b.decide(s)]))
      feed(s)
    }
  }
  return (h >>> 0).toString(16)
}
const ai = (level: Level) => (seed: number): [Ai, Ai] => [createAi(0, level, seed * 2), createAi(1, level, seed * 2 + 1)]
// Фальстарт на старте проверяет повторный отсчёт, то есть генератор случайных чисел внутри боя.
const early = (seed: number): [Ai, Ai] => {
  let n = 0
  return [{ decide: () => act({ pull: true, jerk: ++n === 5 }) }, createAi(1, 'normal', seed)]
}

it('без характеристик бой идёт тик в тик как прежде', () => {
  expect({
    easy: trace(ai('easy')),
    normal: trace(ai('normal')),
    hard: trace(ai('hard')),
    skilled: trace((seed) => [skilled(), createAi(1, 'hard', seed)]),
    runaway: trace((seed) => [runaway(), createAi(1, 'normal', seed)]),
    early: trace(early),
  }).toEqual({
    early: '9dc69218',
    easy: '4c4d4635',
    hard: '67db910b',
    normal: '882d6d2d',
    runaway: 'bd5db98c',
    skilled: '9047089e',
  })
})
