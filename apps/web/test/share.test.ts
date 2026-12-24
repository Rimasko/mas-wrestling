import { createBout, createMatch, RULES } from 'bout'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseChallenge } from '../src/challenge.ts'
import { cardText, victory } from '../src/share/card.ts'
import type { CardData } from '../src/share/card.ts'
import { createSharer, send } from '../src/share/send.ts'
import { ChallengeResult } from '../src/ui/screens/ChallengeResult.tsx'
import { Help } from '../src/ui/screens/Help.tsx'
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
      me: 'keskil', opp: 'ivan', level: 'normal', stage: null, arena: 'ysyakh', seed: 7, warnings: [0, 1], ms: 14230, rules: RULES, name: 'Нина',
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
  const common = { match: createMatch(), bout: createBout(1), fighters: ['ayaal', 'dyuluur'] as ['ayaal', 'dyuluur'] }
  const challenge = parseChallenge('#vs=1.ayaal.dyuluur.easy.-.gym.5.00.60000.1.')!
  const screens = (onShare?: (() => void) | null) => [
    renderToStaticMarkup(createElement(Result, { ...common, onShare, onNext: () => {}, onMenu: () => {} })),
    renderToStaticMarkup(createElement(ChallengeResult, { ...common, challenge, onShare, onAgain: () => {}, onMenu: () => {} })),
  ]

  it('где кнопки не будет, нет и места под неё', () => {
    for (const markup of screens()) expect(markup).not.toContain('Поделиться')
  })
  it('пока картинка рисуется, кнопка невидима, но место держит: «Меню» не сдвинется', () => {
    for (const markup of screens(null)) expect(markup).toMatch(/<button[^>]*visibility:hidden[^>]*>Поделиться</)
  })
  it('с картинкой кнопка видна', () => {
    for (const markup of screens(() => {})) {
      expect(markup).toContain('Поделиться')
      expect(markup).not.toContain('visibility:hidden')
    }
  })
})

describe('справка перед первым боем', () => {
  const html = (single?: boolean) => renderToStaticMarkup(createElement(Help, { single, onDone: () => {}, onBack: () => {} }))
  it('перед вызовом не обещает «до двух побед»', () => {
    expect(html()).toContain('Бой до двух побед.')
    expect(html(true)).toContain('Вызов — одна схватка.')
    expect(html(true)).not.toContain('двух побед')
  })
})

describe('повторные нажатия «Поделиться»', () => {
  afterEach(() => vi.unstubAllGlobals())
  const make = () => ({ file: new File(['x'], 'mas.png', { type: 'image/png' }), url: 'u' })
  const settle = () => new Promise((done) => setTimeout(done))
  /** Системное меню, которое висит, пока тест его не закроет отказом. */
  const hanging = () => {
    const rejects: ((e: Error) => void)[] = []
    const share = vi.fn(() => new Promise<void>((_, reject) => { rejects.push(reject) }))
    vi.stubGlobal('navigator', { canShare: () => true, share })
    return { share, fail: () => rejects.shift()!(new DOMException('', 'NotAllowedError')) }
  }

  it('пока идёт отправка, второе нажатие не считается', async () => {
    const { share, fail } = hanging()
    const card = make()
    const [started, fallback] = [vi.fn(), vi.fn()]
    const press = createSharer(() => card, started, fallback)
    press(card)
    press(card)
    expect([share.mock.calls.length, started.mock.calls.length]).toEqual([1, 1])
    fail()
    await settle()
    expect(fallback).toHaveBeenCalledOnce()
    press(card)
    expect(share).toHaveBeenCalledTimes(2)
  })

  it('поздний отказ по прошлой карточке запасной экран не открывает, а новой карточкой делиться можно', async () => {
    const { share, fail } = hanging()
    const [old, next] = [make(), make()]
    let current = old
    const fallback = vi.fn()
    const press = createSharer(() => current, () => {}, fallback)
    press(old)
    current = next
    press(next)
    expect(share).toHaveBeenCalledTimes(2)
    fail()
    await settle()
    expect(fallback).not.toHaveBeenCalled()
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
