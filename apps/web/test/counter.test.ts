import { describe, expect, it } from 'vitest'
import type { BoutEvent, BoutState, Side } from 'bout'
import { createCounter, isOwnError, takeTag } from '../src/counter.ts'
import type { CounterBody } from '../src/counter.ts'
import { Game } from '../src/game.ts'
import type { Snapshot } from '../src/game.ts'

/** `Storage` в памяти. */
function memory(): Storage {
  const data = new Map<string, string>()
  return {
    get length() { return data.size },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, String(v)) },
    removeItem: (k) => { data.delete(k) },
    clear: () => data.clear(),
  }
}

/** Местное время: счётчик считает дни по календарю телефона. */
const date = (month: number, day: number, hours = 12, minutes = 0) => new Date(2026, month - 1, day, hours, minutes)

function setup({ storage = memory() as Storage | null, at = date(12, 24), ok = true } = {}) {
  const sent: CounterBody[] = []
  const clock = { at, ok }
  const make = () => createCounter({
    storage,
    now: () => clock.at,
    send: async (body) => {
      sent.push(body)
      return clock.ok
    },
  })
  return { storage, sent, clock, make, counter: make() }
}

const flush = () => new Promise((r) => setTimeout(r))
const names = (sent: CounterBody[]) => sent.flatMap((b) => b.events)

