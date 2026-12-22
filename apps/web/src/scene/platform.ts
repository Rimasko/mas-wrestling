import { BoxGeometry, CircleGeometry, CylinderGeometry, Group, Mesh } from 'three'
import type { Material } from 'three'
import { flat, toon } from './materials.ts'
import { ornamentTexture } from './ornament.ts'

const BLUE = '#2456a6'
const RED = '#b23a3a'
/** Видимая сторона помоста. По правилам он не меньше 6 м; в игре чуть меньше, чтобы зрители были ближе. */
export const PLATFORM = 5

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
    support.add(quarter)
  }
  const circle = new Mesh(new CircleGeometry(0.115, 32), badge)
  circle.position.set(s * (width / 2 + 0.002), 0.15, 0)
  circle.rotation.y = (s * Math.PI) / 2
  support.add(circle)
  support.position.x = s * (1 + width / 2)
  return support
}

/** Помост с доской, общий для всех арен. Цвета матов у каждой свои: бойцы не должны на них теряться. */
export function createPlatform(matBlue: string, matRed: string): Group {
  const group = new Group()
  for (const [color, s] of [[matBlue, 1], [matRed, -1]] as const) {
    const mat = new Mesh(new BoxGeometry(PLATFORM, 0.1, PLATFORM / 2), flat({ color }))
    mat.position.set(0, -0.05, (s * PLATFORM) / 4)
    group.add(mat)
  }
  const circle = new Mesh(
    new CircleGeometry(1.6, 56),
    flat({ map: ornamentTexture('#ffffff', null), transparent: true, opacity: 0.08, depthWrite: false }),
  )
  circle.rotation.x = -Math.PI / 2
  circle.position.y = 0.003
  group.add(circle, createBoard())
  const badge = flat({ map: ornamentTexture('#1c2a44', '#f1ead9') })
  group.add(createSupport(1, badge), createSupport(-1, badge))
  return group
}
