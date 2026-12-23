import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { FighterId } from 'bout'
import { bracket, CHAMPION } from 'tournament'
import { describe, expect, it } from 'vitest'
import { emptyText } from '../src/ui/screens/Board.tsx'
import { Bracket } from '../src/ui/screens/Bracket.tsx'
import { cupTitle, points } from '../src/ui/text.ts'

const MEN: FighterId[] = ['ayaal', 'dyuluur', 'aisen', 'keskil', 'timir', 'sandal']

function draw(roster: FighterId[], wins: number) {
  const html = renderToStaticMarkup(createElement(Bracket, {
    rounds: bracket({ seed: 5, division: 'men', fighter: 'ayaal', roster }, wins), division: 'men', level: 'easy',
    fighter: 'ayaal', champion: CHAMPION.men, notes: [], onFight: () => {}, onBoard: () => {}, onBack: () => {},
  }))
  const page = document.createElement('div')
  page.innerHTML = html
  return page
}

describe('сетка турнира на экране', () => {
  it.each([[2, 1, 1], [4, 2, 3], [6, 3, 7]])('из %i бойцов: кругов %i, пар %i', (count, rounds, pairs) => {
    const roster = count === 2 ? MEN.slice(0, 2) : MEN.slice(0, count)
    const page = draw(roster, 0)
    expect(page.querySelectorAll('.round')).toHaveLength(rounds)
    expect(page.querySelectorAll('.pair')).toHaveLength(pairs)
    expect(page.querySelectorAll('.round:first-of-type .pair.mine')).toHaveLength(1)
  })

  it('пропуски подписаны только в первом круге, выбывшие после побед тускнеют', () => {
    const page = draw(MEN, 1)
    expect([...page.querySelectorAll('.round')[0].querySelectorAll('.empty')].map((e) => e.textContent)).toEqual(['пропуск', 'пропуск'])
    expect(page.querySelectorAll('.cell.out').length).toBeGreaterThan(0)
  })
})

describe('подписи турнира', () => {
  it('название зависит от размера сетки и своего бойца', () => {
    expect(cupTitle(2, false, 'men')).toBe('Вызов чемпиону')
    expect(cupTitle(2, true, 'men')).toBe('Бой за кубок')
    expect(cupTitle(8, false, 'women')).toBe('Кубок · женщины')
  })

  it('очки склоняются', () => {
    expect([1, 3, 5, 11, 21, 346].map(points)).toEqual(['1 очко', '3 очка', '5 очков', '11 очков', '21 очко', '346 очков'])
  })

  it('пустая таблица объясняет, почему она пуста', () => {
    expect(emptyText('winners', 'men', ['ayaal', 'dyuluur'])).toContain('от 4')
    expect(emptyText('mine', 'men', ['ayaal', 'dyuluur'])).toContain('ни одного')
    expect(emptyText('best', 'women', ['ayaal', 'dyuluur'])).toContain('вместе с моделями')
    expect(emptyText('best', 'men', MEN)).toBe('Пока нет результатов.')
  })
})
