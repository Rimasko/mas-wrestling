import { expect, it } from 'vitest'
import { createFighterAi, fighterParams, FIGHTER_IDS, FIGHTERS, LEVELS } from '../src/index.ts'
import type { Level } from '../src/index.ts'
import { PAIRS, pairShare } from '../scripts/pairs.ts'
import { idle, toLive } from './helpers.ts'

it('восемь бойцов, шесть мужчин и две женщины', () => {
  expect(FIGHTER_IDS).toEqual(['ayaal', 'dyuluur', 'aisen', 'keskil', 'timir', 'sandal', 'tuyaara', 'sardaana'])
  expect(FIGHTER_IDS.filter((id) => FIGHTERS[id].division === 'women')).toEqual(['tuyaara', 'sardaana'])
  for (const id of FIGHTER_IDS) expect(FIGHTERS[id].id).toBe(id)
  expect(PAIRS).toHaveLength(16)
})
it('без поправок боец играет ровно по уровню', () => {
  expect(fighterParams('ayaal', 'normal')).toEqual(LEVELS.normal)
})
it('поправки бойца и стадии перемножаются, уровень не портится', () => {
  const before = structuredClone(LEVELS)
  const p = fighterParams('tuyaara', 'hard', 'quarterfinal')
  expect(p.errorRate).toBeCloseTo(LEVELS.hard.errorRate * FIGHTERS.tuyaara.ai.mult!.errorRate! * 1.3)
  expect(p.delay).toBeCloseTo(LEVELS.hard.delay * 1.15)
  expect(fighterParams('ayaal', 'easy', 'final').errorRate).toBeCloseTo(LEVELS.easy.errorRate * 0.7)
  expect(fighterParams('ayaal', 'easy', 'semifinal')).toEqual(LEVELS.easy)
  const { restShift } = FIGHTERS.sandal.ai
  expect(fighterParams('sandal', 'normal').rest).toEqual(LEVELS.normal.rest.map((v) => v + restShift!))
  expect(LEVELS).toEqual(before)
})
it('вероятности после множителей остаются вероятностями', () => {
  for (const id of FIGHTER_IDS) {
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const p = fighterParams(id, level, 'quarterfinal')
      for (const v of [p.errorRate, p.jerkChance, p.sidestep, p.guard, p.pressure, p.punish]) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(0.9)
      }
    }
  }
})
it('соперник-боец выдаёт нажатия', () => {
  const s = toLive()
  const ai = createFighterAi(1, 'timir', 'hard', 1, 'final')
  let pulled = false
  for (let i = 0; i < 60; i++) pulled ||= ai.decide(s).pull !== idle.pull
  expect(pulled).toBe(true)
})

// 40–60% у любой пары, у чемпиона против любого — до 65%. Seed фиксированы, так что тест не мигает.
it.each(['easy', 'normal', 'hard'] as Level[])('все пары в границах баланса: %s', (level) => {
  const bad = PAIRS.map(([a, b]) => {
    // Долю считаем за чемпиона, если он в паре.
    const [x, y] = b === 'dyuluur' ? [b, a] : [a, b]
    const share = pairShare(x, y, level, 1200)
    const max = x === 'dyuluur' ? 0.65 : 0.6
    return share < 0.4 || share > max ? `${x} – ${y}: ${(share * 100).toFixed(1)}%` : null
  }).filter(Boolean)
  expect(bad).toEqual([])
}, 120_000)
