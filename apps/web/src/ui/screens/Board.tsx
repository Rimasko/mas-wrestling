import { useEffect, useState } from 'react'
import { FIGHTERS } from 'bout'
import type { Division, FighterId, Level } from 'bout'
import { bestBoard, BOARD_MIN_SIZE, divisionRoster, localRows, myBoard, winnersBoard } from 'tournament'
import type { Progress } from 'tournament'
import { leaderboard } from '../../api.ts'
import type { LeaderRow } from '../../api.ts'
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

export function Board({ progress, available, initial, online = false, nickname = 'Ты', onLogin, onBack }: {
  progress: Progress
  available: readonly FighterId[]
  initial: BoardTab
  /** Есть сервер: «Победители» и «Лучшие» берутся у него. */
  online?: boolean
  /** Имя в общей таблице. */
  nickname?: string
  onLogin?: () => void
  onBack: () => void
}) {
  const [tab, setTab] = useState(initial)
  const [division, setDivision] = useState<Division>('men')
  const shared = tab === 'winners' ? winnersBoard : bestBoard
  // Ответ помечен своей вкладкой: запоздавший не подменит другую. `null` — сервер не ответил.
  const key = `${tab} ${division}`
  const [remote, setRemote] = useState<{ key: string; rows: LeaderRow[] | null } | null>(null)
  useEffect(() => {
    if (!online || tab === 'mine') return
    let live = true
    leaderboard(tab, division).then(
      (rows) => { if (live) setRemote({ key, rows }) },
      () => { if (live) setRemote({ key, rows: null }) },
    )
    return () => { live = false }
  }, [online, key])
  const server = online && tab !== 'mine' && remote?.key === key ? remote.rows : null
  const rows: Row[] = tab === 'mine'
    ? myBoard(progress, division).map((t) => ({ ...t, name: t.champion ? 'Кубок' : 'Выбыл' }))
    : server ? server.map((r) => ({ ...r, name: r.nickname }))
    : shared(localRows(progress, nickname), division).map((r) => ({ ...r, name: r.nickname }))
  // Своя строка видна и тогда, когда в общую двадцатку не попал.
  const own = server ? shared(localRows(progress, nickname), division)[0] : undefined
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
          {own && (
            <tfoot>
              <tr>
                <td>—</td>
                <td>{nickname} (твой {tab === 'best' ? 'лучший' : 'последний кубок'})</td>
                <td>{FIGHTERS[own.fighter].name}</td>
                <td>{LEVEL_NAMES.find(([l]) => l === own.level)![1]}</td>
                <td>{own.score}</td>
                <td>{new Date(own.finishedAt).toLocaleDateString('ru-RU')}</td>
              </tr>
            </tfoot>
          )}
        </table>
      )}
      <p className="note">
        {server ? 'Общая таблица.' : online && tab !== 'mine' ? 'Сервер не отвечает: показаны результаты этого устройства.' : 'Эти результаты хранятся на этом устройстве.'}
      </p>
      {onLogin && <button className="btn" onClick={onLogin}>Сохранить в общей таблице</button>}
    </Screen>
  )
}
