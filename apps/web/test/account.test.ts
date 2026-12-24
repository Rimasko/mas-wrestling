import { createBout } from 'bout'
import type { BoutState } from 'bout'
import type { FinishedTournament } from 'tournament'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Account } from '../src/account.ts'
import * as api from '../src/api.ts'
import { Career } from '../src/career.ts'

vi.mock('../src/api.ts', async (original) => ({
  ...await original<typeof api>(),
  getConfig: vi.fn(async () => ({ providers: ['dev'] })),
  getMe: vi.fn(async () => ({ id: 'u1', nickname: 'Эрэл', providers: ['dev'] })),
  sync: vi.fn(),
  history: vi.fn(),
  logout: vi.fn(async () => {}),
}))
const sync = vi.mocked(api.sync)
const history = vi.mocked(api.history)

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
}
/** Турниры, сыгранные на другом устройстве. */
const other = (id: string, finishedAt: number): FinishedTournament => ({
  id, division: 'men', size: 2, level: 'easy', fighter: 'ayaal', champion: true, replayUsed: false, score: 500, finishedAt, matches: [],
})
const win: BoutState = Object.assign(createBout(1), { winner: 0 as const, reason: 'torn' as const, t: 20 })
const cup = (career: Career) => {
  career.start('ayaal', 'easy')
  while (career.getSnapshot().progress.current) career.record(win)
}
const ids = (career: Career) => career.getSnapshot().progress.finished.map((t) => t.id)

/** Сервер, у которого в аккаунте уже есть `stored`. */
function server(stored: FinishedTournament[]) {
  sync.mockImplementation(async (q) => {
    const accepted = q.tournaments.map((t) => t.id)
    const total = new Set([...stored.map((t) => t.id), ...accepted]).size
    return { accepted, skipped: [], unlocked: [], current: null, total }
  })
  history.mockImplementation(async (after) => {
    const from = after === null ? 0 : stored.findIndex((t) => t.id === after) + 1
    const page = stored.slice(from, from + 2)
    return { tournaments: page, next: from + 2 < stored.length ? page.at(-1)!.id : null }
  })
}
async function signedIn(career: Career) {
  const account = new Account(career)
  await account.init('ok')
  return account
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe('турниры из аккаунта', () => {
  const stored = [other('a', 1), other('b', 2), other('c', 3)]

  it('новое устройство получает все страницы', async () => {
    server(stored)
    const career = new Career(memory(), ['ayaal', 'dyuluur'])
    await (await signedIn(career)).sync()
    expect(ids(career)).toEqual(['a', 'b', 'c'])
    expect(history.mock.calls).toEqual([[null], ['b']])
  })

  it('всё уже здесь или сервер старый — истории не просит', async () => {
    const career = new Career(memory(), ['ayaal', 'dyuluur'])
    cup(career)
    server([])
    await (await signedIn(career)).sync()
    sync.mockResolvedValue({ accepted: [], skipped: [], unlocked: [], current: null })
    await (await signedIn(career)).sync()
    expect(history).not.toHaveBeenCalled()
  })

  it('стёртое не возвращается в ту же секунду, а при следующем запуске — возвращается', async () => {
    const storage = memory()
    const career = new Career(storage, ['ayaal', 'dyuluur'])
    server([])
    cup(career)
    const account = await signedIn(career)
    await account.sync()
    server(career.getSnapshot().progress.finished)
    account.erase()
    await account.sync()
    expect(ids(career)).toEqual([])
    const again = new Career(storage, ['ayaal', 'dyuluur'])
    await (await signedIn(again)).sync()
    expect(ids(again)).toHaveLength(1)
  })

  it('история не загрузилась, потом прогресс стёрли — в этом запуске её больше не просим', async () => {
    server(stored)
    history.mockRejectedValue(new Error('нет сети'))
    const career = new Career(memory(), ['ayaal', 'dyuluur'])
    const account = await signedIn(career)
    await account.sync()
    server(stored)
    account.erase()
    await account.sync()
    expect(ids(career)).toEqual([])
  })

  it.each(['перенос', 'история'])('стёрли, пока шёл запрос (%s): стёртое не возвращается', async (kind) => {
    server(stored)
    const career = new Career(memory(), ['ayaal', 'dyuluur'])
    const account = await signedIn(career)
    const call = kind === 'перенос' ? sync : history
    const real = call.getMockImplementation() as unknown as (arg: never) => Promise<never>
    call.mockImplementationOnce(((arg: never) => {
      account.erase()
      return real(arg)
    }) as never)
    await account.sync()
    await account.sync()
    expect(ids(career)).toEqual([])
  })

  it('связь пропала на второй странице: первая сохранена, следующий перенос добирает остальное', async () => {
    server(stored)
    const page = history.getMockImplementation()!
    history.mockImplementation(async (after) => {
      if (after !== null) throw new Error('нет сети')
      return page(after)
    })
    const career = new Career(memory(), ['ayaal', 'dyuluur'])
    const account = await signedIn(career)
    await account.sync()
    expect(ids(career)).toEqual(['a', 'b'])
    history.mockImplementation(page)
    await account.sync()
    expect(ids(career)).toEqual(['a', 'b', 'c'])
  })

  it('вышли из аккаунта, пока шла страница: она не применяется', async () => {
    server(stored)
    const page = history.getMockImplementation()!
    const career = new Career(memory(), ['ayaal', 'dyuluur'])
    const account = await signedIn(career)
    history.mockImplementation(async (after) => {
      await account.logout()
      return page(after)
    })
    await account.sync()
    expect(ids(career)).toEqual([])
  })
})
