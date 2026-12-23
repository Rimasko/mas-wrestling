import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import { Portrait } from './Portrait.tsx'
import { SEGMENTS, statBars } from './roster.ts'

/** Портрет, имя, улус, вес и шкалы — содержимое большой карточки бойца. */
export function FighterInfo({ id }: { id: FighterId }) {
  const { name, ulus, weight } = FIGHTERS[id]
  return (
    <>
      <Portrait id={id} />
      <b>{name}</b>
      <small>{ulus} · {weight} кг</small>
      <span className="stats">
        {statBars(id).map(({ label, value }) => (
          <span key={label} role="img" aria-label={`${label}: ${value} из ${SEGMENTS}`}>
            <span>{label}</span>
            {Array.from({ length: SEGMENTS }, (_, i) => <i key={i} className={i < value ? 'on' : ''} />)}
          </span>
        ))}
      </span>
    </>
  )
}
