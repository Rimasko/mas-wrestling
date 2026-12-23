/** Экраном управляют пальцами. Ноутбук с сенсорным экраном узнаём только по первому касанию. */
let touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const listeners = new Set<() => void>()

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => {
    if (touch || e.pointerType !== 'touch') return
    touch = true
    for (const fn of listeners) fn()
  }, true)
}

export const isTouch = () => touch
export const onTouchChange = (fn: () => void) => {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
