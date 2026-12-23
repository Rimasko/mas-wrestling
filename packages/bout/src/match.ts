import type { BoutState, Side } from './types.ts'

export interface MatchState {
  score: [number, number]
  /** Сколько схваток сыграно. */
  round: number
  warnings: [number, number]
  winner: Side | null
  over: boolean
  /** Турнирный режим: при равенстве после трёх схваток идут дополнительные. */
  untilWinner: boolean
}

export const WINS_NEEDED = 2
export const MAX_ROUNDS = 3

export function createMatch(untilWinner = false): MatchState {
  return { score: [0, 0], round: 0, warnings: [0, 0], winner: null, over: false, untilWinner }
}

export function recordBout(m: MatchState, b: BoutState): void {
  if (m.over) return
  m.round++
  if (b.winner !== null) m.score[b.winner]++
  // Проигранная по предупреждениям схватка — уже наказание, счёт предупреждений начинается заново.
  m.warnings = [b.warnings[0] >= 2 ? 0 : b.warnings[0], b.warnings[1] >= 2 ? 0 : b.warnings[1]]
  const [a, c] = m.score
  m.over = Math.max(a, c) >= WINS_NEEDED || (m.round >= MAX_ROUNDS && !(m.untilWinner && a === c))
  if (m.over) m.winner = a === c ? null : a > c ? 0 : 1
}
