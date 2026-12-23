import { FIGHTERS, FIGHTER_IDS } from 'bout'
import type { FighterId } from 'bout'
import { describe, expect, it } from 'vitest'
import { bracket, bracketSize, bracketSlots, cpuWinner, divisionRoster, opponentAt } from '../src/index.ts'
import type { BracketSeed } from '../src/index.ts'

const SEEDS = Array.from({ length: 300 }, (_, i) => i * 7919)
const men = (seed: number, count: number, fighter: FighterId = 'ayaal'): BracketSeed => {
  // Мужчин пока шесть: для сетки из 7–8 добираем кем угодно, сетке важны только id.
  const rest = FIGHTER_IDS.filter((id) => id !== 'ayaal' && id !== 'dyuluur')
    .sort((a, b) => Number(FIGHTERS[a].division === 'women') - Number(FIGHTERS[b].division === 'women'))
  const roster: FighterId[] = ['ayaal', 'dyuluur', ...rest.slice(0, count - 2)]
  return { seed, division: 'men', fighter, roster }
}

describe('сетка', () => {
  it('размер по числу доступных', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(bracketSize)).toEqual([null, 2, 4, 4, 8, 8, 8, 8])
    expect(() => bracketSlots(men(1, 2, 'ayaal'))).not.toThrow()
    expect(() => bracketSlots({ seed: 1, division: 'women', fighter: 'tuyaara', roster: ['tuyaara'] })).toThrow()
  })

  it.each([2, 3, 4, 5, 6, 7, 8])('%i бойцов: все на месте, игрок играет все круги, чемпион в финале', (count) => {
    const champions = new Set<FighterId | null>()
    for (const seed of SEEDS) {
      const t = men(seed, count)
      const slots = bracketSlots(t)
      expect(slots).toHaveLength(bracketSize(count)!)
      expect(slots.filter(Boolean).sort()).toEqual([...t.roster].sort())
      expect(slots).toEqual(bracketSlots(t))
      // Пустых пар нет.
      for (let i = 0; i < slots.length; i += 2) expect(slots[i] ?? slots[i + 1]).toBeTruthy()
      if (count > 2) expect(slots.indexOf('dyuluur')).toBeGreaterThanOrEqual(slots.length / 2)

      const stages = Math.log2(slots.length)
      for (let wins = 0; wins < stages; wins++) expect(opponentAt(t, wins)).toBeTruthy()
      expect(opponentAt(t, stages - 1)).toBe('dyuluur')
      const full = bracket(t, stages)
      expect(full.at(-1)!.stage).toBe(3)
      expect(full.at(-1)!.pairs[0].winner).toBe('ayaal')
      champions.add(bracket(t, 0, true).at(-1)!.pairs[0].winner)
    }
    if (count > 2) expect(champions.has('dyuluur')).toBe(true)
  })

  it('шесть мужчин: два пропуска, один из них у чемпиона', () => {
    for (const seed of SEEDS) {
      const byes = bracket(men(seed, 6), 0)[0].pairs.filter((p) => p.a === null || p.b === null)
      expect(byes).toHaveLength(2)
      expect(byes.map((p) => p.winner)).toContain('dyuluur')
    }
  })

  it('открытые поединки не меняются, когда сетку открывают позже', () => {
    for (const seed of SEEDS) {
      const t = men(seed, 8)
      expect(bracket(t, 1)[0]).toEqual(bracket(t, 3)[0])
      const fought = bracket(t, 0)[0].pairs.filter((p) => p.a && p.b)
      expect(fought.every((p) => p.winner === null)).toBe(true)
    }
  })

  it('в финале без игрока чемпион побеждает три раза из четырёх, раньше — всегда', () => {
    expect(cpuWinner('dyuluur', 'aisen', 'dyuluur', true, 0.7)).toBe('dyuluur')
    expect(cpuWinner('dyuluur', 'aisen', 'dyuluur', true, 0.8)).toBe('aisen')
    expect(cpuWinner('aisen', 'dyuluur', 'dyuluur', false, 0.99)).toBe('dyuluur')
  })

  it('женская сетка из двух — один финал, из четырёх — сетка на 4', () => {
    const t: BracketSeed = { seed: 5, division: 'women', fighter: 'tuyaara', roster: ['tuyaara', 'sardaana'] }
    expect(bracket(t, 0)).toEqual([{ stage: 3, pairs: [{ a: 'tuyaara', b: 'sardaana', winner: null }] }])
    expect(divisionRoster('women', FIGHTER_IDS)).toEqual(['tuyaara', 'sardaana'])
    expect(bracketSize(4)).toBe(4)
  })
})
