import { beforeEach, expect, it } from 'vitest'
import { applyCut, applyJerk, newFighter, pullForce, updateVitals } from '../src/index.ts'
import * as T from '../src/tuning.ts'
import type { Fighter } from '../src/index.ts'

const DT = 1 / 60
const quiet = { oppHasLead: false, oppPulling: false, offset: 0 }
let a: Fighter
let b: Fighter
beforeEach(() => { a = newFighter(); b = newFighter() })
const stepping = (dir: 1 | -1 = 1) => Object.assign(newFighter(), { stepDir: dir, stepLeft: 0.1 })

it('обычный рывок снимает хват', () => { expect(applyJerk(a, b)).toBe(T.JERK_DAMAGE); expect(b.grip).toBe(100 - T.JERK_DAMAGE) })
it('рывок по шагающему в разы сильнее', () => { expect(applyJerk(a, stepping())).toBe(T.JERK_DAMAGE * T.JERK_VS_STEP); expect(T.JERK_VS_STEP).toBeGreaterThanOrEqual(2) })
it('упор гасит рывок, а нападающий теряет баланс', () => {
  b.bracing = true
  expect(applyJerk(a, b)).toBeCloseTo(T.JERK_DAMAGE * T.JERK_VS_BRACE)
  expect(a.balance).toBe(100 - T.JERK_WHIFF)
})
it('усталый тянет слабее', () => {
  a.pulling = b.pulling = true
  a.stamina = 30
  expect(pullForce(a, false, 0)).toBeLessThan(pullForce(b, false, 0))
})
it('натяжение изматывает хват обоих', () => {
  a.pulling = true
  updateVitals(a, { ...quiet, oppPulling: true }, 1)
  expect(a.grip).toBeCloseTo(100 - T.GRIP_TENSION)
})
it('рывок на перезарядке не проходит', () => { applyJerk(a, b); expect(applyJerk(a, b)).toBe(0) })
it('рывку нужно 12 выносливости', () => { a.stamina = 11; expect(applyJerk(a, b)).toBe(0); expect(a.jerkCooldown).toBe(0) })
it('баланс отстающего падает', () => {
  for (let i = 0; i < 60; i++) updateVitals(b, { oppHasLead: true, oppPulling: false, offset: 0.5 }, DT)
  expect(b.balance).toBeCloseTo(100 - T.BALANCE_DRAIN_PER_M * 0.5)
})
it('тяга ведущего сбивает баланс в полтора раза быстрее', () => {
  for (let i = 0; i < 60; i++) updateVitals(b, { oppHasLead: true, oppPulling: true, offset: 0.5 }, DT)
  expect(b.balance).toBeCloseTo(100 - T.BALANCE_DRAIN_PER_M * 0.5 * T.BALANCE_PULL_MULT)
})
it('смена направления сбивает бегущего следом', () => {
  const chaser = stepping(1)
  expect(applyCut(chaser, -1)).toBe(true)
  expect(chaser.balance).toBe(100 - T.CUT_DAMAGE)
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
