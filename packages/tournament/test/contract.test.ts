import { END_REASONS, FIGHTER_IDS, FIGHTERS, LEVELS } from 'bout'
import type { FighterId, Level } from 'bout'
import { expect, it } from 'vitest'
import { newProgress, recordTournamentBout, startTournament } from '../src/index.ts'
import type { BoutRecord } from '../src/index.ts'

// Образец читают и тесты сервера: списки там записаны вручную. Обновить: vitest run -u test/contract.test.ts
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`

it('бойцы, уровни и причины конца совпадают с сервером', async () => {
  await expect(json({
    fighters: Object.fromEntries(FIGHTER_IDS.map((id) => [id, FIGHTERS[id].division])),
    levels: Object.keys(LEVELS),
    reasons: END_REASONS,
  })).toMatchFileSnapshot('../../../contract/game.json')
})

const W = (seconds: number): BoutRecord => ({ winner: 0, reason: 'pulled', seconds, warnings: [0, 0], rules: 1 })
const L = (seconds: number): BoutRecord => ({ winner: 1, reason: 'fell', seconds, warnings: [0, 0], rules: 1 })
const DRAW: BoutRecord = { winner: null, reason: 'time', seconds: 60, warnings: [0, 0], rules: 1 }
const FORFEIT: BoutRecord = { winner: 1, reason: 'pulled', seconds: 0, warnings: [0, 0] }

/** Проигрывает турнир до конца; лишняя или недостающая схватка — ошибка в самом примере. */
function tournament(name: string, level: Level, roster: FighterId[], bouts: BoutRecord[]) {
  const fighter = roster[0]!
  let p = startTournament(newProgress('d'), {
    id: name, division: FIGHTERS[fighter].division, level, fighter, seed: 2024, available: roster, now: 0,
  })!
  for (const b of bouts) p = recordTournamentBout(p, b, 1_798_000_000_000)!.progress
  expect(p.finished, name).toHaveLength(1)
  return p.finished[0]
}
const EIGHT: FighterId[] = ['ayaal', 'dyuluur', 'aisen', 'keskil', 'ivan', 'sandal']
const TWO: FighterId[] = ['ayaal', 'dyuluur']

it('очки турнира совпадают с пересчётом на сервере', async () => {
  await expect(json([
    tournament('dry-cup', 'normal', EIGHT, [W(17), W(22), W(20), W(31), W(14), W(19)]),
    tournament('replayed-cup', 'hard', EIGHT.slice(0, 4), [W(12), L(30), L(9), W(12), L(30), W(9), W(5), W(61)]),
    tournament('champion-duel', 'easy', TWO, [W(16.2), W(8)]),
    tournament('women-final', 'normal', ['tuyaara', 'sardaana'], [L(8), W(20), W(31)]),
    tournament('knocked-out', 'normal', EIGHT, [W(17), W(22), L(5), L(5), L(5), W(10), L(5)]),
    tournament('draws', 'hard', TWO, [W(7), DRAW, DRAW]),
    tournament('forfeit', 'easy', TWO, [FORFEIT, FORFEIT, FORFEIT, FORFEIT]),
    tournament('warnings', 'normal', TWO, [{ ...W(2), reason: 'warnings', warnings: [1, 2] }, { ...W(16.2), warnings: [1, 0] }]),
  ])).toMatchFileSnapshot('../../../contract/tournaments.json')
})
