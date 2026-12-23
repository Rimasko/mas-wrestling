import { cloneBout, createBout, hashBout, tickBout } from 'bout'
import type { BoutEvent, BoutState, FighterStats, Intent, Side } from 'bout'
import { fromBits, holdBits, toBits } from './bits.ts'
import { MAX_BITS } from './protocol.ts'
import type { HashMessage, InMessage } from './protocol.ts'

/** Нажатие выполняется через 3 тика (50 мс) у обоих: пока дорога укладывается в это время, отката нет. */
export const INPUT_DELAY = 3
/** Дальше полсекунды не предсказываем: бой замирает и ждёт соперника. */
export const MAX_PREDICT = 30
export const HASH_EVERY = 60
/** Как часто (в вызовах `advance`) уходят нажатия: 30 сообщений в секунду. */
const SEND_EVERY = 2
/** Обогнавшее устройство пропускает один тик из стольких, пока не выровняется. */
const SKIP_EVERY = 8
/** Нажатия дальше этого от текущего тика — мусор, а не запас. */
const MAX_AHEAD = 600

export interface SessionOptions {
  side: Side
  /** Номер схватки: сообщения от другой схватки не принимаются. */
  bout: number
  seed: number
  warnings?: [number, number]
  stats?: [Readonly<FighterStats>, Readonly<FighterStats>]
  send(message: InMessage | HashMessage): void
}

export interface SessionEvents {
  /** Для звука и эффектов: сразу по предсказанию, без повторов после отката; часть может потом отмениться. `end` — только подтверждённый. */
  effects: BoutEvent[]
  /** Только то, что уже не изменится: по ним ведутся счёт и результат. */
  confirmed: BoutEvent[]
}

