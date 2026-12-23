import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { FIGHTER_IDS } from 'bout'
import type { FighterId } from 'bout'
import type { Puppet } from '../src/scene/mannequin.ts'
import { createPair } from '../src/scene/pair.ts'
import { createPortraits } from '../src/scene/portrait.ts'
import { hasModel } from '../src/scene/roster.ts'

function puppet() {
  const geometry = new BoxGeometry()
  const freed = vi.spyOn(geometry, 'dispose')
  const group = new Group().add(new Mesh(geometry, new MeshBasicMaterial()))
  return { group, setPose: () => {}, freed }
}
/** Загрузка, которую тест завершает сам и в нужном порядке. */
function loader() {
  const asked: { id: FighterId; side: number; done: (p: Puppet | null) => void }[] = []
  const load = (id: FighterId, side: 1 | -1) => new Promise<Puppet | null>((done) => asked.push({ id, side, done }))
  return { asked, load }
}
const tick = () => new Promise((r) => setTimeout(r))

it('у кого есть модели', () => {
  expect(FIGHTER_IDS.filter(hasModel)).toEqual(['ayaal', 'dyuluur', 'aisen', 'keskil', 'ivan', 'sandal', 'tuyaara', 'sardaana'])
})

describe('пара на сцене', () => {
  it('грузит только двоих; смена освобождает прежних', async () => {
    const scene = new Group()
    const { asked, load } = loader()
    const pair = createPair(scene, load)
    pair.set(['ayaal', 'dyuluur'])
    expect(asked.map((a) => [a.id, a.side])).toEqual([['ayaal', 1], ['dyuluur', -1]])
    const [a, b] = [puppet(), puppet()]
    asked[0].done(a)
    asked[1].done(b)
    await tick()
    expect(scene.children).toEqual(expect.arrayContaining([a.group, b.group]))
    pair.set(['ayaal', 'dyuluur'])
    expect(asked).toHaveLength(2)
    pair.set(['dyuluur', 'dyuluur'])
    expect(asked).toHaveLength(3)
    expect(a.freed).toHaveBeenCalled()
    expect(b.freed).not.toHaveBeenCalled()
    expect(scene.children).toHaveLength(2)
  })

  it('опоздавшая загрузка прежней пары на сцену не попадает', async () => {
    const scene = new Group()
    const { asked, load } = loader()
    const pair = createPair(scene, load)
    pair.set(['ayaal', 'dyuluur'])
    pair.set(['dyuluur', 'ayaal'])
    const [fresh, late] = [puppet(), puppet()]
    asked[2].done(fresh)
    asked[0].done(late)
    await tick()
    expect(scene.children).toContain(fresh.group)
    expect(scene.children).not.toContain(late.group)
    expect(late.freed).toHaveBeenCalled()
    expect(pair.people[0]).toBe(fresh)
  })
})

describe('портреты', () => {
  it('снимает один раз, по очереди, и закрывает контекст после очереди', async () => {
    const shoot = vi.fn(async (id: FighterId) => `data:${id}`)
    const close = vi.fn()
    const open = vi.fn(() => ({ shoot, close }))
    const portrait = createPortraits(open)
    const all = await Promise.all([portrait('ayaal'), portrait('dyuluur'), portrait('ayaal')])
    expect(all).toEqual(['data:ayaal', 'data:dyuluur', 'data:ayaal'])
    await tick()
    expect(shoot).toHaveBeenCalledTimes(2)
    expect(open).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('неудачу не запоминает', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = true
    const portrait = createPortraits(() => ({
      shoot: async () => {
        if (fail) throw new Error('нет сети')
        return 'ok'
      },
      close: () => {},
    }))
    expect(await portrait('ayaal')).toBeNull()
    fail = false
    expect(await portrait('ayaal')).toBe('ok')
  })
})
