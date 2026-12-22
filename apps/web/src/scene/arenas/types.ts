import type { Color, DirectionalLight, Fog, Group } from 'three'

export type ArenaId = 'pro' | 'gym' | 'ysyakh'

export interface Arena {
  /** Объекты с `userData.extra` прячет простая графика. */
  group: Group
  /** Главный свет: от него падает тень бойцов. */
  key: DirectionalLight
  background: Color
  fog: Fog | null
  update(time: number, cheer: number): void
}

export const ARENAS: [ArenaId, string][] = [['gym', 'Спортзал'], ['ysyakh', 'Ысыах'], ['pro', 'Профарена']]
