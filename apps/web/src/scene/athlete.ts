import { Bone, Group, Matrix4, MeshToonMaterial, Quaternion, SkinnedMesh, SRGBColorSpace, TextureLoader, Vector3 } from 'three'
import type { Object3D, Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { solveTwoBone } from './ik.ts'
import { shadowBlob } from './mannequin.ts'
import type { Pose, Puppet } from './mannequin.ts'
import { ramp } from './materials.ts'

/** Размеры, которые у каждого бойца свои. Метры, кроме scale и toe. */
export interface Build {
  /** Модели из Meshy ростом около 1,9: множитель задаёт рост в игре. */
  scale: number
  /** Таз сидящего: высота и расстояние до доски. */
  hip: { y: number; z: number }
  /** Лодыжка: пятка на полу, подошва на доске. */
  ankle: { y: number; z: number }
  /** Где мас лежит в ладони: вперёд от запястья и под кистью. */
  palm: { along: number; under: number }
  /** Насколько ноги расставлены от центра. */
  stance: number
  /** Куда смотрят носки на исходной модели: в игре стопы выпрямляем. */
  toe: number
}

const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const
/** Сгиб фаланг от ладони, радианы, нарастающим итогом: хват и раскрытая кисть. */
const GRIP = [0.95, 2.35, 3.35]
const OPEN = [0.25, 0.6, 0.9]
const THUMB_GRIP = [1.0, 1.75]
const THUMB_OPEN = [0.15, 0.35]

type Tag = 'L' | 'R'

export interface AthleteAsset {
  scene: Object3D
  map: Texture
}

export async function bytes(url: string): Promise<ArrayBuffer> {
  if (!url.startsWith('data:')) return (await fetch(url)).arrayBuffer()
  // В сборке одним файлом модель лежит прямо в странице, а fetch там закрыт.
  const raw = atob(url.slice(url.indexOf(',') + 1))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer
}

export async function loadAthlete(modelUrl: string, mapUrl: string): Promise<AthleteAsset> {
  const [gltf, map] = await Promise.all([
    bytes(modelUrl).then((b) => new GLTFLoader().parseAsync(b, '')),
    new TextureLoader().loadAsync(mapUrl),
  ])
  map.colorSpace = SRGBColorSpace
  map.flipY = false
  return { scene: gltf.scene, map }
}

const basis = (dir: Vector3, pole: Vector3): Quaternion => {
  const x = dir.clone().normalize()
  const y = pole.clone().addScaledVector(x, -pole.dot(x)).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)))
}
const mix = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t)

/** Боец со скелетом: та же поза, что у манекена, но сетка гнётся по костям. */
export class Athlete implements Puppet {
  readonly group = new Group()
  private bones = new Map<string, Bone>()
  private restP = new Map<string, Vector3>()
  private restQ = new Map<string, Quaternion>()
  /** Поворот кости из покоя в позу и её место в мире, считаются каждый кадр. */
  private turn = new Map<string, Quaternion>()
  private place = new Map<string, Vector3>()
  private shadow = shadowBlob()
  private facing: number
  private open = 0

  constructor(asset: AthleteAsset, private side: 1 | -1, private build: Build) {
    this.facing = -side
    const material = new MeshToonMaterial({ map: asset.map, gradientMap: ramp, color: '#dadada' })
    asset.scene.updateMatrixWorld(true)
    asset.scene.traverse((o) => {
      if (o instanceof Bone) {
        this.bones.set(o.name, o)
        this.restP.set(o.name, o.getWorldPosition(new Vector3()))
        this.restQ.set(o.name, o.getWorldQuaternion(new Quaternion()))
      } else if (o instanceof SkinnedMesh) {
        o.material = material
        o.frustumCulled = false
        o.castShadow = true
      }
    })
    asset.scene.scale.setScalar(this.build.scale)
    this.group.add(asset.scene, this.shadow)
  }

