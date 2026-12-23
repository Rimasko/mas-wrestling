import { useEffect, useState } from 'react'
import type { Game } from '../game.ts'

const PORTRAIT = '(orientation: portrait) and (max-width: 640px)'

/**
 * Всё, что прерывает бой: свёрнутая вкладка, потеря фокуса, вертикальный телефон.
 * `held` — игрока сейчас нет перед экраном, начинать бой рано.
 */
export function useInterrupts(game: Game) {
  const [portrait, setPortrait] = useState(() => matchMedia(PORTRAIT).matches)
  const [away, setAway] = useState(() => document.hidden)
  useEffect(() => {
    const leave = () => {
      setAway(true)
      game.pause()
    }
    const back = () => setAway(document.hidden)
    const hide = () => (document.hidden ? leave() : back())
    const query = matchMedia(PORTRAIT)
    const turn = () => {
      setPortrait(query.matches)
      if (query.matches) game.pause()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('blur', leave)
    window.addEventListener('focus', back)
    // Нажатие по странице — тоже знак, что игрок вернулся: focus приходит не везде.
    window.addEventListener('pointerdown', back)
    query.addEventListener('change', turn)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('blur', leave)
      window.removeEventListener('focus', back)
      window.removeEventListener('pointerdown', back)
      query.removeEventListener('change', turn)
    }
  }, [game])
  return { portrait, held: portrait || away }
}
