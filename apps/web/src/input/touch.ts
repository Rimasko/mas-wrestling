import type { Action, InputState } from './input.ts'

type Hit = (x: number, y: number) => Element | null

/** Кнопки `data-action` внутри `pad`. Палец может скользить с одной на другую. */
export function bindPad(
  pad: HTMLElement,
  input: InputState,
  hit: Hit = (x, y) => document.elementFromPoint(x, y),
): () => void {
  const active = new Map<number, Element | null>()

  const move = (id: number, x: number, y: number) => {
    const el = hit(x, y)?.closest('[data-action]') ?? null
    const next = el && pad.contains(el) ? el : null
    const prev = active.get(id) ?? null
    if (next === prev) return
    active.set(id, next)
    input.release(`p${id}`)
    if (prev && ![...active.values()].includes(prev)) prev.classList.remove('down')
    if (next) {
      next.classList.add('down')
      input.press((next as HTMLElement).dataset.action as Action, `p${id}`)
    }
  }
  const onDown = (e: PointerEvent) => {
    e.preventDefault()
    pad.setPointerCapture?.(e.pointerId)
    active.set(e.pointerId, null)
    move(e.pointerId, e.clientX, e.clientY)
  }
  const onMove = (e: PointerEvent) => {
    if (active.has(e.pointerId)) move(e.pointerId, e.clientX, e.clientY)
  }
  const onEnd = (e: PointerEvent) => {
    const prev = active.get(e.pointerId)
    active.delete(e.pointerId)
    if (prev && ![...active.values()].includes(prev)) prev.classList.remove('down')
    input.release(`p${e.pointerId}`)
  }
  const block = (e: Event) => e.preventDefault()

  pad.addEventListener('pointerdown', onDown)
  pad.addEventListener('pointermove', onMove)
  const ends = ['pointerup', 'pointercancel', 'lostpointercapture'] as const
  for (const type of ends) pad.addEventListener(type, onEnd)
  pad.addEventListener('contextmenu', block)
  return () => {
    pad.removeEventListener('pointerdown', onDown)
    pad.removeEventListener('pointermove', onMove)
    for (const type of ends) pad.removeEventListener(type, onEnd)
    pad.removeEventListener('contextmenu', block)
    for (const id of active.keys()) input.release(`p${id}`)
  }
}
