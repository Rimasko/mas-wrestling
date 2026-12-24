import { useEffect, useState } from 'react'
import type { FighterId } from 'bout'
import { counter } from '../../counter.ts'
import { fetchAthlete } from '../../scene/athlete.ts'
import { ROSTER } from '../../scene/roster.ts'
import { Ornament } from '../Ornament.tsx'
import { tap } from '../tap.ts'

/** Портреты всех бойцов и модели выбранной пары: остальные модели скачаются, когда бойца выберут. */
const download = (pair: readonly FighterId[]): Promise<unknown>[] => [
  ...Object.values(ROSTER).map(({ portrait }) => {
    const image = new Image()
    image.src = portrait
    return image.decode()
  }),
  ...pair.flatMap((id) => {
    const entry = ROSTER[id]
    return entry ? [fetchAthlete(entry.model, entry.map)] : []
  }),
]

export function Splash({ pair, onStart }: { pair: readonly FighterId[]; onStart: () => void }) {
  const [share, setShare] = useState(0)
  useEffect(() => {
    let live = true
    let done = 0
    const jobs = download(pair)
    // Не скачалось — всё равно считаем: без картинки или модели играть можно, а заставка не зависнет.
    for (const job of jobs) void job.catch(() => {}).then(() => { if (live) setShare(++done / jobs.length) })
    return () => { live = false }
  }, [])
  useEffect(() => { if (share === 1) counter.loaded() }, [share])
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
