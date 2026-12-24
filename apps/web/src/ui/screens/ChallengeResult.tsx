import { FIGHTERS } from 'bout'
import type { BoutState, FighterId, MatchState } from 'bout'
import { verdict, verdictTitle } from '../../challenge.ts'
import type { Challenge } from '../../challenge.ts'
import { resultText } from '../text.ts'
import { tap } from '../tap.ts'
import { ShareButton } from './Result.tsx'

/** Итог вызова: одна схватка, поэтому вместо счёта — сравнение времени. */
export function ChallengeResult({ challenge, match, bout, fighters, onAgain, onMenu, onShare }: {
  challenge: Challenge
  match: MatchState
  bout: BoutState
  fighters: readonly [FighterId, FighterId]
  onAgain: () => void
  onMenu: () => void
  /** `null` — вызов обогнан, но картинка ещё рисуется; без пропа кнопки не будет вовсе. */
  onShare?: (() => void) | null
}) {
  const ms = Math.round(bout.t * 1000)
  const v = verdict(challenge, bout.winner, ms, __MAS_VERSION__)
  const [me, opp] = fighters
  // Проигравшему тоже надо знать, что сравнения не будет.
  const outdated = v !== 'incomparable' && challenge.version !== __MAS_VERSION__
  return (
    <div className="screen sheet result">
      <h2>{verdictTitle(v, ms, challenge)}</h2>
      <p className="score">
        <span className="me">{FIGHTERS[me].name}</span>
        <span>против</span>
        <span className="opp">{FIGHTERS[opp].name}</span>
      </p>
      <p className="lead">{resultText(match, bout, fighters).text}</p>
      {outdated && <p className="note">Правила обновились, время не сравнить.</p>}
      <div className="row">
        <button className="btn primary" autoFocus {...tap(onAgain)}>Ещё раз</button>
        <button className="btn" {...tap(onMenu)}>Меню</button>
        <ShareButton onShare={onShare} />
      </div>
    </div>
  )
}
