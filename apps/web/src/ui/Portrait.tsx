import { useEffect, useState } from 'react'
import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import { fighterPortrait } from '../scene/portrait.ts'
import { hasModel } from '../scene/roster.ts'

/** Кадр 3D-модели бойца; пока его нет (или модели нет вовсе) — тёмный силуэт. */
export function Portrait({ id }: { id: FighterId }) {
  const [shot, setShot] = useState<{ id: FighterId; url: string } | null>(null)
  useEffect(() => {
    let live = true
    if (hasModel(id)) void fighterPortrait(id).then((url) => { if (live && url) setShot({ id, url }) })
    return () => { live = false }
  }, [id])
  return (
    <span className="portrait">
      {shot?.id === id ? <img src={shot.url} alt={FIGHTERS[id].name} draggable={false} /> : (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="18" r="10" />
          <path d="M6 48c0-12 8-18 18-18s18 6 18 18z" />
        </svg>
      )}
    </span>
  )
}
