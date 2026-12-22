import {
  AmbientLight, BackSide, BufferGeometry, CapsuleGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DirectionalLight, DoubleSide, Fog, Group, InstancedMesh, LatheGeometry, Mesh, Object3D, PlaneGeometry, SphereGeometry, Vector2,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { paint } from '../canvas.ts'
import { flat, soft } from '../materials.ts'
import { cone, Crowd } from '../people.ts'
import type { Person } from '../people.ts'
import { createPlatform } from '../platform.ts'
import type { Arena } from './types.ts'

const HAZE = '#a9d3ee'

function horse(): BufferGeometry {
  const leg = (x: number, z: number) => new CapsuleGeometry(0.05, 0.62, 2, 5).translate(x, 0.36, z)
  return mergeGeometries([
    new CapsuleGeometry(0.24, 0.75, 3, 8).rotateZ(Math.PI / 2).translate(0, 0.95, 0),
    leg(-0.4, -0.12), leg(-0.4, 0.12), leg(0.4, -0.12), leg(0.4, 0.12),
    // Пасётся: шея и голова опущены
    new CapsuleGeometry(0.12, 0.5, 2, 6).rotateZ(0.9).translate(0.72, 0.8, 0),
    new CapsuleGeometry(0.085, 0.24, 2, 6).rotateZ(0.35).translate(0.98, 0.42, 0),
    new CapsuleGeometry(0.05, 0.45, 2, 5).rotateZ(-0.25).translate(-0.66, 0.75, 0),
  ])
}

export function createYsyakh(): Arena {
  const group = new Group()
  group.add(new AmbientLight('#dcecff', 1.9))
  const sun = new DirectionalLight('#fff3d2', 2.9)
  sun.position.set(-3, 7, 3)
  group.add(sun, createPlatform('#3c69a8', '#bb524d'))

  const sky = paint(1024, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h / 2)
    g.addColorStop(0, '#2f7fcb'); g.addColorStop(1, '#c4e4f5')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 16; i++) {
      const x = (i * 211) % w
      const y = 120 + ((i * 53) % 95)
      for (const [color, dy] of [['#d5e6f2', 5], ['#ffffff', 0]] as const) {
        c.fillStyle = color
        for (let k = 0; k < 6; k++) {
          c.beginPath()
          c.ellipse(x + k * 15 - 38, y + dy + (k % 2) * 4, 21 - Math.abs(k - 2.5) * 3, 11 - Math.abs(k - 2.5) * 2, 0, 0, Math.PI * 2)
          c.fill()
        }
      }
    }
  })
  const dome = new Mesh(new SphereGeometry(34, 28, 14), flat({ map: sky, side: BackSide, fog: false }))
  group.add(dome)

  const grass = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#74a846'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 1500; i++) {
      const x = Math.random() * w
      const y = Math.random() * h
      c.strokeStyle = Math.random() < 0.5 ? 'rgba(76,128,44,0.55)' : 'rgba(160,200,96,0.5)'
      c.lineWidth = 2
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + (Math.random() - 0.5) * 7, y - 9); c.stroke()
    }
    for (let i = 0; i < 24; i++) {
      c.fillStyle = i % 3 ? '#f1d84e' : '#ffffff'
      c.beginPath(); c.arc(Math.random() * w, Math.random() * h, 2.6, 0, Math.PI * 2); c.fill()
    }
  }, [16, 16])
  const meadow = new Mesh(new CircleGeometry(33, 40), flat({ map: grass }))
  meadow.rotation.x = -Math.PI / 2
  meadow.position.y = -0.1
  group.add(meadow)
  const river = new Mesh(new PlaneGeometry(40, 3.6), flat({ color: '#6fa9d6' }))
  river.rotation.x = -Math.PI / 2
  river.rotation.z = 0.35
  river.position.set(-9, -0.08, -19)
  group.add(river)

  // Лиственницы полукругом
  const tree = mergeGeometries([cone(0.75, 1.9, 0, 1.6, 0), cone(0.58, 1.6, 0, 2.6, 0), cone(0.36, 1.3, 0, 3.5, 0)])
  const forest = new InstancedMesh(tree, soft({}), 110)
  forest.frustumCulled = false
  const d = new Object3D()
  for (let i = 0; i < 110; i++) {
    const a = (i / 110) * Math.PI * 2 + Math.random() * 0.04
    const r = 23 + Math.random() * 7
    d.position.set(Math.cos(a) * r, -0.2, Math.sin(a) * r)
    d.scale.setScalar(0.9 + Math.random() * 0.9)
    d.updateMatrix()
    forest.setMatrixAt(i, d.matrix)
    forest.setColorAt(i, new Color(['#3f7d43', '#4f9149', '#356e42'][i % 3]))
  }
  group.add(forest)

  // Сэргэ с лентами
  const post = new LatheGeometry(
    [[0.13, 0], [0.13, 1.5], [0.17, 1.55], [0.17, 1.68], [0.1, 1.74], [0.1, 1.86], [0.16, 1.92], [0.16, 2.08], [0.09, 2.14], [0.09, 2.24], [0.14, 2.32], [0.12, 2.5], [0, 2.72]].map(([x, y]) => new Vector2(x, y)), 12)
  const posts = [[-4.9, -3.3], [-3.3, -4.6], [-1.5, -5.4]] as const
  const wood = soft({ color: '#a8683a' })
  for (const [x, z] of posts) {
    const p = new Mesh(post, wood)
    p.position.set(x, -0.1, z)
    group.add(p)
  }
  const ribbons: { mesh: Mesh; phase: number }[] = []
  const strip = new PlaneGeometry(0.075, 0.42).translate(0, -0.21, 0)
  const tints = ['#d8433b', '#f0c33c', '#3b8fd6', '#ffffff', '#4aa85c'].map((color) => flat({ color, side: DoubleSide }))
  for (let k = 0; k < 2; k++) {
    const [ax, az] = posts[k]
    const [bx, bz] = posts[k + 1]
    for (let i = 1; i < 11; i++) {
      const t = i / 11
      const mesh = new Mesh(strip, tints[i % tints.length])
      mesh.position.set(ax + (bx - ax) * t, 1.75 - Math.sin(t * Math.PI) * 0.28, az + (bz - az) * t)
      mesh.rotation.y = 0.3
      group.add(mesh)
      ribbons.push({ mesh, phase: i * 0.7 + k })
    }
  }

  // Ураса из бересты
  const bark = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#ece1cb'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 90; i++) {
      c.fillStyle = `rgba(96,72,54,${0.25 + Math.random() * 0.4})`
      c.fillRect(Math.random() * w, Math.random() * h, 8 + Math.random() * 18, 2.5)
    }
    c.fillStyle = '#9a6a42'
    for (const y of [60, 130, 200]) c.fillRect(0, y, w, 7)
  })
  const urasa = new Group()
  const tent = new Mesh(new ConeGeometry(1.7, 3.3, 14), soft({ map: bark }))
  tent.position.y = 1.55
  const door = new Mesh(new CircleGeometry(0.5, 3, Math.PI / 2), flat({ color: '#4a3324' }))
  door.scale.set(0.8, 1.3, 1)
  door.position.set(0, 0.35, 1.47)
  door.rotation.x = -0.47
  const poles = new Mesh(mergeGeometries([-0.25, 0, 0.25].map((r) => new CylinderGeometry(0.025, 0.025, 0.8, 5).rotateZ(r).translate(-r * 0.7, 3.4, 0))), wood)
  urasa.add(tent, door, poles)
  urasa.position.set(-5.6, -0.1, -7.2)
  urasa.rotation.y = 0.8
  group.add(urasa)

  const coat = horse()
  for (const [x, z, r, color] of [[-3.6, -10, 0.4, '#7a5238'], [-1.2, -11.5, 2.7, '#d8c7a8'], [-10.5, -3.5, 1.2, '#5d4031']] as const) {
    const h = new Mesh(coat, soft({ color }))
    h.position.set(x, -0.1, z)
    h.rotation.y = r
    group.add(h)
  }

  // Кольцо зрителей: открыто со стороны камеры
  // Цвета приглушены, чтобы толпа не спорила с бойцами
  const coats = ['#4f8264', '#c9a95a', '#b3616a', '#5d86ab', '#b98455', '#9a7596']
  const shirts = ['#e8e6df', '#8fb0c4', '#c7b48d', '#7d9a86', '#b9c3cc', '#a9705f']
  const trousers = ['#3d4656', '#4c5a70', '#5b5348', '#2f3643']
  const people: Person[] = []
  for (let i = 0; i < 46; i++) {
    const a = -0.2 + (i / 46) * Math.PI * 1.58
    // Просвет сзади слева: через него видно сэргэ и урасу
    if (a > 1.95 && a < 2.5) continue
    const row = i % 2
    const cx = Math.cos(a)
    const cz = -Math.sin(a)
    const k = (3.25 + row * 0.75) / Math.max(Math.abs(cx), Math.abs(cz)) ** 0.75
    const dress = i % 3 === 1
    people.push({
      x: cx * k + (Math.random() - 0.5) * 0.3, z: cz * k + (Math.random() - 0.5) * 0.3, y: -0.1,
      pose: dress ? 'dress' : row === 0 && i % 8 === 0 ? 'sit' : 'stand',
      top: dress ? coats[i % coats.length] : shirts[(i * 5) % shirts.length],
      bottom: dress ? coats[(i + 2) % coats.length] : trousers[i % trousers.length],
      hat: i % 5 === 2, hair: i % 5 === 2 ? '#d9c48f' : i % 11 === 0 ? '#8a8d92' : undefined, scale: 0.92 + Math.random() * 0.14,
    })
  }
  const crowd = new Crowd([...people, { x: 2.75, z: -1.2, y: -0.1, top: '#f4f6fa', bottom: '#26304a' }])
  group.add(crowd.group)

  return {
    group, key: sun, background: new Color(HAZE), fog: new Fog(HAZE, 16, 42),
    update(time, cheer) {
      crowd.update(time, cheer)
      for (const { mesh, phase } of ribbons) mesh.rotation.x = Math.sin(time * 2.6 + phase) * 0.45 + 0.2
    },
  }
}
