import { expect, it } from 'vitest'
import { BURSTS, burstAt } from '../src/scene/burst.ts'

it('обычный рывок уходит с экрана за 0,35 с', () => {
  expect(BURSTS.hit.life).toBeLessThanOrEqual(0.35)
  expect(burstAt('hit', 0.36)).toBeNull()
})
it('взрыв появляется сразу и гаснет к концу', () => {
  const start = burstAt('hit', 0.02)!
  const late = burstAt('hit', 0.28)!
  expect(start.opacity).toBeGreaterThan(0.9)
  expect(late.opacity).toBeLessThan(0.4)
  expect(late.radius).toBeGreaterThan(start.radius)
})
it('рывок в упор слабее обычного, победный сильнее всех', () => {
  const size = (kind: 'block' | 'hit' | 'heavy' | 'final') => burstAt(kind, BURSTS[kind].life * 0.5)!.radius
  expect(size('block')).toBeLessThan(size('hit'))
  expect(size('hit')).toBeLessThan(size('heavy'))
  expect(size('heavy')).toBeLessThan(size('final'))
})
it('в середине остаётся просвет, чтобы мас было видно', () => {
  for (const kind of ['hit', 'heavy', 'final'] as const) expect(burstAt(kind, BURSTS[kind].life * 0.4)!.inner).toBeGreaterThan(0.08)
})
