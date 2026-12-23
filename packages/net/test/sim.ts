import { createAi, createRng } from 'bout'
import type { BoutEvent, FighterId, Intent, Side } from 'bout'
import { createOnlineMatch, parseMessage } from '../src/index.ts'
import type { PeerMessage } from '../src/index.ts'

export interface LinkOptions {
  /** Задержка в одну сторону и дрожание, в тиках. Дрожание переставляет сообщения местами. */
  latency: number
  jitter: number
  /** Доля потерянных сообщений. */
  loss?: number
}

/** Два устройства и канал между ними. Сообщения идут строкой и разбираются, как настоящие. */
export function createPair(seed: number, link: LinkOptions, fighters: [FighterId, FighterId] = ['ayaal', 'dyuluur'], noisy = true) {
  const rng = createRng(seed ^ 0x5eed)
  let now = 0
  let queue: { at: number; to: Side; text: string }[] = []
  /** Отрезанные: сообщения от них и к ним пропадают. */
  const cut = [false, false]
  /** Односторонний обрыв: пропадает только то, что отправил он. */
  const mute = [false, false]

  const sides = ([0, 1] as const).map((side) => {
    const create = (resumed = false) => createOnlineMatch({
      side, seed, fighters, resumed,
      send: (m: PeerMessage) => {
        if (cut[0] || cut[1] || mute[side] || rng() < (link.loss ?? 0)) return
        const at = now + Math.max(0, Math.round(link.latency + (rng() * 2 - 1) * link.jitter))
        queue.push({ at, to: side === 0 ? 1 : 0, text: JSON.stringify(m) })
      },
    })
    let match = create()
    const ai = createAi(side, 'hard', seed * 2 + side + 1)
    const noise = createRng(seed * 31 + side)
    const taken: Intent[][] = []
    const effects: BoutEvent[][] = []
    const confirmed: BoutEvent[][] = []
    const take = (): Intent => {
      const intent = { ...ai.decide(match.state) }
      // Неожиданные нажатия, чтобы предсказание ошибалось, в том числе ранние рывки на старте.
      if (noisy && noise() < (match.state.phase === 'live' ? 0.08 : 0.004)) intent.step = noise() < 0.5 ? -1 : 1
      if (noisy && noise() < 0.003) intent.jerk = true
      ;(taken[match.bout] ??= []).push(intent)
      return intent
    }
    return {
      get match() {
        return match
      },
      /** Как перезагрузка страницы: тот же игрок, но всё забыто. */
      reload() {
        match = create(true)
      },
      take, taken, effects, confirmed,
    }
  })

  return {
    sides,
    cut,
    mute,
    get now() {
      return now
    },
    /** Один кадр длиной в тик. `skip` — устройства, у которых кадры стоят. */
    step(skip: boolean[] = [false, false], dt = 1 / 60): void {
      now++
      const due = queue.filter((q) => q.at <= now)
      queue = queue.filter((q) => q.at > now)
      for (const q of due) sides[q.to].match.receive(parseMessage(q.text) as PeerMessage)
      for (const i of [0, 1] as const) {
        if (skip[i]) continue
        const { match, take, effects, confirmed } = sides[i]
        const events = match.update(dt, take)
        ;(effects[match.bout] ??= []).push(...events.effects)
        ;(confirmed[match.bout] ??= []).push(...events.confirmed)
      }
    },
  }
}
