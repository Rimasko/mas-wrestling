import * as T from './tuning.ts'
import type { Dir, Fighter } from './types.ts'

const clamp = (v: number, max = 100) => Math.max(0, Math.min(max, v))

export const isStepping = (f: Fighter) => f.stepLeft > 0

export function pullForce(f: Fighter, isLead: boolean, offset: number): number {
  let force = f.pulling ? T.FORCE_PULL : f.bracing ? T.FORCE_BRACE : T.FORCE_IDLE
  if (isStepping(f)) force *= T.FORCE_STEP_MULT
  if (isLead) force *= 1 + T.FORCE_LEAD_PER_M * offset
  force *= T.FORCE_TIRED_FLOOR + (1 - T.FORCE_TIRED_FLOOR) * (f.stamina / 100)
  if (f.exhausted) force *= T.FORCE_EXHAUSTED_MULT
  return force
}

export const canJerk = (f: Fighter) => f.jerkCooldown <= 0 && !f.exhausted && f.stamina >= T.COST_JERK

/** Урон хвату; 0, если рывок сейчас недоступен. */
export function applyJerk(from: Fighter, to: Fighter, ramp = 1): number {
  if (!canJerk(from)) return 0
  let damage = T.JERK_DAMAGE * ramp
  if (to.bracing) {
    damage *= T.JERK_VS_BRACE
    from.balance = clamp(from.balance - T.JERK_WHIFF)
  } else if (isStepping(to)) damage *= T.JERK_VS_STEP
  if (to.exhausted) damage *= T.JERK_VS_EXHAUSTED
  from.jerkCooldown = T.JERK_COOLDOWN
  spend(from, T.COST_JERK)
  to.grip = clamp(to.grip - damage)
  return damage
}

/** Ведущий резко сменил направление: сбивает того, кто ещё шагает в прежнюю сторону. */
export function applyCut(chaser: Fighter, newDir: Dir): boolean {
  if (!isStepping(chaser) || chaser.stepDir !== -newDir) return false
  chaser.balance = clamp(chaser.balance - T.CUT_DAMAGE)
  return true
}

export function spend(f: Fighter, amount: number): void {
  f.stamina = clamp(f.stamina - amount, f.staminaMax)
}

export interface VitalsContext {
  oppHasLead: boolean
  oppPulling: boolean
  offset: number
  /** Множитель нарастания боя, 1 на старте. */
  ramp?: number
}

export const rampAt = (t: number) => 1 + t / T.RAMP_SECONDS

export function updateVitals(f: Fighter, ctx: VitalsContext, dt: number): void {
  f.jerkCooldown = Math.max(0, f.jerkCooldown - dt)

  let balance = 0
  if (ctx.oppHasLead) {
    balance -= T.BALANCE_DRAIN_PER_M * ctx.offset * (ctx.oppPulling ? T.BALANCE_PULL_MULT : 1) * (ctx.ramp ?? 1)
  } else if (ctx.offset < T.LEAD_MIN) {
    balance += T.BALANCE_REGEN
  }
  if (f.bracing) balance += T.BALANCE_BRACE
  // Ноль — это уже поражение, восстановление его не отменяет.
  if (f.balance > 0) f.balance = clamp(f.balance + balance * dt)

  f.staminaMax = Math.max(T.STAMINA_MAX_FLOOR, f.staminaMax - T.STAMINA_MAX_DECAY * dt)
  const stamina = f.pulling ? -T.COST_PULL : f.bracing ? T.STAMINA_BRACE : isStepping(f) ? 0 : T.STAMINA_IDLE
  const wasEmpty = f.stamina <= 0
  f.stamina = clamp(f.stamina + stamina * dt, f.staminaMax)
  if (wasEmpty || f.stamina <= 0) f.exhausted = true
  else if (f.stamina >= T.EXHAUSTED_UNTIL) f.exhausted = false

  if (f.grip > 0) {
    const grip = !f.pulling ? T.GRIP_REGEN : ctx.oppPulling ? -T.GRIP_TENSION : 0
    f.grip = clamp(f.grip + grip * dt)
  }
}
