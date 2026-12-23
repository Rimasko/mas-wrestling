import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import { Portrait } from '../Portrait.tsx'
import { past, points } from '../text.ts'

/** Награждение: сцена с бойцом и масом над головой остаётся видна, снизу — кубок и очки. */
export function Award({ fighter, score, beaten, note, newChampion, onBoard, onMenu }: {
  fighter: FighterId
  score: number
  /** Побеждённые этой победой и подпись к ним: открыт или ждёт входа. */
  beaten: FighterId[]
  note: (id: FighterId) => string
  /** Айаал одолел чемпиона — об этом две отдельные строки. */
  newChampion: boolean
  onBoard: () => void
  onMenu: () => void
}) {
  return (
    <div className="screen award">
      <div className="plate">
        {beaten.map((id) => (
          <figure key={id}>
            <Portrait id={id} />
            <figcaption>{note(id)}</figcaption>
          </figure>
        ))}
        <div>
          <h2>Победитель кубка</h2>
          <p><b>{FIGHTERS[fighter].name}</b> {past(fighter, 'взял')} кубок · {points(score)}</p>
          {newChampion && (
            <>
              <p className="note">У мас-рестлинга новый чемпион.</p>
              <p className="note">Упрямый новичок из Амгинского улуса перетянул самого Дьулуура.</p>
            </>
          )}
          <div className="row">
            <button className="btn primary" autoFocus onClick={onBoard}>В таблицу</button>
            <button className="btn" onClick={onMenu}>Меню</button>
          </div>
        </div>
      </div>
    </div>
  )
}
