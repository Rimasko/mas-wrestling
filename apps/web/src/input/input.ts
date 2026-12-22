import type { Dir, Intent } from 'bout'

export type Action = 'left' | 'right' | 'pull' | 'jerk' | 'brace'

const MAX_QUEUED_STEPS = 2

/** Собирает касания и клавиши в ввод одного тика. */
export class InputState {
  private held = new Map<string, Action>()
  private steps: Dir[] = []
  private jerk = false

  press(action: Action, id: string): void {
    this.held.set(id, action)
    if (action === 'jerk') this.jerk = true
    if (action === 'left' || action === 'right') {
      if (this.steps.length < MAX_QUEUED_STEPS) this.steps.push(action === 'left' ? -1 : 1)
    }
  }

  release(id: string): void {
    this.held.delete(id)
  }

  releaseAll(): void {
    this.held.clear()
    this.steps = []
    this.jerk = false
  }

  holds(action: Action): boolean {
    return [...this.held.values()].includes(action)
  }

  take(): Intent {
    const intent: Intent = {
      pull: this.holds('pull'), brace: this.holds('brace'), jerk: this.jerk, step: this.steps.shift() ?? 0,
    }
    this.jerk = false
    return intent
  }
}
