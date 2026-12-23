import { createBout, createMatch, FIGHTERS, hashBout, recordBout, tickBout } from 'bout'
import type { BoutEvent, BoutState, FighterId, Intent } from 'bout'
import { describe, expect, test } from 'vitest'
import { DROP_TIMEOUT, INPUT_DELAY, MAX_PREDICT } from '../src/index.ts'
import { createPair } from './sim.ts'
import type { LinkOptions } from './sim.ts'

const FIGHT: [FighterId, FighterId] = ['aisen', 'ivan']
const IDLE: Intent = { pull: false, brace: false, jerk: false, step: 0 }

/** Тот же бой без сети: записанные нажатия обоих с той же задержкой ввода. */
function offline(seed: number, warnings: [number, number], a: Intent[], b: Intent[]) {
  const s = createBout(seed, warnings, [FIGHTERS[FIGHT[0]].stats, FIGHTERS[FIGHT[1]].stats])
  const events: BoutEvent[] = []
  for (let f = 0; s.phase !== 'over'; f++) {
    const at = (log: Intent[]) => (f < INPUT_DELAY ? IDLE : log[f - INPUT_DELAY])
    events.push(...tickBout(s, [at(a), at(b)]))
  }
  return { state: s, events }
}

/** Играет поединок до конца и сверяет каждую схватку с боем без сети. */
function playMatch(seed: number, link: LinkOptions) {
  const pair = createPair(seed, link, FIGHT)
  const [a, b] = pair.sides
  const reference = createMatch()
  const finals: BoutState[] = []
  const stats = { rollbackGap: 0, falseStarts: 0, maxLead: 0 }
  for (let bout = 0; ; bout++) {
    for (let i = 0; !(a.match.ended && b.match.ended && a.match.bout === bout && b.match.bout === bout); i++) {
      expect(i, `seed ${seed}: схватка ${bout} не кончилась`).toBeLessThan(20_000)
      pair.step()
      if (i > 120 && a.match.bout === bout && b.match.bout === bout && !a.match.ended && !b.match.ended) {
        stats.maxLead = Math.max(stats.maxLead, Math.abs(a.match.frame - b.match.frame))
      }
    }
    const solo = offline((seed + bout * 7919) >>> 0, reference.warnings, a.taken[bout], b.taken[bout])
    expect(hashBout(a.match.state), `seed ${seed}, схватка ${bout}`).toBe(hashBout(solo.state))
    expect(hashBout(b.match.state), `seed ${seed}, схватка ${bout}`).toBe(hashBout(solo.state))
    // Одинаковые события и ровно по одному разу.
    expect(a.confirmed[bout]).toEqual(solo.events)
    expect(b.confirmed[bout]).toEqual(solo.events)
    for (const side of [a, b]) {
      // Всё, что случилось, прозвучало; отменённое могло прозвучать, но в результат не попало.
      expect(side.effects[bout].length).toBeGreaterThanOrEqual(1)
      stats.rollbackGap += side.effects[bout].length - solo.events.length
    }
    recordBout(reference, solo.state)
    finals.push(solo.state)
    stats.falseStarts += solo.events.filter((e) => e.type === 'falseStart').length
    expect(a.match.match).toEqual(reference)
    expect(b.match.match).toEqual(reference)
    expect(a.match.desync || b.match.desync).toBe(false)
    if (reference.over) return { finals, stats, reference }
    a.match.next()
    for (let i = 0; i < 30; i++) pair.step()
    b.match.next()
  }
}

