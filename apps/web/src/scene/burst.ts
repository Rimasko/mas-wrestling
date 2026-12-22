import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, MeshBasicMaterial, Object3D } from 'three'
import type { Camera, Vector3 } from 'three'

export type BurstKind = 'block' | 'hit' | 'heavy' | 'final'

/** Тайминги взяты из видео-референса: рывок 0,3 с, победный около 0,45 с. */
export const BURSTS: Record<BurstKind, { life: number; size: number }> = {
  block: { life: 0.2, size: 0.2 },
  hit: { life: 0.3, size: 0.42 },
  heavy: { life: 0.34, size: 0.62 },
  final: { life: 0.46, size: 1.05 },
}

export interface BurstFrame {
  /** Внешний и внутренний радиус кольца штрихов, метры. */
  radius: number
  inner: number
  opacity: number
}

export function burstAt(kind: BurstKind, t: number): BurstFrame | null {
  const { life, size } = BURSTS[kind]
  if (t < 0 || t >= life) return null
  const k = t / life
  const out = 1 - (1 - k) ** 3
  return { radius: size * (0.45 + 0.55 * out), inner: size * (0.12 + 0.6 * out), opacity: k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55 }
}

const COUNT = 46
const INK = [new Color('#07090d'), new Color('#f4f6fb'), new Color('#07090d'), new Color('#8d97a8')]

interface Spike {
  angle: number
  length: number
  width: number
  delay: number
}

/** Чернильные штрихи вокруг маса, всегда лицом к камере. Одна отрисовка на весь взрыв. */
export class Burst {
  readonly group = new Group()
  private mesh: InstancedMesh
  private material: MeshBasicMaterial
  private spikes: Spike[] = []
  private kind: BurstKind = 'hit'
  private t = Infinity
  private dummy = new Object3D()

  constructor() {
    const geo = new BufferGeometry()
    // Вытянутый клин: острый снаружи, рваный внутри.
    geo.setAttribute('position', new Float32BufferAttribute([-0.5, 0.12, 0, 0.5, 0, 0, 0, 1, 0, -0.5, 0.12, 0, 0.1, -0.12, 0, 0.5, 0, 0], 3))
    this.material = new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, side: DoubleSide })
    this.material.userData.outlineParameters = { visible: false }
    this.mesh = new InstancedMesh(geo, this.material, COUNT)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10
    for (let i = 0; i < COUNT; i++) this.mesh.setColorAt(i, INK[i % INK.length])
    this.group.add(this.mesh)
    this.group.visible = false
  }

  play(kind: BurstKind, at: Vector3): void {
    this.kind = kind
    this.t = 0
    this.group.position.copy(at)
    this.spikes = Array.from({ length: COUNT }, (_, i) => ({
      angle: ((i + Math.random() * 2.2) / COUNT) * Math.PI * 2,
      length: 0.25 + Math.random() ** 2 * 1.5,
      width: 0.03 + Math.random() ** 2 * 0.17,
      delay: Math.random() * 0.35,
    }))
  }

  update(dt: number, camera: Camera): void {
    this.t += dt
    const frame = burstAt(this.kind, this.t)
    this.group.visible = frame !== null
    if (!frame) return
    this.group.quaternion.copy(camera.quaternion)
    this.material.opacity = frame.opacity
    const { size } = BURSTS[this.kind]
    const { dummy } = this
    this.spikes.forEach((s, i) => {
      const from = frame.inner * (1 - s.delay)
      const len = Math.max(0.02, (frame.radius - from) * s.length + size * 0.12)
      dummy.position.set(Math.cos(s.angle) * from, Math.sin(s.angle) * from, 0)
      dummy.rotation.set(0, 0, s.angle - Math.PI / 2)
      dummy.scale.set(size * s.width, len, 1)
      dummy.updateMatrix()
      this.mesh.setMatrixAt(i, dummy.matrix)
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
