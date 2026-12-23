import { beforeEach, describe, expect, it } from 'vitest'
import { createBout } from 'bout'
import type { BoutState, EndReason, Side } from 'bout'
import type { SoundId } from '../src/audio/mixer.ts'
import { createSoundtrack } from '../src/audio/soundtrack.ts'

type Call = [SoundId, { gain?: number; rate?: number }]
let played: Call[]
let beds: [SoundId | null, number | undefined][]
let roll: number
let s: BoutState

const mixer = {
  play: (id: SoundId, opts: Call[1] = {}) => void played.push([id, opts]),
  ambience: (id: SoundId | null, gain?: number) => void beds.push([id, gain]),
}
const ids = () => played.map(([id]) => id)
const find = (id: SoundId) => played.find((c) => c[0] === id)![1]
/** random = 0,5 — тон без разброса. */
const make = () => {
  const t = createSoundtrack(mixer, () => roll)
  t.setArena('pro')
  return t
}
/** Прогоняет время кадрами по 0,1 с и возвращает, на каких секундах звучал id. */
function run(t: ReturnType<typeof make>, seconds: number, id: SoundId): number[] {
  const at: number[] = []
  for (let i = 1; i <= Math.round(seconds * 10); i++) {
    const before = ids().filter((x) => x === id).length
    t.onFrame(s, 0.1)
    for (let n = ids().filter((x) => x === id).length; n > before; n--) at.push(i / 10)
  }
  return at
}

beforeEach(() => {
  played = []
  beds = []
  roll = 0.5
  s = createBout(1)
  s.phase = 'live'
})

describe('события', () => {
  it('старт — «Чэ!» без разброса тона', () => {
    roll = 1
    make().onEvent({ type: 'go' }, s)
    expect(played).toEqual([['che', {}]])
  })

  it('рывок: обычный, в шагающего и в упор; выдыхает дёрнувший', () => {
    const t = make()
    t.onEvent({ type: 'jerk', side: 0, damage: 7 }, s)
    expect(ids()).toEqual(['jerk_hit', 'effort_hero'])
    played = []
    s.fighters[0].stepLeft = 0.1
    t.onEvent({ type: 'jerk', side: 1, damage: 21 }, s)
    expect(ids()).toEqual(['jerk_heavy', 'effort_champion'])
    played = []
    s.fighters[0].bracing = true
    t.onEvent({ type: 'jerk', side: 1, damage: 2 }, s)
    expect(ids()).toEqual(['jerk_block', 'effort_champion'])
  })

  it('шаг, а бегом тише и выше', () => {
    const t = make()
    t.onEvent({ type: 'step', side: 0, run: false }, s)
    t.onEvent({ type: 'step', side: 0, run: true }, s)
    expect(ids()).toEqual(['step', 'step'])
    expect(played[0][1]).toEqual({ gain: 1, rate: 1 })
    expect(played[1][1]).toEqual({ gain: 0.6, rate: 1.12 })
  })

  it('тон гуляет на ±5 %', () => {
    const t = make()
    roll = 0
    t.onEvent({ type: 'step', side: 0, run: false }, s)
    roll = 1
    t.onEvent({ type: 'step', side: 0, run: false }, s)
    expect(ids()).toEqual(['step', 'step'])
    expect(played[0][1].rate).toBeCloseTo(0.95)
    expect(played[1][1].rate).toBeCloseTo(1.05)
  })

  it('смена направления и край доски молчат', () => {
    const t = make()
    t.onEvent({ type: 'cut', side: 0 }, s)
    t.onEvent({ type: 'edge', side: 0 }, s)
    expect(played).toEqual([])
  })

  it('фальстарт — свисток; со вторым предупреждением он один', () => {
    const t = make()
    s.phase = 'ready'
    roll = 1
    t.onEvent({ type: 'falseStart', side: 0 }, s)
    t.onEvent({ type: 'end', winner: 1, reason: 'warnings' }, s)
    expect(ids().filter((id) => id === 'whistle')).toHaveLength(1)
    expect(find('whistle')).toEqual({})
    s.t += 1
    played = []
    t.onEvent({ type: 'end', winner: 1, reason: 'warnings' }, s)
    expect(ids()).toContain('whistle')
  })

  const end = (reason: EndReason, winner: Side | null) => {
    const t = make()
    s.phase = 'over'
    t.onEvent({ type: 'end', winner, reason }, s)
    return t
  }

  it('перетянул — волочение, упал — падение', () => {
    end('pulled', 0)
    expect(ids()).toEqual(['drag', 'cheer_pro'])
    played = []
    end('fell', 0)
    expect(ids()).toEqual(['fall', 'cheer_pro'])
  })

  it('вырвал мас — сразу рывок палки, через 0,35 с падение, один раз', () => {
    const t = end('torn', 0)
    expect(ids()).toEqual(['mas_torn', 'cheer_pro'])
    expect(run(t, 2, 'fall')).toEqual([0.4])
  })

  it('новая схватка отменяет отложенное падение', () => {
    const t = end('torn', 0)
    s = createBout(2)
    expect(run(t, 1, 'fall')).toEqual([])
  })

  it('крик арены: победа в полную силу, поражение тише, ничья и время — без крика', () => {
    end('fell', 0)
    expect(find('cheer_pro')).toEqual({ gain: 1 })
    played = []
    end('fell', 1)
    expect(find('cheer_pro')).toEqual({ gain: 0.45 })
    played = []
    end('fell', null)
    end('time', null)
    end('time', 0)
    expect(ids().some((id) => id.startsWith('cheer'))).toBe(false)
    const t = make()
    t.setArena('ysyakh')
    t.onEvent({ type: 'end', winner: 0, reason: 'fell' }, s)
    expect(ids()).toContain('cheer_ysyakh')
  })
})

