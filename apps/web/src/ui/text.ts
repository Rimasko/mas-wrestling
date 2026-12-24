import { FIGHTERS } from 'bout'
import type { BoutState, Division, EndReason, FighterId, MatchState, Stage } from 'bout'
import type { BracketSize } from 'tournament'

export const STAGE_NAMES: Record<Stage, string> = { quarterfinal: 'Четвертьфинал', semifinal: 'Полуфинал', final: 'Финал' }

export const INTERRUPTED = 'Схватка прервана и не состоялась: начнётся заново.'

/** Название турнира: пока соперник один, это не кубок на много кругов, а вызов. */
export function cupTitle(size: BracketSize, isChampion: boolean, division: Division): string {
  if (size > 2) return `Кубок · ${division === 'women' ? 'женщины' : 'мужчины'}`
  return division === 'men' && !isChampion ? 'Вызов чемпиону' : 'Бой за кубок'
}

/** «1 очко», «2 очка», «5 очков». */
export function points(n: number): string {
  const ten = n % 10
  const hundred = n % 100
  if (hundred < 11 || hundred > 14) {
    if (ten === 1) return `${n} очко`
    if (ten >= 2 && ten <= 4) return `${n} очка`
  }
  return `${n} очков`
}

/** Окончание глагола прошедшего времени по группе бойца. */
export const past = (id: FighterId, stem: string): string => (FIGHTERS[id].division === 'women' ? `${stem}а` : stem)

function reasonText(reason: EndReason, won: boolean, [me, opp]: readonly [FighterId, FighterId]): string {
  if (reason === 'time') return 'Время вышло, проиграли оба.'
  if (won) {
    return {
      pulled: `Ты ${past(me, 'перетянул')} соперника через доску.`,
      torn: `Ты ${past(me, 'вырвал')} мас у соперника из рук.`,
      fell: `${FIGHTERS[opp].division === 'women' ? 'Соперница' : 'Соперник'} ${past(opp, 'потерял')} баланс и ${past(opp, 'упал')}.`,
      warnings: 'У соперника второе предупреждение.',
    }[reason]
  }
  return {
    pulled: 'Тебя перетянули через доску. Усталый тянет слабее: отдыхай в упоре.',
    torn: 'Мас вырвали из рук. Рывок опаснее всего, когда ты шагаешь.',
    fell: `Ты ${past(me, 'потерял')} баланс. Когда соперник уходит вбок, догоняй его шагами.`,
    warnings: 'Второе предупреждение. Начинай только после «Чэ!».',
  }[reason]
}

/** Заголовок и причина на экране итога. Счёт и бой — с моей стороны. */
export function resultText(match: MatchState, bout: BoutState, pair: readonly [FighterId, FighterId]): { title: string; text: string } {
  const { winner, reason } = bout
  const title = match.over
    ? match.winner === 0 ? 'Поединок твой!' : match.winner === 1 ? 'Поединок проигран' : 'Ничья в поединке'
    : winner === 0 ? 'Схватка твоя' : winner === 1 ? 'Схватка проиграна' : 'Никто не победил'
  // Причины нет, когда поединок в сети отдан из-за обрыва.
  if (reason === null) return { title, text: 'Связь с соперником потеряна.' }
  const text = winner === null && reason !== 'time' ? 'Оба проиграли в одно мгновение.' : reasonText(reason, winner === 0, pair)
  return { title, text }
}
