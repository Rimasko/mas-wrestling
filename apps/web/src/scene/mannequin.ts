import {
  BoxGeometry, CapsuleGeometry, DataTexture, LinearFilter, PlaneGeometry, Group, Mesh, SphereGeometry, Vector3,
} from 'three'
import type { Material } from 'three'
import { solveTwoBone } from './ik.ts'
import { flat, toon } from './materials.ts'

const TORSO = 0.46
const ARM = 0.33
const LEG = 0.45
const UP = new Vector3(0, 1, 0)

export interface Pose {
  /** Положение вдоль доски и ход текущего шага 0…1 (1 — стоит). */
  x: number
  stepDir: number
  stepLen: number
  stepProgress: number
  /** Наклон корпуса: + вперёд к доске, − назад, радианы. */
  lean: number
  /** Завал вбок, радианы. */
  roll: number
  /** Сдвиг таза к доске, метры. */
  slide: number
  /** Подъём таза над полом, метры. */
  lift: number
  /** Точки хвата в мире или null, если руки сорваны. */
  hands: [Vector3, Vector3] | null
}

/** Всё, что умеет вставать в позу бойца. */
export interface Puppet {
  readonly group: Group
  setPose(p: Pose): void
}

/** Белое в центре, чёрное по краю. */
const falloff = (() => {
  const n = 32
  const px = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot((i % n) - (n - 1) / 2, Math.floor(i / n) - (n - 1) / 2) / (n / 2)
    px.fill(255 * Math.max(0, 1 - r) ** 1.4, i * 4, i * 4 + 4)
  }
  const t = new DataTexture(px, n, n)
  t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
})()

/** Мягкое пятно под сидящим: контакт с матом, а направление даёт настоящая тень. */
export function shadowBlob(): Mesh {
  const blob = new Mesh(new PlaneGeometry(1.1, 1.1), flat({ color: '#05080f', alphaMap: falloff, transparent: true, opacity: 0.55, depthWrite: false }))
  blob.rotation.x = -Math.PI / 2
  blob.position.y = 0.006
  return blob
}

/** Серый манекен. Сидит за доской, все суставы ставятся по позе каждый кадр. */
export class Mannequin implements Puppet {
  readonly group = new Group()
  private parts = new Map<string, Mesh>()
  private shadow = shadowBlob()
  private facing: number

  /** `side` = +1 — ближний к камере, −1 — дальний. */
  constructor(private side: 1 | -1, shorts: string) {
    this.facing = -side
    const skin = toon('#c3c8d1')
    const joint = toon('#8f97a5')
    const cloth = toon(shorts)
    const add = (name: string, geo: ConstructorParameters<typeof Mesh>[0], mat: Material) => {
      const mesh = new Mesh(geo, mat)
      this.parts.set(name, mesh)
      this.group.add(mesh)
      return mesh
    }
    add('torso', new CapsuleGeometry(0.125, TORSO - 0.16, 6, 16), skin).scale.set(1.35, 1, 0.9)
    add('pelvis', new SphereGeometry(0.15, 16, 12), cloth).scale.set(1.2, 0.85, 1)
    add('head', new SphereGeometry(0.115, 20, 16), skin).scale.set(0.92, 1.12, 1)
    for (const s of ['L', 'R']) {
      add(`upper${s}`, new CapsuleGeometry(0.048, ARM - 0.08, 4, 12), skin)
      add(`fore${s}`, new CapsuleGeometry(0.041, ARM - 0.08, 4, 12), skin)
      add(`elbow${s}`, new SphereGeometry(0.05, 12, 10), joint)
      add(`hand${s}`, new SphereGeometry(0.052, 12, 10), joint)
      add(`thigh${s}`, new CapsuleGeometry(0.078, LEG - 0.12, 4, 12), cloth)
      add(`shin${s}`, new CapsuleGeometry(0.055, LEG - 0.09, 4, 12), skin)
      add(`knee${s}`, new SphereGeometry(0.066, 12, 10), joint)
      add(`foot${s}`, new BoxGeometry(0.1, 0.23, 0.065), joint)
    }
    this.group.add(this.shadow)
  }

