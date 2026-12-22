import { useEffect, useRef } from 'react'
import type { Game } from '../game.ts'
import { bindPad } from '../input/touch.ts'

export function Pad({ game }: { game: Game }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => bindPad(ref.current!, game.input), [game])
  return (
    <div className="pad" ref={ref}>
      <div className="feet">
        <button type="button" tabIndex={-1} data-action="left" aria-label="Шаг влево">◀</button>
        <button type="button" tabIndex={-1} data-action="right" aria-label="Шаг вправо">▶</button>
      </div>
      <div className="hands">
        <button type="button" tabIndex={-1} data-action="brace">Упор<kbd>L</kbd></button>
        <button type="button" tabIndex={-1} data-action="jerk">Рывок<kbd>K</kbd></button>
        <button type="button" tabIndex={-1} data-action="pull">Тяга<kbd>J</kbd></button>
      </div>
    </div>
  )
}
