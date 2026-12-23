import { FIGHTER_IDS, FIGHTERS } from 'bout'
import type { Division, FighterId } from 'bout'
import { Portrait } from './Portrait.tsx'
import { unlockHint } from './roster.ts'
import type { Access } from './roster.ts'

const GROUPS: [Division, string][] = [['men', 'Мужчины'], ['women', 'Женщины']]

/** Все восемь бойцов: шесть мужчин и отдельной группой две женщины. */
export function FighterGrid({ chosen, state, onPick }: {
  chosen: FighterId
  state: (id: FighterId) => Access | 'off'
  onPick: (id: FighterId) => void
}) {
  return (
    <div className="grids">
      {GROUPS.map(([division, label]) => (
        <div key={division} className={`group ${division}`} role="group" aria-label={label}>
          <small>{label}</small>
          <div className="grid">
            {FIGHTER_IDS.filter((id) => FIGHTERS[id].division === division).map((id) => {
              const s = state(id)
              const { name } = FIGHTERS[id]
              const closed = s === 'soon' || s === 'locked' || s === 'beaten'
              return (
                <button
                  key={id} className={`tile${closed ? ` closed ${s}` : ''}`} disabled={s !== 'ready'} aria-pressed={id === chosen}
                  aria-label={s === 'soon' ? `${name} — скоро` : s === 'beaten' ? `${name} — побеждён, откроется после входа` : s === 'locked' ? `${name} — закрыт, ${unlockHint(id)}` : name}
                  onClick={() => onPick(id)}
                >
                  <Portrait id={id} />
                  <span>{s === 'soon' ? 'скоро' : s === 'beaten' ? 'побеждён' : s === 'locked' ? unlockHint(id) : name}</span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
