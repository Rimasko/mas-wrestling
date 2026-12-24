import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import { bracket, CHAMPION, nextBout, STAGE_ARENA, STAGES } from 'tournament'
import type { BoutOutcome } from 'tournament'
import type { CareerState } from '../../career.ts'
import type { Snapshot } from '../../game.ts'
import { ARENAS } from '../../scene/arenas/index.ts'
import { INTERRUPTED, points, STAGE_NAMES } from '../text.ts'
import { Bracket } from './Bracket.tsx'
import { Result } from './Result.tsx'

/** Сетка: идущий турнир с ближайшим поединком, а когда он закончен — доигранная с итогом. */
export function TournamentBracket({ career: { progress: { current }, outcome, interrupted }, onFight, onBoard, onBack }: {
  career: CareerState
  onFight: () => void
  onBoard: () => void
  onBack: () => void
}) {
  if (current) {
    const wins = current.matches.filter((m) => m.won).length
    const { stage, opponent, match: score } = nextBout(current)
    const last = current.matches.at(-1)
    const where = `${current.roster.length === 2 ? '' : `${STAGE_NAMES[STAGES[stage]]} · `}${ARENAS.find(([a]) => a === STAGE_ARENA[stage])![1]}`
    const notes = [`${where}. Соперник: ${FIGHTERS[opponent].name}.`]
    if (score.round > 0) notes.push(`Счёт поединка ${score.score[0]} : ${score.score[1]}.`)
    else if (last && !last.won) notes.push('Переиграй поединок. Бонус за кубок теперь вдвое меньше.')
    if (interrupted) notes.push(INTERRUPTED)
    return (
      <Bracket
        rounds={bracket(current, wins)} division={current.division} level={current.level} fighter={current.fighter}
        champion={CHAMPION[current.division]} notes={notes} onFight={onFight} onBoard={onBoard} onBack={onBack}
      />
    )
  }
  if (!outcome?.finished) return null
  const done = outcome.finished
  return (
    <Bracket
      rounds={outcome.bracket} division={done.division} level={done.level} fighter={done.fighter} champion={CHAMPION[done.division]}
      notes={[done.champion ? `Кубок твой. Очки за турнир: ${done.score}.` : `Турнир окончен. Очки за турнир: ${done.score}.`]}
      onBoard={onBoard} onBack={onBack}
    />
  )
}

/** Итог схватки турнира, а с последней схваткой — поединка и всего турнира. */
export function TournamentResult({ snapshot: { match, bout, fighters }, outcome, beatenNote, onNext, onMenu, onShare }: {
  snapshot: Snapshot
  outcome: BoutOutcome | null
  beatenNote: (id: FighterId) => string
  onNext: () => void
  onMenu: () => void
  onShare?: (() => void) | null
}) {
  const finished = outcome?.finished
  const played = match.over ? outcome?.match : null
  const notes: string[] = []
  if (played?.won) notes.push(`За поединок: ${points(played.score)}.`)
  for (const id of played ? outcome!.unlocked : []) notes.push(beatenNote(id))
  if (played && finished) notes.push(`Очки за турнир: ${finished.score}.`)
  else if (played && !played.won) notes.push('Есть одна переигровка. Бонус за кубок будет вдвое меньше.')
  return (
    <Result
      match={match} bout={bout} fighters={fighters} notes={notes}
      nextLabel={!match.over ? 'Дальше' : finished?.champion ? 'Награждение' : 'К сетке'}
      onNext={onNext} onMenu={match.over && finished?.champion ? undefined : onMenu} onShare={onShare}
    />
  )
}
