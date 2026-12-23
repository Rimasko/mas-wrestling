import type { Object3D } from 'three'
import type { FighterId } from 'bout'
import { Athlete, loadAthlete } from './athlete.ts'
import { Mannequin } from './mannequin.ts'
import type { Puppet } from './mannequin.ts'
import { release } from './release.ts'
import { ROSTER } from './roster.ts'

/** `side` = +1 — ближний к камере, −1 — дальний. null — модели у бойца нет. */
export async function loadFighter(id: FighterId, side: 1 | -1): Promise<Athlete | null> {
  const entry = ROSTER[id]
  if (!entry) return null
  return new Athlete(await loadAthlete(entry.model, entry.map), side, entry.build)
}

/**
 * Двое на сцене: [ближний, дальний]. Грузятся только они; пока модель не готова (или не загрузилась),
 * играет манекен. Сменили пару — прежние модели освобождаются, а опоздавшая загрузка на сцену не попадает.
 */
export function createPair(
  parent: Object3D,
  load: (id: FighterId, side: 1 | -1) => Promise<Puppet | null> = loadFighter,
) {
  const colors = ['#2f7df6', '#e5433d']
  const people: Puppet[] = []
  const ids: (FighterId | null)[] = [null, null]
  /** Номер последней заявки на место: ответ на прежнюю выбрасываем. */
  const asked = [0, 0]

  const put = (i: number, puppet: Puppet) => {
    if (people[i]) {
      parent.remove(people[i].group)
      release(people[i].group)
    }
    people[i] = puppet
    parent.add(puppet.group)
  }

  return {
    people: people as [Puppet, Puppet],
    set(pair: readonly [FighterId, FighterId]): void {
      pair.forEach((id, i) => {
        if (ids[i] === id) return
        ids[i] = id
        const ask = ++asked[i]
        const side = i === 0 ? 1 : -1
        put(i, new Mannequin(side, colors[i]))
        load(id, side).then((puppet) => {
          if (!puppet) return
          if (ask === asked[i]) put(i, puppet)
          else release(puppet.group)
        }).catch((e: unknown) => {
          // Следующий выбор того же бойца попробует загрузить ещё раз.
          if (ask === asked[i]) ids[i] = null
          console.error('Модель бойца не загрузилась', e)
        })
      })
    },
    dispose(): void {
      for (const i of [0, 1]) {
        asked[i]++
        ids[i] = null
        if (people[i]) release(people[i].group)
      }
    },
  }
}
