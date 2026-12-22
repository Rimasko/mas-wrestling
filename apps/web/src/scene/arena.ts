import {
  AmbientLight, BoxGeometry, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group, Mesh,
  MeshBasicMaterial, Scene,
} from 'three'
import type { Material } from 'three'
import { toon } from './mannequin.ts'
import { ornamentTexture } from './ornament.ts'

// Маты приглушены, чтобы бойцы в синем и красном на них не терялись.
const BLUE = '#2456a6'
const RED = '#b23a3a'
const MAT_BLUE = '#48658f'
const MAT_RED = '#8f4f52'

function flat(params: ConstructorParameters<typeof MeshBasicMaterial>[0]): MeshBasicMaterial {
  const m = new MeshBasicMaterial(params)
  m.userData.outlineParameters = { visible: false }
  return m
}

/** Доска 2 м × 24 см: дерево посередине, крашеные концы, каждая сторона своего цвета. */
function createBoard(): Group {
  const board = new Group()
  const wood = toon('#d9a760')
  const middle = new Mesh(new BoxGeometry(1.2, 0.24, 0.05), wood)
  middle.position.y = 0.12
  board.add(middle)
  const blue = toon(BLUE)
  const red = toon(RED)
  for (const s of [-1, 1]) {
    // Порядок граней: +x, −x, верх, низ, к игроку, к сопернику
    const end = new Mesh(new BoxGeometry(0.4, 0.24, 0.05), [blue, blue, wood, wood, blue, red])
    end.position.set(s * 0.8, 0.12, 0)
    board.add(end)
  }
  return board
}

/** Полукруглая боковая опора: ближняя половина синяя, дальняя красная. */
function createSupport(s: 1 | -1, badge: Material): Group {
  const support = new Group()
  const radius = 0.34
  const width = 0.13
  for (const [color, start] of [[BLUE, 0], [RED, Math.PI / 2]] as const) {
    const quarter = new Mesh(new CylinderGeometry(radius, radius, width, 18, 1, false, start, Math.PI / 2), toon(color))
    quarter.rotation.z = Math.PI / 2
    quarter.rotation.x = 0
    support.add(quarter)
  }
  const circle = new Mesh(new CircleGeometry(0.115, 32), badge)
  circle.position.set(s * (width / 2 + 0.002), 0.15, 0)
  circle.rotation.y = (s * Math.PI) / 2
  support.add(circle)
  support.position.x = s * (1 + width / 2)
  return support
}

/** Размеры по правилам: помост 6×6 м, доска 2 м × 24 см. */
export function createArena(scene: Scene): void {
  scene.background = new Color('#141b29')
  scene.fog = new Fog('#141b29', 5, 12)

  scene.add(new AmbientLight('#b9c8e6', 1.5))
  const key = new DirectionalLight('#ffffff', 2.6)
  key.position.set(-2.5, 5, 2.5)
  scene.add(key)

  const arena = new Group()
  const ground = new Mesh(new CircleGeometry(14, 40), flat({ color: '#111826' }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.12
  arena.add(ground)

  for (const [color, z] of [[MAT_BLUE, 1.5], [MAT_RED, -1.5]] as const) {
    const mat = new Mesh(new BoxGeometry(6, 0.1, 3), flat({ color }))
    mat.position.set(0, -0.05, z)
    arena.add(mat)
  }
  const pattern = ornamentTexture('#ffffff', null)
  const circle = new Mesh(
    new CircleGeometry(1.75, 56),
    flat({ map: pattern, transparent: true, opacity: 0.08, depthWrite: false, side: DoubleSide }),
  )
  circle.rotation.x = -Math.PI / 2
  circle.position.y = 0.003
  arena.add(circle)

  arena.add(createBoard())
  const badge = flat({ map: ornamentTexture('#1c2a44', '#f1ead9') })
  arena.add(createSupport(1, badge), createSupport(-1, badge))
  scene.add(arena)
}
