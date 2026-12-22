import ayaalMap from '../assets/ayaal.jpg'
import ayaalModel from '../assets/ayaal.glb?url'
import championMap from '../assets/champion.jpg'
import championModel from '../assets/champion.glb?url'
import type { Build } from './athlete.ts'

export interface RosterEntry {
  model: string
  map: string
  build: Build
}

export const AYAAL: RosterEntry = {
  model: ayaalModel,
  map: ayaalMap,
  build: { scale: 0.92, hip: { y: 0.13, z: 0.6 }, reach: [0.45, 0.8], ankle: { y: 0.052, z: 0.1 }, palm: { along: 0.066, under: 0.034 }, stance: 0.13, toe: 0.477 },
}

/** Выше и тяжелее Айаала. */
export const CHAMPION: RosterEntry = {
  model: championModel,
  map: championMap,
  build: { scale: 1.02, hip: { y: 0.17, z: 0.68 }, reach: [0.52, 0.89], ankle: { y: 0.062, z: 0.108 }, palm: { along: 0.074, under: 0.042 }, stance: 0.17, toe: 0.45 },
}
