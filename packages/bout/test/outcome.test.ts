import { expect, it } from 'vitest'
import { createMatch, recordBout, tickBout } from '../src/index.ts'
import type { BoutState, EndReason, Side } from '../src/index.ts'
import { act, idle, ticks, toLive } from './helpers.ts'

it('мас на моей стороне — победа', () => {
  const s = toLive()
  s.mas = 0.9999
  s.reacted = [true, true]
  expect(ticks(s, 1, act({ pull: true }))).toContainEqual({ type: 'end', winner: 0, reason: 'pulled' })
})
it('хват 0 — мас вырван', () => {
  const s = toLive()
  s.fighters[0].grip = 5
  tickBout(s, [idle, act({ jerk: true })])
  expect(s.winner).toBe(1)
  expect(s.reason).toBe('torn')
})
it('баланс 0 — упал', () => {
  const s = toLive()
  s.fighters[0].x = 0.5
  s.lead = 0
  s.fighters[1].balance = 0.1
  tickBout(s, [idle, idle])
  expect(s.winner).toBe(0)
  expect(s.reason).toBe('fell')
})
it('оба потеряли хват в одном тике — ничья', () => {
  const s = toLive()
  s.fighters[0].grip = s.fighters[1].grip = 5
  tickBout(s, [act({ jerk: true }), act({ jerk: true })])
  expect(s.phase).toBe('over')
  expect(s.winner).toBe(null)
  expect(s.reason).toBe('torn')
})
it('60 секунд — проиграли оба', () => {
  const s = toLive()
  ticks(s, 60 * 60 + 2)
  expect(s.winner).toBe(null)
  expect(s.reason).toBe('time')
})
it('после конца тик ничего не меняет', () => {
  const s = toLive()
  s.t = 60
  ticks(s, 1)
  const t = s.t
  expect(tickBout(s, [act({ pull: true }), idle])).toEqual([])
  expect(s.t).toBe(t)
})
it('шаг, бег и рывок тратят силы, край бьёт по балансу', () => {
  const s = toLive()
  s.fighters[0].x = 0.8
  s.fighters[1].x = 0.8
  const events = ticks(s, 1, act({ step: 1 }))
  expect(events).toContainEqual({ type: 'edge', side: 0 })
  expect(s.fighters[0].balance).toBeLessThan(91)
  ticks(s, 1, idle, act({ step: -1 }))
  expect(s.fighters[1].stamina).toBeLessThan(97)
})
it('смена направления ведущего сбивает преследователя', () => {
  const s = toLive()
  ticks(s, 1, act({ step: 1 }))
  ticks(s, 12)
  ticks(s, 1, idle, act({ step: 1 }))
  const events = ticks(s, 1, act({ step: -1 }))
  expect(events).toContainEqual({ type: 'cut', side: 0 })
})

const over = (winner: Side | null, reason: EndReason = 'pulled', warnings: [number, number] = [0, 0]) =>
  ({ phase: 'over', winner, reason, warnings }) as BoutState

it('2:0 заканчивает поединок', () => {
  const m = createMatch()
  recordBout(m, over(0))
  expect(m.over).toBe(false)
  recordBout(m, over(0))
  expect(m).toMatchObject({ winner: 0, over: true, round: 2, score: [2, 0] })
})
it('после трёх схваток побеждает тот, у кого больше, при равенстве — никто', () => {
  const m = createMatch()
  recordBout(m, over(0)); recordBout(m, over(1)); recordBout(m, over(null, 'time'))
  expect(m).toMatchObject({ over: true, winner: null })
  const n = createMatch()
  recordBout(n, over(1)); recordBout(n, over(null, 'time')); recordBout(n, over(null, 'time'))
  expect(n).toMatchObject({ over: true, winner: 1 })
})
it('до победителя: при равенстве идут дополнительные схватки', () => {
  const m = createMatch(true)
  recordBout(m, over(0)); recordBout(m, over(1)); recordBout(m, over(null, 'time'))
  expect(m).toMatchObject({ over: false, winner: null })
  recordBout(m, over(null, 'time'))
  expect(m.over).toBe(false)
  recordBout(m, over(1))
  expect(m).toMatchObject({ over: true, winner: 1, round: 5 })
  const n = createMatch(true)
  recordBout(n, over(0)); recordBout(n, over(null, 'time')); recordBout(n, over(null, 'time'))
  expect(n).toMatchObject({ over: true, winner: 0 })
})
it('предупреждение переходит в следующую схватку, после поражения сбрасывается', () => {
  const m = createMatch()
  recordBout(m, over(0, 'pulled', [1, 1]))
  expect(m.warnings).toEqual([1, 1])
  recordBout(m, over(0, 'warnings', [1, 2]))
  expect(m.warnings).toEqual([1, 0])
})
it('рывок, нажатый чуть раньше конца перезарядки, не теряется', () => {
  const s = toLive()
  s.fighters[0].jerkCooldown = 0.1
  const events = [...ticks(s, 1, act({ jerk: true })), ...ticks(s, 10)]
  expect(events.filter((e) => e.type === 'jerk')).toHaveLength(1)
  s.fighters[0].jerkCooldown = 0.5
  expect([...ticks(s, 1, act({ jerk: true })), ...ticks(s, 40)].filter((e) => e.type === 'jerk')).toHaveLength(0)
})
it('рывок на перезарядке не снимает упор', () => {
  const s = toLive()
  s.fighters[0].jerkCooldown = 0.5
  ticks(s, 1, act({ jerk: true, brace: true }))
  expect(s.fighters[0].bracing).toBe(true)
})
it('обман направлением срабатывает одинаково за обе стороны', () => {
  // Преследователь начинает шаг в тот же тик, в который ведущий разворачивается.
  for (const lead of [0, 1] as const) {
    const s = toLive()
    const chaser = lead === 0 ? 1 : 0
    s.lead = lead
    s.fighters[lead].x = 0.4
    s.fighters[lead].stepDir = 1
    const turn = act({ step: -1 })
    const follow = act({ step: 1 })
    const events = tickBout(s, lead === 0 ? [turn, follow] : [follow, turn])
    expect(events).toContainEqual({ type: 'cut', side: lead })
    expect(s.fighters[chaser].balance).toBeLessThan(100 - 17)
  }
})