  setPose(p: Pose): void {
    const { side } = this
    const hip = new Vector3(p.x, this.build.hip.y + p.lift, side * (this.build.hip.z - p.slide))
    const across = p.hands ? p.hands[1].clone().sub(p.hands[0]).normalize() : new Vector3(1, 0, 0)
    this.open += ((p.hands ? 0 : 1) - this.open) * 0.2

    let lean = p.lean
    this.spine(hip, lean, p.roll)
    if (p.hands) {
      // Тянемся корпусом за масом, пока обе руки не достанут; остаток добирает таз.
      while (this.miss(p.hands, across) > 0 && lean < 1.2) this.spine(hip, (lean += 0.03), p.roll)
      const miss = this.miss(p.hands, across)
      if (miss > 0) {
        const mid = mix(p.hands[0], p.hands[1], 0.5)
        hip.add(mid.sub(this.place.get('chest')!).setY(0).setLength(miss + 0.02))
        this.spine(hip, lean, p.roll)
      }
    }
    this.shadow.position.set(hip.x, this.shadow.position.y, hip.z)

    for (const s of [-1, 1] as const) {
      const tag: Tag = s * side > 0 ? 'R' : 'L'
      this.arm(tag, s, p.hands ? p.hands[s < 0 ? 0 : 1] : null, across)
      this.leg(tag, s, p)
    }
    for (const [name, bone] of this.bones) {
      const q = this.turn.get(name)!.clone().multiply(this.restQ.get(name)!)
      const parent = bone.parent instanceof Bone ? bone.parent.name : null
      if (parent) q.premultiply(this.turn.get(parent)!.clone().multiply(this.restQ.get(parent)!).invert())
      else bone.position.copy(hip).divideScalar(this.build.scale)
      bone.quaternion.copy(q)
    }
  }

  /** Поворачивает кость так, чтобы направление и «верх» из покоя совпали с нужными. */
  private aim(name: string, restDir: Vector3, restPole: Vector3, dir: Vector3, pole: Vector3): Quaternion {
    const q = basis(dir, pole).multiply(basis(restDir, restPole).invert())
    this.turn.set(name, q)
    return q
  }

  private rest(from: string, to: string): Vector3 {
    return this.restP.get(to)!.clone().sub(this.restP.get(from)!)
  }

  /** Место сустава, жёстко связанного с уже поставленной костью. */
  private follow(parent: string, name: string): Vector3 {
    const v = this.rest(parent, name).multiplyScalar(this.build.scale).applyQuaternion(this.turn.get(parent)!).add(this.place.get(parent)!)
    this.place.set(name, v)
    return v
  }

  private spine(hip: Vector3, lean: number, roll: number): void {
    const { facing } = this
    const up = (a: number) => new Vector3(Math.sin(roll), Math.cos(a) * Math.cos(roll), Math.sin(a) * Math.cos(roll) * facing)
    const front = (a: number) => new Vector3(0, -Math.sin(a), Math.cos(a) * facing)
    const Y = new Vector3(0, 1, 0)
    const Z = new Vector3(0, 0, 1)
    this.place.set('hips', hip)
    // Сидя спина гнётся дугой: таз завален назад, грудь опережает. Лёжа — прямая.
    const bend = 0.6 * Math.max(0, Math.cos(lean))
    const top = lean + bend * 0.4
    const chain = [['hips', lean - bend], ['spine', lean], ['chest', top]] as const
    let prev = ''
    for (const [name, a] of chain) {
      if (prev) this.follow(prev, name)
      this.aim(name, Y, Z, up(a), front(a))
      prev = name
    }
    // Голова держит взгляд на сопернике, как бы ни наклонился корпус.
    const chestUp = up(top)
    const look = new Vector3(0, -0.22, facing)
    this.follow('chest', 'neck')
    this.aim('neck', Y, Z, mix(chestUp, Y, 0.45), mix(front(lean), look, 0.5))
    this.follow('neck', 'head')
    this.aim('head', Y, Z, mix(chestUp, Y, 0.8), look)
    for (const t of ['L', 'R']) {
      this.follow('chest', `clav${t}`)
      this.turn.set(`clav${t}`, this.turn.get('chest')!.clone())
      this.follow(`clav${t}`, `upper${t}`)
    }
  }

  /** Куда поставить запястье, чтобы мас лёг в ладонь. */
  private wrist(shoulder: Vector3, grip: Vector3, across: Vector3): { at: Vector3; dir: Vector3; back: Vector3 } {
    const dir = grip.clone().sub(shoulder)
    dir.addScaledVector(across, -dir.dot(across)).normalize()
    const back = across.clone().cross(dir)
    if (back.y < 0) back.negate()
    return { at: grip.clone().addScaledVector(dir, -this.build.palm.along).addScaledVector(back, this.build.palm.under), dir, back }
  }

  private miss(hands: [Vector3, Vector3], across: Vector3): number {
    const max = (this.rest('upperL', 'foreL').length() + this.rest('foreL', 'handL').length()) * this.build.scale - 0.012
    let miss = 0
    for (const s of [-1, 1] as const) {
      const shoulder = this.place.get(`upper${s * this.side > 0 ? 'R' : 'L'}`)!
      miss = Math.max(miss, this.wrist(shoulder, hands[s < 0 ? 0 : 1], across).at.distanceTo(shoulder) - max)
    }
    return miss
  }

