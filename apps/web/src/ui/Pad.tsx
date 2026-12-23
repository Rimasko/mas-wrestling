import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { canJerk } from 'bout'
import type { Game } from '../game.ts'
import { isTouch, onTouchChange } from '../input/device.ts'
import type { Action } from '../input/input.ts'
import { bindPad } from '../input/touch.ts'
import { LOW } from './Hud.tsx'

const ICONS: Record<Action, ReactNode> = {
  left: <path d="M30 9L15 24L30 39" strokeWidth="7" />,
  right: <path d="M18 9L33 24L18 39" strokeWidth="7" />,
  pull: <><path d="M6 11H42" strokeWidth="8" /><path d="M24 21V41M14 32L24 42L34 32" /></>,
  jerk: <path d="M27 4L10 27H22L19 44L38 19H26Z" fill="currentColor" strokeWidth="2" />,
  brace: <path d="M24 5L40 11V24C40 34 33 40 24 44C15 40 8 34 8 24V11ZM24 14V34" />,
}
const BUTTONS: [Action, string, string][] = [
  ['left', 'Шаг влево', 'A'], ['right', 'Шаг вправо', 'D'], ['pull', 'Тяга', 'J'], ['jerk', 'Рывок', 'K'], ['brace', 'Упор', 'L'],
]

/** Под пальцы — круги по краям, под клавиатуру — строка клавиш внизу. Кнопки одни и те же. */
export function Pad({ game }: { game: Game }) {
  const ref = useRef<HTMLDivElement>(null)
  const touch = useSyncExternalStore(onTouchChange, isTouch)
  useEffect(() => bindPad(ref.current!, game.input), [game])

  useEffect(() => {
    const pull = ref.current!.querySelector<HTMLElement>('[data-action="pull"]')!
    const jerk = ref.current!.querySelector<HTMLElement>('[data-action="jerk"]')!
    let raf = 0
    const draw = () => {
      const me = game.getSnapshot().bout.fighters[0]
      pull.style.setProperty('--left', `${Math.round(me.stamina)}%`)
      pull.classList.toggle('low', me.stamina < LOW)
      jerk.classList.toggle('off', !canJerk(me))
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [game])

  return (
    <div className={`pad ${touch ? 'touch' : 'keys'}`} ref={ref}>
      {BUTTONS.map(([action, label, key]) => (
        <button key={action} type="button" tabIndex={-1} data-action={action} aria-label={label}>
          <svg viewBox="0 0 48 48" aria-hidden="true">{ICONS[action]}</svg>
          {action !== 'left' && action !== 'right' && <span>{label}</span>}
          {!touch && <kbd>{key}</kbd>}
        </button>
      ))}
    </div>
  )
}
