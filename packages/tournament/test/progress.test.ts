import { FIGHTER_IDS } from 'bout'
import type { FighterId } from 'bout'
import { describe, expect, it } from 'vitest'
import {
  applySync, bestBoard, loadProgress, localRows, myBoard, newProgress, nextBout, parseProgress, playable, PROGRESS_KEY,
  recordTournamentBout, saveProgress, startTournament, syncRequest, winnersBoard,
} from '../src/index.ts'
import type { BoutRecord, BoardRow, KeyValue, Progress } from '../src/index.ts'

const win: BoutRecord = { winner: 0, reason: 'pulled', seconds: 17, warnings: [0, 0] }
const loss: BoutRecord = { ...win, winner: 1 }
const SIX: FighterId[] = ['ayaal', 'dyuluur', 'aisen', 'keskil', 'ivan', 'sandal']
const newId = () => 'device'

function start(available: readonly FighterId[] = SIX, p = newProgress('device'), id = 't1'): Progress {
  return startTournament(p, { id, division: 'men', level: 'normal', fighter: 'ayaal', seed: 123, available, now: 1 })!
}
const play = (p: Progress, ...bouts: BoutRecord[]): Progress =>
  bouts.reduce((acc, b) => recordTournamentBout(acc, b, 2)!.progress, p)
const memory = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

describe('ход турнира', () => {
  it('законченный турнир помнит seed, состав и номер правил: без них его не пересчитать', () => {
    const p = play(start(['ayaal', 'dyuluur']), { ...win, rules: 1 }, win)
    expect(p.finished[0]).toMatchObject({ seed: 123, roster: ['ayaal', 'dyuluur'] })
    const saved = parseProgress(JSON.stringify(p), newId).finished[0]
    expect(saved).toEqual(p.finished[0])
    expect(saved.matches[0].bouts.map((b) => b.rules)).toEqual([1, undefined])
    // Записи прежних сборок: ничего из этого нет, а турнир есть.
    const { seed: _, roster: __, ...old } = p.finished[0]
    expect(parseProgress(JSON.stringify({ ...p, finished: [old] }), newId).finished).toEqual([old])
  })

  it('нельзя начать за закрытого, недоступного или без соперников', () => {
    const p = newProgress('d')
    const o = { id: 'x', division: 'men', level: 'easy', fighter: 'ayaal', seed: 1, available: SIX, now: 0 } as const
    expect(startTournament(p, { ...o, fighter: 'keskil' })).toBeNull()
    expect(startTournament(p, { ...o, available: ['ayaal'] })).toBeNull()
    expect(startTournament(p, { ...o, division: 'women', fighter: 'tuyaara' })).toBeNull()
  })

  it('побеждённых гостем открывает только вход', () => {
    const p = play(start(['ayaal', 'dyuluur']), win, win)
    const o = { id: 'x', division: 'men', level: 'easy', fighter: 'dyuluur', seed: 1, available: SIX, now: 0 } as const
    expect(p.unlocked).toContain('dyuluur')
    expect(playable(p)).toEqual(['ayaal', 'aisen', 'tuyaara'])
    expect(startTournament(p, o)).toBeNull()
    const signed = applySync(p, { accepted: [], skipped: [], unlocked: [], current: null }, 'u1')
    expect(playable(signed)).toContain('dyuluur')
    expect(startTournament(signed, o)).not.toBeNull()
  })

  it('весь турнир: стадии, арены, открытие бойцов, очки с бонусом', () => {
    let p = start()
    const seen: string[] = []
    for (let i = 0; i < 3; i++) {
      const next = nextBout(p.current!)
      seen.push(`${next.stage}:${next.arena}`)
      p = play(p, win)
      const out = recordTournamentBout(p, win, 3)!
      expect(out.match).toMatchObject({ opponent: next.opponent, won: true, wins: 2, losses: 0, score: 354 })
      expect(out.unlocked).toEqual(next.opponent === 'aisen' ? [] : [next.opponent])
      p = out.progress
    }
    expect(seen).toEqual(['1:gym', '2:ysyakh', '3:pro'])
    expect(p.current).toBeNull()
    expect(p.unlocked).toContain('dyuluur')
    expect(p.finished[0]).toMatchObject({ champion: true, size: 8, score: 3 * 354 + 450 })
    expect(recordTournamentBout(p, win, 4)).toBeNull()
  })

  it('первое поражение — переигровка того же поединка, второе — конец, очки остаются', () => {
    let p = play(start(), win, win)
    const rival = nextBout(p.current!).opponent
    p = play(p, loss, loss)
    expect(p.current).toMatchObject({ stage: 2, replayUsed: true })
    expect(nextBout(p.current!).opponent).toBe(rival)
    const out = recordTournamentBout(play(p, loss), loss, 9)!
    expect(out.finished).toMatchObject({ champion: false, replayUsed: true, score: 354 })
    expect(out.bracket.at(-1)!.pairs[0].winner).toBeTruthy()
    expect(out.progress.unlocked).not.toContain('dyuluur')
  })

  it('после переигровки бонус вдвое меньше', () => {
    const p = play(start(['ayaal', 'dyuluur']), loss, loss, win, win)
    expect(p.finished[0]).toMatchObject({ champion: true, size: 2, score: 354 + 225 })
    expect(p.unlocked).toContain('dyuluur')
  })

  it('незаконченный поединок после перезагрузки продолжается со счёта и предупреждений', () => {
    const storage = memory()
    const first = nextBout(start().current!)
    saveProgress(storage, play(start(), { ...loss, warnings: [1, 0] }, win))
    const p = loadProgress(storage, newId)
    const next = nextBout(p.current!)
    expect(next.opponent).toBe(first.opponent)
    expect(next.match).toMatchObject({ score: [1, 1], round: 2, warnings: [0, 0], untilWinner: true })
    expect(next.seed).not.toBe(first.seed)
    expect(nextBout(loadProgress(storage, newId).current!)).toEqual(next)
    expect(nextBout(play(start(), { ...loss, warnings: [1, 0] }).current!).match.warnings).toEqual([1, 0])
  })

  it('начатая сетка не меняется, когда появляются новые модели', () => {
    const p = start(['ayaal', 'dyuluur'])
    expect(parseProgress(JSON.stringify(p), newId).current!.roster).toEqual(['ayaal', 'dyuluur'])
  })
})

