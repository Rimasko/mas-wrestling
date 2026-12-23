import { Bone, Group, ImageLoader, Matrix4, MeshToonMaterial, Quaternion, SkinnedMesh, SRGBColorSpace, Texture, Vector3 } from 'three'
import type { Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { bytes } from '../bytes.ts'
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
  /** Ближе и дальше этого от доски таз не уходит: колени сложены и ноги прямые. */
  reach: [number, number]
  /** Лодыжка: пятка на полу, подошва на доске. */
  ankle: { y: number; z: number }
  /** Где мас лежит в ладони: вперёд от запястья и под кистью. */
  palm: { along: number; under: number }
  /** Насколько ноги расставлены от центра. */
  stance: number
  /** Куда смотрят носки на исходной модели: в игре стопы выпрямляем. */
  toe: number
}

/** Удобная посадка: во сколько раз таз дальше от доски, чем `hip.z`, и сколько к этому добавляет наклон. */
const SEAT = { base: 1.17, lean: 0.15 }
/**
 * Сначала к масу тянется корпус, на столько метров; дальше ноги складываются на долю `share` остатка.
 * `lean`: кто тянет назад, держит ноги прямее, а кого утаскивают, складывается раньше, чем ляжет на колени.
 */
const FOLD = { after: 0.2, share: 0.75, lean: 0.25 }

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

const pending = new Map<string, Promise<[ArrayBuffer, HTMLImageElement]>>()

/** Файлы бойца. Заставка и сцена просят их одновременно, а Safari качал бы дважды: идущая загрузка — общая. */
export function fetchAthlete(modelUrl: string, mapUrl: string): Promise<[ArrayBuffer, HTMLImageElement]> {
  let job = pending.get(modelUrl)
  if (!job) {
    job = Promise.all([bytes(modelUrl), new ImageLoader().loadAsync(mapUrl)]).finally(() => pending.delete(modelUrl))
    pending.set(modelUrl, job)
  }
  return job
}

export async function loadAthlete(modelUrl: string, mapUrl: string): Promise<AthleteAsset> {
  const [model, image] = await fetchAthlete(modelUrl, mapUrl)
  const gltf = await new GLTFLoader().parseAsync(model, '')
  const map = new Texture(image)
  // Под мышками сетка сильно растянута: без этого край одежды там размывается.
  map.anisotropy = 8
  map.needsUpdate = true
  map.colorSpace = SRGBColorSpace
  map.flipY = false
  return { scene: gltf.scene, map }
}

