import { createBout, createFighterAi, FIGHTER_IDS, FIGHTERS, tickBout } from '../src/index.ts'
import type { FighterId, Level } from '../src/index.ts'

/** Все пары, которые могут встретиться: внутри одной сетки. */
export const PAIRS: [FighterId, FighterId][] = FIGHTER_IDS.flatMap((a, i) =>
  FIGHTER_IDS.slice(i + 1).filter((b) => FIGHTERS[a].division === FIGHTERS[b].division).map((b): [FighterId, FighterId] => [a, b]))

/** Доля побед первого бойца (ничья — половина). Половину боёв бойцы стоят на чужих сторонах. */
export function pairShare(a: FighterId, b: FighterId, level: Level, count: number): number {
  let wins = 0
  for (let i = 0; i < count; i++) {
    const flip = i % 2
    const [x, y] = flip ? [b, a] : [a, b]
    const s = createBout(i + 1, [0, 0], [FIGHTERS[x].stats, FIGHTERS[y].stats])
    const ai = [createFighterAi(0, x, level, i * 2 + 1), createFighterAi(1, y, level, i * 2 + 2)]
    while (s.phase !== 'over') tickBout(s, [ai[0].decide(s), ai[1].decide(s)])
    wins += s.winner === null ? 0.5 : s.winner === flip ? 1 : 0
  }
  return wins / count
}
