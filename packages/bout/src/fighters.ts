import { createAi, LEVELS } from './ai.ts'
import type { Ai, AiParams, Level } from './ai.ts'
import { BASE_STATS } from './footwork.ts'
import type { FighterStats, Side } from './types.ts'

export type FighterId = 'ayaal' | 'dyuluur' | 'aisen' | 'keskil' | 'timir' | 'sandal' | 'tuyaara' | 'sardaana'
export type Division = 'men' | 'women'
export type FighterArena = 'pro' | 'gym' | 'ysyakh'
export type Stage = 'quarterfinal' | 'semifinal' | 'final'

type Scalar = Exclude<keyof AiParams, 'rest'>

/** Манера соперника: не свои числа, а поправки к выбранному уровню. */
export interface AiTweaks {
  /** Множители. */
  mult?: Partial<Record<Scalar, number>>
  /** Насколько раньше уходит отдыхать (прибавка к обоим порогам `rest`). */
  restShift?: number
}

export interface FighterInfo {
  id: FighterId
  name: string
  ulus: string
  /** Килограммы. */
  weight: number
  division: Division
  stats: FighterStats
  ai: AiTweaks
  arena: FighterArena
  character: string
}

const stats = (pull: number, jerk: number, grip: number, balance: number, stamina: number, recovery: number, step: number): FighterStats =>
  ({ pull, jerk, grip, balance, stamina, recovery, step })

// Числа подобраны симуляцией всех пар (`pnpm balance`, test/fighters.test.ts). Разброс `pull` намеренно мал:
// на лёгком уровне бой решает чистая тяга, и разница в 0,07 даёт уже три победы из четырёх.
// Ключ 'timir' остался от прежнего имени: под ним бойца знают остальные пакеты и сохранения.
export const FIGHTERS: Record<FighterId, FighterInfo> = {
  ayaal: {
    id: 'ayaal', name: 'Айаал', ulus: 'Амгинский', weight: 70, division: 'men', arena: 'gym',
    character: 'Упрямый новичок, борется ровно.',
    stats: { ...BASE_STATS }, ai: {},
  },
  dyuluur: {
    id: 'dyuluur', name: 'Дьулуур', ulus: 'Мегино-Кангаласский', weight: 125, division: 'men', arena: 'pro',
    character: 'Спокойный чемпион: давит и ждёт ошибки.',
    stats: stats(1.015, 1.04, 1.09, 1.06, 0.99, 0.96, 0.96), ai: { mult: { punish: 1.45 } },
  },
  aisen: {
    id: 'aisen', name: 'Айсен', ulus: 'Чурапчинский', weight: 65, division: 'men', arena: 'gym',
    character: 'Весёлый, всё время бегает по доске.',
    stats: stats(0.99, 0.97, 0.91, 0.98, 1.03, 1, 1.08), ai: { mult: { sidestep: 1.1, errorRate: 1.2 } },
  },
  keskil: {
    id: 'keskil', name: 'Кэскил', ulus: 'Таттинский', weight: 90, division: 'men', arena: 'ysyakh',
    character: 'Молчаливый: сидит в упоре и пережидает.',
    stats: stats(0.99, 0.94, 1.15, 1.07, 0.96, 1.01, 0.91), ai: { mult: { guard: 2.6, pressure: 0.85 } },
  },
  timir: {
    id: 'timir', name: 'Иван', ulus: 'Олёкминский', weight: 105, division: 'men', arena: 'ysyakh',
    character: 'Горячий, бьёт рывками и быстро устаёт.',
    stats: stats(1.02, 1.17, 1.01, 0.97, 0.96, 0.94, 0.99), ai: { mult: { jerkChance: 1.4, pressure: 2.2 } },
  },
  sandal: {
    id: 'sandal', name: 'Сандал', ulus: 'Томпонский', weight: 80, division: 'men', arena: 'pro',
    character: 'Терпеливый, выматывает соперника.',
    stats: stats(0.95, 0.86, 0.96, 1.01, 1.1, 1.18, 0.91), ai: { restShift: 3 },
  },
  tuyaara: {
    id: 'tuyaara', name: 'Туйаара', ulus: 'Намский', weight: 65, division: 'women', arena: 'ysyakh',
    character: 'Внимательная, ловит чужой шаг.',
    stats: stats(0.99, 1.03, 0.91, 1.1, 1.04, 1.02, 1.05), ai: { mult: { jerkChance: 1.3, errorRate: 0.95 } },
  },
  sardaana: {
    id: 'sardaana', name: 'Сардаана', ulus: 'Верхневилюйский', weight: 75, division: 'women', arena: 'pro',
    character: 'Прямая, начинает мощно.',
    stats: stats(1.01, 1.09, 1.04, 0.91, 0.99, 1, 0.97), ai: { mult: { pressure: 1.6 } },
  },
}

export const FIGHTER_IDS = Object.keys(FIGHTERS) as FighterId[]

/** Внутри выбранного уровня соперник растёт от четвертьфинала к финалу. */
export const STAGE_MULT: Record<Stage, AiTweaks['mult']> = {
  quarterfinal: { delay: 1.15, errorRate: 1.3 },
  semifinal: {},
  final: { delay: 0.9, errorRate: 0.7 },
}

const CHANCES: readonly Scalar[] = ['errorRate', 'jerkChance', 'sidestep', 'guard', 'pressure', 'punish']
/** Выше этого соперник делает одно и то же без остановки. */
const CHANCE_MAX = 0.9

/** Уровень с поправками бойца и стадии турнира; без стадии — свободный бой. */
export function fighterParams(id: FighterId, level: Level, stage?: Stage): AiParams {
  const { mult = {}, restShift = 0 } = FIGHTERS[id].ai
  const p: AiParams = { ...LEVELS[level] }
  for (const m of [mult, stage ? STAGE_MULT[stage] : undefined]) {
    for (const [key, k] of Object.entries(m ?? {}) as [Scalar, number][]) p[key] *= k
  }
  for (const key of CHANCES) p[key] = Math.min(CHANCE_MAX, p[key])
  p.rest = [p.rest[0] + restShift, p.rest[1] + restShift]
  return p
}

/** Соперник под управлением игры. Характеристики бойца передаются в `createBout` отдельно. */
export function createFighterAi(side: Side, id: FighterId, level: Level, seed: number, stage?: Stage): Ai {
  return createAi(side, level, seed, fighterParams(id, level, stage))
}
