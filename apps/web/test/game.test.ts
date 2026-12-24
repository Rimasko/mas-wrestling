import { describe, expect, it, vi } from 'vitest'
import { createBout, createMatch, FIGHTERS, hashBout, recordBout, tickBout } from 'bout'
import type { BoutEvent, BoutState, FighterId, Intent, MatchState, Side } from 'bout'
import { Game } from '../src/game.ts'
import type { Remote } from '../src/game.ts'
import { mirrorBout, mirrorEvent, mirrorMatch } from '../src/scene/mirror.ts'

const IDLE: Intent = { pull: false, brace: false, jerk: false, step: 0 }

/** Крутит игру кадрами, пока не выполнится условие. */
let now = 0
function run(game: Game, until: () => boolean, limit = 6000): void {
  for (let i = 0; i < limit && !until(); i++) game.loop.frame((now += 1000 / 60))
  expect(until()).toBe(true)
}
const snap = (game: Game) => game.getSnapshot()
/** Доводит до «Чэ!» и отдаёт схватку бойцу `winner`. */
function win(game: Game, winner: Side): void {
  run(game, () => snap(game).bout.phase === 'live')
  snap(game).bout.fighters[winner === 0 ? 1 : 0].grip = 0
  run(game, () => snap(game).screen === 'result')
}

describe('свободный бой и турнир', () => {
  it('берёт характеристики выбранных бойцов', () => {
    const game = new Game()
    game.play({ kind: 'free', fighters: ['dyuluur', 'sardaana'], level: 'normal', arena: 'ysyakh' })
    expect(snap(game).bout.fighters[0].stats).toEqual(FIGHTERS.dyuluur.stats)
    expect(snap(game).bout.fighters[1].stats).toEqual(FIGHTERS.sardaana.stats)
    expect(snap(game)).toMatchObject({ fighters: ['dyuluur', 'sardaana'], arena: 'ysyakh', mode: 'free', level: 'normal' })
  })

  it('start после выбора оставляет бойцов и забывает турнир', () => {
    const game = new Game()
    game.play({ kind: 'tournament', fighters: ['dyuluur', 'ayaal'], level: 'hard', arena: 'gym' })
    expect(snap(game).mode).toBe('tournament')
    game.start('easy')
    expect(snap(game)).toMatchObject({ fighters: ['dyuluur', 'ayaal'], mode: 'free', level: 'easy', arena: null })
  })

  it('отдаёт итог каждой схватки, продолжая со стартового счёта', () => {
    const bouts: MatchState[] = []
    const game = new Game()
    game.play({
      kind: 'tournament', fighters: ['ayaal', 'dyuluur'], level: 'easy', stage: 'final',
      match: { ...createMatch(true), score: [1, 1], round: 2 }, onBout: (m) => bouts.push(m),
    })
    expect(snap(game).match).toMatchObject({ score: [1, 1], round: 2, untilWinner: true })
    win(game, 0)
    expect(bouts).toEqual([expect.objectContaining({ score: [2, 1], winner: 0, over: true })])
  })

  it('после конца схватки паузы нет: «Сдаться» отдало бы уже следующий поединок', () => {
    const game = new Game()
    game.play({ kind: 'free', fighters: ['ayaal', 'dyuluur'], level: 'easy' })
    run(game, () => snap(game).bout.phase === 'live')
    snap(game).bout.fighters[1].grip = 0
    run(game, () => snap(game).bout.phase === 'over')
    game.pause()
    expect(snap(game).paused).toBe(false)
    run(game, () => snap(game).screen === 'result')
  })

  it('финал 1:0 с двумя ничьими закончен: число схваток приходит вместе со счётом', () => {
    const game = new Game()
    const match: MatchState = { ...createMatch(true), score: [1, 0], round: 2 }
    game.play({ kind: 'tournament', fighters: ['ayaal', 'dyuluur'], level: 'easy', match })
    run(game, () => snap(game).bout.phase === 'live')
    snap(game).bout.fighters[0].grip = 0
    snap(game).bout.fighters[1].grip = 0
    run(game, () => snap(game).screen === 'result')
    expect(snap(game).match).toMatchObject({ score: [1, 0], round: 3, over: true, winner: 0 })
    expect(match).toMatchObject({ score: [1, 0], round: 2 }) // переданный объект не изменился
  })

  it('«до победителя»: после трёх схваток при равенстве играется ещё одна', () => {
    const game = new Game()
    game.play({ kind: 'tournament', fighters: ['ayaal', 'dyuluur'], level: 'easy', match: { ...createMatch(true), score: [1, 1], round: 2 } })
    run(game, () => snap(game).bout.phase === 'live')
    snap(game).bout.fighters[0].grip = 0
    snap(game).bout.fighters[1].grip = 0
    run(game, () => snap(game).screen === 'result')
    expect(snap(game).match).toMatchObject({ over: false, round: 3 })
  })
})

