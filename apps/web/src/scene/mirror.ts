import type { BoutEvent, BoutState, Dir, Fighter, MatchState, Side } from 'bout'

/*
 * Бой глазами бойца 1. Сцена, звук и экраны считают, что «я» — боец 0, поэтому им отдаётся копия,
 * где бойцы поменяны местами, а ось доски и мас развёрнуты (поворот площадки на 180°). Симуляция
 * не меняется. Каждое преобразование обратно самому себе.
 */
const other = (side: Side): Side => (side === 0 ? 1 : 0)
const who = (side: Side | null): Side | null => (side === null ? null : other(side))
const flip = (d: Dir): Dir => (d === 0 ? 0 : d === 1 ? -1 : 1)
const swap = <T>([a, b]: [T, T]): [T, T] => [b, a]

const fighter = (f: Fighter): Fighter => ({
  ...f, x: -f.x, dx: -f.dx,
  stepDir: flip(f.stepDir), lastStepDir: flip(f.lastStepDir), queued: flip(f.queued), lastTapDir: flip(f.lastTapDir),
})

export const mirrorBout = (s: BoutState): BoutState => ({
  ...s, mas: -s.mas, fighters: [fighter(s.fighters[1]), fighter(s.fighters[0])], lead: who(s.lead), winner: who(s.winner),
  warnings: swap(s.warnings), reacted: swap(s.reacted), prevPull: swap(s.prevPull),
})

export const mirrorMatch = (m: MatchState): MatchState => ({
  ...m, score: swap(m.score), warnings: swap(m.warnings), winner: who(m.winner),
})

export function mirrorEvent(e: BoutEvent): BoutEvent {
  if (e.type === 'go') return e
  if (e.type === 'end') return { ...e, winner: who(e.winner) }
  return { ...e, side: other(e.side) }
}

/** ◀ ▶ на экране — всегда влево и вправо: у бойца 1 это обратные направления вдоль доски. */
export const mirrorStep = flip
