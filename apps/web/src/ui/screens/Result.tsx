import { FIGHTERS } from 'bout'
import type { BoutState, FighterId, MatchState } from 'bout'
import { resultText } from '../text.ts'
import { tap } from '../tap.ts'

/**
 * Пока картинки нет, кнопка невидима, но держит место: ряд по центру, иначе «Меню» уехало бы из-под пальца.
 * Не `tap()`: право на `navigator.share` даёт только обычное нажатие.
 */
export function ShareButton({ onShare }: { onShare?: (() => void) | null }) {
  if (onShare === undefined) return null
  return <button className="btn" style={onShare ? undefined : { visibility: 'hidden' }} onClick={onShare ?? undefined}>Поделиться</button>
}

export function Result({ match, bout, fighters, notes = [], nextLabel = match.over ? 'Ещё раз' : 'Дальше', onNext, onMenu, onShare }: {
  match: MatchState
  bout: BoutState
  fighters: readonly [FighterId, FighterId]
  /** Турнирные строки: очки, открытый боец, переигровка. */
  notes?: string[]
  nextLabel?: string
  /** Без обработчика кнопки нет: соперник вышел, реванша не будет. */
  onNext?: () => void
  /** Без обработчика кнопки нет: перед награждением уходить некуда. */
  onMenu?: () => void
  /** `null` — поединок выигран, но картинка ещё рисуется; без пропа кнопки не будет вовсе. */
  onShare?: (() => void) | null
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
      {notes.map((note) => <p key={note} className="note">{note}</p>)}
      <div className="row">
        {onNext && <button className="btn primary" autoFocus {...tap(onNext)}>{nextLabel}</button>}
        {onMenu && <button className="btn" {...tap(onMenu)}>Меню</button>}
        <ShareButton onShare={onShare} />
      </div>
    </div>
  )
}
