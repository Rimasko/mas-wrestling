import { Bone, Texture, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { beforeAll, expect, it } from 'vitest'
import model from '../src/assets/ayaal.glb?inline'
import { Athlete, bytes } from '../src/scene/athlete.ts'

const pose = { x: 0.2, stepDir: 0, stepLen: 0.3, stepProgress: 1, lean: 0.3, roll: 0, slide: 0, lift: 0 }
const grips = (z: number): [Vector3, Vector3] => [new Vector3(0.01, 0.42, z), new Vector3(0.39, 0.42, z)]
let hero: Athlete

beforeAll(async () => {
  const { scene } = await new GLTFLoader().parseAsync(await bytes(model), '')
  hero = new Athlete({ scene, map: new Texture() }, 1)
})

const at = (name: string) => {
  hero.group.updateMatrixWorld(true)
  const bone = hero.group.getObjectByName(name)
  if (!(bone instanceof Bone)) throw new Error(`нет кости ${name}`)
  return bone.getWorldPosition(new Vector3())
}

it.each([-0.26, 0, 0.26])('обе кисти держат мас, где бы он ни был (z = %s)', (z) => {
  for (const lean of [-0.75, -0.32, 0.3, 0.62]) {
    const hands = grips(z)
    hero.setPose({ ...pose, lean, hands })
    // Ближний боец сидит к нам спиной: левая рука слева.
    expect(at('handL').distanceTo(hands[0]), `левая, наклон ${lean}`).toBeLessThan(0.09)
    expect(at('handR').distanceTo(hands[1]), `правая, наклон ${lean}`).toBeLessThan(0.09)
  }
})

it('стопы стоят у доски, таз не проваливается в пол', () => {
  hero.setPose({ ...pose, hands: grips(0) })
  for (const foot of ['footL', 'footR']) expect(at(foot).z).toBeCloseTo(0.1, 1)
  expect(at('hips').y).toBeGreaterThan(0.1)
})

it('без маса поза считается без ошибок', () => {
  hero.setPose({ ...pose, lean: -1.42, slide: -0.55, hands: null })
  for (const name of ['handL', 'head', 'index3R']) expect(at(name).toArray().every(Number.isFinite), name).toBe(true)
})
