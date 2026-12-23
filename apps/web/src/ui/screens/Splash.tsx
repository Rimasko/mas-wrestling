import { useEffect, useState } from 'react'
import { FIGHTER_IDS } from 'bout'
import { fighterPortrait } from '../../scene/portrait.ts'
import { hasModel } from '../../scene/roster.ts'
import { Ornament } from '../Ornament.tsx'
import { tap } from '../tap.ts'

/** Пока снимаются портреты, скачиваются и разбираются все модели бойцов. */
export function Splash({ onStart }: { onStart: () => void }) {
  const ids = FIGHTER_IDS.filter(hasModel)
  const [done, setDone] = useState(0)
  useEffect(() => {
    // Неудачный снимок даёт null, а не ошибку, поэтому заставка не зависнет.
    for (const id of ids) void fighterPortrait(id).then(() => setDone((n) => n + 1))
  }, [])
  // Строгий режим React запускает эффект дважды, поэтому счётчик может перебрать.
  const share = Math.min(1, done / ids.length)
  return (
    <div className="screen sheet splash">
      <Ornament />
      <h1>MAS</h1>
      <p className="subtitle">мас-рестлинг</p>
      <div className="progress" role="progressbar" aria-label="Загрузка" aria-valuenow={Math.round(share * 100)} hidden={share === 1}>
        <i style={{ transform: `scaleX(${share})` }} />
      </div>
      {share === 1
        ? <button className="start" autoFocus {...tap(onStart)}>Нажми, чтобы начать</button>
        : <p className="start">Загрузка…</p>}
    </div>
  )
}
