import { createBout, createMatch } from 'bout'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseChallenge } from '../src/challenge.ts'
import { cardText, victory } from '../src/share/card.ts'
import type { CardData } from '../src/share/card.ts'
import { send } from '../src/share/send.ts'
import { Result } from '../src/ui/screens/Result.tsx'

const data: CardData = { fighter: 'keskil', opponent: 'ivan', score: [2, 0], name: '', ms: 14230, host: 'x.test' }

describe('карточка победы', () => {
  it('текст карточки', () => {
    expect(cardText(data)).toEqual({ title: 'Я победил', score: '2 : 0', name: null, time: '14,2 секунды', ask: 'Сможешь быстрее?', host: 'x.test' })
    expect(cardText({ ...data, fighter: 'tuyaara', score: null, ms: null, name: 'Нина' }))
      .toEqual({ title: 'Я победила', score: null, name: 'Нина', time: null, ask: null, host: 'x.test' })
  })

  const won = {
    screen: 'result' as const, mode: 'free' as const, level: 'normal' as const, stage: null,
    match: { ...createMatch(), over: true, winner: 0 as const, score: [2, 1] as [number, number] },
    fighters: ['keskil', 'ivan'] as ['keskil', 'ivan'],
    best: { seed: 7, warnings: [0, 1] as [number, number], ms: 14230 },
  }
  const here = { arena: 'ysyakh' as const, name: ' Нина\u202e ', base: 'https://x.test/', host: 'x.test' }

  it('победа с лучшей схваткой даёт время и вызов', () => {
    const v = victory(won, here)!
    expect(v.card).toEqual({ fighter: 'keskil', opponent: 'ivan', score: [2, 1], name: 'Нина', ms: 14230, host: 'x.test' })
    expect(v.url.startsWith('https://x.test/?from=challenge#vs=')).toBe(true)
    expect(parseChallenge(new URL(v.url).hash)).toMatchObject({
      me: 'keskil', opp: 'ivan', level: 'normal', stage: null, arena: 'ysyakh', seed: 7, warnings: [0, 1], ms: 14230, name: 'Нина',
    })
  })
  it('обогнанный вызов: поединок не кончен, счёта нет, а новый вызов есть', () => {
    const single = { ...won, match: { ...createMatch(), score: [1, 0] as [number, number] } }
    expect(victory(single, here)).toBeNull()
    const v = victory(single, here, true)!
    expect(v.card).toMatchObject({ score: null, ms: 14230 })
    expect(parseChallenge(new URL(v.url).hash)).toMatchObject({ me: 'keskil', ms: 14230, seed: 7 })
  })
  it('по сети и без лучшей схватки — ни времени, ни вызова', () => {
    for (const s of [{ ...won, mode: 'net' as const }, { ...won, best: null }]) {
      const v = victory(s, here)!
      expect(v.card.ms).toBeNull()
      expect(v.url).toBe('https://x.test/?from=share')
    }
  })
  it('пока поединок не выигран, делиться нечем', () => {
    expect(victory({ ...won, screen: 'menu' }, here)).toBeNull()
    expect(victory({ ...won, match: { ...won.match, over: false } }, here)).toBeNull()
    expect(victory({ ...won, match: { ...won.match, winner: 1 } }, here)).toBeNull()
  })
})

describe('кнопка «Поделиться»', () => {
  const html = (onShare?: () => void) => renderToStaticMarkup(createElement(Result, {
    match: createMatch(), bout: createBout(1), fighters: ['ayaal', 'dyuluur'], onShare,
  }))
  it('есть только с обработчиком: пока картинка не готова, кнопки нет', () => {
    expect(html()).not.toContain('Поделиться')
    expect(html(() => {})).toContain('Поделиться')
  })
})

describe('отправка', () => {
  const file = new File(['x'], 'mas.png', { type: 'image/png' })
  const nav = (over: Partial<Navigator>) => vi.stubGlobal('navigator', over)
  afterEach(() => vi.unstubAllGlobals())

  it('системное меню', async () => {
    const share = vi.fn(async () => {})
    nav({ canShare: () => true, share })
    expect(await send(file, 'u')).toBe('shared')
    expect(share).toHaveBeenCalledWith({ files: [file], url: 'u' })
  })
  it('меню открывается сразу, в самом нажатии', () => {
    const share = vi.fn(async () => {})
    nav({ canShare: () => true, share })
    void send(file, 'u')
    expect(share).toHaveBeenCalled()
  })
  it('отмена — не запасной путь', async () => {
    nav({ canShare: () => true, share: async () => { throw new DOMException('', 'AbortError') } })
    expect(await send(file, 'u')).toBe('cancelled')
  })
  it('не умеет или отказал — запасной путь', async () => {
    nav({})
    expect(await send(file, 'u')).toBe('fallback')
    nav({ canShare: () => false, share: async () => {} })
    expect(await send(file, 'u')).toBe('fallback')
    nav({ canShare: () => true, share: async () => { throw new DOMException('', 'NotAllowedError') } })
    expect(await send(file, 'u')).toBe('fallback')
  })
})