  private arm(tag: Tag, s: number, grip: Vector3 | null, across: Vector3): void {
    const { side } = this
    const shoulder = this.place.get(`upper${tag}`)!
    const free = shoulder.clone().add(new Vector3(s * 0.22, -0.3, side * 0.1))
    free.y = Math.max(0.08, free.y)
    const w = grip ? this.wrist(shoulder, grip, across) : null
    const upper = this.rest(`upper${tag}`, `fore${tag}`)
    const fore = this.rest(`fore${tag}`, `hand${tag}`)
    const pole = new Vector3(s * 0.75, -0.75, side * 0.2)
    const ik = solveTwoBone(shoulder, w?.at ?? free, pole, upper.length() * this.build.scale, fore.length() * this.build.scale)
    const back = new Vector3(0, 0, -1)
    const elbow = pole.clone().normalize()
    const foreDir = ik.end.clone().sub(ik.joint)
    this.aim(`upper${tag}`, upper, back, ik.joint.clone().sub(shoulder), elbow)
    // Предплечье доворачивается к кисти наполовину, чтобы запястье не скручивалось.
    const handBack = w?.back ?? elbow.clone().negate()
    this.aim(`fore${tag}`, fore, back, foreDir, mix(elbow, handBack.clone().negate(), 0.5))

    const knuckles = this.rest(`index1${tag}`, `pinky1${tag}`).setZ(0).normalize()
    const front = new Vector3(0, 0, 1)
    const handRest = knuckles.clone().cross(front)
    if (handRest.y > 0) handRest.negate()
    const hand = this.aim(`hand${tag}`, handRest, front, w?.dir ?? foreDir, handBack)

    // Ось сгиба — линия костяшек, знак такой, чтобы пальцы шли к ладони.
    const axis = knuckles.clone()
    if (axis.clone().cross(handRest).z > 0) axis.negate()
    const curl = (names: string[], grips: number[], opens: number[], restDir: Vector3) => {
      const straight = new Quaternion().setFromUnitVectors(restDir.clone().setZ(0).normalize(), handRest)
      names.forEach((name, i) => {
        const a = grips[i] + (opens[i] - grips[i]) * this.open
        this.turn.set(name, hand.clone().multiply(new Quaternion().setFromAxisAngle(axis, a)).multiply(straight))
      })
    }
    for (const f of FINGERS) curl([1, 2, 3].map((n) => `${f}${n}${tag}`), GRIP, OPEN, this.rest(`${f}1${tag}`, `${f}2${tag}`))
    curl([1, 2].map((n) => `thumb${n}${tag}`), THUMB_GRIP, THUMB_OPEN, this.rest(`thumb1${tag}`, `thumb2${tag}`))
  }

  private leg(tag: Tag, s: number, p: Pose): void {
    const { side, facing } = this
    const hip = this.follow('hips', `thigh${tag}`)
    const thigh = this.rest(`thigh${tag}`, `shin${tag}`)
    const shin = this.rest(`shin${tag}`, `foot${tag}`)
    // Первой идёт нога со стороны движения, вторая приставляется.
    const t = Math.min(1, Math.max(0, p.stepDir === s ? p.stepProgress * 2 : p.stepProgress * 2 - 1))
    const x = p.x + p.stepDir * p.stepLen * (t - p.stepProgress) + s * this.build.stance
    const lift = Math.sin(t * Math.PI) * 0.09
    const ankle = new Vector3(x, this.build.ankle.y + lift, side * (this.build.ankle.z + lift * 0.5))
    const pole = new Vector3(s * 0.35, 1, 0)
    const ik = solveTwoBone(hip, ankle, pole, thigh.length() * this.build.scale, shin.length() * this.build.scale)
    const front = new Vector3(0, 0, 1)
    this.aim(`thigh${tag}`, thigh, front, ik.joint.clone().sub(hip), pole)
    this.aim(`shin${tag}`, shin, front, ik.end.clone().sub(ik.joint), pole)
    this.aim(`foot${tag}`, this.restToe(tag), new Vector3(0, -1, 0), new Vector3(s * 0.08, 1, side * 0.1), new Vector3(0, 0, facing))
  }

  private restToe(tag: Tag): Vector3 {
    return new Vector3(Math.sin(this.build.toe) * (tag === 'R' ? -1 : 1), 0, Math.cos(this.build.toe))
  }
}
