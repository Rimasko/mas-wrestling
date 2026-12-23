import { FIGHTERS } from 'bout'
import type { Division, FighterId, Level } from 'bout'
import { STAGES } from 'tournament'
import type { BracketRound, BracketSize } from 'tournament'
import cup from '../../assets/ui/cup.webp'
import { Portrait } from '../Portrait.tsx'
import { LEVEL_NAMES } from '../prefs.ts'
import { cupTitle, STAGE_NAMES } from '../text.ts'
import { Screen } from './Screen.tsx'

export interface BracketProps {
  rounds: BracketRound[]
  division: Division
  level: Level
  fighter: FighterId
  champion: FighterId | null
  /** Строки под сеткой: что дальше или чем всё кончилось. */
  notes: string[]
  /** Нет — турнир окончен. */
  onFight?: () => void
  onBoard: () => void
  onBack: () => void
}

/** Ячейка бойца: мой путь золотом, выбывшие тускнеют. */
function Cell({ id, winner, mine, waiting }: { id: FighterId | null; winner: FighterId | null; mine: boolean; waiting: string }) {
  const classes = ['cell', mine && 'mine', id !== null && winner !== null && winner !== id && 'out'].filter(Boolean)
  return (
    <div className={classes.join(' ')}>
      {id === null ? <span className="empty">{waiting}</span> : (
        <>
          <Portrait id={id} />
          <span>{FIGHTERS[id].name}</span>
        </>
      )}
    </div>
  )
}

export function Bracket({ rounds, division, level, fighter, champion, notes, onFight, onBoard, onBack }: BracketProps) {
  const size = (rounds[0].pairs.length * 2) as BracketSize
  const winner = rounds.at(-1)!.pairs[0].winner
  return (
    <Screen name="bracket" title={cupTitle(size, fighter === champion, division)} onBack={onBack}>
      <div className={`rounds size${size}`}>
        {rounds.map(({ stage, pairs }, r) => (
          <div key={stage} className="round" role="group" aria-label={STAGE_NAMES[STAGES[stage]]}>
            <small>{STAGE_NAMES[STAGES[stage]]}</small>
            <div className="pairs">
              {pairs.map((p, i) => (
                <div key={i} className={`pair${p.a === fighter || p.b === fighter ? ' mine' : ''}`}>
                  {/* В первом круге пустое место — пропуск, дальше — соперник ещё не определён. */}
                  {[p.a, p.b].map((id, side) => (
                    <Cell key={side} id={id} winner={p.winner} mine={id === fighter} waiting={r === 0 ? 'пропуск' : '?'} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="trophy">
          <img src={cup} alt="Кубок" draggable={false} />
          {winner && <b>{FIGHTERS[winner].name}</b>}
        </div>
      </div>
      {/* Подпись и кнопка в один ряд: под сеткой на 8 на телефоне нет места для столбика. */}
      <div className="foot">
        <div>
          {notes.map((note) => <p key={note} className="note" role="status">{note}</p>)}
          <p className="note">Уровень: {LEVEL_NAMES.find(([l]) => l === level)![1].toLowerCase()}.</p>
        </div>
        {onFight
          ? <button className="btn primary wide" autoFocus onClick={onFight}>На помост</button>
          : (
            <>
              <button className="btn primary" autoFocus onClick={onBoard}>В таблицу</button>
              <button className="btn" onClick={onBack}>Меню</button>
            </>
          )}
      </div>
    </Screen>
  )
}
