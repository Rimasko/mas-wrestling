import { useEffect, useState } from 'react'
import type { Game } from '../game.ts'

/**
 * Всё, что прерывает бой: свёрнутая вкладка, потеря фокуса.
 * `held` — игрока сейчас нет перед экраном, начинать бой рано.
 */
export function useInterrupts(game: Game) {
  const [away, setAway] = useState(() => document.hidden)
  useEffect(() => {
    const leave = () => {
      setAway(true)
      game.pause()
    }
    const back = () => setAway(document.hidden)
    const hide = () => (document.hidden ? leave() : back())
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('blur', leave)
    window.addEventListener('focus', back)
    // Нажатие по странице — тоже знак, что игрок вернулся: focus приходит не везде.
    window.addEventListener('pointerdown', back)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('blur', leave)
      window.removeEventListener('focus', back)
      window.removeEventListener('pointerdown', back)
    }
  }, [game])
  return { held: away }
}
