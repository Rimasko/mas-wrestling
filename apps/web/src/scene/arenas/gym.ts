import { AmbientLight, BoxGeometry, BufferGeometry, Color, CylinderGeometry, DirectionalLight, Group, Mesh, PlaneGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { paint } from '../canvas.ts'
import { flat, soft } from '../materials.ts'
import { box, Crowd } from '../people.ts'
import { createPlatform } from '../platform.ts'
import type { Arena } from './types.ts'

const W = 13
const WALL = 6.3

const rod = (r: number, len: number, axis: 'x' | 'y' | 'z', x: number, y: number, z: number) => {
  const g = new CylinderGeometry(r, r, len, 8)
  if (axis === 'x') g.rotateZ(Math.PI / 2)
  if (axis === 'z') g.rotateX(Math.PI / 2)
  return g.translate(x, y, z)
}

export function createGym(): Arena {
  const group = new Group()
  group.add(new AmbientLight('#fff2df', 2.1))
  const sun = new DirectionalLight('#ffffff', 2.1)
  sun.position.set(-5, 5, 1.5)
  group.add(sun, createPlatform('#3f6ba8', '#b75350'))

  const planks = paint(1024, 1024, (c, w, h) => {
    c.fillStyle = '#b98d62'
    c.fillRect(0, 0, w, h)
    for (let y = 0; y < h; y += 20) {
      for (let x = -((y * 7) % 170); x < w; x += 170) {
        c.fillStyle = `rgba(${Math.random() < 0.5 ? '90,55,30' : '225,180,130'},${Math.random() * 0.16})`
        c.fillRect(x, y, 169, 19)
      }
      c.fillStyle = 'rgba(80,48,28,0.28)'
      c.fillRect(0, y, w, 1.5)
    }
    const m = w / W
    c.lineWidth = 5
    c.strokeStyle = '#efe6d6'
    c.strokeRect(1.1 * m, 1.1 * m, w - 2.2 * m, h - 2.2 * m)
    c.beginPath(); c.arc(w / 2, 1.1 * m, 2.3 * m, 0, Math.PI); c.stroke()
    c.strokeStyle = '#e3bd4a'
    c.strokeRect(2 * m, 0.5 * m, w - 4 * m, h - m)
    c.beginPath(); c.moveTo(0, 4.2 * m); c.lineTo(w, 4.2 * m); c.stroke()
  })
  const floor = new Mesh(new PlaneGeometry(W, W), flat({ map: planks }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.1
  group.add(floor)

  // Стены: сзади и слева. Справа и спереди камера их не видит.
  const wall = flat({ color: '#d9ccb0' })
  const back = new Mesh(new PlaneGeometry(W, 4.4), wall)
  back.position.set(0, 2.1, -WALL)
  const left = new Mesh(new PlaneGeometry(W, 4.4), flat({ color: '#cbbd9f' }))
  left.position.set(-WALL, 2.1, 0)
  left.rotation.y = Math.PI / 2
  const right = new Mesh(new PlaneGeometry(W, 4.4), flat({ color: '#d3c6a9' }))
  right.position.set(WALL, 2.1, 0)
  right.rotation.y = -Math.PI / 2
  group.add(back, left, right)

  const view = paint(256, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#dfeaf4'); g.addColorStop(1, '#ffffff')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    c.strokeStyle = '#9fb0bf'
    for (let i = 0; i < 7; i++) {
      const x = 18 + i * 37
      c.lineWidth = 5
      c.beginPath(); c.moveTo(x, h); c.lineTo(x + 5, 70); c.stroke()
      c.lineWidth = 2
      for (let k = 0; k < 7; k++) {
        const y = 90 + k * 20
        c.beginPath(); c.moveTo(x + 3, y + 18); c.lineTo(x + (k % 2 ? 24 : -20), y - 8); c.stroke()
      }
    }
    c.fillStyle = '#f7fbff'
    c.fillRect(0, h - 40, w, 40)
    c.fillStyle = '#f4f1ea'
    for (const x of [0, w / 2 - 7, w - 14]) c.fillRect(x, 0, 14, h)
    for (const y of [0, 92, h - 14]) c.fillRect(0, y, w, 14)
  })
  const glass = flat({ map: view })
  const patch = flat({ color: '#fff6dd', transparent: true, opacity: 0.2, depthWrite: false })
  const whites: BufferGeometry[] = []
  for (const z of [-4.3, -1.4, 1.5, 4.4]) {
    const win = new Mesh(new PlaneGeometry(1.9, 2.2), glass)
    win.position.set(-WALL + 0.03, 2.15, z)
    win.rotation.y = Math.PI / 2
    group.add(win)
    whites.push(box(0.25, 0.07, 2.1, -WALL + 0.12, 1.02, z))
    for (let i = 0; i < 9; i++) whites.push(box(0.1, 0.6, 0.12, -WALL + 0.12, 0.45, z - 0.68 + i * 0.17))
    // Пятно света от окна на полу и матах
    for (const [dx, y] of [[2.2, -0.094], [4.4, 0.008]] as const) {
      const spot = new Mesh(new PlaneGeometry(1.7, 1.3), patch)
      spot.rotation.set(-Math.PI / 2, 0, 0.28)
      spot.position.set(-WALL + dx, y, z + 0.5 + dx * 0.15)
      if (y < 0 || Math.abs(spot.position.z) < 2) group.add(spot)
    }
  }
  group.add(new Mesh(mergeGeometries(whites), soft({ color: '#efe9dc' })))

  // Шведская стенка
  const bars: BufferGeometry[] = []
  for (const x0 of [-3.4, -2.3, -1.2, 3.1, 4.2, 5.3]) {
    for (const s of [-0.5, 0.5]) bars.push(box(0.08, 3, 0.14, x0 + s, 1.4, -WALL + 0.12))
    for (let i = 0; i < 13; i++) bars.push(rod(0.022, 1, 'x', x0, 0.15 + i * 0.22, -WALL + 0.17))
  }
  // Запасные масы и скамейка
  for (let i = 0; i < 6; i++) bars.push(rod(0.022, 1.1, 'y', 2.2 + i * 0.09, 0.5, -WALL + 0.35))
  bars.push(box(0.34, 0.06, 6.6, -5.2, 0.36, -1.4), box(0.3, 0.4, 0.07, -5.2, 0.13, -4.2), box(0.3, 0.4, 0.07, -5.2, 0.13, 1.4))
  group.add(new Mesh(mergeGeometries(bars), soft({ color: '#b5824e' })))

  const iron: BufferGeometry[] = []
  for (const x of [0.1, 1.4]) iron.push(box(0.06, 1.2, 0.06, x, 0.5, -5.8))
  for (const y of [0.5, 1.02]) {
    iron.push(rod(0.018, 1.9, 'x', 0.75, y, -5.75))
    for (const x of [-0.05, 0.02, 1.48, 1.55]) iron.push(rod(0.2, 0.05, 'x', x, y, -5.75))
  }
  group.add(new Mesh(mergeGeometries(iron), soft({ color: '#3c434d' })))
  const mats = new Mesh(new BoxGeometry(1.2, 0.08, 6.6), flat({ color: '#38608a' }))
  mats.position.set(-4.5, -0.06, -1.4)
  group.add(mats)

  const colors = ['#2f5a9c', '#5e93c9', '#a93d3d', '#8f86a8', '#5d6f63', '#a54a44']
  const team = new Crowd([
    ...colors.map((top, i) => ({ x: -5.15, z: -4.1 + i * 1.05, y: -0.08, face: Math.PI / 2 + 0.15, pose: 'sit' as const, top, bottom: i % 2 ? '#30343c' : '#26334f' })),
    { x: -3.4, z: -4.3, y: -0.1, top: '#29344f', bottom: '#29344f', hair: '#a9adb3', scale: 1.04 },
    { x: 3.1, z: -1.9, y: -0.1, top: '#e9ebef', bottom: '#26304a' },
  ])
  group.add(team.group)
  return { group, key: sun, background: new Color('#d9ccb0'), fog: null, update: (time, cheer) => team.update(time, cheer) }
}
