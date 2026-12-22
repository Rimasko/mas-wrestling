import { beforeEach, expect, it } from 'vitest'
import { applyCut, applyJerk, newFighter, pullForce, updateVitals } from '../src/index.ts'
import type { Fighter } from '../src/index.ts'

const DT = 1 / 60
const quiet = { oppHasLead: false, oppPulling: false, offset: 0 }
let a: Fighter
let b: Fighter
beforeEach(() => { a = newFighter(); b = newFighter() })
const stepping = (dir: 1 | -1 = 1) => Object.assign(newFighter(), { stepDir: dir, stepLeft: 0.1 })

it('обычный рывок снимает 12 хвата', () => { expect(applyJerk(a, b)).toBe(12); expect(b.grip).toBe(88) })
it('рывок по шагающему вдвое сильнее', () => { expect(applyJerk(a, stepping())).toBe(24) })
it('упор гасит рывок', () => { b.bracing = true; expect(applyJerk(a, b)).toBeCloseTo(3.6) })
it('рывок на перезарядке не проходит', () => { applyJerk(a, b); expect(applyJerk(a, b)).toBe(0) })
it('рывку нужно 12 выносливости', () => { a.stamina = 11; expect(applyJerk(a, b)).toBe(0); expect(a.jerkCooldown).toBe(0) })
it('баланс отстающего падает', () => {
  for (let i = 0; i < 60; i++) updateVitals(b, { oppHasLead: true, oppPulling: false, offset: 0.5 }, DT)
  expect(b.balance).toBeCloseTo(80)
})
it('тяга ведущего сбивает баланс в полтора раза быстрее', () => {
  for (let i = 0; i < 60; i++) updateVitals(b, { oppHasLead: true, oppPulling: true, offset: 0.5 }, DT)
  expect(b.balance).toBeCloseTo(70)
})
it('смена направления сбивает бегущего следом', () => {
  const chaser = stepping(1)
  expect(applyCut(chaser, -1)).toBe(true)
  expect(chaser.balance).toBe(82)
  expect(applyCut(newFighter(), -1)).toBe(false)
})
it('обессиленный отдыхает до 20', () => {
  a.stamina = 0
  updateVitals(a, quiet, DT)
  expect(a.exhausted).toBe(true)
  a.stamina = 18
  updateVitals(a, quiet, DT)
  expect(a.exhausted).toBe(true)
  a.stamina = 20
  updateVitals(a, quiet, DT)
  expect(a.exhausted).toBe(false)
})
it('максимум выносливости падает до 60 и не ниже', () => {
  for (let i = 0; i < 60 * 50; i++) updateVitals(a, quiet, DT)
  expect(a.staminaMax).toBe(60)
  expect(a.stamina).toBeLessThanOrEqual(60)
})
it('сила: тяга, упор, покой, инициатива, усталость', () => {
  expect(pullForce(a, false, 0)).toBeCloseTo(0.3)
  a.pulling = true
  expect(pullForce(a, false, 0)).toBeCloseTo(1)
  expect(pullForce(a, true, 0.5)).toBeCloseTo(1.8)
  a.exhausted = true
  expect(pullForce(a, false, 0)).toBeCloseTo(0.5)
  b.bracing = true
  expect(pullForce(b, false, 0)).toBeCloseTo(0.6)
})
