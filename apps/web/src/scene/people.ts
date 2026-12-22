import { BoxGeometry, BufferGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Object3D, SphereGeometry } from 'three'
import type { Material } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { flat, soft } from './materials.ts'

export type Pose = 'stand' | 'sit' | 'dress'

export interface Person {
  x: number
  z: number
  y?: number
  /** Куда смотрит: по умолчанию на середину помоста. */
  face?: number
  pose?: Pose
  top: string
  bottom: string
  hair?: string
  hat?: boolean
  scale?: number
}

const at = (g: BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) => {
  if (rx) g.rotateX(rx)
  if (rz) g.rotateZ(rz)
  return g.translate(x, y, z)
}

/** Детали одной фигуры: верх, низ, кожа, волосы. Низкая детализация, сливаются в 4 отрисовки на каждую группу. */
function parts(pose: Pose, hats: boolean) {
  const d = pose === 'sit' ? -0.42 : 0
  const top = [
    at(new CapsuleGeometry(0.15, 0.34, 3, 8), 0, 1.2 + d, 0),
    at(new CapsuleGeometry(0.05, 0.42, 2, 6), -0.21, 1.14 + d, 0.04, -0.15, -0.12),
    at(new CapsuleGeometry(0.05, 0.42, 2, 6), 0.21, 1.14 + d, 0.04, -0.15, 0.12),
  ]
  const bottom = pose === 'dress'
    ? [at(new CylinderGeometry(0.13, 0.31, 0.86, 9), 0, 0.53, 0)]
    : pose === 'stand'
    ? [at(new CapsuleGeometry(0.075, 0.72, 2, 6), -0.085, 0.45, 0), at(new CapsuleGeometry(0.075, 0.72, 2, 6), 0.085, 0.45, 0)]
    : [-0.1, 0.1].flatMap((x) => [
        at(new CapsuleGeometry(0.075, 0.32, 2, 6), x, 0.47, 0.2, Math.PI / 2),
        at(new CapsuleGeometry(0.06, 0.32, 2, 6), x, 0.24, 0.4),
      ])
  return {
    top: mergeGeometries(top),
    bottom: mergeGeometries(bottom),
    skin: mergeGeometries([at(new SphereGeometry(0.115, 10, 8), 0, 1.62 + d, 0.01), at(new SphereGeometry(0.05, 6, 5), -0.25, 0.9 + d, 0.09), at(new SphereGeometry(0.05, 6, 5), 0.25, 0.9 + d, 0.09)]),
    hair: hats
      ? mergeGeometries([new CylinderGeometry(0.2, 0.21, 0.02, 12).translate(0, 1.69 + d, 0), new CylinderGeometry(0.1, 0.12, 0.12, 10).translate(0, 1.75 + d, 0)])
      : at(new SphereGeometry(0.125, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 1.645 + d, -0.015, -0.25),
  }
}

/** Толпа с лёгким покачиванием; `cheer` от 0 до 1 заставляет подпрыгивать. */
export class Crowd {
  readonly group = new Group()
  private meshes: InstancedMesh[] = []
  private sets: { people: Person[]; meshes: InstancedMesh[] }[] = []
  private dummy = new Object3D()
  private phase: number[] = []

  constructor(people: Person[], silhouette?: string) {
    for (const [pose, hats] of [['stand', false], ['sit', false], ['dress', false], ['stand', true], ['dress', true]] as const) {
      const set = people.filter((p) => (p.pose ?? 'stand') === pose && (p.hat ?? false) === hats)
      if (set.length === 0) continue
      const geo = parts(pose, hats)
      const meshes: InstancedMesh[] = []
      const add = (g: BufferGeometry, material: Material, color?: (p: Person) => string) => {
        const mesh = new InstancedMesh(g, material, set.length)
        mesh.frustumCulled = false
        if (color) set.forEach((p, i) => mesh.setColorAt(i, new Color(color(p))))
        meshes.push(mesh)
        this.group.add(mesh)
      }
      if (silhouette) {
        add(mergeGeometries([geo.top, geo.bottom, geo.skin]), flat({ color: silhouette }))
      } else {
        const cloth = soft({})
        add(geo.top, cloth, (p) => p.top)
        add(geo.bottom, cloth, (p) => p.bottom)
        add(geo.skin, soft({ color: '#dca67c' }))
        add(geo.hair, cloth, (p) => p.hair ?? '#1e1c20')
      }
      this.sets.push({ people: set, meshes })
      this.meshes.push(...meshes)
      set.forEach(() => this.phase.push(Math.random() * Math.PI * 2))
    }
    this.update(0, 0)
  }

  update(time: number, cheer: number): void {
    let n = 0
    for (const { people, meshes } of this.sets) {
      people.forEach((p, i) => {
        const phase = this.phase[n++]
        const jump = p.pose === 'sit' ? 0.04 : 0.16
        const { dummy } = this
        dummy.position.set(p.x, (p.y ?? 0) + Math.abs(Math.sin(time * 7 + phase)) * jump * cheer, p.z)
        dummy.rotation.set(0, p.face ?? Math.atan2(-p.x, -p.z), Math.sin(time * 1.1 + phase) * 0.025)
        dummy.scale.setScalar(p.scale ?? 1)
        dummy.updateMatrix()
        for (const m of meshes) m.setMatrixAt(i, dummy.matrix)
      })
      for (const m of meshes) m.instanceMatrix.needsUpdate = true
    }
  }
}

export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z)
export const cone = (r: number, h: number, x: number, y: number, z: number, seg = 7) => new ConeGeometry(r, h, seg).translate(x, y, z)
