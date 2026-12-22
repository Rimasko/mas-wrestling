import { CylinderGeometry, InstancedMesh, Mesh, PCFShadowMap, PerspectiveCamera, Points, Scene, Vector3, WebGLRenderer } from 'three'
import { OutlineEffect } from 'three/addons/effects/OutlineEffect.js'
import { tuning } from 'bout'
import type { BoutEvent, BoutState, Fighter, Side } from 'bout'
import { createArena } from './arenas/index.ts'
import type { Arena, ArenaId } from './arenas/index.ts'
import { Athlete, loadAthlete } from './athlete.ts'
import { Burst } from './burst.ts'
import { Mannequin } from './mannequin.ts'
import type { Puppet } from './mannequin.ts'
import { toon } from './materials.ts'
import { AYAAL, CHAMPION } from './roster.ts'

/** Простая графика: без теней, лучей и пыли, меньше точек на экране. */
export type Quality = 'high' | 'low'

export interface BoutView {
  setQuality(q: Quality): void
  update(s: BoutState, dt: number): void
  onEvent(e: BoutEvent, s: BoutState): void
  setArena(id: ArenaId): void
  /** В меню камера медленно облетает арену. */
  setMenu(on: boolean): void
  resize(w: number, h: number): void
  dispose(): void
}

const END_TIME = 0.8
/** На столько мас уходит от доски, когда один почти победил, метры. */
const MAS_TRAVEL = 0.32
/** За спиной игрока, выше и чуть сбоку: видно мас, а ◀ ▶ совпадают с экраном. */
const FOV = 37
const CAM = { x: 1.7, y: 2.55, z: 2.85, look: 0.56 }
/** Низкая камера меню: видно горизонт и всю арену. */
const MENU = { radius: 4.9, y: 1.5, look: 0.95 }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

interface Body {
  lean: number
  roll: number
  kick: number
}

