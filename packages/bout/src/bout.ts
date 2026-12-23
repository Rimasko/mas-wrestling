import { newFighter, updateFeet, updateLead } from './footwork.ts'
import { applyCut, applyJerk, canJerk, loseBalance, pullForce, rampAt, spend, updateVitals } from './forces.ts'
import { rngNext, rngValue } from './rng.ts'
import * as T from './tuning.ts'
import type { BoutEvent, BoutState, EndReason, FighterStats, Intent, Side } from './types.ts'

const SIDES: readonly Side[] = [0, 1]
const other = (side: Side): Side => (side === 0 ? 1 : 0)

/** `stats` — характеристики бойцов по сторонам; без них оба обычные. */
export function createBout(
  seed: number,
  warnings: [number, number] = [0, 0],
  stats?: [Readonly<FighterStats>, Readonly<FighterStats>],
): BoutState {
  const s: BoutState = {
    phase: 'ready', t: 0, goAt: 0, lockUntil: 0, mas: 0,
    fighters: [newFighter(stats?.[0]), newFighter(stats?.[1])], lead: null,
    warnings: [...warnings], reacted: [false, false], prevPull: [true, true],
    winner: null, reason: null, rng: seed >>> 0,
  }
  s.goAt = goDelay(s)
  return s
}

/** Задержка до «Чэ!»; продвигает генератор боя. */
function goDelay(s: BoutState): number {
  s.rng = rngNext(s.rng)
  return T.GO_MIN + rngValue(s.rng) * (T.GO_MAX - T.GO_MIN)
}

/** Один тик, всегда 1/60 с. */
export function tickBout(s: BoutState, intents: [Intent, Intent]): BoutEvent[] {
  if (s.phase === 'over') return []
  const events: BoutEvent[] = []
  s.t += T.DT
  const pressed = SIDES.map((i) => {
    const { pull, jerk, step } = intents[i]
    const fresh = jerk || step !== 0 || (pull && !s.prevPull[i])
    s.prevPull[i] = pull
    return fresh
  })
  if (s.phase === 'ready') tickReady(s, intents, events)
  else tickLive(s, intents, pressed, events)
  return events
}

function tickReady(s: BoutState, intents: [Intent, Intent], events: BoutEvent[]): void {
  if (s.t < s.lockUntil) return
  // Пальцы можно заранее положить на «Тягу» и «Упор»: фальстарт — только шаг или рывок.
  const early = SIDES.filter((i) => intents[i].jerk || intents[i].step !== 0)
  if (early.length > 0) {
    for (const side of early) {
      s.warnings[side]++
      events.push({ type: 'falseStart', side })
    }
    const out = SIDES.filter((i) => s.warnings[i] >= 2)
    if (out.length > 0) {
      finish(s, out.length === 2 ? null : other(out[0]), 'warnings', events)
      return
    }
    s.lockUntil = s.t + T.FALSE_START_LOCK
    s.goAt = s.t + goDelay(s)
    return
  }
  if (s.t >= s.goAt) {
    s.phase = 'live'
    s.t = 0
    events.push({ type: 'go' })
  }
}

function tickLive(s: BoutState, intents: [Intent, Intent], pressed: boolean[], events: BoutEvent[]): void {
  const { fighters } = s
  const ramp = rampAt(s.t)
  const prevOffset = Math.abs(fighters[0].x - fighters[1].x)

  const fires = [false, false]
  for (const i of SIDES) {
    const f = fighters[i]
    if (pressed[i] && !s.reacted[i]) {
      s.reacted[i] = true
      const bonus = T.REACTION_BONUS * Math.max(0, 1 - s.t / T.REACTION_WINDOW)
      s.mas += i === 0 ? bonus : -bonus
    }
    f.jerkWant = intents[i].jerk ? T.JERK_BUFFER : Math.max(0, f.jerkWant - T.DT)
    fires[i] = f.jerkWant > 0 && canJerk(f)
    const open = fires[i] || f.jerkCooldown > T.JERK_COOLDOWN - T.JERK_OPEN
    f.bracing = intents[i].brace && !open
    f.pulling = intents[i].pull && !intents[i].brace
  }

  // Ноги обоих, и только потом обман: иначе боец 1 видел бы уже сдвинутого соперника, а боец 0 — ещё нет.
  const turned = SIDES.map((i) => {
    const f = fighters[i]
    const { started, hitEdge } = updateFeet(f, intents[i].step, T.DT)
    if (hitEdge) {
      loseBalance(f, T.EDGE_DAMAGE)
      events.push({ type: 'edge', side: i })
    }
    if (!started) return false
    spend(f, f.stepRun ? T.COST_RUN : T.COST_STEP)
    events.push({ type: 'step', side: i, run: f.stepRun })
    return f.lastStepDir === -f.stepDir
  })
  for (const i of SIDES) {
    if (turned[i] && s.lead === i && applyCut(fighters[other(i)], fighters[i].stepDir)) events.push({ type: 'cut', side: i })
  }
  s.lead = updateLead(s.lead, fighters[0], fighters[1], prevOffset)
  const offset = Math.abs(fighters[0].x - fighters[1].x)

  // Рывки
  for (const i of SIDES) {
    if (!fires[i]) continue
    fighters[i].jerkWant = 0
    const damage = applyJerk(fighters[i], fighters[other(i)], ramp)
    if (damage > 0) events.push({ type: 'jerk', side: i, damage })
  }

  // Мас
  const force = SIDES.map((i) => pullForce(fighters[i], s.lead === i, offset))
  s.mas = Math.max(-1, Math.min(1, s.mas + (force[0] - force[1]) * T.MAS_SPEED * ramp * T.DT))

  for (const i of SIDES) {
    const opp = other(i)
    updateVitals(fighters[i], { oppHasLead: s.lead === opp, oppPulling: fighters[opp].pulling, offset, ramp }, T.DT)
  }
  checkEnd(s, events)
}

function checkEnd(s: BoutState, events: BoutEvent[]): void {
  const lossOf = (side: Side): EndReason | null => {
    const f = s.fighters[side]
    if (side === 0 ? s.mas <= -1 : s.mas >= 1) return 'pulled'
    if (f.grip <= 0) return 'torn'
    if (f.balance <= 0) return 'fell'
    return null
  }
  const a = lossOf(0)
  const b = lossOf(1)
  if (a && b) finish(s, null, a, events)
  else if (a) finish(s, 1, a, events)
  else if (b) finish(s, 0, b, events)
  else if (s.t >= T.TIME_LIMIT) finish(s, null, 'time', events)
}

function finish(s: BoutState, winner: Side | null, reason: EndReason, events: BoutEvent[]): void {
  s.phase = 'over'
  s.winner = winner
  s.reason = reason
  events.push({ type: 'end', winner, reason })
}