describe('кадры', () => {
  const bothPull = () => { for (const f of s.fighters) f.pulling = true }

  it('доска скрипит, пока тянут оба, раз в 1,4–2,8 с', () => {
    bothPull()
    roll = 0
    expect(run(make(), 3, 'board_creak')).toEqual([1.4, 2.8])
    roll = 1
    played = []
    expect(run(make(), 6, 'board_creak')).toEqual([2.8, 5.6])
  })

  it('и когда мас ушёл далеко; чем дальше, тем громче', () => {
    s.mas = -0.4
    run(make(), 3, 'board_creak')
    const soft = find('board_creak').gain!
    played = []
    s.mas = 0.9
    run(make(), 3, 'board_creak')
    expect(find('board_creak').gain!).toBeGreaterThan(soft)
  })

  it('без нагрузки, до старта и на паузе тихо', () => {
    s.fighters[0].pulling = true
    s.mas = 0.3
    expect(run(make(), 10, 'board_creak')).toEqual([])
    bothPull()
    s.phase = 'ready'
    expect(run(make(), 10, 'board_creak')).toEqual([])
    s.phase = 'live'
    const t = make()
    for (let i = 0; i < 100; i++) t.onFrame(s, 0)
    expect(played).toEqual([])
  })

  it('голос идёт за бойцом, а не за стороной', () => {
    const t = make()
    t.setFighters(['dyuluur', 'ayaal'])
    t.onEvent({ type: 'jerk', side: 0, damage: 7 }, s)
    expect(ids()).toContain('effort_champion')
    s.fighters[0].exhausted = true
    run(t, 1, 'breath_tired')
    expect(find('breath_tired').rate).toBeCloseTo(0.85)
  })

  it('боец без сил дышит раз в 2,6 с, чемпион ниже тоном', () => {
    s.fighters[0].exhausted = true
    expect(run(make(), 6, 'breath_tired')).toEqual([0.1, 2.7, 5.3])
    expect(find('breath_tired').rate).toBe(1)
    played = []
    s.fighters[0].exhausted = false
    s.fighters[1].exhausted = true
    run(make(), 1, 'breath_tired')
    expect(find('breath_tired').rate).toBeCloseTo(0.85)
  })
})

describe('фон и меню', () => {
  it('фон арены, в меню вдвое тише', () => {
    const t = make()
    t.setMenu(true)
    t.setArena('gym')
    t.setMenu(false)
    expect(beds).toEqual([['amb_pro', 1], ['amb_pro', 0.5], ['amb_gym', 0.5], ['amb_gym', 1]])
  })
})
