import { createMatch, END_REASONS, FIGHTERS, recordBout } from 'bout'
import type { BoutState, Division, FighterArena, FighterId, Level, MatchState } from 'bout'
import { bracket, bracketSize, CHAMPION, divisionRoster, firstStage, opponentAt, STAGE_ARENA } from './bracket.ts'
import type { BracketRound, BracketSize, StageNo } from './bracket.ts'
import { cupBonus, matchScore } from './score.ts'
import type { BoutRecord } from './score.ts'

export const PROGRESS_KEY = 'mas.progress.v1'
/** Открыты с самого начала. */
export const START_UNLOCKED: readonly FighterId[] = ['ayaal', 'aisen', 'tuyaara']

export interface MatchRecord {
  id: string
  stage: StageNo
  opponent: FighterId
  won: boolean
  wins: number
  losses: number
  score: number
  bouts: BoutRecord[]
}

export interface CurrentTournament {
  id: string
  division: Division
  level: Level
  fighter: FighterId
  seed: number
  /** Участники на момент старта: новая модель в игре не должна менять начатую сетку. */
  roster: FighterId[]
  stage: StageNo
  replayUsed: boolean
  /** Доигранные поединки. */
  matches: MatchRecord[]
  /** Схватки незаконченного поединка. */
  bouts: BoutRecord[]
  updatedAt: number
}

export interface FinishedTournament {
  id: string
  division: Division
  size: BracketSize
  level: Level
  fighter: FighterId
  /** Выиграл ли игрок кубок. */
  champion: boolean
  replayUsed: boolean
  score: number
  finishedAt: number
  matches: MatchRecord[]
  /** Сетка выводится из них; у прежних записей их нет. */
  seed?: number
  roster?: FighterId[]
}

/**
 * Записи, которых эта сборка не понимает: новый боец, новая причина конца схватки. Их оставила сборка новее —
 * до отката или во второй вкладке. Не показываем и не отправляем, но сохраняем как были.
 */
export interface Unread {
  finished: unknown[]
  current: unknown
  unlocked: string[]
}

export interface Progress {
  deviceId: string
  /** Стартовые и побеждённые. За кого можно играть, решает `playable`: побеждённых открывает аккаунт. */
  unlocked: FighterId[]
  current: CurrentTournament | null
  finished: FinishedTournament[]
  /** Аккаунт, в который уже переехали записи. */
  owner: string | null
  unread: Unread
}

