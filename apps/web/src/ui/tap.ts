import type { PointerEvent } from 'react'

/** Браузер не шлёт click для второго пальца, поэтому для него срабатываем на отпускание. */
export const tap = (action: () => void) => ({
  onClick: action,
  onPointerUp: (e: PointerEvent) => {
    if (!e.isPrimary) action()
  },
})
