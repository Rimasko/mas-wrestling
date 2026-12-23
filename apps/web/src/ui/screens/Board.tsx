import { useState } from 'react'
import { FIGHTERS } from 'bout'
import type { Division, FighterId, Level } from 'bout'
import { bestBoard, BOARD_MIN_SIZE, divisionRoster, localRows, myBoard, winnersBoard } from 'tournament'
import type { Progress } from 'tournament'
import { LEVEL_NAMES } from '../prefs.ts'
import { Screen } from './Screen.tsx'

export type BoardTab = 'winners' | 'best' | 'mine'
const TABS: [BoardTab, string][] = [['winners', 'Победители'], ['best', 'Лучшие'], ['mine', 'Мои']]
const DIVISIONS: [Division, string][] = [['men', 'Мужская'], ['women', 'Женская']]

interface Row {
  name: string
  fighter: FighterId
  level: Level
  score: number
  finishedAt: number
}

/** Почему вкладка пуста — честно, чтобы игрок не гадал, куда делся его результат. */
export function emptyText(tab: BoardTab, division: Division, available: readonly FighterId[]): string {
  const count = divisionRoster(division, available).length
  if (count < 2) return 'Турнир этой сетки появится вместе с моделями бойцов.'
  if (tab === 'mine') return 'Ты ещё не закончил ни одного турнира.'
  if (count < BOARD_MIN_SIZE) {
    return `Сюда идут турниры с сеткой от ${BOARD_MIN_SIZE} бойцов. Пока бойцов меньше, результаты видны только во вкладке «Мои».`
  }
  return tab === 'winners' ? 'Пока нет выигранных кубков.' : 'Пока нет результатов.'
}

export function Board({ progress, available, initial, onBack }: {
  progress: Progress
  available: readonly FighterId[]
  initial: BoardTab
  onBack: () => void
}) {
  const [tab, setTab] = useState(initial)
  const [division, setDivision] = useState<Division>('men')
  const shared = tab === 'winners' ? winnersBoard : bestBoard
  const rows: Row[] = tab === 'mine'
    ? myBoard(progress, division).map((t) => ({ ...t, name: t.champion ? 'Кубок' : 'Выбыл' }))
    : shared(localRows(progress, 'Ты'), division).map((r) => ({ ...r, name: r.nickname }))
  return (
    <Screen name="board" title="Таблица" onBack={onBack}>
      <div className="row">
        <div className="segmented" role="group" aria-label="Вкладка">
          {TABS.map(([id, label]) => <button key={id} aria-pressed={id === tab} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="segmented" role="group" aria-label="Сетка">
          {DIVISIONS.map(([id, label]) => <button key={id} aria-pressed={id === division} onClick={() => setDivision(id)}>{label}</button>)}
        </div>
      </div>
      {rows.length === 0 ? <p className="lead empty">{emptyText(tab, division, available)}</p> : (
        <table>
          <thead>
            <tr><th>№</th><th>{tab === 'mine' ? 'Итог' : 'Имя'}</th><th>Боец</th><th>Уровень</th><th>Очки</th><th>Дата</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{r.name}</td>
                <td>{FIGHTERS[r.fighter].name}</td>
                <td>{LEVEL_NAMES.find(([l]) => l === r.level)![1]}</td>
                <td>{r.score}</td>
                <td>{new Date(r.finishedAt).toLocaleDateString('ru-RU')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="note">Таблица пока хранится только на этом устройстве.</p>
    </Screen>
  )
}
