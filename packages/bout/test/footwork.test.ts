import { expect, it } from 'vitest'
import { newFighter, updateFeet, updateLead } from '../src/index.ts'
import type { Dir, Fighter } from '../src/index.ts'

const DT = 1 / 60
const run = (f: Fighter, ticks: number, step: Dir = 0) => {
  let edge = false
  for (let i = 0; i < ticks; i++) edge = updateFeet(f, i === 0 ? step : 0, DT).hitEdge || edge
  return edge
}
const at = (x: number, dx = 0) => Object.assign(newFighter(), { x, dx })

it('один тап — один шаг', () => {
  const f = newFighter()
  run(f, 30, 1)
  expect(f.x).toBeCloseTo(0.16)
  expect(f.stepLeft).toBe(0)
})
it('второй быстрый тап — бег', () => {
  const f = newFighter()
  run(f, 15, 1)
  updateFeet(f, 1, DT)
  expect(f.stepRun).toBe(true)
})
it('тап через 0.31 с — обычный шаг', () => {
  const f = newFighter()
  run(f, 19, 1)
  updateFeet(f, 1, DT)
  expect(f.stepRun).toBe(false)
})
it('тап во время шага запоминается', () => {
  const f = newFighter()
  run(f, 5, 1)
  run(f, 40, 1)
  expect(f.x).toBeCloseTo(0.32)
})
it('за край не выйти', () => {
  const f = newFighter()
  let edge = false
  for (let i = 0; i < 20; i++) edge = run(f, 20, 1) || edge
  expect(f.x).toBeLessThanOrEqual(0.8)
  expect(edge).toBe(true)
})
it('инициатива у того, кто ушёл', () => {
  expect(updateLead(null, at(0.16, 0.16), at(0), 0)).toBe(0)
  expect(updateLead(null, at(0), at(-0.16, -0.16), 0)).toBe(1)
})
it('соперник догнал — инициативы нет', () => {
  expect(updateLead(0, at(0.16), at(0.16, 0.16), 0.16)).toBe(null)
})
it('пока соперник только бежит следом, инициатива остаётся', () => {
  expect(updateLead(0, at(0.32), at(0.05, 0.05), 0.32)).toBe(0)
})
it('обессиленный не бежит', () => {
  const f = Object.assign(newFighter(), { exhausted: true })
  run(f, 10, 1)
  run(f, 14, 1)
  expect(f.stepRun).toBe(false)
  expect(f.stepDur).toBeCloseTo(0.352)
})
it('убегая от ведущего, инициативу не отнять', () => {
  expect(updateLead(1, at(0.32, 0.16), at(-0.16), 0.32)).toBe(1)
})
