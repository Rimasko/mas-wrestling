import { BoxGeometry, BufferAttribute, CircleGeometry, Color, CylinderGeometry, Group, Mesh, PlaneGeometry, ShadowMaterial } from 'three'
import type { BufferGeometry, Material } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import matImage from '../assets/arena/mat.webp'
import woodImage from '../assets/arena/wood.webp'
import { paint, swapIn } from './canvas.ts'
import { flat, toon } from './materials.ts'
import { ornamentTexture } from './ornament.ts'

const BLUE = '#2456a6'
const RED = '#b23a3a'
/** Видимая сторона помоста. По правилам он не меньше 6 м; в игре чуть меньше, чтобы зрители были ближе. */
export const PLATFORM = 5
const LENGTH = 2
const HEIGHT = 0.24

/** Волокно сосны вдоль доски, у середины вытертое стопами. */
const wood = () => paint(1024, 128, (c, w, h) => {
  c.fillStyle = '#d6a45c'
  c.fillRect(0, 0, w, h)
  const worn = c.createLinearGradient(0, 0, w, 0)
  worn.addColorStop(0.2, 'rgba(255,232,180,0)'); worn.addColorStop(0.5, 'rgba(255,232,180,0.35)'); worn.addColorStop(0.8, 'rgba(255,232,180,0)')
  c.fillStyle = worn
  c.fillRect(0, 0, w, h)
  const knots = [[170, 80], [390, 28], [820, 92]]
  for (let i = 0; i < 26; i++) {
    const y0 = (i + 0.5) * (h / 26)
    c.strokeStyle = `rgba(122,72,28,${0.16 + (i % 3) * 0.1})`
    c.lineWidth = 1 + (i % 4) * 0.5
    c.beginPath()
    for (let x = 0; x <= w; x += 8) {
      let y = y0 + Math.sin(x * 0.006 + i * 0.35) * 4 + Math.sin(x * 0.017 + i) * 1.4
      // Линии обтекают сучки
      for (const [kx, ky] of knots) y += Math.sign(y0 - ky || 1) * 11 * Math.exp(-(((x - kx) / 34) ** 2) - ((y0 - ky) / 22) ** 2)
      c.lineTo(x, y)
    }
    c.stroke()
  }
  for (const [x, y] of knots) {
    c.fillStyle = '#8a5527'
    c.beginPath(); c.ellipse(x, y, 11, 6, 0, 0, Math.PI * 2); c.fill()
    c.strokeStyle = '#6d3f1b'
    c.lineWidth = 2
    c.stroke()
  }
  for (let i = 0; i < 14; i++) {
    const x = w / 2 + (((i * 97) % 300) - 150)
    c.strokeStyle = 'rgba(90,60,35,0.3)'
    c.lineWidth = 1.5
    c.beginPath(); c.moveTo(x, (i * 41) % h); c.lineTo(x + 18 + (i % 3) * 9, ((i * 41) % h) + 5); c.stroke()
  }
})

/** Почти белый винил: цвет задаёт материал мата. */
const vinyl = () => paint(512, 512, (c, w, h) => {
  c.fillStyle = '#f1f1f1'
  c.fillRect(0, 0, w, h)
  for (let i = 0; i < 46; i++) {
    const x = (i * 151) % w
    const y = (i * 89) % h
    c.strokeStyle = i % 3 ? 'rgba(255,255,255,0.75)' : 'rgba(120,120,130,0.2)'
    c.lineWidth = 1 + (i % 3)
    c.lineCap = 'round'
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 20, y + ((i % 5) - 2) * 6, x + 34 + (i % 4) * 14, y + ((i % 7) - 3) * 5); c.stroke()
  }
}, [1, 1])