describe('одиночная схватка', () => {
  const fight = { fighters: ['keskil', 'ivan'] as [FighterId, FighterId], level: 'normal' as const, seed: 77, kind: 'challenge' as const,
    match: { ...createMatch(), warnings: [1, 0] as [number, number] } }

  it('«ещё раз» повторяет ту же схватку', () => {
    const game = new Game()
    game.play(fight)
    const first = hashBout(snap(game).bout)
    win(game, 1)
    game.nextBout()
    expect(hashBout(snap(game).bout)).toBe(first)
    expect(snap(game)).toMatchObject({ mode: 'challenge', match: { score: [0, 0] } })
  })

  it('запись победы повторяет условия схватки', () => {
    const game = new Game()
    game.play(fight)
    win(game, 0)
    const { best, bout } = snap(game)
    expect(best).toEqual({ seed: 77, warnings: [1, 0], ms: Math.round(bout.t * 1000) })
  })
})

describe('лучшая победа поединка', () => {
  const fight = { kind: 'free' as const, fighters: ['keskil', 'ivan'] as [FighterId, FighterId], level: 'easy' as const }
  /** Выигрывает схватку не раньше `t` секунд после «Чэ!». */
  const winAt = (game: Game, t: number) => {
    run(game, () => snap(game).bout.phase === 'live' && snap(game).bout.t >= t)
    win(game, 0)
    return Math.round(snap(game).bout.t * 1000)
  }

  it('из двух побед остаётся быстрая, а новый круг после конца поединка начинает с пустого', () => {
    const game = new Game()
    game.play({ ...fight, seed: 5 })
    const fast = winAt(game, 0)
    game.nextBout()
    expect(winAt(game, 1)).toBeGreaterThan(fast)
    expect(snap(game).best).toMatchObject({ seed: 5, ms: fast })
    expect(snap(game).match.over).toBe(true)
    game.nextBout()
    expect(snap(game).best).toBeNull()
  })

  it('новый поединок забывает прежние победы', () => {
    const game = new Game()
    game.play(fight)
    win(game, 0)
    expect(snap(game).best).not.toBeNull()
    game.play(fight)
    expect(snap(game).best).toBeNull()
  })

  it('по сети её нет, и прежняя не переносится', () => {
    const game = new Game()
    game.play(fight)
    win(game, 0)
    const { remote, sim } = fakeRemote(0)
    game.watch(remote)
    expect(snap(game)).toMatchObject({ best: null, stage: null, mode: 'net' })
    run(game, () => snap(game).bout.phase === 'live')
    sim().fighters[1].grip = 0
    run(game, () => snap(game).screen === 'result')
    expect(snap(game).best).toBeNull()
  })

  it('снимок говорит о стадии турнира', () => {
    const game = new Game()
    game.play({ ...fight, kind: 'tournament', stage: 'final' })
    expect(snap(game)).toMatchObject({ stage: 'final', mode: 'tournament' })
  })
})

describe('зеркало', () => {
  const busy = () => {
    const s = createBout(5, [1, 0], [FIGHTERS.ayaal.stats, FIGHTERS.dyuluur.stats])
    for (let i = 0; i < 400; i++) {
      const step = s.phase === 'live' && i % 90 === 0 ? 1 : 0
      tickBout(s, [{ ...IDLE, pull: true, step }, { ...IDLE, brace: true }])
    }
    return s
  }

  it('дважды — то же состояние, один раз — бойцы, ось и мас поменяны, исходное цело', () => {
    const s = busy()
    const before = hashBout(s)
    const m = mirrorBout(s)
    expect(hashBout(s)).toBe(before)
    expect(m.fighters[0].x).toBe(-s.fighters[1].x)
    expect(m.fighters[0].stats).toEqual(s.fighters[1].stats)
    expect(m.mas).toBe(-s.mas)
    expect(m.warnings).toEqual([0, 1])
    expect(s.phase).toBe('live')
    expect(mirrorBout(m)).toEqual(s)
  })

  it('события и счёт', () => {
    expect(mirrorEvent({ type: 'end', winner: 1, reason: 'fell' })).toEqual({ type: 'end', winner: 0, reason: 'fell' })
    expect(mirrorEvent({ type: 'jerk', side: 0, damage: 3 })).toEqual({ type: 'jerk', side: 1, damage: 3 })
    const m = { ...createMatch(), score: [2, 0] as [number, number], winner: 0 as Side }
    expect(mirrorMatch(m)).toMatchObject({ score: [0, 2], winner: 1 })
  })
})

