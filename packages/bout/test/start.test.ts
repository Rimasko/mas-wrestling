import { expect, it } from 'vitest'
import { createBout, tickBout } from '../src/index.ts'
import { act, idle, ticks, toLive } from './helpers.ts'

it('одинаковый seed — одинаковый бой', () => {
  const run = (seed: number) => {
    const s = createBout(seed)
    const events = ticks(s, 600, act({ pull: true }), idle)
    const { rng: _rng, ...rest } = s
    return { rest, events }
  }
  expect(run(7)).toEqual(run(7))
  expect(createBout(7).goAt).not.toBe(createBout(8).goAt)
})
it('команда в пределах 1.2–2.8 с', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const { goAt } = createBout(seed)
    expect(goAt).toBeGreaterThanOrEqual(1.2)
    expect(goAt).toBeLessThanOrEqual(2.8)
  }
})
it('нажал раньше — предупреждение и новый отсчёт', () => {
  const s = createBout(1)
  ticks(s, 5)
  expect(tickBout(s, [act({ jerk: true }), idle])).toContainEqual({ type: 'falseStart', side: 0 })
  expect(s.warnings).toEqual([1, 0])
  expect(s.phase).toBe('ready')
  expect(s.goAt).toBeGreaterThan(s.t + 1)
})
it('частые нажатия сразу после фальстарта — одно предупреждение', () => {
  const s = createBout(1)
  ticks(s, 5)
  ticks(s, 20, act({ jerk: true }))
  expect(s.warnings).toEqual([1, 0])
})
it('второе предупреждение — поражение', () => {
  const s = createBout(1, [1, 0])
  ticks(s, 5)
  tickBout(s, [act({ step: 1 }), idle])
  expect(s.winner).toBe(1)
  expect(s.reason).toBe('warnings')
  expect(s.phase).toBe('over')
})
it('упор до команды разрешён, удержанная тяга — не фальстарт', () => {
  const s = createBout(1)
  ticks(s, 10, act({ pull: true, brace: false }), act({ brace: true }))
  expect(s.warnings).toEqual([0, 0])
})
it('мгновенная реакция даёт 0.15', () => {
  const s = toLive()
  tickBout(s, [act({ pull: true }), idle])
  expect(s.mas).toBeCloseTo(0.15, 1)
})
it('реакция через полсекунды ничего не даёт', () => {
  const s = toLive()
  ticks(s, 31)
  tickBout(s, [act({ jerk: true }), idle])
  expect(s.mas).toBeCloseTo(0)
})
it('тяга, зажатая до команды, бонуса не даёт', () => {
  const s = createBout(1)
  ticks(s, 1, act({ pull: true }))
  while (s.phase === 'ready') tickBout(s, [act({ pull: true }), idle])
  tickBout(s, [act({ pull: true }), idle])
  expect(s.mas).toBeLessThan(0.05)
})