describe('счётчик', () => {
  it('новый игрок: open и метка', async () => {
    const { counter, sent } = setup()
    counter.visit('reel')
    await flush()
    expect(sent).toEqual([{ cohort: '2026-12-24', tag: 'reel', events: ['open'] }])
  })

  it('каждое событие один раз', async () => {
    const { counter, make, sent } = setup()
    counter.visit(null)
    counter.loaded()
    counter.loaded()
    await flush()
    const next = make()
    next.visit(null)
    next.loaded()
    await flush()
    expect(names(sent)).toEqual(['open', 'loaded'])
  })

  it('падение игры и разошедшийся бой — тоже один раз', async () => {
    const { counter, sent } = setup()
    counter.visit(null)
    for (let i = 0; i < 2; i++) {
      counter.crashed()
      counter.desynced()
    }
    await flush()
    expect(names(sent)).toEqual(['open', 'crash', 'desync'])
  })

  it('чужая ошибка — не наша: падают и расширения, и скрипты встроенных браузеров', () => {
    for (const file of ['https://a.b/assets/x.js', 'https://a.b/src/ui/App.tsx?t=1']) expect(isOwnError(file, 'https://a.b'), file).toBe(true)
    // Скрипт, который браузер сам вставил в страницу, падает с её адресом.
    for (const file of ['', 'chrome-extension://q/x.js', 'https://a.b.evil/x.js', 'https://a.b/', 'https://a.b/?from=x.js', 'https://a.b/#x.js']) expect(isOwnError(file, 'https://a.b'), file).toBe(false)
  })

  it('метка только первого визита', async () => {
    const { counter, make, sent } = setup()
    counter.visit('a')
    await flush()
    const next = make()
    next.visit('b')
    next.loaded()
    await flush()
    expect(sent.map((b) => b.tag)).toEqual(['a', 'a'])
  })

  it.each([
    ['на следующий день', date(12, 25, 0, 10), ['return1']],
    ['на седьмой день', date(12, 31), ['return7']],
    ['через день', date(12, 26), []],
  ])('возвраты: %s', async (_, at, expected) => {
    const { counter, make, sent, clock } = setup({ at: date(12, 24, 23, 50) })
    counter.visit(null)
    await flush()
    clock.at = at
    make().visit(null)
    await flush()
    expect(names(sent)).toEqual(['open', ...expected])
  })

  it('вкладка открыта с вечера: возврат считается, когда её снова видно, и один раз', async () => {
    const { counter, sent, clock } = setup({ at: date(12, 24, 23, 50) })
    counter.visit(null)
    await flush()
    clock.at = date(12, 25, 8)
    counter.wake()
    await flush()
    counter.wake()
    await flush()
    expect(names(sent)).toEqual(['open', 'return1'])
  })

  it('старый игрок не считается', async () => {
    const storage = memory()
    storage.setItem('mas.help', '1')
    const { counter, sent } = setup({ storage })
    counter.visit('reel')
    counter.loaded()
    await flush()
    expect(sent).toEqual([])
    expect(storage.getItem('mas.counter')).toBeNull()
  })

  it.each([
    ['хранилища нет', null],
    ['setItem бросает', { ...memory(), length: 0, setItem: () => { throw new Error('квота') } }],
    ['в ключе мусор', (() => {
      const s = memory()
      s.setItem('mas.counter', '{')
      return s
    })()],
  ])('закрытое хранилище: %s', async (_, storage) => {
    const { counter, sent } = setup({ storage })
    expect(() => {
      counter.visit('reel')
      counter.loaded()
      counter.wake()
    }).not.toThrow()
    await flush()
    expect(sent).toEqual([])
  })

  it('досылает после сбоя', async () => {
    const { counter, make, sent, clock } = setup({ ok: false })
    counter.visit(null)
    await flush()
    clock.ok = true
    make().visit(null)
    await flush()
    make().visit(null)
    await flush()
    // Первый вызов отклонён, второй принят, третьего нет.
    expect(sent.map((b) => b.events)).toEqual([['open'], ['open']])
  })

  it('пока запрос идёт, второй не начинается, а накопившееся досылается', async () => {
    const { counter, sent } = setup()
    counter.visit(null)
    counter.loaded()
    expect(sent).toHaveLength(1)
    await flush()
    expect(sent.map((b) => b.events)).toEqual([['open'], ['loaded']])
  })

  it('спустя два месяца ничего не отправляет', async () => {
    const { counter, make, sent, clock } = setup({ ok: false })
    counter.visit(null)
    await flush()
    clock.at = new Date(2026, 11, 24 + 70)
    const next = make()
    next.visit(null)
    next.loaded()
    await flush()
    expect(sent).toHaveLength(1)
  })

  it('бой: начало, конец, вторая схватка, поединок', async () => {
    const { counter, sent } = setup()
    const game = new Game()
    counter.visit(null)
    counter.watch(game)
    let now = 0
    const run = (until: () => boolean) => {
      for (let i = 0; i < 6000 && !until(); i++) game.loop.frame((now += 1000 / 60))
      expect(until()).toBe(true)
    }
    const snap = () => game.getSnapshot()
    const win = (winner: Side) => {
      run(() => snap().bout.phase === 'live')
      snap().bout.fighters[winner === 0 ? 1 : 0].grip = 0
      run(() => snap().screen === 'result')
    }
    game.play({ kind: 'free', fighters: ['ayaal', 'dyuluur'], level: 'easy' })
    win(0)
    game.nextBout()
    win(0)
    await flush()
    expect(names(sent)).toEqual(['open', 'bout1_start', 'bout1_end', 'bout2_start', 'match1_end'])
  })

  it('фальстарт и сдача: только начало первой схватки', async () => {
    const { counter, sent } = setup()
    const events = new Set<(e: BoutEvent, s: BoutState) => void>()
    let listener = () => {}
    let screen: Snapshot['screen'] = 'bout'
    counter.visit(null)
    counter.watch({
      onEvents: events,
      subscribe: (fn: () => void) => {
        listener = fn
        return () => true
      },
      getSnapshot: () => ({ screen, match: { over: false }, bout: { phase: 'live' } }) as Snapshot,
    })
    const emit = (e: BoutEvent) => { for (const fn of events) fn(e, {} as BoutState) }
    emit({ type: 'falseStart', side: 0 } as BoutEvent)
    emit({ type: 'go' } as BoutEvent)
    screen = 'menu'
    listener()
    await flush()
    expect(names(sent)).toEqual(['open', 'bout1_start'])
  })

  it('поделился и открыл вызов — по разу', async () => {
    const { counter, sent } = setup()
    counter.visit(null)
    counter.shared()
    counter.shared()
    counter.challengeOpened()
    counter.challengeOpened()
    await flush()
    expect(names(sent)).toEqual(['open', 'share', 'challenge_open'])
  })

  it('нынешний игрок молчит', async () => {
    const storage = memory()
    storage.setItem('mas.help', '1')
    const { counter, sent } = setup({ storage })
    counter.visit(null)
    counter.shared()
    counter.challengeOpened()
    await flush()
    expect(sent).toEqual([])
  })

  it('метка из адреса', () => {
    const tagged = new URL('https://example.test/?from=reel-1&x=2#room=abc')
    expect(takeTag(tagged)).toBe('reel-1')
    expect(tagged.search + tagged.hash).toBe('?x=2#room=abc')

    const bad = new URL('https://example.test/?from=ПЛОХО')
    expect(takeTag(bad)).toBe('')
    expect(bad.searchParams.has('from')).toBe(false)

    expect(takeTag(new URL('https://example.test/?x=2'))).toBeNull()
  })
})
