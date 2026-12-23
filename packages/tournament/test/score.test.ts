import { describe, expect, it } from 'vitest'
import { cupBonus, matchScore } from '../src/index.ts'
import type { BoutRecord } from '../src/index.ts'

const bout = (winner: 0 | 1 | null, seconds: number, reason: BoutRecord['reason'] = 'pulled'): BoutRecord =>
  ({ winner, seconds, reason, warnings: [0, 0] })

describe('формула очков', () => {
  it('пример 1: средний, четвертьфинал 2:0', () => {
    expect(matchScore(true, 0, [bout(0, 17), bout(0, 22)], 'normal')).toBe(346)
  })
  it('пример 2: сильный, 2:1', () => {
    expect(matchScore(true, 1, [bout(0, 12), bout(1, 30), bout(0, 9)], 'hard')).toBe(398)
  })
  it('пример 3: весь турнир на среднем', () => {
    const matches = [
      matchScore(true, 0, [bout(0, 17), bout(0, 22)], 'normal'),
      matchScore(true, 1, [bout(0, 20), bout(1, 8), bout(0, 31)], 'normal'),
      matchScore(true, 0, [bout(0, 14), bout(0, 19)], 'normal'),
    ]
    expect(matches).toEqual([346, 253, 355])
    const sum = matches.reduce((a, b) => a + b)
    expect(sum + cupBonus('normal', false)).toBe(1404)
    expect(sum + cupBonus('normal', true)).toBe(1179)
  })
  it('секунды округляются вверх, предупреждения скорости не дают, проигрыш — 0', () => {
    expect(matchScore(true, 0, [bout(0, 16.2), bout(0, 2, 'warnings')], 'easy')).toBe(193)
    expect(matchScore(false, 2, [bout(0, 10), bout(1, 10), bout(1, 10)], 'hard')).toBe(0)
  })
})