describe('поединок по сети', () => {
  const links: [string, LinkOptions][] = [
    ['без задержки', { latency: 0, jitter: 0 }],
    ['50 мс в одну сторону с дрожанием', { latency: 3, jitter: 3 }],
    ['150 мс с перестановками', { latency: 9, jitter: 8 }],
    ['300 мс, дрожание и потери', { latency: 18, jitter: 12, loss: 0.1 }],
  ]

  for (const [name, link] of links) {
    test(`совпадает с боем без сети: ${name}`, { timeout: 60_000 }, () => {
      let rollbacks = 0
      let falseStarts = 0
      for (let seed = 1; seed <= 12; seed++) {
        const { stats } = playMatch(seed, link)
        rollbacks += stats.rollbackGap
        falseStarts += stats.falseStarts
        // Ни одно устройство не убегает вперёд дальше дороги и предела предсказания.
        expect(stats.maxLead).toBeLessThanOrEqual(MAX_PREDICT)
      }
      expect(falseStarts).toBeGreaterThan(0)
      if (link.latency > INPUT_DELAY) expect(rollbacks).not.toBe(0)
    })
  }

  test('обогнавшее устройство придерживает темп', () => {
    const pair = createPair(5, { latency: 6, jitter: 1 })
    const [a, b] = pair.sides
    // Второй начал на 20 тиков позже.
    for (let i = 0; i < 20; i++) pair.step([false, true])
    expect(a.match.frame - b.match.frame).toBeGreaterThanOrEqual(10)
    for (let i = 0; i < 400; i++) pair.step()
    expect(Math.abs(a.match.frame - b.match.frame)).toBeLessThanOrEqual(3)
  })

  test('без данных соперника бой замирает, а ввод не расходуется', () => {
    const pair = createPair(5, { latency: 3, jitter: 0 })
    const [a, b] = pair.sides
    for (let i = 0; i < 100; i++) pair.step()
    pair.cut[1] = true
    for (let i = 0; i < 120; i++) pair.step([false, true])
    const frame = a.match.frame
    const taken = a.taken[0].length
    pair.step([false, true])
    expect(a.match.waiting).toBe(true)
    expect(a.match.frame).toBe(frame)
    expect(a.taken[0].length).toBe(taken)
    pair.cut[1] = false
    for (let i = 0; i < 100; i++) pair.step()
    expect(a.match.waiting).toBe(false)
    expect(b.match.frame).toBeGreaterThan(frame)
    expect(a.match.desync || b.match.desync).toBe(false)
  })

  test('10 с тишины — переигровка, во второй раз поединок оставшемуся', () => {
    // Без случайных нажатий: схватка не должна кончиться фальстартами посреди проверки.
    const pair = createPair(5, { latency: 3, jitter: 0 }, FIGHT, false)
    const [a, b] = pair.sides
    for (let i = 0; i < 100; i++) pair.step()
    const silence = () => {
      pair.cut[1] = true
      for (let i = 0; i < (DROP_TIMEOUT + 2) * 60; i++) pair.step([false, true])
    }
    silence()
    expect(a.match.bout).toBe(2)
    expect(a.match.match.over).toBe(false)
    // Вернулся: долгий кадр не должен выглядеть как пропажа первого.
    pair.cut[1] = false
    pair.step([false, false], 12)
    for (let i = 0; i < 200; i++) pair.step()
    expect(b.match.bout).toBe(2)
    expect(b.match.match).toEqual(a.match.match)
    expect(b.match.frame).toBeGreaterThan(100)

    silence()
    expect(a.match.match).toMatchObject({ over: true, winner: 0 })
    pair.cut[1] = false
    for (let i = 0; i < 200; i++) pair.step()
    expect(b.match.match).toMatchObject({ over: true, winner: 0 })
  })

  test('перезагрузивший страницу получает счёт от дождавшегося', { timeout: 30_000 }, () => {
    const pair = createPair(5, { latency: 3, jitter: 0 }, FIGHT, false)
    const [a, b] = pair.sides
    while (!(a.match.ended && b.match.ended)) pair.step()
    a.match.next()
    b.match.next()
    for (let i = 0; i < 200; i++) pair.step()
    b.reload()
    for (let i = 0; i < (DROP_TIMEOUT + 3) * 60; i++) pair.step()
    expect(a.match.match.round).toBe(1)
    expect(b.match.match).toEqual(a.match.match)
    expect(b.match.bout).toBe(a.match.bout)
    expect(b.match.frame).toBeGreaterThan(MAX_PREDICT)
  })

  test('перезагрузка между схватками не вешает поединок', { timeout: 30_000 }, () => {
    for (const bouts of [1, 2]) {
      const pair = createPair(5, { latency: 3, jitter: 0 }, FIGHT, false)
      const [a, b] = pair.sides
      const run = (n: number) => { for (let i = 0; i < n; i++) pair.step() }
      for (let n = 0; n < bouts; n++) {
        while (!(a.match.ended && b.match.ended && a.match.bout === n && b.match.bout === n)) pair.step()
        if (n + 1 < bouts) { a.match.next(); b.match.next(); run(30) }
      }
      b.reload()
      run(120)
      expect(b.match.match).toEqual(a.match.match)
      expect(b.match.ended).toBe(true)
      if (!a.match.match.over) {
        expect(b.match.waiting).toBe(true)
        a.match.next()
      } else {
        a.match.next()
        b.match.next()
      }
      run(200)
      expect([a.match.bout, b.match.bout]).toEqual([bouts, bouts])
      expect(b.match.frame).toBeGreaterThan(100)
      expect(b.match.match).toEqual(a.match.match)
      expect(a.match.desync || b.match.desync).toBe(false)
    }
  })

  test('конец схватки дошёл только до одного: второй принимает его счёт', { timeout: 30_000 }, () => {
    let diverged = 0
    const link = { latency: 3, jitter: 0 }
    const ref = createPair(5, link, FIGHT, false)
    let end = 0
    while (!ref.sides[0].match.ended) { ref.step(); end++ }
    for (let before = 0; before < 12; before++) {
      const pair = createPair(5, link, FIGHT, false)
      const [a, b] = pair.sides
      for (let i = 0; i < end - before; i++) pair.step()
      pair.mute[0] = true
      for (let i = 0; i < (DROP_TIMEOUT + 1) * 60; i++) pair.step()
      if (a.match.ended && !b.match.ended) diverged++
      else if (!a.match.ended) continue
      pair.mute[0] = false
      for (let i = 0; i < 120; i++) pair.step()
      expect(b.match.match).toEqual(a.match.match)
      a.match.next()
      b.match.next()
      for (let i = 0; i < 200; i++) pair.step()
      expect(b.match.bout).toBe(a.match.bout)
      expect(b.match.frame).toBeGreaterThan(100)
      expect(a.match.desync || b.match.desync).toBe(false)
    }
    expect(diverged).toBeGreaterThan(0)
  })

  test('конец схватки звучит один раз', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const pair = createPair(seed, { latency: 6, jitter: 1 })
      while (!pair.sides.every((s) => s.match.ended)) pair.step()
      for (const s of pair.sides) expect(s.effects[0].filter((e) => e.type === 'end')).toHaveLength(1)
    }
  })

  test('пока сервер считает соперника отключённым, срок не идёт', () => {
    const pair = createPair(5, { latency: 3, jitter: 0 })
    const [a] = pair.sides
    for (let i = 0; i < 100; i++) pair.step()
    pair.cut[1] = true
    a.match.setLink(false)
    for (let i = 0; i < 20 * 60; i++) pair.step([false, true])
    expect(a.match.bout).toBe(0)
    a.match.peerGone()
    expect(a.match.match).toMatchObject({ over: true, winner: 0 })
  })

  test('расхождение чисел боя обнаруживается по отпечатку', () => {
    const pair = createPair(5, { latency: 3, jitter: 0 })
    const [a, b] = pair.sides
    for (let i = 0; i < 90; i++) pair.step()
    // Как будто на одном устройстве другая сборка; откат вернул бы снимок, поэтому портим, пока его нет.
    for (let i = 0; i < 600 && !b.match.ended; i++) {
      b.match.state.fighters[0].stats.pull = 3
      pair.step()
    }
    expect(a.match.desync || b.match.desync).toBe(true)
  })

  test('после поединка можно сыграть ещё один с нулевым счётом', { timeout: 30_000 }, () => {
    const pair = createPair(3, { latency: 3, jitter: 2 })
    const [a, b] = pair.sides
    for (let i = 0; !(a.match.match.over && b.match.match.over); i++) {
      expect(i).toBeLessThan(60_000)
      pair.step()
      if (a.match.ended && !a.match.match.over) a.match.next()
      if (b.match.ended && !b.match.match.over) b.match.next()
    }
    a.match.next()
    b.match.next()
    for (let i = 0; i < 30; i++) pair.step()
    expect(a.match.match).toEqual(createMatch())
    expect(b.match.match).toEqual(createMatch())
    expect(a.match.bout).toBe(b.match.bout)
  })
})
