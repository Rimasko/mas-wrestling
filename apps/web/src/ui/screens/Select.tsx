import { useState } from 'react'
import { FIGHTER_IDS, FIGHTERS } from 'bout'
import type { Division, FighterId, Level } from 'bout'
import { ARENAS } from '../../scene/arenas/index.ts'
import type { ArenaId } from '../../scene/arenas/index.ts'
import { hasModel } from '../../scene/roster.ts'
import { Portrait } from '../Portrait.tsx'
import { LEVEL_NAMES } from '../prefs.ts'
import { pickPair, SEGMENTS, statBars } from '../roster.ts'
import type { Slot } from '../roster.ts'
import { Screen } from './Screen.tsx'

const GROUPS: [Division, string][] = [['men', 'Мужчины'], ['women', 'Женщины']]

export interface SelectProps {
  /** [свой, соперник]. */
  pair: [FighterId, FighterId]
  setPair: (pair: [FighterId, FighterId]) => void
  level: Level
  setLevel: (level: Level) => void
  arena: ArenaId
  setArena: (id: ArenaId) => void
  onReady: () => void
  onBack: () => void
}

/** Большая карточка бойца. Нажатие выбирает, кому достанется следующий боец из сетки. */
function Card({ slot, id, active, onClick }: { slot: Slot; id: FighterId; active: boolean; onClick: () => void }) {
  const { name, ulus, weight } = FIGHTERS[id]
  const role = slot === 'me' ? 'Ты' : 'Соперник'
  return (
    <button className={`card ${slot}`} aria-pressed={active} aria-label={`${role}: ${name}`} onClick={onClick}>
      <small className="role">{role}</small>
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
    </button>
  )
}

export function Select({ pair, setPair, level, setLevel, arena, setArena, onReady, onBack }: SelectProps) {
  const [slot, setSlot] = useState<Slot>('me')
  const [me, opp] = pair
  return (
    <Screen name="select" title={slot === 'me' ? 'Выбери бойца' : 'Выбери соперника'} onBack={onBack}>
      <div className="picker">
        <Card slot="me" id={me} active={slot === 'me'} onClick={() => setSlot('me')} />
        <div className="middle">
          <div className="grids">
            {GROUPS.map(([division, label]) => (
              <div key={division} className={`group ${division}`} role="group" aria-label={label}>
                <small>{label}</small>
                <div className="grid">
                  {FIGHTER_IDS.filter((id) => FIGHTERS[id].division === division).map((id) => {
                    const ready = hasModel(id)
                    const chosen = id === (slot === 'me' ? me : opp)
                    // Соперник только из своей группы.
                    const off = !ready || (slot === 'opp' && FIGHTERS[me].division !== division)
                    return (
                      <button
                        key={id} className={`tile${ready ? '' : ' soon'}`} disabled={off} aria-pressed={chosen}
                        aria-label={ready ? FIGHTERS[id].name : `${FIGHTERS[id].name} — скоро`}
                        onClick={() => setPair(pickPair(pair, slot, id))}
                      >
                        <Portrait id={id} />
                        <span>{ready ? FIGHTERS[id].name : 'скоро'}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Уровень">
            {LEVEL_NAMES.map(([id, label]) => (
              <button key={id} aria-pressed={id === level} onClick={() => setLevel(id)}>{label}</button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Арена">
            {ARENAS.map(([id, label]) => (
              <button key={id} aria-pressed={id === arena} onClick={() => setArena(id)}>{label}</button>
            ))}
          </div>
          <button className="btn primary wide" autoFocus onClick={onReady}>Готов</button>
        </div>
        <Card slot="opp" id={opp} active={slot === 'opp'} onClick={() => setSlot('opp')} />
      </div>
    </Screen>
  )
}
