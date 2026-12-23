import { createMatch, FIGHTERS, recordBout, tuning } from 'bout'
import type { FighterId, FighterStats, Intent, MatchState, Side } from 'bout'
import type { MatchSnapshot, NextMessage, PeerMessage } from './protocol.ts'
import { createSession, INPUT_DELAY } from './session.ts'
import type { Session, SessionEvents } from './session.ts'

/** Нет данных столько секунд — схватка переигрывается, во второй раз поединок за оставшимся. */
export const DROP_TIMEOUT = 10
const MAX_TICKS = 10
/** Больше этого времени не копим: догонять нечего, общее время боя считается в тиках. */
const MAX_BACKLOG = 0.5
const RESEND = 0.5

export interface OnlineMatchOptions {
  side: Side
  /** Seed комнаты из `start`. */
  seed: number
  fighters: [FighterId, FighterId]
  send(message: PeerMessage): void
  /** Страница перезагружена посреди поединка: счёт надо спросить у соперника. */
  resumed?: boolean
}

/** Поединок до двух побед: счёт ведётся у обоих из одних подтверждённых событий. */
export function createOnlineMatch(o: OnlineMatchOptions) {
  const stats: [FighterStats, FighterStats] = [FIGHTERS[o.fighters[0]].stats, FIGHTERS[o.fighters[1]].stats]
  let match: MatchState = createMatch()
  let bout = 0
  let recorded = false
  let previous: Session | null = null
  let session = start(0)
  let wants = false
  let peerWants = false
  let dropouts = 0
  let forfeited = false
  /** Своё решение о переигровке или победе, которое соперник, возможно, ещё не получил. */
  let decision: NextMessage | null = null
  let linked = true
  /** Получали ли мы хоть раз нажатия соперника. Перезагрузивший страницу ждёт чужого решения, а не объявляет своё. */
  let synced = false
  let stall = 0
  let acc = 0
  let clock = 0
  let sentAt = 0
  let desync = false
  let asking = o.resumed ?? false

  function start(n: number): Session {
    // Следующий seed выводится из общего: договариваться о нём по сети не нужно.
    return createSession({ side: o.side, bout: n, seed: (o.seed + n * 7919) >>> 0, warnings: match.warnings, stats, send: o.send })
  }

  function begin(n: number): void {
    if (match.over) match = createMatch()
    previous = session
    bout = n
    session = start(n)
    recorded = false
    wants = peerWants = false
    stall = acc = 0
  }

  function announce(message: NextMessage): void {
    sentAt = clock
    o.send(message)
  }

  function maybeNext(): void {
    if (!wants || !peerWants) return
    decision = null
    begin(bout + 1)
  }

  function win(side: Side | null): void {
    match = { ...match, over: true, winner: side }
    forfeited = true
  }

  function snapshot(): MatchSnapshot {
    const { score, round, warnings, over, winner } = match
    return over ? { score, round, warnings, winner } : { score, round, warnings }
  }

  /** Моя схватка доиграна, а соперник об этом не знает. */
  const tell = () => announce({ t: 'next', bout, reason: 'sync', state: snapshot() })

  function onSync(m: NextMessage): void {
    const { state } = m
    if (!state) {
      // Посреди схватки ответа нет: вернувшегося дождётся обычная переигровка.
      if (recorded && !forfeited) tell()
      return
    }
    // Без перезагрузки отстать можно ровно на одну схватку: её конец до нас не дошёл.
    if (!asking && (recorded || state.round !== match.round + 1)) {
      if (decision) announce(decision)
      return
    }
    match = { ...createMatch(), score: [...state.score], round: state.round, warnings: [...state.warnings] }
    if (state.winner !== undefined) match = { ...match, over: true, winner: state.winner }
    previous = null
    bout = m.bout
    session = start(bout)
    recorded = true
    asking = forfeited = peerWants = false
    decision = null
    stall = acc = 0
    // Итога у нас нет, показывать нечего: сразу готовы к следующей.
    wants = !match.over
    if (wants) announce({ t: 'next', bout: bout + 1, reason: 'next' })
  }

  /** Соперник молчит, а сервер считает его на связи (свёрнутая вкладка). */
  function timeout(): void {
    stall = 0
    dropouts++
    if (dropouts > 1) {
      bout++
      win(o.side)
      decision = { t: 'next', bout, reason: 'forfeit' }
    } else {
      // Через номер: если соперник эту схватку уже доиграл и переигровку отклонит,
      // нажатия из неё не примут за начало следующей.
      begin(bout + 2)
      decision = { t: 'next', bout, reason: 'replay', state: snapshot() }
    }
    announce(decision)
  }

  function onNext(m: NextMessage): void {
    if (m.reason === 'next') {
      if (m.bout !== bout + 1) return
      peerWants = true
      maybeNext()
      return
    }
    if (m.reason === 'sync') return onSync(m)
    if (m.reason === 'forfeit') {
      // Оба объявили друг друга пропавшими — победителя нет.
      if (forfeited) {
        if (m.bout === bout && match.winner === o.side) win(null)
      } else if (match.over) {
        tell()
      } else if (m.bout > bout) {
        bout = m.bout
        win(o.side === 0 ? 1 : 0)
      }
      return
    }
    // Счёт с меньшим числом сыгранных схваток стёр бы уже подтверждённый результат.
    if (forfeited || m.bout <= bout || !m.state) return
    // После конца поединка принимаем только начало нового, на который сами согласились.
    if (match.over ? !wants || m.state.round > 0 : m.state.round < match.round) return tell()
    asking = false
    match = { ...createMatch(), score: [...m.state.score], round: m.state.round, warnings: [...m.state.warnings] }
    dropouts++
    decision = null
    begin(m.bout)
  }

  function settle(): SessionEvents {
    const events = session.drain()
    const final = session.final
    if (final && !recorded) {
      recorded = true
      recordBout(match, final)
    }
    desync ||= session.desync || (previous?.desync ?? false)
    return events
  }

  return {
    receive(m: PeerMessage): void {
      // Готовность — дело комнаты: повтор, дошедший уже в бою, ничего не значит.
      if (m.t === 'ready') return
      if (m.t === 'next') return onNext(m)
      // Соперник уже играет следующую схватку — значит, готов, даже если его `next` потерялся.
      if (m.bout === bout + 1 && recorded && !forfeited) {
        peerWants = true
        maybeNext()
      }
      if (m.bout === bout && !forfeited) {
        session.receive(m)
        if (m.t === 'in' && session.owes(m)) session.flush()
      } else if (m.bout === bout - 1) {
        previous?.receive(m)
        if (m.t === 'in' && previous?.owes(m)) previous.flush()
      }
      if (m.t === 'in' && m.bout < bout && decision && (forfeited || !session.peerSeen) && clock - sentAt >= RESEND) announce(decision)
      // Соперник ушёл в переигровку, которую мы отклонили: наш счёт до него не дошёл.
      if (m.t === 'in' && m.bout > bout + 1 && recorded && !forfeited && clock - sentAt >= RESEND) tell()
    },
    /** `dt` — прошедшие секунды; вызывать каждый кадр и во время паузы между схватками. */
    update(dt: number, take: () => Intent): SessionEvents {
      clock += dt
      if (!forfeited && !recorded) {
        acc = Math.min(acc + dt, MAX_BACKLOG)
        for (let n = 0; n < MAX_TICKS && acc >= tuning.DT - 1e-6; n++) {
          session.advance(take)
          acc -= tuning.DT
        }
      }
      const events = settle()
      if (forfeited) return events
      if (wants && clock - sentAt >= RESEND) announce({ t: 'next', bout: bout + 1, reason: 'next' })
      // Долгий кадр — это пропадали мы сами, а не соперник, поэтому он считается коротким.
      synced ||= session.confirmedFrame > INPUT_DELAY
      if (synced) asking = false
      if (asking && clock - sentAt >= RESEND) announce({ t: 'next', bout, reason: 'sync' })
      if (!session.stalled || recorded) stall = 0
      else if (linked && synced) stall += Math.min(dt, 0.25)
      if (stall >= DROP_TIMEOUT) timeout()
      return events
    },
    /** Готов к следующей схватке (после конца поединка — к новому). */
    next(): void {
      if (forfeited || !recorded || wants) return
      wants = true
      announce({ t: 'next', bout: bout + 1, reason: 'next' })
      maybeNext()
    },
    /** Оба ли на связи с сервером: пока нет, срок ожидания отсчитывает сервер. */
    setLink(up: boolean): void {
      linked = up
    },
    /** Сервер прислал `peer_gone`: соперник не вернулся. */
    peerGone(): void {
      if (!match.over) win(o.side)
    },
    /** Живое предсказанное состояние для показа; результат берётся только из `match`. */
    get state() {
      return session.state
    },
    get match() {
      return match
    },
    get bout() {
      return bout
    },
    /** Схватка подтверждённо закончена. */
    get ended() {
      return recorded
    },
    get wantsNext() {
      return wants
    },
    /** Бой замер: нет данных соперника. */
    get waiting() {
      // Вернувшийся на доигранную схватку итога не видит — он просто ждёт следующую.
      return !forfeited && (recorded ? !session.final && !match.over : session.stalled)
    },
    get desync() {
      return desync
    },
    get frame() {
      return session.frame
    },
  }
}

export type OnlineMatch = ReturnType<typeof createOnlineMatch>