/** Подходит `localStorage`; `null` — хранилища нет, и игра идёт без него. */
export interface KeyValue {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const newProgress = (deviceId: string): Progress =>
  ({ deviceId, unlocked: [...START_UNLOCKED], current: null, finished: [], owner: null, unread: { finished: [], current: null, unlocked: [] } })

/**
 * За кого можно играть. Победы гостя запоминаются, но бойцов открывает перенос прогресса в аккаунт.
 * Смотрим на `owner`, а не на ответ сервера: вошедший играет открытыми и без сети.
 */
export const playable = (p: Progress): readonly FighterId[] => (p.owner === null ? START_UNLOCKED : p.unlocked)

// --- Разбор: в хранилище может лежать что угодно, и из-за этого игра не должна падать. ---

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const oneOf = <T>(list: readonly T[], v: unknown): v is T => list.includes(v as T)
const isFighter = (v: unknown): v is FighterId => typeof v === 'string' && Object.hasOwn(FIGHTERS, v)
const isDivision = (v: unknown): v is Division => oneOf(['men', 'women'], v)
const isLevel = (v: unknown): v is Level => oneOf(['easy', 'normal', 'hard'], v)
const list = <T>(v: unknown, parse: (x: unknown) => T | null): T[] =>
  Array.isArray(v) ? v.map(parse).filter((x): x is T => x !== null) : []
/** Как `list`, но одна непонятая часть делает непонятым всё: без неё счёт и сетка стали бы другими. */
const every = <T>(v: unknown, parse: (x: unknown) => T | null): T[] | null => {
  const out = list(v, parse)
  return Array.isArray(v) && out.length < v.length ? null : out
}
const parseFighter = (v: unknown): FighterId | null => (isFighter(v) ? v : null)

// Незнакомые поля (`...v`) остаются: их мог добавить тот, кто новее.

function parseBout(v: unknown): BoutRecord | null {
  if (!isObj(v) || !oneOf([0, 1, null] as const, v.winner) || !isNum(v.seconds)) return null
  if (!oneOf(END_REASONS, v.reason)) return null
  const w = Array.isArray(v.warnings) && isNum(v.warnings[0]) && isNum(v.warnings[1]) ? v.warnings : [0, 0]
  return {
    ...v, winner: v.winner, reason: v.reason, seconds: v.seconds, warnings: [w[0], w[1]], rules: isNum(v.rules) ? v.rules : undefined,
  }
}

function parseMatch(v: unknown): MatchRecord | null {
  if (!isObj(v) || !isText(v.id) || !oneOf([1, 2, 3] as const, v.stage) || !isFighter(v.opponent)) return null
  if (typeof v.won !== 'boolean' || !isNum(v.wins) || !isNum(v.losses) || !isNum(v.score)) return null
  const bouts = every(v.bouts, parseBout)
  return bouts && {
    ...v, id: v.id, stage: v.stage, opponent: v.opponent, won: v.won,
    wins: v.wins, losses: v.losses, score: v.score, bouts,
  }
}

function parseFinished(v: unknown): FinishedTournament | null {
  if (!isObj(v) || !isText(v.id) || !isDivision(v.division) || !isLevel(v.level) || !isFighter(v.fighter)) return null
  if (!oneOf([2, 4, 8] as const, v.size) || !isNum(v.score) || !isNum(v.finishedAt)) return null
  const matches = every(v.matches, parseMatch)
  const roster = every(v.roster, parseFighter)
  return matches && roster && {
    ...v, id: v.id, division: v.division, size: v.size, level: v.level, fighter: v.fighter,
    champion: v.champion === true, replayUsed: v.replayUsed === true,
    score: v.score, finishedAt: v.finishedAt, matches,
    seed: isNum(v.seed) ? v.seed : undefined, roster: Array.isArray(v.roster) ? roster : undefined,
  }
}

function parseCurrent(v: unknown): CurrentTournament | null {
  if (!isObj(v) || !isText(v.id) || !isDivision(v.division) || !isLevel(v.level) || !isFighter(v.fighter)) return null
  if (!isNum(v.seed) || !isNum(v.updatedAt)) return null
  const [known, matches, bouts] = [every(v.roster, parseFighter), every(v.matches, parseMatch), every(v.bouts, parseBout)]
  if (!known || !matches || !bouts) return null
  const roster = divisionRoster(v.division, known)
  const size = bracketSize(roster.length)
  if (size === null || !roster.includes(v.fighter)) return null
  // Круг и переигровку считаем по поединкам, чтобы поля не могли разойтись.
  const wins = matches.filter((m) => m.won).length
  const losses = matches.length - wins
  const stage = firstStage(size) + wins
  if (losses > 1 || stage > 3) return null
  return {
    ...v, id: v.id, division: v.division, level: v.level, fighter: v.fighter, seed: v.seed, roster,
    stage: stage as StageNo, replayUsed: losses > 0, matches,
    bouts: replayMatch(bouts).over ? [] : bouts, updatedAt: v.updatedAt,
  }
}

const unlockedList = (...lists: unknown[]): FighterId[] =>
  [...new Set([...START_UNLOCKED, ...lists.flatMap((l) => list(l, parseFighter))])]

/** Похоже на турнир, только не нашей сборки. Остальное — мусор, его не храним. */
const isTournament = (v: unknown): boolean => isObj(v) && isText(v.id) && isNum(v.score) && isNum(v.finishedAt)
const isUnfinished = (v: unknown): boolean => isObj(v) && isText(v.id) && isNum(v.seed) && isNum(v.updatedAt)
const isFighterLike = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]{1,32}$/.test(v)

export function parseProgress(raw: string | null, newId: () => string): Progress {
  let v: unknown
  try {
    v = JSON.parse(raw ?? 'null')
  } catch {
    v = null
  }
  if (!isObj(v)) return newProgress(newId())
  const current = parseCurrent(v.current)
  return {
    ...v,
    deviceId: isText(v.deviceId) ? v.deviceId : newId(),
    unlocked: unlockedList(v.unlocked),
    current,
    finished: list(v.finished, parseFinished),
    owner: isText(v.owner) ? v.owner : null,
    unread: {
      finished: list(v.finished, (t) => (isTournament(t) && !parseFinished(t) ? t : null)),
      current: !current && isUnfinished(v.current) ? v.current : null,
      unlocked: list(v.unlocked, (id) => (isFighterLike(id) && !isFighter(id) ? id : null)),
    },
  }
}

