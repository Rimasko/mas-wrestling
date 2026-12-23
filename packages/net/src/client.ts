import type { FighterId, Side } from 'bout'
import { parseMessage } from './protocol.ts'
import type { PeerMessage } from './protocol.ts'

export interface TransportHandlers {
  open(): void
  message(text: string): void
  close(): void
}

export interface Transport {
  send(text: string): void
  close(): void
}

/** Открывает соединение. В игре — `webSocketConnect`, в тестах — подделка. */
export type Connect = (handlers: TransportHandlers) => Transport

export const webSocketConnect = (url: string): Connect => (handlers) => {
  const ws = new WebSocket(url)
  ws.onopen = () => handlers.open()
  ws.onmessage = (e) => handlers.message(e.data)
  ws.onclose = () => handlers.close()
  return {
    send: (text) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(text)
    },
    close: () => ws.close(),
  }
}

export type Status = 'connecting' | 'open' | 'reconnecting' | 'closed'
/** `weak` — значок «связь слабая», `bad` — предупредить перед стартом, `waiting` — нет данных соперника. */
export type Quality = 'unknown' | 'good' | 'weak' | 'bad' | 'waiting' | 'offline'

/** Пороги из docs/plans/4-online.md, мс туда и обратно; подбираются на живой игре. */
export const WEAK_RTT = 150
export const BAD_RTT = 250
export const SILENCE = 500
/** Вне боя соперник шлёт только пинг раз в секунду. */
const IDLE_SILENCE = 3000
const PING_EVERY = 1000
/** Столько без единого сообщения соперника — соединение, вероятно, мёртвое, хоть и не закрыто. */
const DEAD = 5000
const RETRY = 1000
/** Сервер держит место 10 с; пробуем чуть дольше, чтобы получить его ответ. */
const GIVE_UP = 15_000

export type ClientEvent =
  | { type: 'joined'; side: Side; secret: string }
  | { type: 'start'; side: Side; seed: number; fighters: [FighterId, FighterId]; names?: [string, string] }
  | { type: 'peer'; online: boolean }
  | { type: 'message'; message: PeerMessage }
  | { type: 'status'; status: Status }
  /** Коды сервера и свой `lost` — не удалось вернуться. После ошибки клиент закрыт. */
  | { type: 'error'; code: string }

export interface RoomClientOptions {
  connect: Connect
  room: string
  /** Версия сборки: разные числа боя разведут устройства. */
  version: string
  fighter: FighterId
  /** Имя, которое увидит соперник. */
  name?: string
  /** Сохранённый `secret`, чтобы вернуться на своё место. */
  secret?: string
  onEvent(event: ClientEvent): void
  now?: () => number
}

export function createRoomClient(o: RoomClientOptions) {
  const now = o.now ?? (() => performance.now())
  let status: Status = 'connecting'
  let secret = o.secret
  let transport: Transport | null = null
  /** Номер соединения: запоздавшие вызовы брошенного соединения игнорируются. */
  let generation = 0
  let started = false
  let peerOnline = false
  let lastPeer = 0
  let lastPing = 0
  let droppedAt = 0
  let retryAt = 0
  let samples: number[] = []

  function setStatus(next: Status): void {
    if (status === next) return
    status = next
    o.onEvent({ type: 'status', status })
  }

  const send = (message: object) => transport?.send(JSON.stringify(message))

  function open(): void {
    const id = ++generation
    const alive = () => id === generation
    transport = o.connect({
      open: () => {
        if (alive()) send({ t: 'join', room: o.room, version: o.version, fighter: o.fighter, secret, name: o.name })
      },
      message: (text) => {
        if (alive()) receive(text)
      },
      close: () => {
        if (alive()) drop()
      },
    })
  }

  function stop(): void {
    generation++
    transport?.close()
    transport = null
    setStatus('closed')
  }

  function fail(code: string): void {
    stop()
    o.onEvent({ type: 'error', code })
  }

  function drop(): void {
    generation++
    transport?.close()
    transport = null
    // Без своего места возвращаться не с чем.
    if (!secret) return fail('lost')
    if (status !== 'reconnecting') droppedAt = now()
    retryAt = now() + (status === 'reconnecting' ? RETRY : 0)
    setStatus('reconnecting')
  }

  function start(side: Side, seed: number, fighters: [FighterId, FighterId], names?: [string, string]): void {
    if (started) return
    started = true
    peerOnline = true
    lastPeer = now()
    o.onEvent({ type: 'start', side, seed, fighters, names })
  }

  function receive(text: string): void {
    const m = parseMessage(text)
    if (!m) return
    switch (m.t) {
      case 'joined':
        secret = m.secret
        lastPeer = now()
        setStatus('open')
        o.onEvent({ type: 'joined', side: m.side, secret })
        // После перезагрузки страницы второго start не будет.
        if (m.seed !== undefined && m.fighters) start(m.side, m.seed, m.fighters, m.names)
        return
      case 'start':
        return start(m.side, m.seed, m.fighters, m.names)
      case 'peer':
        peerOnline = m.online
        lastPeer = now()
        return o.onEvent({ type: 'peer', online: m.online })
      case 'error':
        return fail(m.code)
      case 'ping':
        lastPeer = now()
        send({ t: 'pong', id: m.id })
        return
      case 'pong': {
        lastPeer = now()
        const rtt = now() - m.id
        if (rtt >= 0 && rtt < 60_000) samples = [...samples.slice(-4), rtt]
        return
      }
      default:
        lastPeer = now()
        o.onEvent({ type: 'message', message: m })
    }
  }

  /** Обычная задержка: медиана последних замеров, чтобы один всплеск не менял значок. */
  const rtt = (): number | null => (samples.length ? [...samples].sort((a, b) => a - b)[samples.length >> 1] : null)

  open()

  return {
    send: (message: PeerMessage) => {
      if (status === 'open') send(message)
    },
    /** Пинг и возвращение после обрыва; вызывать каждый кадр. */
    update(): void {
      const t = now()
      if (status === 'reconnecting') {
        if (t - droppedAt > GIVE_UP) return fail('lost')
        if (!transport && t >= retryAt) open()
        // Соединение, которое не открылось и не закрылось, тоже повторяем.
        else if (transport && t - retryAt > DEAD) drop()
        return
      }
      if (status !== 'open') return
      if (started && peerOnline && t - lastPeer > DEAD) return drop()
      if (t - lastPing >= PING_EVERY) {
        lastPing = t
        send({ t: 'ping', id: Math.round(t) })
      }
    },
    /** `live` — идёт схватка, и нажатия соперника должны приходить непрерывно. */
    quality(live = true): Quality {
      if (status !== 'open') return 'offline'
      if (started && (!peerOnline || now() - lastPeer > (live ? SILENCE : IDLE_SILENCE))) return 'waiting'
      const ms = rtt()
      if (ms === null) return 'unknown'
      return ms > BAD_RTT ? 'bad' : ms >= WEAK_RTT ? 'weak' : 'good'
    },
    close: stop,
    get rtt() {
      return rtt()
    },
    get status() {
      return status
    },
    /** Мы на связи с сервером, и соперник тоже. */
    get linked() {
      return status === 'open' && peerOnline
    },
    get secret() {
      return secret
    },
  }
}

export type RoomClient = ReturnType<typeof createRoomClient>
