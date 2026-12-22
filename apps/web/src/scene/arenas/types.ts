import type { Color, Fog, Group } from 'three'

export type ArenaId = 'pro' | 'gym' | 'ysyakh'

export interface Arena {
  group: Group
  background: Color
  fog: Fog | null
  update(time: number, cheer: number): void
}

export const ARENAS: [ArenaId, string][] = [['gym', 'Спортзал'], ['ysyakh', 'Ысыах'], ['pro', 'Профарена']]
