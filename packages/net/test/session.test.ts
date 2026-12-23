import type { BoutEvent, Intent } from 'bout'
import { describe, expect, test } from 'vitest'
import { createSession, fromBits, holdBits, MAX_BITS, parseMessage, toBits } from '../src/index.ts'
import type { InMessage, PeerMessage } from '../src/index.ts'

const IDLE: Intent = { pull: false, brace: false, jerk: false, step: 0 }
const input = (tick: number, bits: number[]): InMessage => ({ t: 'in', bout: 0, tick, bits, ack: 3, frame: 0, adv: 0 })

describe('нажатия', () => {
  test('байт туда и обратно', () => {
    for (let b = 0; b < 32; b++) if ((b & 24) !== 24) expect(toBits(fromBits(b))).toBe(b)
  })

  test('предсказание держит тягу и упор, но не повторяет рывок и шаг', () => {
    expect(fromBits(holdBits(toBits({ pull: true, brace: true, jerk: true, step: 1 })))).toEqual({ pull: true, brace: true, jerk: false, step: 0 })
  })
})

describe('сессия отката', () => {
  const make = () => {
    const sent: PeerMessage[] = []
    const session = createSession({ side: 0, bout: 0, seed: 7, send: (m) => sent.push(m) })
    return { session, sent }
  }

  test('отменённый откатом рывок был в эффектах, но не в подтверждённых', () => {
    const { session } = make()
    const confirmed: BoutEvent[] = []
    const effects: BoutEvent[] = []
    const run = (n: number) => {
      for (let i = 0; i < n; i++) {
        session.advance(() => IDLE)
        const e = session.drain()
        confirmed.push(...e.confirmed)
        effects.push(...e.effects)
      }
    }
    session.receive(input(3, Array(MAX_BITS).fill(0)))
    run(MAX_BITS + 3)
    expect(session.state.phase).toBe('live')
    // Свой рывок предсказан против стоящего соперника, а тот на деле упёрся.
    const before = effects.length
    session.advance(() => ({ ...IDLE, jerk: true }))
    run(5)
    const predicted = effects.slice(before).find((e) => e.type === 'jerk')!
    const tick = session.confirmedFrame
    session.receive(input(tick, Array(20).fill(toBits({ ...IDLE, brace: true }))))
    run(5)
    const real = confirmed.filter((e) => e.type === 'jerk')
    expect(real).toHaveLength(1)
    expect(real[0]).not.toEqual(predicted)
    // Тот же рывок в тот же тик второй раз не звучит.
    expect(effects.filter((e) => e.type === 'jerk')).toHaveLength(1)
  })

  test('неподтверждённое уходит заново, пока соперник не получил', () => {
    const { session, sent } = make()
    for (let i = 0; i < 10; i++) session.advance(() => IDLE)
    const last = () => sent.filter((m) => m.t === 'in').at(-1)!
    expect(last()).toMatchObject({ tick: 3, ack: 3, frame: 10 })
    expect(last().bits).toHaveLength(10)
    session.receive({ ...input(3, []), ack: 8 })
    session.flush()
    expect(last()).toMatchObject({ tick: 8 })
    expect(last().bits).toHaveLength(5)
  })

  test('чужая схватка, далёкие тики и повтор с другими нажатиями не принимаются', () => {
    const { session } = make()
    session.receive({ ...input(3, [1]), bout: 1 })
    session.receive(input(10_000, [1]))
    expect(session.peerSeen).toBe(true)
    for (let i = 0; i < 40; i++) session.advance(() => IDLE)
    expect(session.confirmedFrame).toBe(3)
    expect(session.stalled).toBe(true)
    session.receive(input(3, [1]))
    session.drain()
    session.receive(input(3, [2]))
    session.drain()
    expect(session.confirmedFrame).toBe(4)
    expect(session.state.fighters[1].stats.pull).toBe(1)
  })
})

describe('разбор входящих', () => {
  test('пропускает только точно известное', () => {
    const good: InMessage = input(3, [0, 1, 2])
    expect(parseMessage(JSON.stringify({ ...good, extra: 1 }))).toEqual(good)
    for (const bad of [
      'не json', 'null', '[]', '5', '{"t":"boom"}', 'x'.repeat(5000),
      JSON.stringify({ ...good, tick: -1 }),
      JSON.stringify({ ...good, tick: 1.5 }),
      JSON.stringify({ ...good, bits: [99] }),
      JSON.stringify({ ...good, bits: [24] }),
      JSON.stringify({ ...good, bits: Array(MAX_BITS + 1).fill(0) }),
      JSON.stringify({ ...good, adv: 'много' }),
      '{"t":"next","bout":1,"reason":"win"}',
      '{"t":"next","bout":1,"reason":"replay","state":{"score":[9,0],"round":1,"warnings":[0,0]}}',
      '{"t":"start","side":2,"seed":1,"fighters":["ayaal","dyuluur"]}',
      '{"t":"start","side":0,"seed":1,"fighters":["ayaal","никто"]}',
      '{"t":"error","code":"<script>"}',
    ]) expect(parseMessage(bad), bad).toBeNull()
    expect(parseMessage(undefined)).toBeNull()
  })
})
