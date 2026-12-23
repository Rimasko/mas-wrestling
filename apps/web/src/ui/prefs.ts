import type { FighterId, Level } from 'bout'
import { ARENAS } from '../scene/arenas/index.ts'
import type { ArenaId } from '../scene/arenas/index.ts'
import { hasModel } from '../scene/roster.ts'
import type { Quality } from '../scene/view.ts'

// Настройки лежат в localStorage по одной: хранилище может быть закрыто, тогда берём умолчание.
export function save(key: string, value: string): void {
  try { localStorage.setItem(`mas.${key}`, value) } catch { /* не страшно, спросим снова */ }
}
function read(key: string): string | null {
  try { return localStorage.getItem(`mas.${key}`) } catch { return null }
}

export const LEVEL_NAMES: [Level, string][] = [['easy', 'Лёгкий'], ['normal', 'Средний'], ['hard', 'Сильный']]

export const savedArena = (): ArenaId => ARENAS.find(([a]) => a === read('arena'))?.[0] ?? 'pro'
export const savedLevel = (): Level => LEVEL_NAMES.find(([l]) => l === read('level'))?.[0] ?? 'easy'
export const savedQuality = (): Quality => (read('quality') === 'low' ? 'low' : 'high')
export const savedSound = (): boolean => read('sound') !== 'off'
/** Имя без аккаунта: его видят соперники по сети, а при входе оно станет именем в таблице. */
export const savedName = (): string => read('name') ?? ''
/** Новая комната видна всем в списке. Сначала закрытая: чужих приглашают только осознанно. */
export const savedOpen = (): boolean => read('room') === 'open'
/** Справку по управлению уже показали перед самым первым боем. */
export const helpSeen = (): boolean => read('help') !== null

/** [свой, соперник]. */
export const savedPair = (): [FighterId, FighterId] => {
  const [me, opp] = (read('pair') ?? '').split(',') as FighterId[]
  return hasModel(me) && hasModel(opp) ? [me, opp] : ['ayaal', 'dyuluur']
}
