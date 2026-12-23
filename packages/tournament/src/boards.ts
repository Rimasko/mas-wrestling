import type { Division, FighterId, Level } from 'bout'
import type { FinishedTournament, Progress } from './progress.ts'

export const BOARD_LIMIT = 20
/** В общие таблицы идут турниры с сеткой от 4. */
export const BOARD_MIN_SIZE = 4

export interface BoardRow {
  /** Чей результат: в «Лучших» по одной строке на игрока. */
  player: string
  nickname: string
  division: Division
  size: number
  fighter: FighterId
  level: Level
  champion: boolean
  score: number
  finishedAt: number
}

export function localRows(p: Progress, nickname: string): BoardRow[] {
  return p.finished.map((t) => ({
    player: p.owner ?? p.deviceId, nickname, division: t.division, size: t.size, fighter: t.fighter,
    level: t.level, champion: t.champion, score: t.score, finishedAt: t.finishedAt,
  }))
}

const shared = (rows: readonly BoardRow[], division: Division): BoardRow[] =>
  rows.filter((r) => r.division === division && r.size >= BOARD_MIN_SIZE)

/** «Победители»: последние выигранные кубки. */
export function winnersBoard(rows: readonly BoardRow[], division: Division): BoardRow[] {
  return shared(rows, division).filter((r) => r.champion).sort((a, b) => b.finishedAt - a.finishedAt).slice(0, BOARD_LIMIT)
}

/** «Лучшие»: по одному лучшему результату на игрока. */
export function bestBoard(rows: readonly BoardRow[], division: Division): BoardRow[] {
  // При равенстве очков выше тот, кто набрал их раньше.
  const sorted = shared(rows, division).sort((a, b) => b.score - a.score || a.finishedAt - b.finishedAt)
  const seen = new Set<string>()
  return sorted.filter((r) => !seen.has(r.player) && seen.add(r.player)).slice(0, BOARD_LIMIT)
}

/** «Мои»: все свои турниры, новые сверху. */
export function myBoard(p: Progress, division: Division): FinishedTournament[] {
  return p.finished.filter((t) => t.division === division).sort((a, b) => b.finishedAt - a.finishedAt)
}
