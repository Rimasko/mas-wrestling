import { FIGHTER_IDS, FIGHTERS } from 'bout'
import type { FighterId, FighterStats } from 'bout'
import { CHAMPION } from 'tournament'
import { hasModel } from '../scene/roster.ts'

export type Slot = 'me' | 'opp'
/** `soon` — модели ещё нет, `locked` — ещё не побеждён, `beaten` — побеждён, но откроется только после входа. */
export type Access = 'ready' | 'locked' | 'beaten' | 'soon'

export const access = (id: FighterId, unlocked: readonly FighterId[], beaten: readonly FighterId[] = []): Access =>
  !hasModel(id) ? 'soon' : unlocked.includes(id) ? 'ready' : beaten.includes(id) ? 'beaten' : 'locked'

/** Как открыть бойца: чемпиона даёт только кубок. */
export const unlockHint = (id: FighterId): string => (id === CHAMPION[FIGHTERS[id].division] ? 'за кубок' : 'победи')

/**
 * Пара после выбора бойца на место `slot`. Боец без модели не выбирается, играть можно только
 * открытым (против — любым из той же группы), а выбор уже занятого бойца меняет их местами —
 * так пара не превращается в двух близнецов.
 */
export function pickPair(
  pair: [FighterId, FighterId], slot: Slot, id: FighterId, unlocked: readonly FighterId[],
): [FighterId, FighterId] {
  const [me, opp] = pair
  const same = (a: FighterId, b: FighterId) => FIGHTERS[a].division === FIGHTERS[b].division
  if (!hasModel(id)) return pair
  if (slot === 'opp') {
    if (!same(id, me)) return pair
    if (id !== me) return [me, id]
    return unlocked.includes(opp) ? [opp, me] : pair
  }
  if (!unlocked.includes(id)) return pair
  const next = id === opp ? me : opp
  if (same(next, id)) return [id, next]
  return [id, FIGHTER_IDS.find((o) => o !== id && hasModel(o) && same(o, id)) ?? id]
}

const STATS: [string, keyof FighterStats][] = [
  ['Сила', 'pull'], ['Рывок', 'jerk'], ['Хват', 'grip'], ['Баланс', 'balance'], ['Силы', 'stamina'],
]
export const SEGMENTS = 5

/**
 * Характеристики в делениях от 1 до 5. Шкала — по разбросу всего состава: сами числа отличаются
 * на проценты, и в абсолютной шкале бойцы выглядели бы одинаковыми.
 */
export function statBars(id: FighterId): { label: string; value: number }[] {
  return STATS.map(([label, key]) => {
    const all = FIGHTER_IDS.map((o) => FIGHTERS[o].stats[key])
    const min = Math.min(...all)
    const span = Math.max(...all) - min
    return { label, value: span ? 1 + Math.round(((SEGMENTS - 1) * (FIGHTERS[id].stats[key] - min)) / span) : 1 }
  })
}
