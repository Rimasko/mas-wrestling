import { FIGHTERS, LEVELS, STAGE_MULT } from 'bout'
import type { FighterId, Level, Side, Stage } from 'bout'
// Именно types.ts, а не arenas/index.ts и не ui/prefs.ts: те тянут three.js. Поэтому и уровни берём из `bout`.
import { ARENAS } from './scene/arenas/types.ts'
import type { ArenaId } from './scene/arenas/types.ts'

/** Что нужно, чтобы повторить схватку, и за сколько её выиграли. */
export interface BoutRecord { seed: number; warnings: [number, number]; ms: number }

export interface Challenge extends BoutRecord {
  me: FighterId; opp: FighterId; level: Level; stage: Stage | null; arena: ArenaId
  /** Номер правил боя (`RULES`): при другом время несравнимо. 0 — ссылка первой сборки, без номера. */
  rules: number
  name: string
}

export type Verdict = 'faster' | 'same' | 'slower' | 'lost' | 'draw' | 'incomparable'

const FORMAT = '1'
const PREFIX = '#vs='
const NAME_MAX = 20
const MS_MAX = 600_000

/** Ссылка чужая: ключи вроде `toString` из прототипа не должны проходить. */
const keyOf = <T extends object>(table: T, key: string): key is string & keyof T => Object.hasOwn(table, key)

// Одной категории C мало: есть буквы-заполнители (U+3164), разделители строк и пустой знак Брайля (U+2800).
const INVISIBLE = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu

/** Невидимые и управляющие знаки долой, длина — по кодовым точкам, чтобы не разрезать знак пополам. */
export function cleanName(raw: string): string {
  return [...raw.replace(INVISIBLE, '').trim()].slice(0, NAME_MAX).join('').trim()
}

/** Точку, скобку, `_`, `~` и `-` в конце ссылки мессенджеры отрезают как знак препинания — кодируем и их. */
const encodeName = (name: string) =>
  encodeURIComponent(name).replace(/[.!'()*_~-]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

export function challengeHash(c: Challenge): string {
  // Имя последним. Чистим и здесь: на половине суррогатной пары encodeURIComponent бросает.
  return PREFIX + [FORMAT, c.me, c.opp, c.level, c.stage ?? '-', c.arena, c.seed, c.warnings.join(''), c.ms, c.rules,
    encodeName(cleanName(c.name))].join('.')
}

/** Всё, что не похоже на вызов, — `null`: игра откроется как обычно. Не бросает. */
export function parseChallenge(hash: string): Challenge | null {
  if (!hash.startsWith(PREFIX)) return null
  const [format, me, opp, level, stage, arena, seed, warnings, ms, rules, ...rest] = hash.slice(PREFIX.length).split('.')
  // Части с именем может не быть: пустое имя оставляет в конце точку, а её отрезают.
  if (format !== FORMAT) return null
  if (!keyOf(FIGHTERS, me!) || !keyOf(FIGHTERS, opp!) || me === opp || FIGHTERS[me].division !== FIGHTERS[opp].division) return null
  if (!keyOf(LEVELS, level!) || (stage !== '-' && !keyOf(STAGE_MULT, stage!))) return null
  const place = ARENAS.find(([id]) => id === arena)?.[0]
  if (!place) return null
  if (!/^(0|-?[1-9]\d{0,9})$/.test(seed!) || (Number(seed) | 0) !== Number(seed)) return null
  if (!/^[01]{2}$/.test(warnings!) || !/^[1-9]\d{0,5}$/.test(ms!) || Number(ms) > MS_MAX) return null
  // Первая сборка с вызовом писала вместо номера отпечаток исходников.
  const old = /^[0-9a-f]{16}$/.test(rules!)
  if (!old && !/^[1-9]\d{0,3}$/.test(rules!)) return null
  let name: string
  try { name = decodeURIComponent(rest.join('.')) } catch { return null }
  return {
    me, opp, level, stage: stage === '-' ? null : stage as Stage, arena: place,
    seed: Number(seed), warnings: [Number(warnings![0]), Number(warnings![1])], ms: Number(ms),
    rules: old ? 0 : Number(rules), name: cleanName(name),
  }
}

/** Всё о вызове — в хэше: он не уходит на сервер. В запросе только метка, откуда пришли. */
export function shareUrl(base: string, c: Challenge | null): string {
  return c ? `${base}?from=challenge${challengeHash(c)}` : `${base}?from=share`
}

export function bestBout(wins: readonly BoutRecord[]): BoutRecord | null {
  return wins.reduce<BoutRecord | null>((best, w) => (best && best.ms <= w.ms ? best : w), null)
}

const tenths = (ms: number) => Math.round(ms / 100)

export function seconds(ms: number): string {
  return (tenths(ms) / 10).toFixed(1).replace('.', ',')
}

/** Сравниваем то, что видно на экране, — десятые доли секунды. */
export function verdict(c: Challenge, winner: Side | null, ms: number, rules: number): Verdict {
  if (winner === null) return 'draw'
  if (winner !== 0) return 'lost'
  if (rules !== c.rules) return 'incomparable'
  const diff = tenths(ms) - tenths(c.ms)
  return diff < 0 ? 'faster' : diff > 0 ? 'slower' : 'same'
}

const OUTDATED = 'правила обновились, время не сравнить'

/** Подпись на «против». */
export function challengeLabel(c: Challenge, rules: number): string {
  const from = c.name ? `Вызов от ${c.name}` : 'Вызов'
  return c.rules === rules ? `${from}: быстрее ${seconds(c.ms)} с` : `${from}: ${OUTDATED}`
}

/** Заголовок итога схватки по вызову. */
export function verdictTitle(v: Verdict, ms: number, c: Challenge): string {
  const versus = `${seconds(ms)} против ${seconds(c.ms)}`
  return {
    faster: `Быстрее: ${versus}`,
    same: `Столько же: ${versus}`,
    slower: `Медленнее: ${versus}`,
    lost: 'Схватка проиграна',
    draw: 'Никто не победил',
    incomparable: `${OUTDATED[0]!.toUpperCase()}${OUTDATED.slice(1)}`,
  }[v]
}
