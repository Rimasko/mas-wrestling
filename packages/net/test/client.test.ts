import { describe, expect, test } from 'vitest'
import { createRoomClient } from '../src/index.ts'
import type { ClientEvent, TransportHandlers } from '../src/index.ts'

function setup() {
  let t = 0
  const conns: { h: TransportHandlers; sent: any[]; closed: boolean }[] = []
  const events: ClientEvent[] = []
  const client = createRoomClient({
    connect: (h) => {
      const c = { h, sent: [] as any[], closed: false }
      conns.push(c)
      return { send: (text) => c.sent.push(JSON.parse(text)), close: () => { c.closed = true } }
    },
    room: 'abc', version: 'v1', fighter: 'ayaal', now: () => t, onEvent: (e) => events.push(e),
  })
  const last = () => conns.at(-1)!
  const server = (m: object) => last().h.message(JSON.stringify(m))
  const wait = (ms: number) => {
    for (let i = 0; i < ms; i += 50) {
      t += 50
      client.update()
    }
  }
  const enter = () => {
    last().h.open()
    server({ t: 'joined', side: 0, secret: 's' })
    server({ t: 'start', side: 0, seed: 5, fighters: ['ayaal', 'dyuluur'] })
  }
  return { client, conns, events, last, server, wait, enter, types: () => events.map((e) => e.type) }
}

describe('клиент комнаты', () => {
  test('входит в комнату, меряет задержку и судит о связи', () => {
    const { client, last, server, wait, enter } = setup()
    expect(client.quality()).toBe('offline')
    enter()
    expect(last().sent[0]).toEqual({ t: 'join', room: 'abc', version: 'v1', fighter: 'ayaal' })
    expect(client.quality()).toBe('unknown')
    for (const [delay, quality] of [[50, 'good'], [200, 'weak'], [400, 'bad']] as const) {
      for (let i = 0; i < 5; i++) {
        const count = () => last().sent.filter((m) => m.t === 'ping').length
        for (const before = count(); count() === before; ) wait(50)
        const ping = last().sent.filter((m) => m.t === 'ping').at(-1)
        wait(delay)
        server({ t: 'pong', id: ping.id })
      }
      expect(client.quality(), `${delay} мс`).toBe(quality)
    }
    server({ t: 'ping', id: 9 })
    expect(last().sent.at(-1)).toEqual({ t: 'pong', id: 9 })
    wait(600)
    expect(client.quality()).toBe('waiting')
  })

  test('после обрыва возвращается на своё место', () => {
    const { client, conns, events, last, server, wait, enter, types } = setup()
    enter()
    last().h.close()
    expect(client.status).toBe('reconnecting')
    wait(100)
    expect(conns).toHaveLength(2)
    last().h.close()
    wait(1100)
    expect(conns).toHaveLength(3)
    last().h.open()
    expect(last().sent[0].secret).toBe('s')
    server({ t: 'joined', side: 0, secret: 's', seed: 5, fighters: ['ayaal', 'dyuluur'] })
    server({ t: 'peer', online: true })
    expect(client.status).toBe('open')
    expect(types().filter((t) => t === 'start')).toHaveLength(1)
    // Запоздавшее от брошенного соединения не считается.
    conns[0].h.message('{"t":"error","code":"full"}')
    conns[0].h.close()
    expect(client.status).toBe('open')
    expect(events.some((e) => e.type === 'error')).toBe(false)
  })

  test('молчащее соединение переоткрывает, а если не вышло — сдаётся', () => {
    const { client, conns, events, wait, enter } = setup()
    enter()
    wait(5200)
    expect(conns[0].closed).toBe(true)
    wait(20_000)
    expect(client.status).toBe('closed')
    expect(events.at(-1)).toEqual({ type: 'error', code: 'lost' })
  })

  test('отказ сервера закрывает клиента', () => {
    const { client, events, last, server } = setup()
    last().h.open()
    server({ t: 'error', code: 'version' })
    expect(client.status).toBe('closed')
    expect(events.at(-1)).toEqual({ type: 'error', code: 'version' })
  })
})
