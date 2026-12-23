import { tuning } from 'bout'

const MAX_TICKS = 5
/** Дольше этого не копим и в сети: бой считается в тиках, а поток догоняющих сообщений сервер счёл бы за атаку. */
const CATCH_UP_TICKS = 30

export interface Loop {
  frame(nowMs: number): void
  pause(): void
  resume(): void
  readonly paused: boolean
  /** Для сети: отставание до полусекунды догоняется, чтобы не держать соперника. */
  catchUp: boolean
}

/** Фиксированный шаг логики при любой частоте экрана. Без `catchUp` пропущенное время не догоняется. */
export function createLoop(tick: () => void, render: (dt: number) => void): Loop {
  let last: number | null = null
  let acc = 0
  let paused = false
  let catchUp = false
  return {
    frame(nowMs) {
      const dt = last === null ? 0 : Math.max(0, (nowMs - last) / 1000)
      last = nowMs
      if (!paused) {
        acc = Math.min(acc + dt, CATCH_UP_TICKS * tuning.DT)
        let n = 0
        while (acc >= tuning.DT - 1e-6 && n < (catchUp ? CATCH_UP_TICKS : MAX_TICKS)) {
          tick()
          acc -= tuning.DT
          n++
        }
        if (!catchUp && acc >= tuning.DT) acc = 0
      }
      render(Math.min(dt, 0.1))
    },
    pause() {
      paused = true
    },
    resume() {
      if (!paused) return
      paused = false
      last = null
      acc = 0
    },
    get paused() {
      return paused
    },
    get catchUp() {
      return catchUp
    },
    set catchUp(on) {
      catchUp = on
    },
  }
}
