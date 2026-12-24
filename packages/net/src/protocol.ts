import { FIGHTER_IDS } from 'bout'
import type { FighterId, MatchState, Side } from 'bout'

/** Сколько тиков нажатий помещается в одно сообщение: сервер принимает не больше 1024 байт. */
export const MAX_BITS = 120
const MAX_TEXT = 4096

/** Нажатия: `tick` — номер первого тика в `bits`, `ack` — сколько тиков соперника уже получено подряд. */
export interface InMessage {
  t: 'in'
  bout: number
  tick: number
  bits: number[]
  ack: number
  /** Текущий тик отправителя и его опережение: по ним выравнивается темп. */
  frame: number
  adv: number
}

/** Отпечаток подтверждённого состояния перед тиком `tick`. */
export interface HashMessage {
  t: 'hash'
  bout: number
  tick: number
  value: number
}

/** `winner` есть, только если поединок окончен; `null` — ничья. */
export type MatchSnapshot = Pick<MatchState, 'score' | 'round' | 'warnings'> & { winner?: Side | null }

/**
 * `next` — готов к следующей схватке; `replay` — связь пропала, схватка переигрывается;
 * `forfeit` — пропала второй раз, поединок за отправителем; `sync` без счёта — «я перезагрузился, что было?»,
 * со счётом — ответ: схватка `bout` доиграна с таким счётом.
 */
export interface NextMessage {
  t: 'next'
  bout: number
  reason: 'next' | 'replay' | 'forfeit' | 'sync'
  /** Счёт отправителя: вернувшийся после перезагрузки страницы его не знает. */
  state?: MatchSnapshot
}

/** Нажал «Готов» в комнате. Схватки ещё нет, поэтому без номера. */
export interface ReadyMessage {
  t: 'ready'
}

export interface PingMessage {
  t: 'ping' | 'pong'
  id: number
}

export type PeerMessage = InMessage | HashMessage | NextMessage | ReadyMessage

/** Всё, что игроки шлют друг другу через сервер. Запись, а не список: забытый вид не пройдёт проверку типов. */
const KINDS: Record<(PeerMessage | PingMessage)['t'], true> = { in: true, hash: true, ping: true, pong: true, next: true, ready: true }
export const RELAYED = Object.keys(KINDS)

export type ServerMessage =
  | { t: 'joined'; side: Side; secret: string; seed?: number; fighters?: [FighterId, FighterId]; names?: [string, string] }
  | { t: 'start'; side: Side; seed: number; fighters: [FighterId, FighterId]; names?: [string, string] }
  | { t: 'peer'; online: boolean }
  | { t: 'error'; code: string }

export type Incoming = ServerMessage | PeerMessage | PingMessage

const int = (v: unknown, max = 0xffffffff): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max
const side = (v: unknown): v is Side => v === 0 || v === 1
/** Обе стрелки разом не бывают. */
const bits = (v: unknown) => int(v, 31) && (v & 24) !== 24
const pair = (v: unknown, max: number): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every((n) => int(n, max))
const fighters = (v: unknown): v is [FighterId, FighterId] =>
  Array.isArray(v) && v.length === 2 && v.every((id) => (FIGHTER_IDS as unknown[]).includes(id))

/** Имена чистит сервер; без них или с мусором играть можно, поэтому сообщение не отбрасываем. */
const names = (v: unknown): [string, string] | undefined =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'string' && n.length <= 40) ? [v[0], v[1]] : undefined

/** Всё, что пришло из сети, — чужие данные: пропускаем только точно известное, остальное `null`. */
export function parseMessage(text: unknown): Incoming | null {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null
  let m: Record<string, unknown>
  try {
    m = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof m !== 'object' || m === null) return null
  switch (m.t) {
    case 'in':
      if (!int(m.bout) || !int(m.tick) || !int(m.ack) || !int(m.frame) || !Number.isFinite(m.adv)) return null
      if (!Array.isArray(m.bits) || m.bits.length > MAX_BITS || !m.bits.every(bits)) return null
      return { t: 'in', bout: m.bout, tick: m.tick, bits: m.bits, ack: m.ack, frame: m.frame, adv: m.adv as number }
    case 'hash':
      if (!int(m.bout) || !int(m.tick) || !int(m.value)) return null
      return { t: 'hash', bout: m.bout, tick: m.tick, value: m.value }
    case 'next': {
      if (!int(m.bout) || (m.reason !== 'next' && m.reason !== 'replay' && m.reason !== 'forfeit' && m.reason !== 'sync')) return null
      const out: NextMessage = { t: 'next', bout: m.bout, reason: m.reason }
      if (m.state !== undefined) {
        const s = m.state as Record<string, unknown> | null
        if (!s || !pair(s.score, 2) || !int(s.round, 3) || !pair(s.warnings, 1)) return null
        if (s.winner !== undefined && s.winner !== null && !side(s.winner)) return null
        out.state = { score: [s.score[0], s.score[1]], round: s.round, warnings: [s.warnings[0], s.warnings[1]] }
        if (s.winner !== undefined) out.state.winner = s.winner as Side | null
      }
      return out
    }
    case 'ready':
      return { t: 'ready' }
    case 'ping':
    case 'pong':
      return int(m.id, Number.MAX_SAFE_INTEGER) ? { t: m.t, id: m.id } : null
    case 'joined': {
      if (!side(m.side) || typeof m.secret !== 'string' || m.secret.length > 64) return null
      const out: ServerMessage = { t: 'joined', side: m.side, secret: m.secret }
      if (int(m.seed) && fighters(m.fighters)) {
        out.seed = m.seed
        out.fighters = m.fighters
        out.names = names(m.names)
      }
      return out
    }
    case 'start':
      return side(m.side) && int(m.seed) && fighters(m.fighters) ? { t: 'start', side: m.side, seed: m.seed, fighters: m.fighters, names: names(m.names) } : null
    case 'peer':
      return typeof m.online === 'boolean' ? { t: 'peer', online: m.online } : null
    case 'error':
      return typeof m.code === 'string' && /^[a-z_]{1,32}$/.test(m.code) ? { t: 'error', code: m.code } : null
    default:
      return null
  }
}
