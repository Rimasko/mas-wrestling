import { useEffect } from 'react'
import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import { Portrait } from '../Portrait.tsx'
import { tap } from '../tap.ts'

export const VERSUS_MS = 2000

/** «Против» перед поединком: сам уходит через две секунды или по нажатию. */
export function Versus({ pair, subtitle, held, onDone }: {
  pair: readonly [FighterId, FighterId]
  subtitle: string
  /** Телефон стоит вертикально или окно не в фокусе: бой без зрителя не начинаем. */
  held: boolean
  onDone: () => void
}) {
  useEffect(() => {
    if (held) return
    const timer = setTimeout(onDone, VERSUS_MS)
    return () => clearTimeout(timer)
  }, [held])
  return (
    <div className="screen versus">
      {pair.map((id, i) => {
        const { name, ulus, weight } = FIGHTERS[id]
        return (
          <section key={i} className={`half side${i}`}>
            <Portrait id={id} />
            <h2>{name}</h2>
            <p>{ulus} · {weight} кг</p>
          </section>
        )
      })}
      <b className="vs">против</b>
      <p className="subtitle">{subtitle}</p>
      <button className="skip" autoFocus aria-label="Начать бой" {...tap(onDone)} />
    </div>
  )
}
