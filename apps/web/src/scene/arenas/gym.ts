import {
  AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, Group, Mesh, PlaneGeometry, Points, PointsMaterial,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import parquetImage from '../../assets/arena/parquet.webp'
import wallImage from '../../assets/arena/wall.webp'
import windowsImage from '../../assets/arena/windows.webp'
import { paint, swapIn } from '../canvas.ts'
import { flat } from '../materials.ts'
import { Crowd } from '../people.ts'
import { PLATFORM, createPlatform } from '../platform.ts'
import type { Arena } from './types.ts'

const GROUND = -0.12
/** Стены нарисованы в масштабе: при такой ширине тренер ростом 1,8 м. Низ картинки — полоска пола, она утоплена. */
const WALL = { width: 10.4, height: 5.85, sink: 0.1 }
const HALF = WALL.width / 2
const FLOOR = { depth: 13, center: 1.3 }
/** Середины окон на картинке, доли её ширины. */
const WINDOWS = [0.133, 0.378, 0.622, 0.867]

const plaster = () => paint(64, 64, (c, w, h) => {
  c.fillStyle = '#ddcfae'
  c.fillRect(0, 0, w, h)
  c.fillStyle = '#b8ab84'
  c.fillRect(0, h * 0.65, w, h * 0.35)
})

/** Разметка зала, тени вдоль стен и под помостом, отсвет окон на лаке. */
const markings = () => paint(1024, 1280, (c, w, h) => {
  const m = w / WALL.width
  const x0 = w / 2
  // Середина помоста на этой картинке
  const y0 = h * (0.5 - FLOOR.center / FLOOR.depth)
  const shine = c.createLinearGradient(0, 0, w * 0.6, 0)
  shine.addColorStop(0, 'rgba(255,250,235,0.42)'); shine.addColorStop(1, 'rgba(255,250,235,0)')
  c.fillStyle = shine
  c.fillRect(0, 0, w, h)
  c.lineWidth = 6
  c.strokeStyle = 'rgba(246,240,226,0.85)'
  c.strokeRect(x0 - 4.5 * m, y0 - 4.4 * m, 9 * m, 12 * m)
  c.beginPath(); c.arc(x0, y0 - 4.4 * m, 2.6 * m, 0, Math.PI); c.stroke()
  c.strokeStyle = 'rgba(229,184,62,0.8)'
  c.strokeRect(x0 - 3.7 * m, y0 - 3.7 * m, 7.4 * m, 12 * m)
  c.strokeStyle = 'rgba(66,110,168,0.7)'
  c.beginPath(); c.moveTo(0, y0 + 3.4 * m); c.lineTo(w, y0 + 3.4 * m); c.stroke()
  for (const [x, y, ww, hh, dx, dy] of [[0, 0, w, 60, 0, 60], [0, 0, 46, h, 46, 0], [w, 0, -46, h, -46, 0]]) {
    const g = c.createLinearGradient(x, y, x + dx, y + dy)
    g.addColorStop(0, 'rgba(58,34,14,0.5)'); g.addColorStop(1, 'rgba(58,34,14,0)')
    c.fillStyle = g
    c.fillRect(x, y, ww, hh)
  }
  c.filter = 'blur(12px)'
  c.fillStyle = 'rgba(46,26,10,0.75)'
  const r = (PLATFORM / 2 + 0.05) * m
  c.fillRect(x0 - r + 5, y0 - r, r * 2 + 8, r * 2)
  c.filter = 'none'
})

/** Четырёхугольник по четырём углам: слева снизу, справа снизу, справа сверху, слева сверху. */
function quad(p: [number, number, number][]): BufferGeometry {
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(p.flat()), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  return geo
}

export function createGym(): Arena {
  const group = new Group()
  const sun = new DirectionalLight('#fff4dc', 2.3)
  sun.position.set(-5, 4.6, 1.6)
  group.add(new AmbientLight('#fff0da', 2), sun, createPlatform('#4273b4', '#bd5450'))

  const wood = swapIn(paint(64, 64, (c, w, h) => { c.fillStyle = '#c08a4a'; c.fillRect(0, 0, w, h) }, [1, 1]), parquetImage)
  wood.repeat.set(WALL.width / 2.4, FLOOR.depth / 2.4)
  wood.anisotropy = 8
  const ground = (y: number) => new PlaneGeometry(WALL.width, FLOOR.depth).rotateX(-Math.PI / 2).translate(0, y, FLOOR.center)
  group.add(
    new Mesh(ground(GROUND), flat({ map: wood })),
    new Mesh(ground(GROUND + 0.004), flat({ map: markings(), transparent: true, depthWrite: false })),
  )

  const hang = (geo: BufferGeometry) => geo.translate(0, GROUND - WALL.sink + WALL.height / 2, 0)
  const ahead = swapIn(plaster(), wallImage)
  const back = new Mesh(hang(new PlaneGeometry(WALL.width, WALL.height)), flat({ map: ahead }))
  back.position.z = -HALF
  const left = new Mesh(hang(new PlaneGeometry(WALL.width, WALL.height)), flat({ map: swapIn(plaster(), windowsImage) }))
  left.position.x = -HALF
  left.rotation.y = Math.PI / 2
  // Правая стена: только шведские стенки с дальней картинки, через раз зеркально
  const [from, to] = [0.8, 1]
  const piece = (to - from) * WALL.width
  const pieces: BufferGeometry[] = []
  for (let i = 0; i < 5; i++) {
    const geo = hang(new PlaneGeometry(piece, WALL.height)).translate((i - 2) * piece, 0, 0)
    const uv = geo.getAttribute('uv')
    for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) > 0.5) === (i % 2 === 0) ? to : from)
    pieces.push(geo)
  }
  const right = new Mesh(mergeGeometries(pieces), flat({ map: ahead, color: '#ece2d4' }))
  right.position.x = HALF
  right.rotation.y = -Math.PI / 2
  group.add(back, left, right)

  // Солнце из окон: пятна с тенью рамы на полу и матах, над ними бледные лучи
  const pane = paint(128, 256, (c, w, h) => {
    c.filter = 'blur(3px)'
    const g = c.createLinearGradient(0, h, 0, 0)
    g.addColorStop(0, 'rgba(255,236,190,0.62)'); g.addColorStop(1, 'rgba(255,236,190,0.3)')
    c.fillStyle = g
    for (const [x, y, ww, hh] of [[10, 10, 108, 70], [10, 92, 48, 152], [70, 92, 48, 152]]) c.fillRect(x, y, ww, hh)
  })
  const haze = paint(4, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h)
    // У самого окна луча почти нет, иначе он засвечивает стекло
    g.addColorStop(0, 'rgba(255,240,205,0.01)'); g.addColorStop(0.55, 'rgba(255,240,205,0.045)'); g.addColorStop(1, 'rgba(255,240,205,0)')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
  })
  const spots: BufferGeometry[] = []
  const rays: BufferGeometry[] = []
  for (const u of WINDOWS) {
    const z = HALF - u * WALL.width
    const [w, near, far, drift] = [0.78, -HALF + 1.5, -HALF + 4.7, -1.1]
    const y = 0.009
    spots.push(quad([[near, y, z + w + drift * 0.35], [near, y, z - w + drift * 0.35], [far, y, z - w + drift], [far, y, z + w + drift]]))
    for (const k of [-w, 0, w]) {
      rays.push(quad([[near, y, z + k + drift * 0.35], [far, y, z + k + drift], [-HALF + 0.05, 4.8, z + k], [-HALF + 0.05, 1.4, z + k]]))
    }
  }
  const glow = { transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }
  group.add(new Mesh(mergeGeometries(spots), flat({ map: pane, ...glow, opacity: 0.45 })))
  const beams = new Mesh(mergeGeometries(rays), flat({ map: haze, ...glow }))
  beams.userData.extra = true

  const dots = new BufferGeometry()
  dots.setAttribute('position', new BufferAttribute(new Float32Array(Array.from({ length: 40 }, () => [-HALF + 0.6 + Math.random() * 4.2, Math.random() * 2.6, -4 + Math.random() * 6]).flat()), 3))
  const mote = new PointsMaterial({ color: '#fff3d0', size: 0.016, transparent: true, opacity: 0.7, depthWrite: false })
  mote.userData.outlineParameters = { visible: false }
  const dust = new Points(dots, mote)
  dust.userData.extra = true
  group.add(beams, dust)

  const referee = new Crowd([{ x: 3.05, z: -1.7, y: GROUND, top: '#e9ebef', bottom: '#26304a' }])
  group.add(referee.group)

  return {
    group, key: sun, background: new Color('#ddcfae'), fog: null,
    update(time, cheer) {
      referee.update(time, cheer)
      dust.position.set(Math.sin(time * 0.13) * 0.25, Math.sin(time * 0.19) * 0.15, Math.cos(time * 0.11) * 0.2)
    },
  }
}