  setPose(p: Pose): void {
    const { side, facing } = this
    const hip = new Vector3(p.x, 0.17 + p.lift, side * (0.68 - p.slide))
    let lean = p.lean
    let chest = this.chest(hip, lean, p.roll)
    if (p.hands) {
      // Корпус тянется за масом: руки никогда не отрываются от палки.
      const mid = p.hands[0].clone().add(p.hands[1]).multiplyScalar(0.5)
      const max = ARM * 2 - 0.03
      while (chest.distanceTo(mid) > max && lean < 1.35) {
        lean += 0.03
        chest = this.chest(hip, lean, p.roll)
      }
      const miss = chest.distanceTo(mid) - max
      if (miss > 0) {
        const shift = mid.clone().sub(chest).setY(0).setLength(miss + 0.02)
        hip.add(shift)
        chest.add(shift)
      }
    }
    const spine = chest.clone().sub(hip).normalize()
    const across = new Vector3(Math.cos(p.roll), -Math.sin(p.roll) * 1, 0)

    this.bone('torso', hip.clone().addScaledVector(spine, 0.04), chest.clone().addScaledVector(spine, 0.02))
    this.at('pelvis', hip)
    this.at('head', chest.clone().addScaledVector(spine, 0.2).add(new Vector3(0, 0, facing * 0.03)))
    this.shadow.position.x = hip.x
    this.shadow.position.z = hip.z

    for (const [i, name] of (['L', 'R'] as const).entries()) {
      const s = i === 0 ? -1 : 1
      const shoulder = chest.clone().addScaledVector(across, s * 0.2)
      const grip = p.hands
        ? p.hands[i]
        : shoulder.clone().add(new Vector3(s * 0.25, -0.35, side * 0.12)).setY(Math.max(0.05, shoulder.y - 0.35))
      const arm = solveTwoBone(shoulder, grip, new Vector3(s * 0.8, -0.7, side * 0.3), ARM, ARM)
      this.bone(`upper${name}`, shoulder, arm.joint)
      this.bone(`fore${name}`, arm.joint, arm.end)
      this.at(`elbow${name}`, arm.joint)
      this.at(`hand${name}`, p.hands ? grip : arm.end)

      const foot = this.foot(p, s)
      const leg = solveTwoBone(hip.clone().add(new Vector3(s * 0.1, 0, 0)), foot, new Vector3(s * 0.35, 1, 0), LEG, LEG)
      this.bone(`thigh${name}`, hip.clone().add(new Vector3(s * 0.1, 0, 0)), leg.joint)
      this.bone(`shin${name}`, leg.joint, leg.end)
      this.at(`knee${name}`, leg.joint)
      this.at(`foot${name}`, leg.end.clone().add(new Vector3(0, 0.03, facing * 0.012)))
    }
  }

  private chest(hip: Vector3, lean: number, roll: number): Vector3 {
    const y = Math.cos(lean) * Math.cos(roll)
    const x = Math.sin(roll)
    const z = Math.sin(lean) * Math.cos(roll) * this.facing
    return hip.clone().add(new Vector3(x, y, z).multiplyScalar(TORSO))
  }

  /** Первой идёт нога со стороны движения, вторая приставляется. */
  private foot(p: Pose, s: number): Vector3 {
    const first = p.stepDir === s
    const t = Math.min(1, Math.max(0, first ? p.stepProgress * 2 : p.stepProgress * 2 - 1))
    const from = p.x - p.stepDir * p.stepLen * p.stepProgress
    const x = from + p.stepDir * p.stepLen * t + s * 0.13
    const lift = Math.sin(t * Math.PI) * 0.09
    return new Vector3(x, 0.12 + lift, this.side * (0.062 + lift * 0.5))
  }

  private at(name: string, v: Vector3): void {
    this.parts.get(name)!.position.copy(v)
  }

  private bone(name: string, a: Vector3, b: Vector3): void {
    const mesh = this.parts.get(name)!
    mesh.position.copy(a).add(b).multiplyScalar(0.5)
    const dir = b.clone().sub(a)
    if (dir.lengthSq() > 1e-10) mesh.quaternion.setFromUnitVectors(UP, dir.normalize())
  }
}
