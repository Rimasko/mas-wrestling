import { FIGHTERS } from 'bout'
import type { BoutState, FighterId, MatchState } from 'bout'
import { resultText } from '../text.ts'
import { tap } from '../tap.ts'

export function Result({ match, bout, fighters, onNext, onMenu }: {
  match: MatchState
  bout: BoutState
  fighters: readonly [FighterId, FighterId]
  onNext: () => void
  onMenu: () => void
}) {
  const { title, text } = resultText(match, bout, fighters)
  const [me, opp] = fighters
  return (
    <div className="screen sheet result">
      <h2>{title}</h2>
      <p className="score">
        <span className="me">{FIGHTERS[me].name}</span>
        <b>{match.score[0]} : {match.score[1]}</b>
        <span className="opp">{FIGHTERS[opp].name}</span>
      </p>
      <p className="lead">{text}</p>
      <div className="row">
        <button className="btn primary" autoFocus {...tap(onNext)}>{match.over ? 'Ещё раз' : 'Дальше'}</button>
        <button className="btn" {...tap(onMenu)}>Меню</button>
      </div>
    </div>
  )
}
