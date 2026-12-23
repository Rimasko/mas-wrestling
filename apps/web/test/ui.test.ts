import { createBout, createMatch, FIGHTER_IDS } from 'bout'
import { describe, expect, it } from 'vitest'
import { pickPair, SEGMENTS, statBars } from '../src/ui/roster.ts'
import { resultText } from '../src/ui/text.ts'

describe('выбор пары', () => {
  it('боец без модели не выбирается', () => {
    expect(pickPair(['ayaal', 'dyuluur'], 'me', 'aisen')).toEqual(['ayaal', 'dyuluur'])
    expect(pickPair(['ayaal', 'dyuluur'], 'opp', 'tuyaara')).toEqual(['ayaal', 'dyuluur'])
  })

  it('занятый другим боец меняет пару местами', () => {
    expect(pickPair(['ayaal', 'dyuluur'], 'me', 'dyuluur')).toEqual(['dyuluur', 'ayaal'])
    expect(pickPair(['ayaal', 'dyuluur'], 'opp', 'ayaal')).toEqual(['dyuluur', 'ayaal'])
  })

  it('повторный выбор ничего не меняет', () => {
    expect(pickPair(['ayaal', 'dyuluur'], 'me', 'ayaal')).toEqual(['ayaal', 'dyuluur'])
    expect(pickPair(['ayaal', 'dyuluur'], 'opp', 'dyuluur')).toEqual(['ayaal', 'dyuluur'])
  })
})

describe('характеристики на экране выбора', () => {
  it('укладываются в деления и различают бойцов', () => {
    for (const id of FIGHTER_IDS) {
      for (const { value } of statBars(id)) {
        expect(value).toBeGreaterThanOrEqual(1)
        expect(value).toBeLessThanOrEqual(SEGMENTS)
      }
    }
    expect(statBars('dyuluur')).not.toEqual(statBars('aisen'))
  })
})

describe('тексты итога', () => {
  const bout = (winner: 0 | 1 | null, reason: 'torn' | 'fell' | null) => Object.assign(createBout(1), { winner, reason })

  it('согласует род со своим бойцом и соперником', () => {
    expect(resultText(createMatch(), bout(0, 'torn'), ['ayaal', 'dyuluur']).text).toBe('Ты вырвал мас у соперника из рук.')
    expect(resultText(createMatch(), bout(0, 'torn'), ['sardaana', 'tuyaara']).text).toContain('Ты вырвала')
    expect(resultText(createMatch(), bout(0, 'fell'), ['sardaana', 'tuyaara']).text).toBe('Соперница потеряла баланс и упала.')
  })

  it('поединок, отданный из-за обрыва, обходится без причины', () => {
    const match = { ...createMatch(), over: true, winner: 0 as const }
    expect(resultText(match, bout(null, null), ['ayaal', 'dyuluur'])).toEqual({ title: 'Поединок твой!', text: 'Связь с соперником потеряна.' })
  })
})