/** Что лежит в хранилище: непонятые записи возвращаются на свои места, и новая сборка их прочтёт. */
export function serialize({ unread, ...p }: Progress): string {
  return JSON.stringify({
    ...p, unlocked: [...p.unlocked, ...unread.unlocked], current: p.current ?? unread.current, finished: [...p.finished, ...unread.finished],
  })
}

export function loadProgress(storage: KeyValue | null, newId: () => string): Progress {
  let raw: string | null = null
  try {
    raw = storage?.getItem(PROGRESS_KEY) ?? null
  } catch {
    // Хранилище закрыто браузером — начинаем с пустого.
  }
  return parseProgress(raw, newId)
}

export function saveProgress(storage: KeyValue | null, p: Progress): void {
  try {
    storage?.setItem(PROGRESS_KEY, serialize(p))
  } catch {
    // Нет места или запрещено: прогресс проживёт до закрытия вкладки.
  }
}

// --- Ход турнира. Всё возвращает новый объект: вызвавший сам решает, когда сохранять. ---

export interface StartOptions {
  id: string
  division: Division
  level: Level
  fighter: FighterId
  seed: number
  /** Бойцы, у которых есть модель. */
  available: readonly FighterId[]
  now: number
}

/** Начинает турнир вместо незаконченного. `null` — боец закрыт или не доступен, либо соперников нет. */
export function startTournament(p: Progress, o: StartOptions): Progress | null {
  const roster = divisionRoster(o.division, o.available)
  const size = bracketSize(roster.length)
  if (size === null || !roster.includes(o.fighter) || !playable(p).includes(o.fighter)) return null
  return {
    ...p,
    current: {
      id: o.id, division: o.division, level: o.level, fighter: o.fighter, seed: o.seed >>> 0, roster,
      stage: firstStage(size), replayUsed: false, matches: [], bouts: [], updatedAt: o.now,
    },
    unread: { ...p.unread, current: null },
  }
}

/** Счёт поединка по уже сыгранным схваткам. */
export function replayMatch(bouts: readonly BoutRecord[]): MatchState {
  const m = createMatch(true)
  // `recordBout` берёт из боя только победителя и предупреждения.
  for (const b of bouts) recordBout(m, { winner: b.winner, warnings: b.warnings } as BoutState)
  return m
}

export interface NextBout {
  stage: StageNo
  arena: FighterArena
  opponent: FighterId
  /** Счёт, номер схватки и предупреждения для `createBout`. */
  match: MatchState
  /** Seed боя и соперника: после перезагрузки тот же самый. */
  seed: number
}

export function nextBout(c: CurrentTournament): NextBout {
  const wins = c.matches.filter((m) => m.won).length
  return {
    stage: c.stage,
    arena: STAGE_ARENA[c.stage],
    opponent: opponentAt(c, wins)!,
    match: replayMatch(c.bouts),
    seed: (c.seed ^ Math.imul(c.matches.length * 64 + c.bouts.length + 1, 0x85ebca6b)) >>> 0,
  }
}

export interface BoutOutcome {
  progress: Progress
  /** Заполнен, если этой схваткой закончился поединок. */
  match: MatchRecord | null
  /** Заполнен, если закончился и турнир. */
  finished: FinishedTournament | null
  /** Побеждённые только что: вошедшему уже открыты, гостю — после входа. */
  unlocked: FighterId[]
  /** Сетка после схватки; у законченного турнира — доигранная. */
  bracket: BracketRound[]
}

