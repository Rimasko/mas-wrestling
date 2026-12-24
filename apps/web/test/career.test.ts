import { createBout, createMatch, hashBout, RULES } from 'bout'
import type { BoutState, FighterId, Side } from 'bout'
import { PROGRESS_KEY } from 'tournament'
import { describe, expect, it } from 'vitest'
import { Career, LIVE_KEY, newId } from '../src/career.ts'
import { Game } from '../src/game.ts'

function memory() {
  const data = new Map<string, string>()
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
}
const bout = (winner: Side): BoutState => Object.assign(createBout(1), { winner, reason: 'torn' as const, t: 20 })
/** Выиграть или проиграть поединок целиком: две схватки подряд. */
const match = (career: Career, winner: Side) => { career.record(bout(winner)); career.record(bout(winner)) }

/** Выиграть турнир целиком, сколько бы стадий в нём ни было. */
const cup = (career: Career) => { while (career.getSnapshot().progress.current) match(career, 0) }

const MEN: FighterId[] = ['ayaal', 'dyuluur', 'aisen', 'keskil', 'ivan', 'sandal']

describe('прогресс и ход турнира', () => {
  it('без хранилища и с запрещённым хранилищем турнир идёт', () => {
    const broken = { getItem: () => { throw new Error('нет') }, setItem: () => { throw new Error('нет') } }
    for (const storage of [null, broken]) {
      const career = new Career(storage)
      expect(career.start('ayaal', 'easy')).toBe(true)
      cup(career)
      expect(career.getSnapshot().progress.unlocked).toContain('dyuluur')
    }
  })

  it('по http, где нет randomUUID, id всё равно получается', () => {
    const source = { getRandomValues: (a: Uint8Array) => a.fill(255) } as unknown as Crypto
    expect(newId(source)).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
  })

  it('закрытый боец турнир не начинает', () => {
    expect(new Career(memory()).start('dyuluur', 'easy')).toBe(false)
  })

  it.each([[MEN.slice(0, 4), ['semifinal', 'final']], [MEN, ['quarterfinal', 'semifinal', 'final']]])(
    'сетка из %s проходится по стадиям и аренам', (roster, stages) => {
      const storage = memory()
      const career = new Career(storage, roster)
      career.start('ayaal', 'normal')
      const seen: string[] = []
      const arenas: string[] = []
      while (career.getSnapshot().progress.current) {
        const fight = career.fight()!
        seen.push(fight.stage!)
        arenas.push(fight.arena!)
        match(career, 0)
      }
      expect(seen).toEqual(stages)
      expect(arenas).toEqual(['gym', 'ysyakh', 'pro'].slice(-stages.length))
      const done = career.getSnapshot().outcome!.finished!
      expect(done.champion).toBe(true)
      expect(done.matches.at(-1)!.opponent).toBe('dyuluur')
      expect(new Career(storage, roster).getSnapshot().progress.finished).toHaveLength(1)
    })

  it('победа и две ничьи: экран и турнир заканчивают поединок вместе', () => {
    const career = new Career(memory())
    career.start('ayaal', 'easy')
    career.record(bout(0))
    career.record(Object.assign(bout(0), { winner: null }))
    expect(career.fight()!.match).toMatchObject({ score: [1, 0], round: 2, untilWinner: true })
    career.record(Object.assign(bout(0), { winner: null }))
    expect(career.getSnapshot().outcome!.match).toMatchObject({ won: true, wins: 1, losses: 0 })
  })

  it('перезагрузка между схватками сохраняет счёт, соперника, seed и предупреждения', () => {
    const storage = memory()
    const career = new Career(storage)
    career.start('ayaal', 'easy')
    career.record(Object.assign(bout(1), { warnings: [1, 0] }))
    const before = career.fight()!
    const after = new Career(storage).fight()!
    expect(after.match!.score).toEqual([0, 1])
    expect(after.match!.warnings).toEqual([1, 0])
    expect([after.fighters, after.seed]).toEqual([before.fighters, before.seed])
  })

  it('прерванная схватка не считается и начинается заново', () => {
    const storage = memory()
    const career = new Career(storage)
    career.start('ayaal', 'easy')
    career.fight()!.onStart!()
    const again = new Career(storage)
    expect(again.getSnapshot().interrupted).toBe(true)
    expect(again.getSnapshot().progress.current!.replayUsed).toBe(false)
    expect([again.fight()!.match!.score, again.fight()!.seed]).toEqual([career.fight()!.match!.score, career.fight()!.seed])
    again.fight()!.onStart!()
    expect(again.getSnapshot().interrupted).toBe(false)
  })

  it('прогресс из другой вкладки не затирается', () => {
    const storage = memory()
    const [a, b] = [new Career(storage), new Career(storage)]
    b.start('ayaal', 'easy')
    cup(b)
    window.dispatchEvent(new StorageEvent('storage', { key: PROGRESS_KEY, newValue: storage.data.get(PROGRESS_KEY)! }))
    a.start('ayaal', 'easy')
    const saved = JSON.parse(storage.data.get(PROGRESS_KEY)!)
    expect([saved.finished.length, saved.unlocked.includes('dyuluur')]).toEqual([1, true])
  })

  it('ответ сервера посреди схватки не подменяет турнир', () => {
    const career = new Career(memory())
    career.start('ayaal', 'easy')
    const fight = career.fight()!
    const { current } = career.getSnapshot().progress
    const response = { accepted: [], skipped: [], unlocked: [], current: { ...current!, id: 'other', updatedAt: Date.now() + 1000 } }
    fight.onStart!()
    career.merge(response, 'u1')
    expect(career.getSnapshot().progress.current!.id).toBe(current!.id)
    fight.onBout!(undefined as never, bout(0))
    expect(career.fight()!.match!.score).toEqual([1, 0])
    career.merge(response, 'u1')
    expect(career.getSnapshot().progress.current!.id).toBe('other')
    // Итог схватки прежнего турнира новому не достаётся.
    fight.onBout!(undefined as never, bout(0))
    expect(career.fight()!.match!.score).toEqual([0, 0])
  })

  it('доигранная схватка пометку снимает, не начатая — не ставит', () => {
    const storage = memory()
    const career = new Career(storage)
    career.start('ayaal', 'easy')
    expect(new Career(storage).getSnapshot().interrupted).toBe(false)
    career.fight()!.onStart!()
    career.record(bout(0))
    expect(storage.data.get(LIVE_KEY)).toBe('')
    expect(new Career(storage).fight()!.match!.score).toEqual([1, 0])
  })

  it('сдача проигрывает поединок: сперва переигровка, потом вылет', () => {
    const career = new Career(memory())
    career.start('ayaal', 'easy')
    career.record(bout(0))
    career.surrender()
    expect(career.getSnapshot().progress.current!.replayUsed).toBe(true)
    expect(career.fight()!.match!.score).toEqual([0, 0])
    career.surrender()
    const { progress, outcome } = career.getSnapshot()
    expect(progress.current).toBeNull()
    expect(outcome!.finished!.champion).toBe(false)
    expect(progress.finished).toHaveLength(1)
  })

  it('каждая схватка, и сдача тоже, помнит номер правил', () => {
    const career = new Career(memory())
    career.start('ayaal', 'easy')
    career.record(bout(0))
    career.surrender()
    const { bouts } = career.getSnapshot().progress.current!.matches[0]
    expect(bouts.map((b) => b.rules)).toEqual([RULES, RULES, RULES])
  })

  it('«стереть прогресс» оставляет только стартовых бойцов', () => {
    const storage = memory()
    const career = new Career(storage)
    career.start('ayaal', 'easy')
    match(career, 0)
    career.erase()
    const saved = JSON.parse(storage.data.get(PROGRESS_KEY)!)
    expect([saved.unlocked, saved.finished, saved.current]).toEqual([['ayaal', 'aisen', 'tuyaara'], [], null])
  })

  it('игра продолжает поединок с переданными счётом, предупреждениями и seed', () => {
    const career = new Career(memory())
    career.start('ayaal', 'easy')
    career.record(Object.assign(bout(1), { warnings: [1, 0] }))
    const fight = career.fight()!
    const game = new Game()
    game.play(fight)
    const { match: m, bout: b, mode } = game.getSnapshot()
    expect([mode, m.score, m.warnings]).toEqual(['tournament', [0, 1], [1, 0]])
    expect(b.warnings).toEqual([1, 0])
  })

  it('лучшая победа поединка переживает новые схватки и перезагрузку и повторяет ту же схватку', () => {
    const storage = memory()
    const career = new Career(storage)
    career.start('ayaal', 'easy')
    let now = 0
    const run = (game: Game, until: () => boolean) => {
      for (let i = 0; i < 6000 && !until(); i++) game.loop.frame((now += 1000 / 60))
      expect(until()).toBe(true)
    }
    /** Выигрывает схватку не раньше `t` секунд после «Чэ!» и отдаёт хэш её начала. */
    const winAt = (game: Game, t: number) => {
      const bout = () => game.getSnapshot().bout
      const start = hashBout(bout())
      run(game, () => bout().phase === 'live' && bout().t >= t)
      bout().fighters[1].grip = 0
      run(game, () => game.getSnapshot().screen === 'result')
      return start
    }
    const game = new Game()
    game.play(career.fight()!)
    const start = winAt(game, 0)
    const fast = game.getSnapshot().best!

    // Перезагрузка между схватками: победы берутся из сохранённого.
    const reloaded = new Career(storage).fight()!
    expect(reloaded.wins).toEqual([fast])

    game.play(career.fight()!)
    winAt(game, fast.ms / 1000 + 1)
    const { best, match: score } = game.getSnapshot()
    expect(score.over).toBe(true)
    expect(best).toEqual(fast)

    const replay = new Game()
    replay.play({
      kind: 'challenge', fighters: reloaded.fighters, level: 'easy', stage: reloaded.stage, seed: fast.seed,
      match: { ...createMatch(), warnings: fast.warnings },
    })
    expect(hashBout(replay.getSnapshot().bout)).toBe(start)

    // Свободный бой после турнира чужих побед не наследует.
    game.play({ kind: 'free', fighters: ['ayaal', 'dyuluur'], level: 'easy' })
    expect(game.getSnapshot().best).toBeNull()
  })

  it('в победах поединка — только выигранные схватки, каждая со своими предупреждениями на старте', () => {
    const career = new Career(memory())
    career.start('ayaal', 'easy')
    career.record(Object.assign(bout(1), { warnings: [1, 0] }))
    const second = career.fight()!
    career.record(Object.assign(bout(0), { warnings: [1, 1] }))
    expect(career.fight()!.wins).toEqual([{ seed: second.seed! | 0, warnings: [1, 0], ms: 20000 }])
  })
})
