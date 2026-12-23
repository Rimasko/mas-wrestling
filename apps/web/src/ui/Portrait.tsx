import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import { ROSTER } from '../scene/roster.ts'

/** Портрет бойца; если его ещё нет в составе — тёмный силуэт. */
export function Portrait({ id }: { id: FighterId }) {
  const url = ROSTER[id]?.portrait
  return (
    <span className="portrait">
      {url ? <img src={url} alt={FIGHTERS[id].name} draggable={false} /> : (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="18" r="10" />
          <path d="M6 48c0-12 8-18 18-18s18 6 18 18z" />
        </svg>
      )}
    </span>
  )
}
