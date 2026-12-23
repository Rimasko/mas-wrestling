import type { BoutEvent, BoutState, FighterId } from 'bout'
import type { ArenaId } from '../scene/arenas/index.ts'
import type { Mixer, SoundId } from './mixer.ts'
import { VOICES } from './voices.ts'

/** Решает, что и когда звучит. Web Audio не знает: этим занят микшер. */
export interface Soundtrack {
  onEvent(e: BoutEvent, s: BoutState): void
  onFrame(s: BoutState, dt: number): void
  /** Кто борется: [свой, соперник] — у каждого бойца свой голос. */
  setFighters(pair: readonly [FighterId, FighterId]): void
  setArena(id: ArenaId): void
  /** В меню фон арены тише. */
  setMenu(on: boolean): void
}

const MENU_LEVEL = 0.5
const LOSE_CHEER = 0.45
const TORN_FALL = 0.35
const CREAK = [1.4, 2.8]
const CREAK_MAS = 0.35
const BREATH = 2.6

export function createSoundtrack(mixer: Pick<Mixer, 'play' | 'ambience'>, random: () => number = Math.random): Soundtrack {
  let arena: ArenaId | null = null
  let menu = false
  let voices = [VOICES.ayaal, VOICES.dyuluur]
  /** Сколько осталось до падения после вырванного маса; меньше нуля — не ждём. */
  let fall = -1
  let creak: number | null = null
  const breath = [0, 0]
  let whistled: { s: BoutState; t: number } | null = null

  /** Эффект с разбросом тона ±5 %, чтобы повторы не звучали одинаково. */
  const hit = (id: SoundId, gain = 1, rate = 1) => mixer.play(id, { gain, rate: rate * (0.95 + random() * 0.1) })
  const whistle = (s: BoutState) => {
    // Второе предупреждение приходит вместе с концом схватки: свисток один.
    if (whistled?.s === s && whistled.t === s.t) return
    whistled = { s, t: s.t }
    mixer.play('whistle')
  }
  const ambience = () => {
    if (arena) mixer.ambience(`amb_${arena}`, menu ? MENU_LEVEL : 1)
  }

  return {
    onEvent(e, s) {
      switch (e.type) {
        case 'go':
          mixer.play('che')
          break
        case 'falseStart':
          whistle(s)
          break
        case 'jerk': {
          const { bracing, stepLeft } = s.fighters[e.side === 0 ? 1 : 0]
          hit(bracing ? 'jerk_block' : stepLeft > 0 ? 'jerk_heavy' : 'jerk_hit')
          hit(voices[e.side].effort, 1, voices[e.side].effortPitch)
          break
        }
        case 'step':
          hit('step', e.run ? 0.6 : 1, e.run ? 1.12 : 1)
          break
        case 'end':
          if (e.reason === 'pulled') hit('drag')
          if (e.reason === 'fell') hit('fall')
          if (e.reason === 'torn') {
            hit('mas_torn')
            fall = TORN_FALL
          }
          if (e.reason === 'warnings') whistle(s)
          if (arena && e.winner !== null && e.reason !== 'time') {
            mixer.play(`cheer_${arena}`, { gain: e.winner === 0 ? 1 : LOSE_CHEER })
          }
          break
      }
    },
    onFrame(s, dt) {
      // Ушли в меню или начали новую схватку — отложенное падение уже не нужно.
      if (s.phase !== 'over') fall = -1
      if (s.phase !== 'live') {
        creak = null
        breath.fill(0)
      }
      if (dt <= 0) return
      if (fall >= 0) {
        fall -= dt
        if (fall <= 0) {
          fall = -1
          hit('fall')
        }
      }
      if (s.phase !== 'live') return
      const [a, b] = s.fighters
      const strain = Math.abs(s.mas)
      if ((a.pulling && b.pulling) || strain > CREAK_MAS) {
        const pause = () => CREAK[0] + random() * (CREAK[1] - CREAK[0])
        // Отсчёт копится и между короткими передышками: тяга идёт рывками.
        creak = (creak ?? pause()) - dt
        if (creak <= 1e-9) {
          hit('board_creak', 0.35 + 0.65 * strain)
          creak = pause()
        }
      }
      s.fighters.forEach((f, side) => {
        if (!f.exhausted) {
          breath[side] = 0
          return
        }
        breath[side] -= dt
        if (breath[side] <= 1e-9) {
          hit('breath_tired', 1, voices[side].breathPitch)
          breath[side] = BREATH
        }
      })
    },
    setFighters(pair) {
      voices = pair.map((id) => VOICES[id])
    },
    setArena(id) {
      arena = id
      ambience()
    },
    setMenu(on) {
      menu = on
      ambience()
    },
  }
}
