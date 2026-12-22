import { createGym } from './gym.ts'
import { createPro } from './pro.ts'
import type { Arena, ArenaId } from './types.ts'
import { createYsyakh } from './ysyakh.ts'

export { ARENAS } from './types.ts'
export type { Arena, ArenaId } from './types.ts'

const BUILD: Record<ArenaId, () => Arena> = { pro: createPro, gym: createGym, ysyakh: createYsyakh }
export const createArena = (id: ArenaId): Arena => BUILD[id]()
