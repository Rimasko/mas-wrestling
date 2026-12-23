import { useSyncExternalStore } from 'react'
import { isTouch } from '../input/device.ts'

/** Safari на iPhone разворачивать страницу не умеет, встроенные браузеры приложений — тоже. */
export const canFullscreen = () => document.fullscreenEnabled === true

/** Открыта с экрана «Домой»: полос браузера уже нет. */
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** Кнопки не будет, но убрать полосы браузера всё же можно. */
export const needsHomeScreen = () => !canFullscreen() && isTouch() && !installed()

const subscribe = (fn: () => void) => {
  document.addEventListener('fullscreenchange', fn)
  return () => document.removeEventListener('fullscreenchange', fn)
}
/** Выйти можно и мимо кнопки — Esc или жестом, поэтому состояние спрашиваем у браузера. */
export const useFullscreen = () => useSyncExternalStore(subscribe, () => document.fullscreenElement !== null)

/** Звать прямо из обработчика нажатия: иначе браузер откажет. */
export async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) return await document.exitFullscreen()
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    // Поворот держит только Android; в типах TypeScript метода нет, на компьютере он отказывает.
    await (screen.orientation as { lock?: (to: string) => Promise<void> }).lock?.('landscape')
  } catch {
    // Отказ не мешает играть: экран просто останется прежним.
  }
}
