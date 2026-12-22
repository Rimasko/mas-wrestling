import type { Action, InputState } from './input.ts'

// По физическому месту клавиши, чтобы работала и русская раскладка.
const KEYS: Record<string, Action> = {
  KeyA: 'left', KeyD: 'right', ArrowLeft: 'left', ArrowRight: 'right', KeyJ: 'pull', KeyK: 'jerk', KeyL: 'brace',
}

export function bindKeyboard(target: Window, input: InputState): () => void {
  const down = (e: KeyboardEvent) => {
    const action = KEYS[e.code]
    if (!action || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    if (!e.repeat) input.press(action, e.code)
  }
  const up = (e: KeyboardEvent) => input.release(e.code)
  const clear = () => input.releaseAll()
  target.addEventListener('keydown', down)
  target.addEventListener('keyup', up)
  target.addEventListener('blur', clear)
  return () => {
    target.removeEventListener('keydown', down)
    target.removeEventListener('keyup', up)
    target.removeEventListener('blur', clear)
  }
}