const basis = (dir: Vector3, pole: Vector3): Quaternion => {
  const x = dir.clone().normalize()
  const y = pole.clone().addScaledVector(x, -pole.dot(x)).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)))
}
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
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
  /** Насколько боец лежит на спине без маса: 0 — сидит, 1 — лежит. */
  private flat = 0
  /** Расстояние от таза до доски в последней позе с масом. */
  private seat: number

  constructor(asset: AthleteAsset, private side: 1 | -1, private build: Build) {
    this.facing = -side
    this.seat = build.hip.z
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
    const hip = new Vector3(p.x, this.build.hip.y + p.lift, 0)
    const across = p.hands ? p.hands[1].clone().sub(p.hands[0]).normalize() : new Vector3(1, 0, 0)
    this.open += ((p.hands ? 0 : 1) - this.open) * 0.2

    const down = p.hands ? 0 : Math.min(1, Math.max(0, (-p.lean - 0.5) / 0.6))
    this.flat = down * down * (3 - 2 * down)
    if (p.hands) this.hold(hip, p, p.hands, across)
    else {
      // Мас отпущен: тело уходит оттуда, где его держали руки.
      hip.z = side * (this.seat - p.slide)
      this.spine(hip, p.lean, p.roll, 0)
    }
    this.shadow.position.set(hip.x, this.shadow.position.y, hip.z)

    for (const s of [-1, 1] as const) {
      const tag: Tag = s * side > 0 ? 'R' : 'L'
      this.arm(tag, s, p.hands ? p.hands[s < 0 ? 0 : 1] : null, across)
      this.leg(tag, s, p)
    }
    this.apply(hip)
  }

  /**
   * Награждение: стоит лицом к камере (нужен `side` = −1) и держит мас над головой.
   * Ставится на расстоянии `z` от доски и возвращает, где оказался мас.
   */
  raise(z: number): Vector3 {
    const { build } = this
    // Ноги, спина и голова — как в исходной модели: она уже стоит прямо.
    for (const name of this.bones.keys()) this.turn.set(name, new Quaternion())
    const floor = this.restP.get('footL')!.y
    const hip = new Vector3(0, (this.restP.get('hips')!.y - floor) * build.scale + build.ankle.y, z)
    this.place.set('hips', hip)
    for (const chain of [['hips', 'spine', 'chest', 'neck', 'head'], ['chest', 'clavL', 'upperL'], ['chest', 'clavR', 'upperR']]) {
      for (let i = 1; i < chain.length; i++) this.follow(chain[i - 1], chain[i])
    }
    const mas = new Vector3(0, this.place.get('upperL')!.y + this.armLength() * 0.98, z + 0.06)
    const across = new Vector3(1, 0, 0)
    this.open = 0
    this.flat = 0
    for (const s of [-1, 1] as const) {
      this.arm(s * this.side > 0 ? 'R' : 'L', s, mas.clone().addScaledVector(across, s * 0.19), across)
    }
    this.apply(hip)
    this.shadow.position.set(0, this.shadow.position.y, z)
    return mas
  }

  /** Переносит посчитанные повороты на кости скелета. */
  private apply(hip: Vector3): void {
    for (const [name, bone] of this.bones) {
      const q = this.turn.get(name)!.clone().multiply(this.restQ.get(name)!)
      const parent = bone.parent instanceof Bone ? bone.parent.name : null
      if (parent) q.premultiply(this.turn.get(parent)!.clone().multiply(this.restQ.get(parent)!).invert())
      else bone.position.copy(hip).divideScalar(this.build.scale)
      bone.quaternion.copy(q)
    }
  }

  /**
   * Поза с масом в руках. Руки почти прямые, поэтому расстояние от плеч до маса постоянно, а таз и наклон
   * спины подстраиваются: мас идёт ко мне — ложусь назад и выпрямляю ноги, от меня — тянет вперёд за собой.
   * Таз держится от доски на удобном расстоянии: иначе он подъезжал бы под плечи, а колени торчали бы к груди.
   */
  private hold(hip: Vector3, p: Pose, hands: [Vector3, Vector3], across: Vector3): void {
    const { side, build } = this
    const mid = mix(hands[0], hands[1], 0.5)
    const yaw = Math.max(-0.5, Math.min(0.5, Math.atan2(mid.x - p.x, 0.75)))
    // Чем сильнее тянет назад, тем прямее руки; в упоре локти чуть согнуты.
    const taut = this.armLength() * (p.lean < 0 ? 0.99 : 0.965)
    const torso = this.rest('hips', 'upperL').y * build.scale
    let lean = p.lean
    const home = build.hip.z * (SEAT.base + SEAT.lean * p.lean)
    let seat = home
    let near = home
    for (let i = 0; i < 7; i++) {
      hip.z = side * seat
      this.spine(hip, lean, p.roll, yaw)
      const gap = this.gap(hands, across, taut)
      // Считаем один раз, от исходного наклона: иначе порог дрожал бы вместе с позой.
      if (i === 0) near = Math.max(build.reach[0], home - Math.max(0, gap + FOLD.lean * p.lean - FOLD.after) * FOLD.share)
      // Сначала двигается таз, сколько позволяют ноги, остаток добирает спина.
      const next = Math.min(build.reach[1], Math.max(near, seat - gap))
      const rest = seat - gap - next
      seat = next
      lean = Math.max(-1, Math.min(1.05, lean - rest / (torso * Math.max(0.45, Math.cos(lean)))))
    }
    hip.z = side * seat
    this.spine(hip, lean, p.roll, yaw)
    const left = this.gap(hands, across, this.armLength() * 0.995)
    if (left > 0) {
      // Дальше не согнуться: мас утаскивает с места, таз отрывается от пола.
      hip.z -= side * left
      hip.y += Math.min(0.32, left * 0.9)
      this.spine(hip, lean, p.roll, yaw)
    }
    this.seat = side * hip.z
  }

  private armLength(): number {
    return (this.rest('upperL', 'foreL').length() + this.rest('foreL', 'handL').length()) * this.build.scale
  }

  /** Насколько плечи дальше от маса, чем достают руки длиной `reach`, вдоль поля; минус — ближе. */
  private gap(hands: [Vector3, Vector3], across: Vector3, reach: number): number {
    let gap = -Infinity
    for (const s of [-1, 1] as const) {
      const shoulder = this.place.get(`upper${s * this.side > 0 ? 'R' : 'L'}`)!
      const { at } = this.wrist(shoulder, hands[s < 0 ? 0 : 1], across)
      const flat = Math.sqrt(Math.max(0.01, reach * reach - (shoulder.y - at.y) ** 2 - (shoulder.x - at.x) ** 2))
      gap = Math.max(gap, this.side * (shoulder.z - at.z) - flat)
    }
    return gap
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

  private spine(hip: Vector3, lean: number, roll: number, yaw: number): void {
    const { facing } = this
    const turnY = (v: Vector3, k: number) => v.applyAxisAngle(Y, yaw * k * facing)
    const up = (a: number, k: number) => turnY(new Vector3(Math.sin(roll * k), Math.cos(a) * Math.cos(roll * k), Math.sin(a) * Math.cos(roll * k) * facing), k)
    const front = (a: number, k: number) => turnY(new Vector3(0, -Math.sin(a), Math.cos(a) * facing), k)
    this.place.set('hips', hip)
    // Назад тянут прямой спиной, вперёд она округляется. Скручивание и завал нарастают от таза к груди.
    const bend = Math.max(0.06, Math.min(0.42, 0.16 + lean * 0.4))
    const top = lean + bend * 0.45
    const chain = [['hips', lean - bend, 0.35], ['spine', lean, 0.7], ['chest', top, 1]] as const
    let prev = ''
    for (const [name, a, k] of chain) {
      if (prev) this.follow(prev, name)
      this.aim(name, Y, Z, up(a, k), front(a, k))
      prev = name
    }
    // Голова держит взгляд на сопернике, как бы ни наклонился корпус.
    const chestUp = up(top, 1)
    // Упавший кладёт голову вслед за спиной: иначе шея ломалась бы под прямым углом.
    const { flat } = this
    const look = mix(turnY(new Vector3(0, -0.2, facing), 0.8), front(top, 1), flat)
    this.follow('chest', 'neck')
    this.aim('neck', Y, Z, mix(chestUp, Y, 0.45 - 0.33 * flat), mix(front(lean, 1), look, 0.5))
    this.follow('neck', 'head')
    this.aim('head', Y, Z, mix(chestUp, Y, 0.8 - 0.58 * flat), look)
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

  private arm(tag: Tag, s: number, grip: Vector3 | null, across: Vector3): void {
    const { side, flat } = this
    const shoulder = this.place.get(`upper${tag}`)!
    // Лёжа руки раскинуты по полу, ладонями вверх.
    const free = shoulder.clone().add(mix(new Vector3(s * 0.22, -0.3, side * 0.1), new Vector3(s * 0.4, -0.3, side * -0.16), flat))
    free.y = Math.max(0.08 - 0.03 * flat, free.y)
    const w = grip ? this.wrist(shoulder, grip, across) : null
    const upper = this.rest(`upper${tag}`, `fore${tag}`)
    const fore = this.rest(`fore${tag}`, `hand${tag}`)
    const pole = mix(new Vector3(s * 0.75, -0.75, side * 0.2), new Vector3(s * 0.5, 0, side), grip ? 0 : flat)
    const ik = solveTwoBone(shoulder, w?.at ?? free, pole, upper.length() * this.build.scale, fore.length() * this.build.scale)
    const back = new Vector3(0, 0, -1)
    const elbow = pole.clone().normalize()
    const foreDir = ik.end.clone().sub(ik.joint)
    this.aim(`upper${tag}`, upper, back, ik.joint.clone().sub(shoulder), elbow)
    // Предплечье доворачивается к кисти наполовину, чтобы запястье не скручивалось.
    const handBack = w?.back ?? mix(elbow.clone().negate(), new Vector3(0, -1, 0), flat)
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
    const pole = new Vector3(s * 0.5, 1, 0)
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
