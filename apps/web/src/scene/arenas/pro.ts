import {
  AdditiveBlending, AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, CylinderGeometry,
  DirectionalLight, DoubleSide, Fog, Group, Mesh, PlaneGeometry, Points, PointsMaterial,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { paint } from '../canvas.ts'
import { flat } from '../materials.ts'
import { drawOrnament } from '../ornament.ts'
import { box, Crowd } from '../people.ts'
import type { Person } from '../people.ts'
import { createPlatform } from '../platform.ts'
import type { Arena } from './types.ts'

const NIGHT = '#0c121d'

/** Луч софита: светлый у лампы, прозрачный к полу. */
function beam(x: number, z: number, tx: number, tz: number, color: string, power: number): Mesh {
  const height = 6.5
  const geo = new CylinderGeometry(0.12, 1.25, height, 20, 1, true)
  const pos = geo.getAttribute('position')
  const c = new Color(color)
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const k = ((pos.getY(i) + height / 2) / height) ** 1.5 * power
    colors.set([c.r * k, c.g * k, c.b * k], i * 3)
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3))
  geo.translate(0, -height / 2, 0)
  const mesh = new Mesh(geo, flat({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false }))
  mesh.position.set(x, 6.4, z)
  mesh.rotation.set(Math.atan2(z - tz, 6.4), 0, Math.atan2(tx - x, 6.4))
  return mesh
}

export function createPro(): Arena {
  const group = new Group()
  group.add(new AmbientLight('#8ea6d8', 1.15))
  const key = new DirectionalLight('#fff4dc', 3)
  key.position.set(-1.5, 6, 2)
  const rim = new DirectionalLight('#5fa0ff', 1.7)
  rim.position.set(1, 2.5, -5)
  group.add(key, rim, createPlatform('#3d5f96', '#9a4746'))

  const stage = new Mesh(new BoxGeometry(8.4, 0.3, 8.4), flat({ color: '#27344a' }))
  stage.position.y = -0.25
  const floor = new Mesh(new CircleGeometry(20, 32), flat({ color: '#121a28' }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.4
  group.add(stage, floor)

  // Круг света на помосте
  const pool = paint(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 10, 128, 128, 128)
    g.addColorStop(0, 'rgba(255,240,205,0.26)')
    g.addColorStop(0.55, 'rgba(150,180,255,0.1)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  const light = new Mesh(new PlaneGeometry(6.4, 6.4), flat({ map: pool, transparent: true, blending: AdditiveBlending, depthWrite: false }))
  light.rotation.x = -Math.PI / 2
  light.position.y = 0.006
  group.add(light)
  const beams = [beam(-3.4, -4.2, -0.6, -0.8, '#cfe0ff', 0.13), beam(2.6, -4.6, 0.6, -0.8, '#cfe0ff', 0.1), beam(-0.6, -3.4, 0, 0, '#ffe7b8', 0.1)]
  group.add(...beams)

  // Трибуны: ступени и тёмные силуэты
  const steps: BufferGeometry[] = []
  const people: Person[] = []
  const phones: number[] = []
  for (const [turn, width] of [[0, 15], [Math.PI / 2, 15], [-Math.PI / 2, 15]] as const) {
    steps.push(box(width, 0.75, 0.12, 0, -0.05, -5.6).rotateY(turn))
    for (let row = 0; row < 4; row++) {
      const y = -0.1 + row * 0.42
      const z = -6.4 - row * 0.75
      steps.push(box(width, 0.42, 0.75, 0, y, z).rotateY(turn))
      for (let i = 0; i < 17; i++) {
        if (Math.random() < 0.14) continue
        const px = (i - 8) * 0.8 + (Math.random() - 0.5) * 0.25
        const pz = z + 0.05
        const x = px * Math.cos(turn) + pz * Math.sin(turn)
        const zz = -px * Math.sin(turn) + pz * Math.cos(turn)
        people.push({ x, z: zz, y: y - 0.25, pose: 'sit', top: '', bottom: '', scale: 1 + Math.random() * 0.12 })
        if (Math.random() < 0.13) phones.push(x * 0.97, y + 0.85, zz * 0.97)
      }
    }
  }
  group.add(new Mesh(mergeGeometries(steps), flat({ color: '#1a2436' })))
  const crowd = new Crowd(people, '#0a0f19')
  group.add(crowd.group)

  const dots = new BufferGeometry()
  dots.setAttribute('position', new BufferAttribute(new Float32Array(phones), 3))
  const flash = new PointsMaterial({ color: '#dfeaff', size: 0.07, transparent: true })
  flash.userData.outlineParameters = { visible: false }
  group.add(new Points(dots, flash))

  const cloth = paint(256, 512, (c, w, h) => {
    c.fillStyle = '#4a2f3b'
    c.beginPath()
    c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w, h * 0.82); c.lineTo(w / 2, h); c.lineTo(0, h * 0.82)
    c.fill()
    c.strokeStyle = '#a98f86'
    c.lineWidth = 8
    c.stroke()
    c.translate(w / 2, h * 0.42)
    c.scale(0.42, 0.42)
    drawOrnament(c, '#c9b3a6')
  })
  for (const [x, z, r] of [[-3.6, -5.45, 0.2], [0.4, -5.5, 0], [4.2, -5.4, -0.2], [-5.4, -1.6, Math.PI / 2]] as const) {
    const banner = new Mesh(new PlaneGeometry(0.95, 1.9), flat({ map: cloth, transparent: true, side: DoubleSide }))
    banner.position.set(x, 1.75, z)
    banner.rotation.y = r
    group.add(banner)
  }
  const referee = new Crowd([{ x: 2.9, z: -1.7, y: -0.1, top: '#2d3440', bottom: '#20252f' }])
  group.add(referee.group)

  return {
    group, background: new Color(NIGHT), fog: new Fog(NIGHT, 7, 17),
    update(time, cheer) {
      crowd.update(time, cheer)
      flash.opacity = 0.55 + 0.45 * Math.abs(Math.sin(time * (2 + cheer * 9)))
      beams.forEach((b, i) => { b.rotation.y = Math.sin(time * 0.25 + i * 2) * 0.05 })
    },
  }
}
