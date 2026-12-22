import { expect, it } from 'vitest'
import { createAi, createBout, tickBout } from '../src/index.ts'
import type { EndReason, Level } from '../src/index.ts'
import { runaway, skilled } from '../scripts/players.ts'
import { act, idle, toLive } from './helpers.ts'

function duel(a: Level, b: Level, count: number) {
  const wins = [0, 0]
  const times: number[] = []
  const reasons: Partial<Record<EndReason, number>> = {}
  for (let i = 0; i < count; i++) {
    const s = createBout(i + 1)
    const ai = [createAi(0, a, i * 2 + 1), createAi(1, b, i * 2 + 2)]
    while (s.phase !== 'over') tickBout(s, [ai[0].decide(s), ai[1].decide(s)])
    if (s.winner !== null) wins[s.winner]++
    times.push(s.t)
    reasons[s.reason!] = (reasons[s.reason!] ?? 0) + 1
  }
  times.sort((x, y) => x - y)
  return { wins, median: times[count >> 1], reasons }
}

it('до команды не фальстартует', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const s = createBout(seed)
    const ai = createAi(1, 'easy', seed)
    while (s.phase === 'ready') tickBout(s, [idle, ai.decide(s)])
    expect(s.warnings).toEqual([0, 0])
  }
})
it('догоняет ушедшего', () => {
  let caught = 0
  for (let seed = 1; seed <= 40; seed++) {
    const s = toLive(seed)
    const ai = createAi(1, 'normal', seed)
    let close = false
    for (let i = 0; i < 180 && s.phase === 'live'; i++) {
      tickBout(s, [act({ step: i === 0 || i === 15 ? 1 : 0, brace: i > 15 }), ai.decide(s)])
      if (i > 45 && Math.abs(s.fighters[0].x - s.fighters[1].x) < 0.12) close = true
    }
    if (close) caught++
  }
  expect(caught).toBeGreaterThanOrEqual(36)
})
it('не реагирует на шаг раньше своей задержки', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const s = toLive(seed)
    const ai = createAi(1, 'normal', seed, { errorRate: 0, sidestep: 0, pressure: 0 })
    for (let i = 0; i < 60; i++) tickBout(s, [idle, ai.decide(s)])
    let first = -1
    for (let i = 0; i < 90 && first < 0; i++) {
      const intent = ai.decide(s)
      if (intent.step !== 0 || intent.jerk) first = i
      tickBout(s, [act({ step: i === 0 ? 1 : 0 }), intent])
    }
    expect(first / 60).toBeGreaterThanOrEqual(0.3)
  }
})
it('устаёт и отдыхает', () => {
  const s = toLive()
  const ai = createAi(1, 'normal', 3)
  s.fighters[1].stamina = 5
  let braced = false
  for (let i = 0; i < 60; i++) {
    const intent = ai.decide(s)
    braced ||= intent.brace
    tickBout(s, [idle, intent])
  }
  expect(braced).toBe(true)
})
it('сложный обыгрывает лёгкого', () => {
  expect(duel('hard', 'easy', 200).wins[0]).toBeGreaterThan(130)
})
it('стороны равны', () => {
  const { wins } = duel('normal', 'normal', 400)
  expect(Math.abs(wins[0] - wins[1])).toBeLessThan(70)
})
it('медиана схватки 15–25 с', () => {
  const { median } = duel('normal', 'normal', 200)
  expect(median).toBeGreaterThanOrEqual(15)
  expect(median).toBeLessThanOrEqual(25)
})
it('ни один исход не занимает больше 70%', () => {
  const { reasons } = duel('normal', 'normal', 200)
  for (const share of Object.values(reasons)) expect(share / 200).toBeLessThanOrEqual(0.7)
})
it('однообразный бег не выигрывает у нормального соперника', () => {
  let wins = 0
  for (let i = 1; i <= 100; i++) {
    const s = createBout(i)
    const ai = createAi(1, 'normal', i)
    let n = 0
    while (s.phase !== 'over') {
      const live = s.phase === 'live'
      if (live) n++
      const step = live && n % 10 === 0 ? (Math.floor(n / 60) % 2 ? -1 : 1) : 0
      tickBout(s, [act({ pull: live && n > 15, step }), ai.decide(s)])
    }
    if (s.winner === 0) wins++
  }
  expect(wins).toBeLessThan(50)
})
function playerWins(make: typeof skilled, level: Level, count = 200) {
  let wins = 0
  for (let i = 1; i <= count; i++) {
    const s = createBout(i)
    const me = make()
    const ai = createAi(1, level, i * 2 + 1)
    while (s.phase !== 'over') tickBout(s, [me.decide(s), ai.decide(s)])
    if (s.winner === 0) wins++
  }
  return wins / count
}
it('убегать вместо погони невыгодно', () => {
  for (const level of ['easy', 'normal', 'hard'] as const) expect(playerWins(runaway, level)).toBeLessThan(level === 'easy' ? 0.45 : 0.3)
})
it('новичок, который жмёт всё подряд, держится против лёгкого хотя бы 8 секунд', () => {
  const times: number[] = []
  for (let i = 1; i <= 100; i++) {
    const s = createBout(i)
    const ai = createAi(1, 'easy', i)
    let n = 0
    while (s.phase !== 'over') {
      const live = s.phase === 'live'
      if (live) n++
      tickBout(s, [act({ pull: live, step: live && n % 18 === 0 ? (Math.floor(n / 72) % 2 ? -1 : 1) : 0 }), ai.decide(s)])
    }
    times.push(s.t)
  }
  times.sort((a, b) => a - b)
  expect(times[50]).toBeGreaterThan(8)
})
it('умелому игроку лёгкий даётся легко, сильный — на равных', () => {
  const [easy, normal, hard] = (['easy', 'normal', 'hard'] as const).map((l) => playerWins(skilled, l))
  expect(easy).toBeGreaterThan(0.75)
  expect(normal).toBeLessThan(easy - 0.08)
  expect(hard).toBeLessThan(normal - 0.08)
  expect(hard).toBeGreaterThan(0.2)
  expect(hard).toBeLessThan(0.7)
})
