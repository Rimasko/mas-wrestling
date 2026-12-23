import { tuning } from 'bout'
import type { Division, FighterId, Side } from 'bout'
import { createOnlineMatch, createRoomClient, webSocketConnect } from 'net'
import type { ClientEvent, Connect, OnlineMatch, Quality, RoomClient } from 'net'
import type { Game, Remote } from '../game.ts'
import { ARENAS } from '../scene/arenas/types.ts'

/** Чаще не нужно: бой сам тикает, а здесь только пинг, возвращение после обрыва и значки. */
const PULSE = 100
/** Готовность повторяется: пока соперник не на связи, сервер такие сообщения теряет. */
const RESEND = 1000
const KEY = 'mas.room'

export interface Invite {
  room: string
  /** Группа создателя: друг сразу видит, из кого выбирать. */
  division: Division
}

/** Комната в адресе после `#`: так код не попадает в логи сервера раздачи. */
export const roomHash = ({ room, division }: Invite): string => `#room=${room}.${division}`
export function parseRoomHash(hash: string): Invite | null {
  const m = /^#room=([a-z2-7]{16})\.(men|women)$/.exec(hash)
  return m ? { room: m[1], division: m[2] as Division } : null
}

export const wsUrl = (base: string): string => new URL('ws/room', base).href.replace(/^http/, 'ws')

/** Что пережило перезагрузку страницы: без `secret` на своё место не вернуться. */
interface Saved {
  room: string
  fighter: FighterId
  secret: string
  started: boolean
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function savedRoom(room: string, storage: Store | null): Saved | null {
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? 'null') as Saved | null
    return saved?.room === room ? saved : null
  } catch {
    return null
  }
}

export interface OnlineState {
  /** `alone` — ждём друга, `lobby` — оба в комнате, `fight` — идёт поединок. */
  stage: 'connecting' | 'alone' | 'lobby' | 'fight'
  /** [мой, друга]; пока друг не пришёл, его боец неизвестен. */
  fighters: [FighterId, FighterId | null]
  /** Как назвался соперник; может быть пустым. */
  peerName: string
  ready: boolean
  peerReady: boolean
  peerOnline: boolean
  quality: Quality
  /** Бой замер без данных соперника. */
  waiting: boolean
  /** Я нажал «Дальше» или «Реванш» и жду соперника. */
  wantsNext: boolean
  /** Соперник не вернулся: реванша не будет. */
  gone: boolean
  /** Пропал я сам, и поединок отдан сопернику. */
  lost: boolean
  /** Бои на устройствах разошлись: счёту верить нельзя. */
  desync: boolean
  error: string | null
}

export interface OnlineRoomOptions {
  room: string
  fighter: FighterId
  name?: string
  version: string
  connect: Connect
  /** `sessionStorage`: своё место у каждой вкладки. */
  storage: Store | null
  /** Оба готовы: пора отдавать бой в `game.watch`. */
  onFight(remote: Remote): void
  now?: () => number
}

/** Своё место в комнате у каждой вкладки; хранилище может быть закрыто. */
export function tabStorage(): Storage | null {
  try { return window.sessionStorage } catch { return null }
}

/** Комната в настоящем браузере. */
export const connectRoom = (game: Game, room: string, fighter: FighterId, name?: string): OnlineRoom => new OnlineRoom({
  room, fighter, name, version: __MAS_VERSION__, connect: webSocketConnect(wsUrl(location.href)), storage: tabStorage(),
  onFight: (remote) => game.watch(remote),
})

/** Комната от входа до последнего реванша. */
export class OnlineRoom {
  private client: RoomClient
  private match: OnlineMatch | null = null
  private started: { side: Side; seed: number; fighters: [FighterId, FighterId] } | null = null
  private saved: Saved | null
  private state: OnlineState
  private listeners = new Set<() => void>()
  private timer: ReturnType<typeof setInterval>
  private sentAt = 0
  private settle!: () => void
  /** Сервер ответил на вход: пустил или отказал. */
  readonly settled = new Promise<void>((resolve) => { this.settle = resolve })

