import { expect, it } from 'vitest'
import {
  BASE_STATS, cloneBout, createAi, createBout, createRng, hashBout, newFighter, pullForce, rngNext, rngValue, tickBout, tuning,
} from '../src/index.ts'
import type { Ai, BoutState, FighterStats } from '../src/index.ts'
import { act, idle, ticks, toLive } from './helpers.ts'

const play = (s: BoutState, ai: Ai[], n: number) => {
  for (let i = 0; i < n; i++) tickBout(s, [ai[0].decide(s), ai[1].decide(s)])
}

it('копия боя независима и продолжается так же', () => {
  const s = createBout(5)
  const ai = [createAi(0, 'hard', 1), createAi(1, 'hard', 2)]
  play(s, ai, 300)
  const copy = cloneBout(s)
  expect(copy).toEqual(s)
  const intents = Array.from({ length: 200 }, () => {
    const pair: [ReturnType<Ai['decide']>, ReturnType<Ai['decide']>] = [ai[0].decide(s), ai[1].decide(s)]
    tickBout(s, pair)
    return pair
  })
  expect(hashBout(copy)).not.toBe(hashBout(s))
  for (const pair of intents) tickBout(copy, pair)
  expect(copy).toEqual(s)
  expect(hashBout(copy)).toBe(hashBout(s))
})
it('копия помнит генератор: фальстарт даёт ту же новую задержку', () => {
  const s = createBout(3)
  const copy = cloneBout(s)
  for (const x of [s, copy]) ticks(x, 5, act({ jerk: true }))
  expect(copy.goAt).toBe(s.goAt)
})
it('числовой генератор даёт прежнюю последовательность', () => {
  const rng = createRng(42)
  let a = 42
  for (let i = 0; i < 100; i++) {
    a = rngNext(a)
    expect(rngValue(a)).toBe(rng())
  }
})
it('отпечаток не зависит от порядка ключей и замечает малейшее расхождение', () => {
  const s = createBout(1)
  const shuffled = Object.fromEntries(Object.entries(s).reverse()) as unknown as BoutState
  expect(hashBout(shuffled)).toBe(hashBout(s))
  const other = cloneBout(s)
  other.fighters[1].grip -= 1e-12
  expect(hashBout(other)).not.toBe(hashBout(s))
})

const withStats = (p: Partial<FighterStats>) => ({ ...BASE_STATS, ...p })
const duelStats = (a: Partial<FighterStats>, b: Partial<FighterStats> = {}) => {
  const s = createBout(1, [0, 0], [withStats(a), withStats(b)])
  while (s.phase === 'ready') tickBout(s, [idle, idle])
  return s
}

it('jerk усиливает рывок, grip его гасит', () => {
  const s = duelStats({ jerk: 1.2 }, { grip: 1.5 })
  tickBout(s, [act({ jerk: true }), idle])
  expect(s.fighters[1].grip).toBeCloseTo(100 - (tuning.JERK_DAMAGE * 1.2) / 1.5, 1)
})
it('pull множит силу тяги', () => {
  const f = newFighter(withStats({ pull: 1.1 }))
  f.pulling = true
  expect(pullForce(f, false, 0)).toBeCloseTo(1.1)
})
it('stamina бережёт силы, recovery ускоряет отдых', () => {
  const s = duelStats({ stamina: 1.25 }, { recovery: 1.5 })
  s.fighters[1].stamina = 50
  tickBout(s, [act({ step: 1 }), idle])
  expect(s.fighters[0].stamina).toBeCloseTo(100 - tuning.COST_STEP / 1.25)
  expect(s.fighters[1].stamina).toBeCloseTo(50 + tuning.STAMINA_IDLE * 1.5 * tuning.DT)
})
it('balance уменьшает потери баланса', () => {
  const s = toLive()
  const t = duelStats({ balance: 1.25 })
  for (const x of [s, t]) {
    x.fighters[0].x = x.fighters[1].x = tuning.BOARD_HALF
    tickBout(x, [act({ step: 1 }), idle])
  }
  expect(100 - t.fighters[0].balance).toBeCloseTo((100 - s.fighters[0].balance) / 1.25, 1)
})
it('step ускоряет шаг', () => {
  const s = duelStats({ step: 1.1 })
  tickBout(s, [act({ step: 1 }), idle])
  expect(s.fighters[0].stepDur).toBeCloseTo(tuning.STEP_TIME / 1.1)
})
