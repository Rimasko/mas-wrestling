/** 0 — игрок (ближний к камере), 1 — соперник. */
export type Side = 0 | 1
export type Dir = -1 | 0 | 1

/** Ввод за один тик. `jerk` и `step` — события, `pull` и `brace` — удержание. */
export interface Intent {
  pull: boolean
  brace: boolean
  jerk: boolean
  step: Dir
}

/** Множители бойца: 1 — как у всех, больше всегда лучше. */
export interface FighterStats {
  /** Сила тяги. */
  pull: number
  /** Урон рывка. */
  jerk: number
  /** Делит урон по хвату. */
  grip: number
  /** Делит потери баланса. */
  balance: number
  /** Делит расход сил. */
  stamina: number
  /** Скорость отдыха. */
  recovery: number
  /** Скорость шага. */
  step: number
}

export interface Fighter {
  stats: FighterStats
  /** Метры вдоль доски, ось общая для обоих бойцов. */
  x: number
  /** Смещение за последний тик. */
  dx: number
  stepDir: Dir
  stepLeft: number
  stepDur: number
  stepRun: boolean
  /** Направление предыдущего начатого шага, нужно для смены направления. */
  lastStepDir: Dir
  queued: Dir
  queuedRun: boolean
  lastTapDir: Dir
  sinceTap: number
  grip: number
  balance: number
  stamina: number
  staminaMax: number
  exhausted: boolean
  jerkCooldown: number
  /** Сколько ещё помнить нажатый рывок, пока идёт перезарядка. */
  jerkWant: number
  pulling: boolean
  bracing: boolean
}

export type Phase = 'ready' | 'live' | 'over'
export const END_REASONS = ['pulled', 'torn', 'fell', 'warnings', 'time'] as const
export type EndReason = (typeof END_REASONS)[number]

export type BoutEvent =
  | { type: 'go' }
  | { type: 'falseStart'; side: Side }
  | { type: 'jerk'; side: Side; damage: number }
  | { type: 'step'; side: Side; run: boolean }
  | { type: 'cut'; side: Side }
  | { type: 'edge'; side: Side }
  | { type: 'end'; winner: Side | null; reason: EndReason }

export interface BoutState {
  phase: Phase
  /** До старта — время с начала отсчёта, после «Чэ!» — время схватки. */
  t: number
  goAt: number
  /** До этого момента ввод на старте не считается (пауза после фальстарта). */
  lockUntil: number
  /** +1 — у бойца 0, −1 — у бойца 1. */
  mas: number
  fighters: [Fighter, Fighter]
  lead: Side | null
  warnings: [number, number]
  reacted: [boolean, boolean]
  prevPull: [boolean, boolean]
  winner: Side | null
  reason: EndReason | null
  /** Состояние генератора: числом, чтобы бой можно было скопировать и сравнить. */
  rng: number
}
