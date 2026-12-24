import type { EndReason, Level, Side } from 'bout'

/** Одна сыгранная схватка. Сторона 0 — игрок. */
export interface BoutRecord {
  winner: Side | null
  reason: EndReason
  /** `BoutState.t` в конце схватки. */
  seconds: number
  /** Предупреждения после схватки: без них не восстановить поединок после перезагрузки. */
  warnings: [number, number]
  /** Номер правил (`RULES`), по которым шёл бой; у прежних записей его нет. */
  rules?: number
}

export const LEVEL_MULT: Record<Level, number> = { easy: 1, normal: 1.5, hard: 2 }

/** Очки за поединок по формуле плана; проигранный — 0. */
export function matchScore(won: boolean, losses: number, bouts: readonly BoutRecord[], level: Level): number {
  if (!won) return 0
  const clean = losses === 0 ? 50 : 0
  let speed = 0
  for (const b of bouts) {
    // По предупреждениям `seconds` — время отсчёта, а не боя.
    if (b.winner === 0 && b.reason !== 'warnings') speed += Math.max(0, 60 - Math.ceil(b.seconds))
  }
  return Math.floor((100 + clean + speed) * LEVEL_MULT[level])
}

/** Бонус за кубок; после переигровки — вдвое меньше. */
export function cupBonus(level: Level, replayUsed: boolean): number {
  return (300 * LEVEL_MULT[level]) / (replayUsed ? 2 : 1)
}
