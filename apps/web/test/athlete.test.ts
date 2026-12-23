import { Bone, Texture, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import ayaal from '../src/assets/ayaal.glb?inline'
import champion from '../src/assets/champion.glb?inline'
import { bytes } from '../src/bytes.ts'
import { Athlete } from '../src/scene/athlete.ts'
import { ROSTER } from '../src/scene/roster.ts'

const AYAAL = ROSTER.ayaal!
const CHAMPION = ROSTER.dyuluur!
const pose = { x: 0.2, stepDir: 0, stepLen: 0.3, stepProgress: 1, lean: 0.3, roll: 0, slide: 0, lift: 0 }

// Ближний сидит к нам спиной, поэтому левая рука у него слева; у дальнего наоборот.
describe.each([
  { who: 'Айаал', model: ayaal, build: AYAAL.build, side: 1 as const, half: 0.19, left: 'handL', right: 'handR' },
  { who: 'Чемпион', model: champion, build: CHAMPION.build, side: -1 as const, half: 0.085, left: 'handR', right: 'handL' },
  { who: 'Чемпион за себя', model: champion, build: CHAMPION.build, side: 1 as const, half: 0.19, left: 'handL', right: 'handR' },
  { who: 'Айаал соперником', model: ayaal, build: AYAAL.build, side: -1 as const, half: 0.085, left: 'handR', right: 'handL' },
])('$who', ({ model, build, side, half, left, right }) => {
  let hero: Athlete
  const grips = (z: number): [Vector3, Vector3] => [new Vector3(0.2 - half, 0.42, z), new Vector3(0.2 + half, 0.42, z)]
  const at = (name: string) => {
    hero.group.updateMatrixWorld(true)
    const bone = hero.group.getObjectByName(name)
    if (!(bone instanceof Bone)) throw new Error(`нет кости ${name}`)
    return bone.getWorldPosition(new Vector3())
  }

  beforeAll(async () => {
    const { scene } = await new GLTFLoader().parseAsync(await bytes(model), '')
    hero = new Athlete({ scene, map: new Texture() }, side, build)
  })

  it.each([-0.26, 0, 0.26])('обе кисти держат мас, где бы он ни был (z = %s)', (z) => {
    for (const lean of [-0.75, -0.32, 0.3, 0.62]) {
      const hands = grips(z)
      hero.setPose({ ...pose, lean, hands })
      expect(at(left).distanceTo(hands[0]), `слева, наклон ${lean}`).toBeLessThan(0.1)
      expect(at(right).distanceTo(hands[1]), `справа, наклон ${lean}`).toBeLessThan(0.1)
    }
  })

  /** Насколько плечи дальше от доски, чем таз: плюс — лежит назад, минус — наклонён вперёд. */
  const recline = () => side * ((at('upperL').z + at('upperR').z) / 2 - at('hips').z)

  it('тянет назад прямыми руками, а проигрывая, наклоняется вперёд', () => {
    hero.setPose({ ...pose, lean: -0.42, hands: grips(side * 0.32) })
    expect(recline()).toBeGreaterThan(0.1)
    for (const t of ['L', 'R']) {
      const elbow = at(`fore${t}`)
      const angle = at(`upper${t}`).sub(elbow).angleTo(at(`hand${t}`).sub(elbow))
      expect(angle, `локоть ${t}`).toBeGreaterThan(2.5)
    }
    hero.setPose({ ...pose, lean: 0.4, hands: grips(side * -0.32) })
    expect(recline()).toBeLessThan(-0.15)
  })

  it('корпус идёт за масом плавно, без скачков', () => {
    let before: Vector3 | null = null
    for (let i = 0; i <= 120; i++) {
      const z = -0.66 + i * 0.011
      hero.setPose({ ...pose, lean: 0.4 - side * (z / 0.66) * 0.5, hands: grips(z) })
      const now = at('neck')
      if (before) expect(now.distanceTo(before), `z = ${z.toFixed(2)}`).toBeLessThan(0.05)
      before = now
    }
  })

  it('стопы стоят у доски, таз не проваливается в пол', () => {
    hero.setPose({ ...pose, hands: grips(0) })
    for (const foot of ['footL', 'footR']) expect(at(foot).z).toBeCloseTo(side * 0.1, 1)
    expect(at('hips').y).toBeGreaterThan(0.1)
  })

  it('ноги вытянуты к доске, колени не торчат к груди', () => {
    const knee = (t: string) => at(`thigh${t}`).sub(at(`shin${t}`)).angleTo(at(`foot${t}`).sub(at(`shin${t}`)))
    for (const [lean, least] of [[0.12, 1.75], [-0.42, 1.4], [0.38, 1.9]]) {
      hero.setPose({ ...pose, x: 0, lean, hands: [new Vector3(-half, 0.46, 0), new Vector3(half, 0.46, 0)] })
      for (const t of ['L', 'R']) expect(knee(t), `наклон ${lean}, колено ${t}`).toBeGreaterThan(least)
    }
  })

  it('без маса поза считается без ошибок', () => {
    hero.setPose({ ...pose, lean: -1.42, slide: -0.55, hands: null })
    for (const name of ['handL', 'head', 'index3R']) expect(at(name).toArray().every(Number.isFinite), name).toBe(true)
  })

  it('упавший лежит: шея не сломана, руки на полу, а не в нём', () => {
    for (let i = 0; i < 40; i++) hero.setPose({ ...pose, x: 0, lean: -1.42, slide: -0.42, hands: null })
    const back = at('neck').sub(at('chest'))
    expect(back.angleTo(at('head').sub(at('neck')))).toBeLessThan(0.5)
    for (const t of ['L', 'R']) for (const bone of ['fore', 'hand']) {
      const { y } = at(`${bone}${t}`)
      expect(y, `${bone}${t}`).toBeGreaterThan(0)
      expect(y, `${bone}${t}`).toBeLessThan(0.25)
    }
  })

  it('на награждении стоит и держит мас над головой', () => {
    if (side !== -1) return
    const mas = hero.raise(0.55)
    const head = at('head').y
    expect(mas.y).toBeGreaterThan(head + 0.2)
    expect(at('hips').y).toBeGreaterThan(0.6)
    for (const foot of ['footL', 'footR']) expect(at(foot).y).toBeCloseTo(build.ankle.y, 1)
    for (const hand of ['handL', 'handR']) {
      expect(at(hand).y, hand).toBeGreaterThan(head)
      expect(Math.abs(at(hand).z - mas.z), hand).toBeLessThan(0.15)
    }
  })
})
