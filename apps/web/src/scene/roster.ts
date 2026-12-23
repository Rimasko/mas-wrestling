import type { FighterId } from 'bout'
import ayaalMap from '../assets/ayaal.jpg'
import ayaalModel from '../assets/ayaal.glb?url'
// Дьулуур — прежний «чемпион»: файлы не переименовываем, их пишет tools/build_fighter.py под старым именем.
import championMap from '../assets/champion.jpg'
import championModel from '../assets/champion.glb?url'
import keskilMap from '../assets/keskil.jpg'
import keskilModel from '../assets/keskil.glb?url'
import tuyaaraMap from '../assets/tuyaara.jpg'
import tuyaaraModel from '../assets/tuyaara.glb?url'
import aisenMap from '../assets/aisen.jpg'
import aisenModel from '../assets/aisen.glb?url'
import ivanMap from '../assets/ivan.jpg'
import ivanModel from '../assets/ivan.glb?url'
import sandalMap from '../assets/sandal.jpg'
import sandalModel from '../assets/sandal.glb?url'
import sardaanaMap from '../assets/sardaana.jpg'
import sardaanaModel from '../assets/sardaana.glb?url'
import type { Build } from './athlete.ts'

export interface RosterEntry {
  model: string
  map: string
  build: Build
}

/** Модели есть не у всех: остальные бойцы пока «скоро». Новый боец — новая строка здесь. */
export const ROSTER: Partial<Record<FighterId, RosterEntry>> = {
  ayaal: {
    model: ayaalModel,
    map: ayaalMap,
    build: { scale: 0.92, hip: { y: 0.13, z: 0.6 }, reach: [0.45, 0.8], ankle: { y: 0.052, z: 0.1 }, palm: { along: 0.066, under: 0.034 }, stance: 0.13, toe: 0.477 },
  },
  // Выше и тяжелее Айаала.
  dyuluur: {
    model: championModel,
    map: championMap,
    build: { scale: 1.02, hip: { y: 0.17, z: 0.68 }, reach: [0.52, 0.89], ankle: { y: 0.062, z: 0.108 }, palm: { along: 0.074, under: 0.042 }, stance: 0.17, toe: 0.45 },
  },
  // Ниже Дьулуура, но почти такой же широкий.
  keskil: {
    model: keskilModel,
    map: keskilMap,
    build: { scale: 0.95, hip: { y: 0.16, z: 0.64 }, reach: [0.49, 0.83], ankle: { y: 0.058, z: 0.103 }, palm: { along: 0.068, under: 0.039 }, stance: 0.16, toe: 0.42 },
  },
  // Ниже и легче Айаала: кисть и стопа меньше.
  tuyaara: {
    model: tuyaaraModel,
    map: tuyaaraMap,
    build: { scale: 0.87, hip: { y: 0.122, z: 0.57 }, reach: [0.43, 0.76], ankle: { y: 0.049, z: 0.094 }, palm: { along: 0.061, under: 0.032 }, stance: 0.125, toe: 0.43 },
  },
  // Самый лёгкий из мужчин.
  aisen: {
    model: aisenModel,
    map: aisenMap,
    build: { scale: 0.88, hip: { y: 0.125, z: 0.575 }, reach: [0.43, 0.765], ankle: { y: 0.05, z: 0.096 }, palm: { along: 0.064, under: 0.033 }, stance: 0.125, toe: 0.43 },
  },
  // Самый высокий.
  ivan: {
    model: ivanModel,
    map: ivanMap,
    build: { scale: 1.04, hip: { y: 0.172, z: 0.69 }, reach: [0.53, 0.91], ankle: { y: 0.063, z: 0.11 }, palm: { along: 0.074, under: 0.042 }, stance: 0.17, toe: 0.42 },
  },
  sandal: {
    model: sandalModel,
    map: sandalMap,
    build: { scale: 0.95, hip: { y: 0.134, z: 0.62 }, reach: [0.465, 0.826], ankle: { y: 0.054, z: 0.103 }, palm: { along: 0.068, under: 0.035 }, stance: 0.134, toe: 0.43 },
  },
  sardaana: {
    model: sardaanaModel,
    map: sardaanaMap,
    build: { scale: 0.93, hip: { y: 0.13, z: 0.61 }, reach: [0.455, 0.81], ankle: { y: 0.0525, z: 0.1 }, palm: { along: 0.066, under: 0.034 }, stance: 0.135, toe: 0.43 },
  },
}

export const hasModel = (id: FighterId): boolean => ROSTER[id] !== undefined
