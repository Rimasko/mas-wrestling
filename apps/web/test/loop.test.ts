import { expect, it } from 'vitest'
import { createLoop } from '../src/loop.ts'

const setup = () => {
  const c = { ticks: 0 }
  const loop = createLoop(() => c.ticks++, () => {})
  return { c, loop }
}
it('1 секунда — 60 тиков', () => {
  const { c, loop } = setup()
  for (let i = 0; i <= 60; i++) loop.frame((i * 1000) / 60)
  expect(c.ticks).toBe(60)
})
it('экран 120 Гц — тоже 60 тиков', () => {
  const { c, loop } = setup()
  for (let i = 0; i <= 120; i++) loop.frame((i * 1000) / 120)
  expect(c.ticks).toBe(60)
})
it('пропуск 10 с — не больше 5 тиков и без долга', () => {
  const { c, loop } = setup()
  loop.frame(0)
  loop.frame(10_000)
  expect(c.ticks).toBeLessThanOrEqual(5)
  loop.frame(10_017)
  expect(c.ticks).toBeLessThanOrEqual(7)
})
it('на паузе не тикает и не догоняет', () => {
  const { c, loop } = setup()
  loop.frame(0)
  loop.pause()
  loop.frame(1000)
  expect(c.ticks).toBe(0)
  loop.resume()
  loop.frame(5000)
  expect(c.ticks).toBe(0)
})
it('в сети догоняется не больше полусекунды: остальное сервер счёл бы за поток сообщений', () => {
  const { c, loop } = setup()
  loop.catchUp = true
  loop.frame(0)
  loop.frame(2000)
  expect(c.ticks).toBe(30)
  loop.frame(2000)
  expect(c.ticks).toBe(30)
})