  constructor(private o: OnlineRoomOptions) {
    this.saved = savedRoom(o.room, o.storage)
    const fighter = this.saved?.fighter ?? o.fighter
    this.state = {
      stage: 'connecting', fighters: [fighter, null], peerName: '', ready: false, peerReady: false, peerOnline: false,
      quality: 'unknown', waiting: false, wantsNext: false, gone: false, lost: false, desync: false, error: null,
    }
    this.client = createRoomClient({
      connect: o.connect, room: o.room, version: o.version, fighter, name: o.name, secret: this.saved?.secret, now: o.now,
      onEvent: (e) => this.onEvent(e),
    })
    this.timer = setInterval(() => this.pulse(), PULSE)
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getSnapshot = () => this.state
  get room(): string {
    return this.o.room
  }
  /** Для отладки и e2e. */
  get online(): OnlineMatch | null {
    return this.match
  }

  ready(): void {
    if (this.state.stage !== 'lobby' || this.state.ready) return
    this.set({ ready: true })
    this.announce()
    if (this.state.peerReady) this.begin()
  }

  leave(): void {
    clearInterval(this.timer)
    this.client.close()
    this.forget()
  }

  private announce(): void {
    this.sentAt = (this.o.now ?? Date.now)()
    this.client.send({ t: 'ready' })
  }

  private pulse(): void {
    this.client.update()
    if (this.state.stage === 'lobby' && this.state.ready && (this.o.now ?? Date.now)() - this.sentAt >= RESEND) this.announce()
    this.refresh()
  }

  private refresh(): void {
    const m = this.match
    // Поединок отдан без доигранной схватки — кто-то пропал.
    const forfeit = Boolean(m && m.match.over && !m.ended)
    const mine = forfeit && m!.match.winner === this.started!.side
    this.set({
      quality: this.client.quality(Boolean(m && !m.ended && !m.match.over)),
      waiting: m?.waiting ?? false,
      wantsNext: m?.wantsNext ?? false,
      gone: this.state.gone || mine,
      lost: forfeit && !mine,
      desync: m?.desync ?? false,
    })
  }

  private onEvent(e: ClientEvent): void {
    if (e.type === 'joined' || e.type === 'error') this.settle()
    if (e.type === 'joined') {
      this.saved = { room: this.o.room, fighter: this.state.fighters[0], started: this.saved?.started ?? false, secret: e.secret }
      this.persist()
      if (this.state.stage === 'connecting') this.set({ stage: 'alone' })
    } else if (e.type === 'start') {
      this.started = e
      this.set({ stage: 'lobby', peerOnline: true, peerName: e.names?.[e.side === 0 ? 1 : 0] ?? '', fighters: [e.fighters[e.side], e.fighters[e.side === 0 ? 1 : 0]] })
      // Вернулись посреди поединка: соперник уже играет и ждать готовности не будет.
      if (this.saved?.started) this.begin()
    } else if (e.type === 'peer') {
      this.set({ peerOnline: e.online })
    } else if (e.type === 'message') {
      if (e.message.t === 'ready') {
        this.set({ peerReady: true })
        if (this.state.ready && this.state.stage === 'lobby') this.begin()
        return
      }
      // Нажатия соперника в ожидании: он получил мою готовность и начал, а его «Готов» потерялся.
      if (this.state.stage === 'lobby' && this.state.ready) this.begin()
      this.match?.receive(e.message)
    } else if (e.type === 'error') {
      clearInterval(this.timer)
      this.forget()
      const { match } = this
      if (match && (e.code === 'peer_gone' || match.match.over)) {
        match.peerGone()
        this.set({ gone: true, peerOnline: false })
      } else this.set({ error: e.code })
    }
  }

  private begin(): void {
    const { side, seed, fighters } = this.started!
    const { client } = this
    const match = createOnlineMatch({ side, seed, fighters, send: client.send, resumed: this.saved?.started })
    this.match = match
    if (this.saved) {
      this.saved.started = true
      this.persist()
    }
    this.set({ stage: 'fight' })
    this.o.onFight({
      side,
      fighters,
      // Из общего seed: арена одна у обоих, не меняется после перезагрузки и не требует сообщений.
      arena: ARENAS[seed % ARENAS.length][0],
      get state() { return match.state },
      get bout() { return match.bout },
      get ended() { return match.ended },
      get match() { return match.match },
      tick: (take) => {
        match.setLink(client.linked)
        return match.update(tuning.DT, take).effects
      },
      next: () => {
        match.next()
        this.refresh()
      },
      leave: () => this.leave(),
    })
  }

  private set(patch: Partial<OnlineState>): void {
    const next = { ...this.state, ...patch }
    const same = (Object.keys(next) as (keyof OnlineState)[]).every((k) => String(next[k]) === String(this.state[k]))
    if (same) return
    this.state = next
    for (const fn of this.listeners) fn()
  }

  private persist(): void {
    try { this.o.storage?.setItem(KEY, JSON.stringify(this.saved)) } catch { /* без хранилища вернуться после перезагрузки нельзя */ }
  }

  private forget(): void {
    try { this.o.storage?.removeItem(KEY) } catch { /* и забывать нечего */ }
  }
}
