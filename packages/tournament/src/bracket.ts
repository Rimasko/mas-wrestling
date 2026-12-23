import { createRng, FIGHTERS, FIGHTER_IDS } from 'bout'
import type { Division, FighterArena, FighterId, Stage } from 'bout'

/** 1 — четвертьфинал, 2 — полуфинал, 3 — финал. В малой сетке счёт начинается не с 1, финал всегда 3. */
export type StageNo = 1 | 2 | 3
export type BracketSize = 2 | 4 | 8

export const STAGES: Record<StageNo, Stage> = { 1: 'quarterfinal', 2: 'semifinal', 3: 'final' }
export const STAGE_ARENA: Record<StageNo, FighterArena> = { 1: 'gym', 2: 'ysyakh', 3: 'pro' }
/** У женской сетки чемпиона пока нет. */
export const CHAMPION: Record<Division, FighterId | null> = { men: 'dyuluur', women: null }

export const bracketSize = (count: number): BracketSize | null =>
  count < 2 ? null : count === 2 ? 2 : count <= 4 ? 4 : 8

export const firstStage = (size: BracketSize): StageNo => (size === 8 ? 1 : size === 4 ? 2 : 3)

/** Участники: доступные бойцы этой сетки. Порядок постоянный, чтобы seed давал одну и ту же сетку. */
export function divisionRoster(division: Division, available: readonly FighterId[]): FighterId[] {
  return FIGHTER_IDS.filter((id) => FIGHTERS[id].division === division && available.includes(id))
}

/** Всё, что нужно, чтобы построить сетку заново: она не хранится, а выводится из этого. */
export interface BracketSeed {
  seed: number
  division: Division
  /** За кого играют. */
  fighter: FighterId
  roster: FighterId[]
}

/**
 * Места первого круга, `null` — пропуск. Игрок всегда на месте 0 и всегда с соперником,
 * чемпион в другой половине и первым получает пропуск.
 */
export function bracketSlots(t: BracketSeed): (FighterId | null)[] {
  const size = bracketSize(t.roster.length)
  if (size === null) throw new Error('для турнира нужно хотя бы два бойца')
  const rnd = createRng(t.seed)
  const champion = CHAMPION[t.division]
  const others = t.roster.filter((id) => id !== t.fighter)
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[others[i], others[j]] = [others[j], others[i]]
  }
  const boss = champion !== null && others.includes(champion) ? champion : null
  if (boss) others.splice(others.indexOf(boss), 1)

  if (size === 2) return [t.fighter, boss ?? others[0]]

  // Пары без игрока: сначала по одному в каждую, потом добавляем вторых.
  const rival = others.shift()!
  const count = size / 2 - 1
  const pairs: FighterId[][] = Array.from({ length: count }, () => [])
  // Пара чемпиона — в другой половине: в сетке на 4 это единственная, на 8 — вторая или третья.
  const bossPair = count === 1 ? 0 : 1 + Math.floor(rnd() * 2)
  if (boss) pairs[bossPair].push(boss)
  for (const p of pairs) if (p.length === 0) p.push(others.shift()!)
  // Чемпиону соперник достаётся последним, чтобы пропуск был у него.
  const order = [...pairs.keys()].sort((a, b) => Number(boss !== null && a === bossPair) - Number(boss !== null && b === bossPair))
  for (const i of order) {
    const next = others.shift()
    if (next) pairs[i].push(next)
  }
  return [t.fighter, rival, ...pairs.flatMap((p) => [p[0], p[1] ?? null])]
}

export interface BracketPair {
  a: FighterId | null
  /** `null`: в первом круге — пропуск, дальше — соперник ещё не определён. */
  b: FighterId | null
  /** `null` — ещё не сыграно. */
  winner: FighterId | null
}
export interface BracketRound {
  stage: StageNo
  pairs: BracketPair[]
}

/**
 * Победитель поединка без игрока. Чемпион обязан дойти до финала; в самом финале
 * (игрок выбыл раньше) он лишь фаворит с весом 3 против 1.
 */
export function cpuWinner(a: FighterId, b: FighterId, champion: FighterId | null, final: boolean, roll: number): FighterId {
  if (!final && (a === champion || b === champion)) return champion!
  const wa = a === champion ? 3 : 1
  const wb = b === champion ? 3 : 1
  return roll * (wa + wb) < wa ? a : b
}

/**
 * Сетка на текущий момент. `wins` — сколько кругов игрок прошёл, `out` — он выбыл:
 * тогда сетка доигрывается без него. Чужие поединки круга открываются, когда игрок его прошёл.
 */
export function bracket(t: BracketSeed, wins: number, out = false): BracketRound[] {
  let slots = bracketSlots(t)
  const first = firstStage(slots.length as BracketSize)
  const champion = CHAMPION[t.division]
  const rounds: BracketRound[] = []
  for (let r = 0; slots.length > 1; r++) {
    const pairs: BracketPair[] = []
    for (let i = 0; i < slots.length; i += 2) {
      const a = slots[i]
      const b = slots[i + 1]
      const done = out || r < wins
      let winner: FighterId | null = null
      if (a === null || b === null) {
        // Пустая пара бывает только из ещё не сыгранных поединков круга раньше.
        if (r === 0) winner = a ?? b
      } else if (a === t.fighter || b === t.fighter) {
        const rival = a === t.fighter ? b : a
        winner = r < wins ? t.fighter : out && r === wins ? rival : null
      } else if (done) {
        // Свой бросок на каждый поединок: исход не зависит от того, когда сетку открыли.
        const roll = createRng(t.seed ^ Math.imul(r * 8 + i + 1, 0x9e3779b1))()
        winner = cpuWinner(a, b, champion, r + first === 3, roll)
      }
      pairs.push({ a, b, winner })
    }
    rounds.push({ stage: (first + r) as StageNo, pairs })
    slots = pairs.map((p) => p.winner)
  }
  return rounds
}

/** Соперник игрока после `wins` пройденных кругов; `null` — турнир уже выигран. */
export function opponentAt(t: BracketSeed, wins: number): FighterId | null {
  const pair = bracket(t, wins)[wins]?.pairs[0]
  return pair ? (pair.a === t.fighter ? pair.b : pair.a) : null
}
