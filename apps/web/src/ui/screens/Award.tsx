import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import { Portrait } from '../Portrait.tsx'
import { past, points } from '../text.ts'

/** Награждение: сцена с бойцом и масом над головой остаётся видна, снизу — кубок и очки. */
export function Award({ fighter, score, unlocked, newChampion, onBoard, onMenu }: {
  fighter: FighterId
  score: number
  unlocked: FighterId[]
  /** Айаал одолел чемпиона — об этом две отдельные строки. */
  newChampion: boolean
  onBoard: () => void
  onMenu: () => void
}) {
  return (
    <div className="screen award">
      <div className="plate">
        {unlocked.map((id) => (
          <figure key={id}>
            <Portrait id={id} />
            <figcaption>Открыт боец: {FIGHTERS[id].name}</figcaption>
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
