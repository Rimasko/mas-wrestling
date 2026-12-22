/** Все числа баланса. Меняются здесь и проверяются командой `pnpm balance`. */
export const DT = 1 / 60

// Движение по доске: метры и секунды
export const BOARD_HALF = 0.8
export const STEP_LEN = 0.16
export const STEP_TIME = 0.22
export const RUN_STEP_TIME = 0.14
export const RUN_TAP_WINDOW = 0.3
export const LEAD_MIN = 0.12
export const EXHAUSTED_STEP_MULT = 1.6

// Сила
export const FORCE_PULL = 1
export const FORCE_BRACE = 0.6
export const FORCE_IDLE = 0.3
export const FORCE_STEP_MULT = 0.6
export const FORCE_LEAD_PER_M = 1.6
export const FORCE_EXHAUSTED_MULT = 0.5
export const MAS_SPEED = 0.12

// Рывок
export const JERK_DAMAGE = 12
export const JERK_VS_STEP = 2
export const JERK_VS_BRACE = 0.3
export const JERK_VS_EXHAUSTED = 1.5
export const JERK_COOLDOWN = 0.8
/** Сразу после рывка упор не держит. */
export const JERK_OPEN = 0.25

// Баланс, единиц в секунду
export const BALANCE_DRAIN_PER_M = 40
export const BALANCE_PULL_MULT = 1.5
export const BALANCE_REGEN = 12
export const BALANCE_BRACE = 20
export const CUT_DAMAGE = 18
export const EDGE_DAMAGE = 10

// Выносливость
export const COST_PULL = 8
export const COST_STEP = 4
export const COST_RUN = 8
export const COST_JERK = 12
export const STAMINA_IDLE = 6
export const STAMINA_BRACE = 14
export const STAMINA_MAX_DECAY = 1
export const STAMINA_MAX_FLOOR = 60
export const EXHAUSTED_UNTIL = 20

export const GRIP_REGEN = 2

// Старт и лимиты
export const GO_MIN = 1.2
export const GO_MAX = 2.8
export const FALSE_START_LOCK = 0.6
export const REACTION_WINDOW = 0.5
export const REACTION_BONUS = 0.15
export const TIME_LIMIT = 60
