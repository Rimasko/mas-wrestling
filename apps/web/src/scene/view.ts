import { CylinderGeometry, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { OutlineEffect } from 'three/addons/effects/OutlineEffect.js'
import { tuning } from 'bout'
import type { BoutEvent, BoutState, Fighter, Side } from 'bout'
import { createArena } from './arena.ts'
import { Mannequin, toon } from './mannequin.ts'

export interface BoutView {
  update(s: BoutState, dt: number): void
  onEvent(e: BoutEvent): void
  resize(w: number, h: number): void
  dispose(): void
}

const END_TIME = 0.7
/** За спиной игрока, выше и чуть сбоку: видно мас, а ◀ ▶ совпадают с экраном. */
const CAM = { x: 1.45, y: 2.75, z: 2.75 }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

interface Body {
  lean: number
  roll: number
  kick: number
}

export function createBoutView(canvas: HTMLCanvasElement): BoutView {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  const effect = new OutlineEffect(renderer, { defaultThickness: 0.0035, defaultColor: [0.05, 0.07, 0.11] })
  const scene = new Scene()
  const camera = new PerspectiveCamera(34, 2, 0.1, 40)
  createArena(scene)

  const people = [new Mannequin(1, '#2f7df6'), new Mannequin(-1, '#e5433d')]
  for (const p of people) scene.add(p.group)
  const mas = new Mesh(new CylinderGeometry(0.024, 0.024, 0.5, 14), toon('#f2dcae'))
  scene.add(mas)

  const body: [Body, Body] = [{ lean: 0.3, roll: 0, kick: 0 }, { lean: 0.3, roll: 0, kick: 0 }]
  let masZ = 0
  let camX = 0
  let shake = 0
  let endK = 0

  const drop = new Vector3()

  function pose(s: BoutState, side: Side, dt: number): { lean: number; roll: number } {
    const f = s.fighters[side]
    const opp = s.fighters[side === 0 ? 1 : 0]
    const b = body[side]
    const k = 1 - Math.exp(-dt * 12)
    let lean = 0.3
    if (f.pulling) lean = -0.32
    if (f.bracing) lean = 0.62
    if (f.exhausted) lean += 0.2
    // Чем меньше баланса, тем сильнее тело заваливает вслед за соперником.
    const roll = s.lead !== null && s.lead !== side ? Math.sign(opp.x - f.x) * (1 - f.balance / 100) * 0.55 : 0
    b.lean = lerp(b.lean, lean, k)
    b.roll = lerp(b.roll, roll, k)
    b.kick *= Math.exp(-dt * 9)
    return { lean: b.lean - b.kick, roll: b.roll }
  }

  return {
    update(s, dt) {
      endK = s.phase === 'over' ? Math.min(1, endK + dt / END_TIME) : 0
      const ease = endK * endK * (3 - 2 * endK)
      const [a, b] = s.fighters
      const midX = (a.x + b.x) / 2
      masZ = lerp(masZ, s.mas * 0.26, 1 - Math.exp(-dt * 14))

      const loser: Side | null = s.winner === null ? null : s.winner === 0 ? 1 : 0
      const toWinner = s.winner === 0 ? 1 : -1
      const masPos = new Vector3(midX, 0.42, masZ)
      let released: Side | null = null
      if (endK > 0 && s.winner !== null) {
        if (s.reason === 'pulled') masPos.z += toWinner * 0.34 * ease
        if (s.reason === 'torn' || s.reason === 'fell') {
          released = loser
          masPos.x = lerp(midX, s.fighters[s.winner].x, ease)
          masPos.z += toWinner * 0.3 * ease
          masPos.y += 0.22 * ease
        }
      }
      const twist = Math.atan2(b.x - a.x, 1.6)
      const along = new Vector3(Math.cos(twist), 0, Math.sin(twist))
      mas.position.copy(masPos)
      mas.quaternion.setFromUnitVectors(drop.set(0, 1, 0), along)

      for (const side of [0, 1] as const) {
        const f: Fighter = s.fighters[side]
        const p = pose(s, side, dt)
        let { lean, roll } = p
        let slide = 0
        if (endK > 0 && s.winner !== null) {
          if (side === s.winner) lean = lerp(lean, -0.75, ease)
          else if (s.reason === 'pulled') {
            lean = lerp(lean, 1.2, ease)
            slide = 0.45 * ease
          } else if (s.reason === 'torn') lean = lerp(lean, -1.05, ease)
          else if (s.reason === 'fell') {
            const dir = Math.sign(s.fighters[s.winner].x - f.x) || 1
            roll = lerp(roll, dir * 1.45, ease)
          }
        }
        const half = side === 0 ? 0.19 : 0.085
        const hands: [Vector3, Vector3] = [
          masPos.clone().addScaledVector(along, -half),
          masPos.clone().addScaledVector(along, half),
        ]
        people[side].setPose({
          x: f.x, stepDir: f.stepLeft > 0 ? f.stepDir : 0, stepLen: tuning.STEP_LEN,
          stepProgress: f.stepLeft > 0 ? 1 - f.stepLeft / f.stepDur : 1,
          lean, roll, slide, hands: released === side ? null : hands,
        })
      }

      shake *= Math.exp(-dt * 10)
      camX = lerp(camX, midX * 0.55, 1 - Math.exp(-dt * 5))
      const j = () => (Math.random() - 0.5) * shake
      camera.position.set(camX + CAM.x + j(), CAM.y + j(), CAM.z)
      camera.lookAt(camX, 0.36, -0.04)
      effect.render(scene, camera)
    },
    onEvent(e) {
      if (e.type === 'jerk') {
        body[e.side].kick = 0.45
        shake = Math.max(shake, Math.min(0.09, e.damage * 0.0035))
      }
      if (e.type === 'cut') shake = Math.max(shake, 0.06)
      if (e.type === 'end') shake = 0.1
    },
    resize(w, h) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      // На узком экране отодвигаем поле зрения, чтобы доска помещалась целиком.
      camera.fov = camera.aspect < 1.6 ? 34 * (1.6 / camera.aspect) ** 0.8 : 34
      camera.updateProjectionMatrix()
    },
    dispose() {
      renderer.dispose()
    },
  }
}