describe('хранилище', () => {
  it.each([null, '', 'не json', '5', '[]', 'null'])('мусор %j даёт чистый прогресс', (raw) => {
    expect(parseProgress(raw, newId)).toEqual(newProgress('device'))
  })

  it('испорченные части отбрасываются, остальное остаётся', () => {
    const good = play(start(['ayaal', 'dyuluur']), win, win).finished[0]
    const p = parseProgress(JSON.stringify({
      deviceId: 7, unlocked: ['keskil', 'kto', 3, 'keskil'], owner: {},
      current: { ...start().current, roster: ['x'] }, finished: [null, { id: 'y' }, good],
    }), newId)
    expect(p).toEqual({ ...newProgress('device'), unlocked: ['ayaal', 'aisen', 'tuyaara', 'keskil'], finished: [good] })
  })

  it('круг считается по поединкам, а не по полю', () => {
    const p = play(start(), win, win)
    const broken = { ...p, current: { ...p.current, stage: 99, replayUsed: true } }
    expect(parseProgress(JSON.stringify(broken), newId).current).toEqual(p.current)
  })

  it('работает без хранилища и с закрытым', () => {
    const closed: KeyValue = { getItem: () => { throw new Error() }, setItem: () => { throw new Error() } }
    for (const storage of [null, closed]) {
      expect(loadProgress(storage, newId)).toEqual(newProgress('device'))
      expect(() => saveProgress(storage, newProgress('d'))).not.toThrow()
    }
    const storage = memory()
    saveProgress(storage, start())
    expect([...storage.data.keys()]).toEqual([PROGRESS_KEY])
  })
})

describe('таблицы', () => {
  const row = (o: Partial<BoardRow>): BoardRow => ({
    player: 'a', nickname: 'А', division: 'men', size: 8, fighter: 'ayaal', level: 'easy',
    champion: true, score: 100, finishedAt: 1, ...o,
  })

  it('победители — 20 последних кубков, лучшие — по одному на игрока, сетка от 4', () => {
    const many = Array.from({ length: 25 }, (_, i) => row({ player: `p${i}`, score: i, finishedAt: i }))
    expect(winnersBoard(many, 'men').map((r) => r.finishedAt)).toEqual(Array.from({ length: 20 }, (_, i) => 24 - i))
    expect(bestBoard(many, 'men')).toHaveLength(20)
    const rows = [row({ score: 5 }), row({ score: 9, champion: false }), row({ score: 99, size: 2 }), row({ player: 'w', division: 'women' })]
    expect(bestBoard(rows, 'men').map((r) => r.score)).toEqual([9])
    expect(winnersBoard(rows, 'men').map((r) => r.score)).toEqual([5])
  })

  it('мои — все свои турниры, включая вызов чемпиону', () => {
    const p = play(start(['ayaal', 'dyuluur']), win, win)
    expect(myBoard(p, 'men')).toHaveLength(1)
    expect(myBoard(p, 'women')).toEqual([])
    expect(localRows(p, 'Эрэл')[0]).toMatchObject({ player: 'device', nickname: 'Эрэл', size: 2 })
  })
})

describe('переезд в аккаунт', () => {
  const response = { accepted: [], skipped: [], unlocked: ['keskil', 'bad'] as FighterId[], current: null }

  it('объединяет открытых, берёт более поздний турнир и пишет owner', () => {
    const local = start()
    const server = { ...local.current!, id: 'server', updatedAt: 50 }
    const merged = applySync(local, { ...response, current: server }, 'u1')
    expect(merged).toMatchObject({ owner: 'u1', unlocked: ['ayaal', 'aisen', 'tuyaara', 'keskil'] })
    expect(merged.current!.id).toBe('server')
    expect(applySync(local, { ...response, current: { ...server, updatedAt: 0 } }, 'u1').current!.id).toBe('t1')
    expect(applySync(local, response, 'u1').current!.id).toBe('t1')
  })

  it('не воскрешает законченный здесь турнир', () => {
    const before = start(['ayaal', 'dyuluur'])
    const after = play(before, win, win)
    expect(applySync(after, { ...response, current: before.current }, 'u1').current).toBeNull()
  })

  it('чужие записи не отправляются и не меняются', () => {
    const p = { ...start(), owner: 'u1' }
    expect(syncRequest(p, 'u2')).toBeNull()
    expect(applySync(p, response, 'u2')).toBe(p)
    expect(syncRequest(p, 'u1')).toMatchObject({ current: { id: 't1' }, tournaments: [] })
    expect(syncRequest({ ...p, owner: null }, 'u2')).not.toBeNull()
    expect(syncRequest(newProgress('d'), 'u')!.unlocked.every((id) => FIGHTER_IDS.includes(id))).toBe(true)
  })
})