export function createBoutView(canvas: HTMLCanvasElement, arenaId: ArenaId, startQuality: Quality): BoutView {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  const effect = new OutlineEffect(renderer, { defaultThickness: 0.0035, defaultColor: [0.05, 0.07, 0.11] })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const scene = new Scene()
  const camera = new PerspectiveCamera(FOV, 2, 0.1, 40)
  let arena: Arena
  let quality = startQuality
  let size: [number, number] = [1, 1]
  let time = 0
  let cheer = 0
  let menu = 1
  let inMenu = true
  const target = new Vector3()
  const orbit = new Vector3()

  const people: [Puppet, Puppet] = [new Mannequin(1, '#2f7df6'), new Mannequin(-1, '#e5433d')]
  for (const p of people) scene.add(p.group)
  // Пока модель грузится (или если не загрузилась), играет манекен.
  for (const side of [0, 1] as const) {
    const { model, map, build } = [AYAAL, CHAMPION][side]
    loadAthlete(model, map).then((asset) => {
      scene.remove(people[side].group)
      people[side] = new Athlete(asset, side === 0 ? 1 : -1, build)
      scene.add(people[side].group)
    }).catch((e: unknown) => console.error('Модель бойца не загрузилась', e))
  }
  const mas = new Mesh(new CylinderGeometry(0.024, 0.024, 0.5, 14), toon('#f2dcae'))
  mas.castShadow = true
  scene.add(mas)

  const body: [Body, Body] = [{ lean: 0.12, roll: 0, kick: 0 }, { lean: 0.12, roll: 0, kick: 0 }]
  let masZ = 0
  let camX = 0
  let shake = 0
  let fov = FOV
  let endK = 0
  /** Толчок маса к дёрнувшему, метры. */
  let jolt = 0
  let punch = 0
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const burst = new Burst()
  scene.add(burst.group)

  const drop = new Vector3()

  function setArena(id: ArenaId): void {
    if (arena) {
      scene.remove(arena.group)
      arena.key.shadow.dispose()
      arena.group.traverse((o) => {
        if (!(o instanceof Mesh || o instanceof Points)) return
        o.geometry.dispose()
        if (o instanceof InstancedMesh) o.dispose()
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          m.map?.dispose()
          m.dispose()
        }
      })
    }
    arena = createArena(id)
    const { shadow } = arena.key
    shadow.mapSize.set(1024, 1024)
    shadow.radius = 3
    shadow.bias = -0.0006
    shadow.normalBias = 0.01
    Object.assign(shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 1, far: 14 })
    scene.add(arena.group)
    scene.background = arena.background
    scene.fog = arena.fog
    applyQuality()
  }
  function applyQuality(): void {
    arena.key.castShadow = quality === 'high'
    arena.group.traverse((o) => {
      if (o.userData.extra) o.visible = quality === 'high'
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.25))
    renderer.setSize(...size, false)
  }
  setArena(arenaId)

  function pose(s: BoutState, side: Side, dt: number): { lean: number; roll: number } {
    const f = s.fighters[side]
    const opp = s.fighters[side === 0 ? 1 : 0]
    const b = body[side]
    const k = 1 - Math.exp(-dt * 12)
    let lean = 0.12
    if (f.pulling) lean = -0.42
    if (f.bracing) lean = 0.38
    if (f.exhausted) lean += 0.3
    // Чем меньше баланса, тем сильнее тело заваливает вслед за соперником.
    const roll = s.lead !== null && s.lead !== side ? Math.sign(opp.x - f.x) * (1 - f.balance / 100) * 0.34 : 0
    b.lean = lerp(b.lean, lean, k)
    b.roll = lerp(b.roll, roll, k)
    b.kick *= Math.exp(-dt * 9)
    return { lean: b.lean - b.kick, roll: b.roll }
  }

  return {
    update(s, dt) {
      endK = s.phase === 'over' ? Math.min(1, endK + dt / END_TIME) : 0
      const ease = endK * endK * (3 - 2 * endK)
      jolt *= Math.exp(-dt * 11)
      const [a, b] = s.fighters
      const midX = (a.x + b.x) / 2
      masZ = lerp(masZ, s.mas * MAS_TRAVEL, 1 - Math.exp(-dt * 14))

      const loser: Side | null = s.winner === null ? null : s.winner === 0 ? 1 : 0
      const toWinner = s.winner === 0 ? 1 : -1
      const masPos = new Vector3(midX, 0.46, masZ + jolt)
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
        let lift = 0
        if (endK > 0 && s.winner !== null) {
          if (side === s.winner) lean = lerp(lean, -0.75, ease)
          else if (s.reason === 'pulled') {
            lean = lerp(lean, 1.2, ease)
          } else if (s.reason === 'torn') {
            // Мас вырван: отлетает назад по дуге и падает на спину.
            const fly = 1 - (1 - endK) ** 2
            lean = lerp(lean, -1.42, Math.min(1, endK * 1.6))
            slide = -0.55 * fly
            lift = Math.sin(Math.PI * endK) * 0.18
          }
          else if (s.reason === 'fell') {
            const dir = Math.sign(s.fighters[s.winner].x - f.x) || 1
            // Падает на спину наискосок, в сторону, куда его увели
            const drop = Math.min(1, endK * 1.4)
            lean = lerp(lean, -1.25, drop)
            roll = lerp(roll, dir * 0.6, drop)
            slide = -0.4 * drop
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
          lean, roll, slide, lift, hands: released === side ? null : hands,
        })
      }

      shake *= Math.exp(-dt * 10)
      camX = lerp(camX, midX * 0.55, 1 - Math.exp(-dt * 5))
      const j = () => (Math.random() - 0.5) * shake
      time += dt
      cheer *= Math.exp(-dt * 1.1)
      arena.update(time, Math.min(1, cheer))
      menu = inMenu ? 1 : menu * Math.exp(-dt * 5)
      const angle = 0.25 + Math.sin(time * 0.14) * 0.45
      orbit.set(Math.sin(angle) * MENU.radius, MENU.y, Math.cos(angle) * MENU.radius)
      camera.position.set(camX + CAM.x + j(), CAM.y + j(), CAM.z).lerp(orbit, menu)
      target.set(camX, CAM.look, -0.04).lerp(drop.set(0, MENU.look, 0), menu)
      camera.lookAt(target)
      punch *= Math.exp(-dt * 9)
      camera.fov = fov * (1 - punch)
      camera.updateProjectionMatrix()
      burst.update(dt, camera)
      effect.render(scene, camera)
    },
    onEvent(e, s) {
      if (e.type === 'jerk') {
        const target = e.side === 0 ? 1 : 0
        const toward = e.side === 0 ? 1 : -1
        const { bracing, stepLeft } = s.fighters[target]
        const kind = bracing ? 'block' : stepLeft > 0 ? 'heavy' : 'hit'
        body[e.side].kick = 0.5
        // Кого дёрнули, того складывает к доске; упёршийся почти не двигается.
        body[target].kick = { block: -0.05, hit: -0.4, heavy: -0.7 }[kind]
        jolt = toward * { block: 0.02, hit: 0.09, heavy: 0.15 }[kind]
        if (!calm) shake = Math.max(shake, { block: 0.01, hit: 0.03, heavy: 0.06 }[kind])
        burst.play(kind, mas.position)
        if (kind === 'heavy') cheer = Math.max(cheer, 0.5)
      }
      if (e.type === 'cut' && !calm) shake = Math.max(shake, 0.05)
      if (e.type === 'end') cheer = 1.8
      if (e.type === 'end' && e.winner !== null && e.reason !== 'warnings') {
        burst.play(e.reason === 'torn' ? 'final' : 'heavy', mas.position)
        if (!calm) {
          shake = 0.09
          punch = e.reason === 'torn' ? 0.12 : 0.06
        }
      }
    },
    setArena,
    setQuality(q) {
      quality = q
      applyQuality()
    },
    setMenu(on) {
      inMenu = on
    },
    resize(w, h) {
      size = [w, h]
      applyQuality()
      camera.aspect = w / h
      // На узком экране отодвигаем поле зрения, чтобы доска помещалась целиком.
      fov = camera.aspect < 1.6 ? FOV * (1.6 / camera.aspect) ** 0.8 : FOV
    },
    dispose() {
      renderer.dispose()
    },
  }
}