/** «Сеть» в памяти: соперник ничего не жмёт, бой считается здесь же. */
function fakeRemote(side: Side) {
  let state: BoutState = createBout(3)
  let match = createMatch()
  let bout = 0
  let ended = false
  let waiting = false
  const inputs: Intent[] = []
  let ticks = 0
  const remote: Remote = {
    side,
    fighters: ['ayaal', 'dyuluur'],
    get state() { return state },
    get bout() { return bout },
    get ended() { return ended },
    get match() { return match },
    tick(take) {
      ticks++
      if (waiting) return []
      const input = take()
      inputs.push(input)
      // Как после отката: состояние каждый тик — новый объект.
      state = structuredClone(state)
      const both: [Intent, Intent] = [IDLE, IDLE]
      both[side] = input
      const events = tickBout(state, both)
      if (events.some((e) => e.type === 'end')) {
        recordBout(match, state)
        ended = true
      }
      return events
    },
    next() {
      if (match.over) match = createMatch()
      state = createBout(4)
      bout++
      ended = false
    },
    leave: vi.fn(),
  }
  return {
    remote,
    ticks: () => ticks,
    sim: () => state,
    wait: (on: boolean) => { waiting = on },
    /** Соперник пропал: поединок отдан без конца схватки. */
    forfeit: () => {
      match = { ...match, over: true, winner: side }
      bout++
    },
  }
}

describe.each([0, 1] as const)('бой по сети, моя сторона %s', (side) => {
  it('◀ на экране двигает влево, симуляция не зеркалится', () => {
    const game = new Game()
    const { remote, sim } = fakeRemote(side)
    game.watch(remote)
    run(game, () => snap(game).bout.phase === 'live')
    const shown = snap(game).bout
    game.input.press('left', 'k')
    game.input.release('k')
    run(game, () => shown.fighters[0].x < -0.05)
    // Тот же объект, что у экранов, и он живой, хотя драйвер каждый тик меняет свой.
    expect(snap(game).bout).toBe(shown)
    expect(Math.sign(sim().fighters[side].x)).toBe(side === 0 ? -1 : 1)
  })

  it('итог и счёт — с моей стороны, дальше новая схватка', () => {
    const game = new Game()
    const { remote, sim } = fakeRemote(side)
    const events: BoutEvent[] = []
    game.onEvents.add((e) => events.push(e))
    game.watch(remote)
    expect(snap(game)).toMatchObject({ mode: 'net', fighters: side === 0 ? ['ayaal', 'dyuluur'] : ['dyuluur', 'ayaal'] })
    run(game, () => snap(game).bout.phase === 'live')
    sim().fighters[side === 0 ? 1 : 0].grip = 0
    run(game, () => snap(game).screen === 'result')
    expect(snap(game).bout.winner).toBe(0)
    expect(snap(game).match.score).toEqual([1, 0])
    expect(events.at(-1)).toMatchObject({ type: 'end', winner: 0 })
    game.nextBout()
    run(game, () => snap(game).screen === 'bout')
    expect(snap(game).bout.phase).toBe('ready')
  })

  it('паузы нет, отставание догоняется, выход сообщается драйверу', () => {
    const game = new Game()
    const { remote, ticks } = fakeRemote(side)
    game.watch(remote)
    game.pause()
    expect(snap(game).paused).toBe(false)
    game.loop.frame((now += 16))
    const before = ticks()
    game.loop.frame((now += 400))
    expect(ticks() - before).toBeGreaterThanOrEqual(23)
    game.toMenu()
    expect(remote.leave).toHaveBeenCalled()
    expect(game.loop.catchUp).toBe(false)
  })

  it('после конца поединка начинается новый, хотя счёт сброшен', () => {
    const game = new Game()
    const { remote, sim } = fakeRemote(side)
    game.watch(remote)
    for (const score of [1, 2]) {
      run(game, () => snap(game).bout.phase === 'live')
      sim().fighters[side === 0 ? 1 : 0].grip = 0
      run(game, () => snap(game).screen === 'result')
      expect(snap(game).match.score).toEqual([score, 0])
      game.nextBout()
      run(game, () => snap(game).screen === 'bout')
    }
    expect(snap(game).match).toMatchObject({ score: [0, 0], over: false })
  })

  it('пока бой замер, нажатия не теряются; победа из-за обрыва показывается', () => {
    const game = new Game()
    const { remote, wait, forfeit } = fakeRemote(side)
    game.watch(remote)
    run(game, () => snap(game).bout.phase === 'live')
    wait(true)
    game.input.press('left', 'k')
    game.input.release('k')
    for (let i = 0; i < 5; i++) game.loop.frame((now += 1000 / 60))
    wait(false)
    run(game, () => snap(game).bout.fighters[0].x < -0.05)
    forfeit()
    run(game, () => snap(game).screen === 'result')
    expect(snap(game).match).toMatchObject({ over: true, winner: 0 })
  })
})
