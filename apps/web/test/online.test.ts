import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Connect, TransportHandlers } from 'net'
import { syncBatches } from '../src/account.ts'
import type { Remote } from '../src/game.ts'
import { OnlineRoom, parseRoomHash, roomHash, wsUrl } from '../src/net/online.ts'

const IDLE = { pull: false, brace: false, jerk: false, step: 0 } as const

/** Сервер в памяти: сажает двоих, шлёт start и пересылает остальное, как server/internal/rooms. */
function relay(lost: (from: number, text: string) => boolean = () => false) {
  const seats: TransportHandlers[] = []
  const later = (fn: () => void) => { setTimeout(fn, 1) }
  const connect: Connect = (h) => {
    const side = seats.length
    seats.push(h)
    later(() => h.open())
    return {
      send: (text) => {
        const m = JSON.parse(text)
        if (m.t !== 'join') {
          if (!lost(side, text)) later(() => seats[1 - side]?.message(text))
          return
        }
        later(() => {
          h.message(JSON.stringify({ t: 'joined', side, secret: `s${side}` }))
          if (side === 1) seats.forEach((s, i) => s.message(JSON.stringify({ t: 'start', side: i, seed: 5, fighters: ['ayaal', 'ayaal'] })))
        })
      },
      close: () => {},
    }
  }
  return connect
}

function room(connect: Connect) {
  let remote: Remote | null = null
  const r = new OnlineRoom({
    room: 'abcdefgh23456722', fighter: 'ayaal', version: 'v', connect, storage: null,
    onFight: (x) => { remote = x }, now: () => Date.now(),
  })
  return { r, remote: () => remote }
}

describe('комната', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  const pair = (connect: Connect) => {
    const a = room(connect)
    const b = room(connect)
    vi.advanceTimersByTime(200)
    return [a, b]
  }

  it('начинает бой, только когда готовы оба', () => {
    const [a, b] = pair(relay())
    expect(a.r.getSnapshot()).toMatchObject({ stage: 'lobby', fighters: ['ayaal', 'ayaal'] })
    a.r.ready()
    vi.advanceTimersByTime(3000)
    expect(a.remote()).toBeNull()
    b.r.ready()
    vi.advanceTimersByTime(200)
    expect(a.remote()?.side).toBe(0)
    expect(b.remote()?.side).toBe(1)
    expect(a.remote()!.arena).toBe('pro') // seed 5
    expect(b.remote()!.arena).toBe(a.remote()!.arena)
    for (let i = 0; i < 120; i++) {
      a.remote()!.tick(() => IDLE)
      b.remote()!.tick(() => IDLE)
      vi.advanceTimersByTime(17)
    }
    expect(a.r.online!.frame).toBeGreaterThan(60)
    expect(a.r.online!.desync).toBe(false)
    a.r.leave()
    b.r.leave()
  })

  it('потерянный «Готов» не оставляет друга в комнате: хватает нажатий соперника', () => {
    // Всё, что хозяин говорил о готовности, теряется.
    const [a, b] = pair(relay((from, text) => from === 0 && text.includes('"ready"')))
    a.r.ready()
    b.r.ready()
    vi.advanceTimersByTime(50)
    expect(a.remote()).not.toBeNull()
    expect(b.remote()).toBeNull()
    for (let i = 0; i < 10; i++) {
      a.remote()!.tick(() => IDLE)
      vi.advanceTimersByTime(17)
    }
    expect(b.remote()).not.toBeNull()
    a.r.leave()
    b.r.leave()
  })
})

describe('ссылка и перенос', () => {
  it('код комнаты и группа читаются из адреса', () => {
    const invite = { room: 'abcdefgh23456722', division: 'women' } as const
    expect(parseRoomHash(roomHash(invite))).toEqual(invite)
    expect(parseRoomHash('#room=../x.men')).toBeNull()
    expect(wsUrl('https://example.com/mas/#room=x')).toBe('wss://example.com/mas/ws/room')
  })

  it('делит перенос на пачки, не теряя турниров', () => {
    const tournaments = Array.from({ length: 230 }, (_, i) => ({ id: `t${i}`, pad: 'x'.repeat(900) }))
    const batches = syncBatches({ unlocked: ['ayaal'], current: null, tournaments: tournaments as never })
    expect(batches.flatMap((b) => b.tournaments)).toEqual(tournaments)
    for (const b of batches) {
      expect(b.tournaments.length).toBeLessThanOrEqual(100)
      expect(JSON.stringify(b).length).toBeLessThan(64 * 1024)
    }
  })
})