/** Записывает сыгранную схватку. Вызывать после каждой и сразу сохранять. `null` — турнира нет. */
export function recordTournamentBout(p: Progress, bout: BoutRecord, now: number): BoutOutcome | null {
  const c = p.current
  if (!c) return null
  const bouts = [...c.bouts, bout]
  const state = replayMatch(bouts)
  let wins = c.matches.filter((m) => m.won).length
  if (!state.over) {
    const current = { ...c, bouts, updatedAt: now }
    return { progress: { ...p, current }, match: null, finished: null, unlocked: [], bracket: bracket(c, wins) }
  }

  const won = state.winner === 0
  const match: MatchRecord = {
    id: `${c.id}:${c.matches.length + 1}`, stage: c.stage, opponent: opponentAt(c, wins)!, won,
    wins: state.score[0], losses: state.score[1],
    score: matchScore(won, state.score[1], bouts, c.level), bouts,
  }
  const matches = [...c.matches, match]
  if (won) wins++
  const cup = won && c.stage === 3
  const out = !won && c.replayUsed

  const opened: FighterId[] = []
  const champion = CHAMPION[c.division]
  // Чемпиона даёт только кубок, остальных — победа над ними.
  if (won && match.opponent !== champion) opened.push(match.opponent)
  if (cup && champion) opened.push(champion)
  const unlocked = opened.filter((id) => !p.unlocked.includes(id))
  const next: Progress = { ...p, unlocked: [...p.unlocked, ...unlocked] }

  if (!cup && !out) {
    next.current = {
      ...c, matches, bouts: [], replayUsed: c.replayUsed || !won,
      stage: (won ? c.stage + 1 : c.stage) as StageNo, updatedAt: now,
    }
    return { progress: next, match, finished: null, unlocked, bracket: bracket(c, wins) }
  }

  const finished: FinishedTournament = {
    id: c.id, division: c.division, size: bracketSize(c.roster.length)!, level: c.level, fighter: c.fighter,
    champion: cup, replayUsed: c.replayUsed,
    score: matches.reduce((sum, m) => sum + m.score, cup ? cupBonus(c.level, c.replayUsed) : 0),
    finishedAt: now, matches, seed: c.seed, roster: c.roster,
  }
  next.current = null
  next.finished = [...p.finished, finished]
  return { progress: next, match, finished, unlocked, bracket: bracket(c, wins, out) }
}

// --- Переезд в аккаунт ---

export interface SyncRequest {
  unlocked: FighterId[]
  current: CurrentTournament | null
  tournaments: FinishedTournament[]
}
export interface SyncResponse {
  accepted: string[]
  skipped: string[]
  unlocked: FighterId[]
  current: CurrentTournament | null
  /** Сколько турниров в аккаунте; сервер постарше этого не говорит. */
  total?: number
}

/** Тело `POST /api/sync`. `null` — записи принадлежат другому аккаунту и не отправляются. */
export function syncRequest(p: Progress, accountId: string): SyncRequest | null {
  if (p.owner !== null && p.owner !== accountId) return null
  return { unlocked: p.unlocked, current: p.current, tournaments: p.finished }
}

/** Слияние с ответом сервера. `p` — прогресс на момент ответа: пока шёл запрос, могли играть дальше. */
export function applySync(p: Progress, response: SyncResponse, accountId: string): Progress {
  if (p.owner !== null && p.owner !== accountId) return p
  let { current, unread } = p
  const server = parseCurrent(response.current)
  // Непонятый турнир новой сборки тоже наш: на сервере обычно лежит его прошлое.
  const mine = current ?? unread.current as { updatedAt: number } | null
  // Турнир, который здесь уже закончен, не воскрешаем.
  if (server && !p.finished.some((t) => t.id === server.id) && (!mine || server.updatedAt > mine.updatedAt)) {
    current = server
    unread = { ...unread, current: null }
  }
  return { ...p, unlocked: unlockedList(p.unlocked, response.unlocked), current, owner: accountId, unread }
}

/**
 * Турниры из аккаунта, которых здесь нет: сыграны на другом устройстве или стёрты на этом.
 * Свою запись не заменяем: в ней могло остаться больше, чем хранит сервер.
 */
export function addHistory(p: Progress, raw: readonly unknown[], accountId: string): Progress {
  if (p.owner !== accountId) return p
  const known = new Set([...p.finished, ...p.unread.finished as { id: string }[]].map((t) => t.id))
  const fresh = raw.filter((t) => isTournament(t) && !known.has((t as { id: string }).id))
  if (fresh.length === 0) return p
  return {
    ...p,
    finished: [...p.finished, ...list(fresh, parseFinished)].sort((a, b) => a.finishedAt - b.finishedAt),
    unread: { ...p.unread, finished: [...p.unread.finished, ...fresh.filter((t) => !parseFinished(t))] },
  }
}