/** Одна схватка с откатом поверх `tickBout`. */
export function createSession(o: SessionOptions) {
  let state = createBout(o.seed, o.warnings, o.stats)
  let frame = 0
  /** Сколько тиков подтверждено. */
  let done = 0
  let final: BoutState | null = null
  let endFrame: number | null = null
  let calls = 0
  let stalled = false
  let desync = false
  let peerSeen = false

  // Первые тики пусты у обоих: раньше задержки нажать нечего.
  const local = new Map<number, number>()
  const remote = new Map<number, number>()
  for (let i = 0; i < INPUT_DELAY; i++) {
    local.set(i, 0)
    remote.set(i, 0)
  }
  /** Сколько тиков соперника есть подряд с начала. */
  let have = INPUT_DELAY
  let peerAck = INPUT_DELAY
  let peerFrame = 0
  let skew = 0

  /** Состояние перед тиком, чужие нажатия, с которыми он посчитан, и его события — до подтверждения. */
  const snapshots = new Map<number, BoutState>()
  const used = new Map<number, number>()
  const happened = new Map<number, BoutEvent[]>()
  const seen = new Set<string>()
  let out: SessionEvents = { effects: [], confirmed: [] }

  const myHashes = new Map<number, number>()
  const peerHashes = new Map<number, number>()

  const remoteAt = (f: number) => remote.get(f) ?? holdBits(remote.get(have - 1)!)

  function step(f: number): void {
    snapshots.set(f, cloneBout(state))
    const mine = local.get(f)!
    const theirs = remoteAt(f)
    used.set(f, theirs)
    const intents: [Intent, Intent] = o.side === 0 ? [fromBits(mine), fromBits(theirs)] : [fromBits(theirs), fromBits(mine)]
    const events = tickBout(state, intents)
    happened.set(f, events)
    for (const e of events) {
      // Конец схватки после отката часто сдвигается на соседний тик и прозвучал бы дважды.
      if (e.type === 'end') continue
      const key = `${f}:${e.type}:${'side' in e ? e.side : 'winner' in e ? e.winner : ''}`
      if (seen.has(key)) continue
      seen.add(key)
      out.effects.push(e)
    }
  }

  /** Если чужие нажатия оказались не такими, как предположили, пересчитывает с первого неверного тика. */
  function rollback(): void {
    if (endFrame !== null) return
    let f = done
    while (f < frame && used.get(f) === remoteAt(f)) f++
    if (f === frame) return
    state = cloneBout(snapshots.get(f)!)
    for (; f < frame; f++) step(f)
  }

  function compare(tick: number): void {
    const mine = myHashes.get(tick)
    const theirs = peerHashes.get(tick)
    if (mine === undefined || theirs === undefined) return
    if (mine !== theirs) desync = true
    myHashes.delete(tick)
    peerHashes.delete(tick)
  }

  function sendHash(tick: number, s: BoutState): void {
    const value = hashBout(s)
    myHashes.set(tick, value)
    o.send({ t: 'hash', bout: o.bout, tick, value })
    compare(tick)
  }

  /** Вызывается только после `rollback` или свежего `step`: иначе подтвердили бы предположение. */
  function confirm(): void {
    while (endFrame === null && done < Math.min(frame, have)) {
      const after = done + 1 < frame ? snapshots.get(done + 1)! : state
      const events = happened.get(done)!
      out.confirmed.push(...events)
      out.effects.push(...events.filter((e) => e.type === 'end'))
      const over = events.some((e) => e.type === 'end')
      if (over) {
        endFrame = done
        final = cloneBout(after)
        state = cloneBout(after)
      }
      if (over || (done + 1) % HASH_EVERY === 0) sendHash(done + 1, after)
      snapshots.delete(done)
      used.delete(done)
      happened.delete(done)
      done++
    }
  }

  function message(): InMessage {
    // Всё, что соперник ещё не подтвердил, уходит заново: после обрыва сервер сообщения не хранит.
    const bits: number[] = []
    for (let f = peerAck; bits.length < MAX_BITS && local.has(f); f++) bits.push(local.get(f)!)
    return { t: 'in', bout: o.bout, tick: peerAck, bits, ack: have, frame, adv: frame - peerFrame }
  }

  function receive(m: InMessage | HashMessage): void {
    if (m.bout !== o.bout) return
    peerSeen = true
    if (m.t === 'hash') {
      if (m.tick > frame + MAX_AHEAD || peerHashes.size > 32) return
      peerHashes.set(m.tick, m.value)
      compare(m.tick)
      return
    }
    if (m.tick + m.bits.length > frame + MAX_AHEAD) return
    // Уже принятый тик не переписывается: по нему мог быть подтверждён результат.
    m.bits.forEach((b, i) => {
      const f = m.tick + i
      if (f >= have && !remote.has(f)) remote.set(f, b)
    })
    while (remote.has(have)) have++
    // Подтвердить можно только то, что мы действительно отправляли.
    const ack = Math.min(m.ack, frame + INPUT_DELAY)
    if (ack > peerAck) {
      for (let f = peerAck; f < Math.min(ack, done); f++) local.delete(f)
      peerAck = ack
    }
    if (m.frame > peerFrame) {
      peerFrame = m.frame
      // Разница опережений не зависит от задержки связи, если она в обе стороны примерно равна.
      skew = skew * 0.8 + ((frame - m.frame - m.adv) / 2) * 0.2
    }
  }

  const flush = () => o.send(message())

  return {
    receive,
    flush,
    /** Один тик боя. `take` зовётся, только если тик действительно идёт: нажатия не теряются. */
    advance(take: () => Intent): boolean {
      if (endFrame !== null) return false
      rollback()
      calls++
      stalled = frame - have >= MAX_PREDICT
      let run = !stalled
      if (run && skew > 1 && calls % SKIP_EVERY === 0) run = false
      if (run) {
        local.set(frame + INPUT_DELAY, toBits(take()))
        step(frame)
        frame++
        confirm()
      }
      if (calls % SEND_EVERY === 0 || endFrame !== null) flush()
      return run
    },
    /** Учитывает пришедшее и отдаёт накопленные события. */
    drain(): SessionEvents {
      rollback()
      confirm()
      const events = out
      out = { effects: [], confirmed: [] }
      return events
    },
    /** Нужно ли сопернику ещё что-то от нас, чтобы подтвердить конец схватки. */
    owes: (m: InMessage) => m.bout === o.bout && endFrame !== null && m.ack <= endFrame,
    get state() {
      return state
    },
    /** Подтверждённое состояние конца схватки или `null`, пока она идёт. */
    get final() {
      return final
    },
    get frame() {
      return frame
    },
    get confirmedFrame() {
      return done
    },
    get stalled() {
      return stalled
    },
    get desync() {
      return desync
    },
    get peerSeen() {
      return peerSeen
    },
  }
}

export type Session = ReturnType<typeof createSession>
