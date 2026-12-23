import { useState } from 'react'
import { FIGHTERS } from 'bout'
import type { FighterId, Level } from 'bout'
import { ARENAS } from '../../scene/arenas/index.ts'
import type { ArenaId } from '../../scene/arenas/index.ts'
import { FighterInfo } from '../FighterCard.tsx'
import { FighterGrid } from '../FighterGrid.tsx'
import { LEVEL_NAMES } from '../prefs.ts'
import { access, pickPair } from '../roster.ts'
import type { Slot } from '../roster.ts'
import { Screen } from './Screen.tsx'

export interface SelectProps {
  /** [свой, соперник]. */
  pair: [FighterId, FighterId]
  setPair: (pair: [FighterId, FighterId]) => void
  unlocked: readonly FighterId[]
  /** Побеждённые: часть из них ещё ждёт входа. */
  beaten: readonly FighterId[]
  level: Level
  setLevel: (level: Level) => void
  arena: ArenaId
  setArena: (id: ArenaId) => void
  onReady: () => void
  onBack: () => void
}

/** Большая карточка бойца. Нажатие выбирает, кому достанется следующий боец из сетки. */
function Card({ slot, id, active, onClick }: { slot: Slot; id: FighterId; active: boolean; onClick: () => void }) {
  const role = slot === 'me' ? 'Ты' : 'Соперник'
  return (
    <button className={`card ${slot}`} aria-pressed={active} aria-label={`${role}: ${FIGHTERS[id].name}`} onClick={onClick}>
      <small className="role">{role}</small>
      <FighterInfo id={id} />
    </button>
  )
}

export function Select({ pair, setPair, unlocked, beaten, level, setLevel, arena, setArena, onReady, onBack }: SelectProps) {
  const [slot, setSlot] = useState<Slot>('me')
  const [me, opp] = pair
  return (
    <Screen name="select" title={slot === 'me' ? 'Выбери бойца' : 'Выбери соперника'} onBack={onBack}>
      <div className="picker">
        <Card slot="me" id={me} active={slot === 'me'} onClick={() => setSlot('me')} />
        <div className="middle">
          <FighterGrid
            chosen={slot === 'me' ? me : opp}
            // Играть можно открытым, соперником — любым из той же группы.
            state={(id) => {
              if (slot === 'me') return access(id, unlocked, beaten)
              const a = access(id, [id])
              return a === 'ready' && FIGHTERS[me].division !== FIGHTERS[id].division ? 'off' : a
            }}
            onPick={(id) => setPair(pickPair(pair, slot, id, unlocked))}
          />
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
