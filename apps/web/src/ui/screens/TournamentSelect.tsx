import { useState } from 'react'
import { FIGHTER_IDS, FIGHTERS } from 'bout'
import type { FighterId, Level } from 'bout'
import { bracketSize, CHAMPION, divisionRoster } from 'tournament'
import { hasModel } from '../../scene/roster.ts'
import { FighterInfo } from '../FighterCard.tsx'
import { FighterGrid } from '../FighterGrid.tsx'
import { LEVEL_NAMES } from '../prefs.ts'
import { access } from '../roster.ts'
import { cupTitle } from '../text.ts'
import { Screen } from './Screen.tsx'

/** Выбор бойца и уровня перед турниром: боец определяет сетку и круг соперников. */
export function TournamentSelect({ preferred, unlocked, beaten, level, setLevel, onStart, onBack }: {
  preferred: FighterId
  unlocked: readonly FighterId[]
  /** Побеждённые: часть из них ещё ждёт входа. */
  beaten: readonly FighterId[]
  level: Level
  setLevel: (level: Level) => void
  onStart: (fighter: FighterId) => void
  onBack: () => void
}) {
  const [fighter, setFighter] = useState(preferred)
  const { division } = FIGHTERS[fighter]
  const roster = divisionRoster(division, FIGHTER_IDS.filter(hasModel))
  const size = bracketSize(roster.length)
  return (
    <Screen name="select solo" title="Выбери бойца" onBack={onBack}>
      <div className="picker">
        <div className="card me">
          <FighterInfo id={fighter} />
        </div>
        <div className="middle">
          <FighterGrid chosen={fighter} state={(id) => access(id, unlocked, beaten)} onPick={setFighter} />
          <div className="segmented" role="group" aria-label="Уровень">
            {LEVEL_NAMES.map(([id, label]) => (
              <button key={id} aria-pressed={id === level} onClick={() => setLevel(id)}>{label}</button>
            ))}
          </div>
          <p className="note">
            {size === null ? 'Для этой сетки пока мало бойцов.'
              : size === 2 ? `${cupTitle(size, fighter === CHAMPION[division], division)}: один поединок.`
                : `Сетка на ${size}: до двух побед, одна переигровка.`}
          </p>
          <button className="btn primary wide" autoFocus disabled={size === null} onClick={() => onStart(fighter)}>К сетке</button>
        </div>
      </div>
    </Screen>
  )
}