/** Доска 2 м × 24 см: дерево посередине, крашеные концы, каждая сторона своего цвета. */
function createBoard(): Group {
  const board = new Group()
  const map = swapIn(wood(), woodImage)
  const plain = toon('#ffffff')
  const blue = toon(BLUE)
  const red = toon(RED)
  plain.map = map
  // На крашеных концах волокно тоже проступает
  const part = (x: number, width: number, materials: Material | Material[]) => {
    const geo = new BoxGeometry(width, HEIGHT, 0.05)
    const pos = geo.getAttribute('position')
    const uv = geo.getAttribute('uv')
    for (let i = 0; i < pos.count; i++) {
      const top = Math.floor(i / 4) === 2
      uv.setXY(i, (pos.getX(i) + x + LENGTH / 2) / LENGTH, top ? 0.9 + pos.getZ(i) : pos.getY(i) / HEIGHT + 0.5)
    }
    const mesh = new Mesh(geo, materials)
    mesh.position.set(x, HEIGHT / 2, 0)
    mesh.castShadow = mesh.receiveShadow = true
    board.add(mesh)
  }
  part(0, 1.2, plain)
  // Порядок граней: +x, −x, верх, низ, к игроку, к сопернику
  for (const s of [-1, 1]) part(s * 0.8, 0.4, [blue, blue, plain, plain, blue, red])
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
    quarter.castShadow = quarter.receiveShadow = true
    support.add(quarter)
  }
  const circle = new Mesh(new CircleGeometry(0.115, 32), badge)
  circle.position.set(s * (width / 2 + 0.002), 0.15, 0)
  circle.rotation.y = (s * Math.PI) / 2
  support.add(circle)
  support.position.x = s * (1 + width / 2)
  return support
}

/** Половина помоста: три мата встык. Скруглённые края темнее, поэтому видны толщина и швы. */
function mats(side: 1 | -1): BufferGeometry {
  const w = PLATFORM / 3
  const d = PLATFORM / 2
  const geo = mergeGeometries([-1, 0, 1].map((i) => new RoundedBoxGeometry(w - 0.006, 0.12, d - 0.004, 3, 0.022).translate(i * w, -0.06, (side * d) / 2)))
  const pos = geo.getAttribute('position')
  const normal = geo.getAttribute('normal')
  const uv = geo.getAttribute('uv')
  const shade = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    // У каждого мата свой кусок картинки, чтобы потёртости не повторялись
    const panel = Math.round(pos.getX(i) / w)
    uv.setXY(i, pos.getX(i) / d + panel * 0.37 + (side > 0 ? 0.2 : 0), (pos.getZ(i) / d) * side + panel * 0.29)
    shade.fill(normal.getY(i) > 0.9 ? 1 : normal.getY(i) > 0.3 ? 1.18 : 0.52, i * 3, i * 3 + 3)
  }
  geo.setAttribute('color', new BufferAttribute(shade, 3))
  return geo
}

/** Помост с доской, общий для всех арен. Цвета матов у каждой свои: бойцы не должны на них теряться. */
export function createPlatform(matBlue: string, matRed: string): Group {
  const group = new Group()
  const map = swapIn(vinyl(), matImage)
  for (const [color, s] of [[matBlue, 1], [matRed, -1]] as const) {
    group.add(new Mesh(mats(s), flat({ color: new Color(color), map, vertexColors: true })))
  }
  // Тёмная подложка: в щелях между скруглёнными углами не просвечивает соседний цвет
  const gap = new Mesh(new PlaneGeometry(PLATFORM - 0.05, PLATFORM - 0.05), flat({ color: '#18233a' }))
  gap.rotation.x = -Math.PI / 2
  gap.position.y = -0.016
  group.add(gap)
  const circle = new Mesh(
    new CircleGeometry(1.6, 56),
    flat({ map: ornamentTexture('#ffffff', null), transparent: true, opacity: 0.1, depthWrite: false }),
  )
  circle.rotation.x = -Math.PI / 2
  circle.position.y = 0.003
  group.add(circle, createBoard())
  const shade = new ShadowMaterial({ color: '#050912', opacity: 0.46 })
  shade.userData.outlineParameters = { visible: false }
  const catcher = new Mesh(new PlaneGeometry(PLATFORM, PLATFORM), shade)
  catcher.rotation.x = -Math.PI / 2
  catcher.position.y = 0.005
  catcher.receiveShadow = true
  group.add(catcher)
  const badge = flat({ map: ornamentTexture('#1c2a44', '#f1ead9') })
  group.add(createSupport(1, badge), createSupport(-1, badge))
  return group
}
