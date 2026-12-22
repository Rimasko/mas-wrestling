import {
  AmbientLight, BufferAttribute, BufferGeometry, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry,
  DirectionalLight, DoubleSide, Group, InstancedMesh, LatheGeometry, Mesh, MirroredRepeatWrapping, Object3D, PlaneGeometry,
  RepeatWrapping, ShaderMaterial, TubeGeometry, Vector2, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import grassImage from '../../assets/arena/grass.webp'
import panoramaImage from '../../assets/arena/panorama.webp'
import { paint, swapIn } from '../canvas.ts'
import { flat, soft } from '../materials.ts'
import { drawOrnament } from '../ornament.ts'
import { Crowd } from '../people.ts'
import { PLATFORM, createPlatform } from '../platform.ts'
import type { Arena } from './types.ts'

const SKY = '#3a8ad4'
const GROUND = -0.12
/** Картинка луга с гостями стоит полукругом, её середина чуть левее центра: туда смотрит камера меню. Низ утоплен, чтобы гости стояли на траве. */
const VIEW = { radius: 10.5, width: 18, height: 9.72, sink: 0.86, arc: Math.PI * 1.5, turn: -0.27 }

/** Простой луг, пока картинка не загрузилась. */
const plainView = () => paint(1024, 553, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#2f82cf'); g.addColorStop(0.55, '#b9def2'); g.addColorStop(0.58, '#5f9a4c'); g.addColorStop(1, '#7fae47')
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
})

/** Луг колышется: пучки травы вокруг помоста гнёт ветер. */
function tufts(): Mesh<BufferGeometry, ShaderMaterial> {
  const blades: number[] = []
  const tint: number[] = []
  const sway: number[] = []
  const color = new Color()
  for (let i = 0; i < 420; i++) {
    const side = i % 4
    const along = (Math.random() - 0.5) * (PLATFORM + 5)
    const off = PLATFORM / 2 + 0.05 + Math.random() ** 2 * 3.2
    const [x, z] = side === 0 ? [along, -off] : side === 1 ? [along, off] : side === 2 ? [-off, along] : [off, along]
    if (Math.max(Math.abs(x), Math.abs(z)) < PLATFORM / 2 + 0.04) continue
    color.set(['#5c9438', '#79b045', '#95c258'][i % 3])
    for (let b = 0; b < 5; b++) {
      const a = Math.random() * Math.PI
      const h = 0.07 + Math.random() * 0.12
      const bx = x + (Math.random() - 0.5) * 0.12
      const bz = z + (Math.random() - 0.5) * 0.12
      const w = 0.011
      const lean = (Math.random() - 0.5) * 0.08
      blades.push(bx - Math.cos(a) * w, GROUND, bz - Math.sin(a) * w, bx + Math.cos(a) * w, GROUND, bz + Math.sin(a) * w, bx + lean, GROUND + h, bz + lean)
      sway.push(0, 0, h)
      // У корня темнее
      for (const k of [0.72, 0.72, 1.12]) tint.push(color.r * k, color.g * k, color.b * k)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(blades), 3))
  geo.setAttribute('color', new BufferAttribute(new Float32Array(tint), 3))
  geo.setAttribute('sway', new BufferAttribute(new Float32Array(sway), 1))
  const material = new ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `
      attribute float sway; attribute vec3 color; uniform float time; varying vec3 vColor;
      void main() {
        vColor = color;
        vec3 p = position;
        float gust = sin(time * 1.7 + p.x * 1.3 + p.z * 0.7) + 0.5 * sin(time * 3.1 + p.x * 2.9);
        p.x += sway * gust * 0.32; p.z += sway * gust * 0.12;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor, 1.0);
        #include <colorspace_fragment>
      }`,
    side: DoubleSide,
  })
  material.userData.outlineParameters = { visible: false }
  const mesh = new Mesh(geo, material)
  mesh.frustumCulled = false
  return mesh
}

/** Резные столбы: кольца, грани и навершие. Насечки нарисованы на текстуре. */
function serge(): Mesh {
  const carving = paint(256, 1024, (c, w, h) => {
    c.fillStyle = '#b3743f'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 40; i++) {
      c.strokeStyle = `rgba(92,52,24,${0.12 + (i % 4) * 0.06})`
      c.lineWidth = 1.5 + (i % 3)
      const x = (i * 67) % w
      c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + 9, h * 0.3, x - 9, h * 0.6, x + 4, h); c.stroke()
    }
    const band = (y: number, size: number, draw: (x: number) => void, n: number) => {
      c.fillStyle = 'rgba(70,38,18,0.35)'
      c.fillRect(0, y - size, w, 5); c.fillRect(0, y + size, w, 5)
      for (let i = 0; i < n; i++) draw(((i + 0.5) * w) / n)
    }
    c.strokeStyle = '#6b3d1c'
    c.lineWidth = 7
    c.lineJoin = 'round'
    for (const y of [330, 560]) {
      band(y, 34, (x) => { c.beginPath(); c.moveTo(x - 21, y + 20); c.lineTo(x, y - 20); c.lineTo(x + 21, y + 20); c.stroke() }, 6)
    }
    for (const y of [445, 800]) {
      band(y, 38, (x) => { c.beginPath(); c.moveTo(x, y - 26); c.lineTo(x + 17, y); c.lineTo(x, y + 26); c.lineTo(x - 17, y); c.closePath(); c.stroke() }, 6)
    }
  })
  const profile = [
    [0.15, 0], [0.15, 0.95], [0.12, 1], [0.12, 1.08], [0.165, 1.13], [0.165, 1.5], [0.11, 1.56], [0.11, 1.66], [0.17, 1.72], [0.17, 1.98],
    [0.1, 2.05], [0.1, 2.16], [0.155, 2.24], [0.175, 2.42], [0.12, 2.62], [0.05, 2.76], [0, 2.84],
  ].map(([x, y]) => new Vector2(x, y))
  const posts = POSTS.map(([x, z, k]) => new LatheGeometry(profile, 12).scale(1, k, 1).translate(x, GROUND, z))
  const mesh = new Mesh(mergeGeometries(posts), soft({ map: carving }))
  return mesh
}
const POSTS = [[-4.7, -3.7, 1], [-3.1, -5, 1.12], [-1.2, -5.7, 1]] as const

/** Салама: верёвка между столбами с цветными лентами на ветру. */
function salama() {
  const group = new Group()
  const spots: Vector3[] = []
  const ropes: BufferGeometry[] = []
  for (let k = 0; k < POSTS.length - 1; k++) {
    const [ax, az, ak] = POSTS[k]
    const [bx, bz, bk] = POSTS[k + 1]
    const curve = new CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => {
      const t = i / 8
      return new Vector3(ax + (bx - ax) * t, GROUND + 2.1 * (ak + (bk - ak) * t) - Math.sin(t * Math.PI) * 0.34, az + (bz - az) * t)
    }))
    ropes.push(new TubeGeometry(curve, 18, 0.011, 4))
    for (let i = 1; i < 15; i++) spots.push(curve.getPoint(i / 15))
  }
  group.add(new Mesh(mergeGeometries(ropes), flat({ color: '#d9c9a4' })))
  const strip = new PlaneGeometry(0.07, 0.44, 1, 3).translate(0, -0.22, 0)
  const pos = strip.getAttribute('position')
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getY(i) * 11) * 0.03)
  const ribbons = new InstancedMesh(strip, flat({ side: DoubleSide }), spots.length)
  ribbons.frustumCulled = false
  const tints = ['#d9473d', '#f2c63f', '#3f8fd4', '#ffffff', '#4fab5e'].map((c) => new Color(c))
  spots.forEach((_, i) => ribbons.setColorAt(i, tints[i % tints.length]))
  group.add(ribbons)
  const d = new Object3D()
  const update = (time: number) => {
    spots.forEach((p, i) => {
      d.position.copy(p)
      d.rotation.set(Math.sin(time * 2.4 + i * 0.7) * 0.4 + 0.3, 0.3 + Math.sin(time * 1.3 + i) * 0.35, Math.sin(time * 1.9 + i * 0.5) * 0.2)
      d.updateMatrix()
      ribbons.setMatrixAt(i, d.matrix)
    })
    ribbons.instanceMatrix.needsUpdate = true
  }
  update(0)
  return { group, update }
}

/** Ураса: высокий берестяной конус с поясами узора. */
function urasa(): Group {
  const bark = paint(1024, 1024, (c, w, h) => {
    c.fillStyle = '#efe3ca'
    c.fillRect(0, 0, w, h)
    // Полосы бересты внахлёст
    for (let row = 0; row < 7; row++) {
      const y = (row * h) / 7
      const g = c.createLinearGradient(0, y, 0, y + h / 7)
      g.addColorStop(0, 'rgba(150,108,70,0.3)'); g.addColorStop(0.2, 'rgba(255,246,226,0.35)'); g.addColorStop(1, 'rgba(176,136,92,0.14)')
      c.fillStyle = g
      c.fillRect(0, y, w, h / 7)
      for (let i = 0; i < 9; i++) {
        c.fillStyle = 'rgba(120,84,54,0.35)'
        c.fillRect(((i + (row % 2) * 0.5) * w) / 9, y, 3, h / 7)
      }
    }
    for (let i = 0; i < 260; i++) {
      c.fillStyle = `rgba(92,68,50,${0.18 + ((i * 37) % 10) / 30})`
      c.fillRect((i * 389) % w, (i * 241) % h, 10 + ((i * 13) % 26), 3)
    }
    for (const y of [300, 585, 870]) {
      c.fillStyle = '#8f4f31'
      c.fillRect(0, y - 31, w, 62)
      c.fillStyle = '#6d3820'
      c.fillRect(0, y - 31, w, 6); c.fillRect(0, y + 25, w, 6)
      for (let i = 0; i < 16; i++) {
        c.save()
        c.translate(((i + 0.5) * w) / 16, y)
        c.scale(0.095, 0.095)
        drawOrnament(c, '#f0deb8')
        c.restore()
      }
    }
  })
  const profile = [[2.05, 0], [1.62, 0.85], [1.16, 1.85], [0.72, 2.9], [0.3, 3.95], [0.12, 4.35]].map(([x, y]) => new Vector2(x, y))
  const tent = new Mesh(new LatheGeometry(profile, 22), soft({ map: bark }))
  const poles = new Mesh(
    mergeGeometries([-0.3, -0.12, 0.1, 0.28].map((r, i) => new CylinderGeometry(0.025, 0.03, 0.95, 5).rotateZ(r).rotateY(i * 1.1).translate(0, 4.6, 0))),
    soft({ color: '#8a5a34' }),
  )
  const flap = paint(128, 256, (c, w, h) => {
    c.beginPath(); c.moveTo(w * 0.12, h); c.quadraticCurveTo(w * 0.14, h * 0.2, w / 2, 8); c.quadraticCurveTo(w * 0.86, h * 0.2, w * 0.88, h); c.closePath()
    c.fillStyle = '#3d2a1f'
    c.fill()
    c.strokeStyle = '#8f4f31'
    c.lineWidth = 12
    c.stroke()
  })
  const door = new Mesh(new PlaneGeometry(1.05, 1.6), flat({ map: flap, transparent: true }))
  door.position.set(0, 0.76, 1.76)
  door.rotation.x = -0.46
  const group = new Group()
  group.add(tent, poles, door)
  return group
}

export function createYsyakh(): Arena {
  const group = new Group()
  const sun = new DirectionalLight('#fff0cf', 2.9)
  sun.position.set(-3.6, 5.6, 2.6)
  group.add(new AmbientLight('#dcecff', 1.85), sun, createPlatform('#4274b8', '#c4564f'))

  const view = swapIn(plainView(), panoramaImage)
  view.wrapS = MirroredRepeatWrapping
  view.repeat.x = (VIEW.arc * VIEW.radius) / VIEW.width
  view.offset.x = 0.5 - view.repeat.x / 2
  // Нижний край растворяется в настоящей траве
  const fade = paint(4, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, h, 0, 0)
    const line = VIEW.sink / VIEW.height
    g.addColorStop(line, '#000'); g.addColorStop(line + 0.03, '#fff')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
  })
  const back = new Mesh(
    new CylinderGeometry(VIEW.radius, VIEW.radius, VIEW.height, 48, 1, true, -VIEW.arc / 2, VIEW.arc),
    flat({ map: view, alphaMap: fade, transparent: true, side: DoubleSide }),
  )
  // Изнутри цилиндр зеркалит картинку: выворачиваем обратно
  back.scale.x = -1
  back.rotation.y = Math.PI - VIEW.turn
  back.position.y = GROUND - VIEW.sink + VIEW.height / 2
  back.renderOrder = -1
  group.add(back)

  const grass = swapIn(paint(64, 64, (c, w, h) => { c.fillStyle = '#86b04c'; c.fillRect(0, 0, w, h) }, [1, 1]), grassImage)
  grass.repeat.set(27, 27)
  grass.anisotropy = 8
  const meadow = new Mesh(new CircleGeometry(40, 48), flat({ map: grass }))
  meadow.rotation.x = -Math.PI / 2
  meadow.position.y = GROUND
  meadow.renderOrder = -2
  group.add(meadow)

  // Помост стоит на траве: под краем тень
  const under = paint(256, 256, (c, w, h) => {
    c.filter = 'blur(9px)'
    c.fillStyle = 'rgba(18,40,14,0.8)'
    c.fillRect(24, 24, w - 48, h - 48)
  })
  const contact = new Mesh(new PlaneGeometry(PLATFORM * 1.2, PLATFORM * 1.2), flat({ map: under, transparent: true, depthWrite: false }))
  contact.rotation.x = -Math.PI / 2
  contact.position.set(0.12, GROUND + 0.004, -0.08)
  group.add(contact)

  // Тени урас, сэргэ и судьи: вытянуты от солнца, они неподвижны и потому просто нарисованы
  const spot = paint(64, 64, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2)
    g.addColorStop(0, 'rgba(20,44,18,0.62)'); g.addColorStop(0.55, 'rgba(20,44,18,0.4)'); g.addColorStop(1, 'rgba(20,44,18,0)')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
  })
  const cast = (x: number, z: number, wide: number, long: number) =>
    new PlaneGeometry(long, wide).rotateX(-Math.PI / 2).translate(long * 0.36, 0, 0).rotateY(0.62).translate(x, GROUND + 0.006, z)
  const shades = new Mesh(
    mergeGeometries([cast(-8.1, -4.6, 4.6, 6.4), cast(5.6, -7.6, 3.9, 5.4), ...POSTS.map(([x, z]) => cast(x, z, 0.5, 2.2)), cast(3.05, -1.7, 0.6, 1.5)]),
    flat({ map: spot, transparent: true, depthWrite: false }),
  )
  group.add(shades)

  // По лугу и помосту медленно плывут тени облаков
  const clouds = paint(256, 256, (c) => {
    c.filter = 'blur(16px)'
    c.fillStyle = 'rgba(20,48,72,0.5)'
    for (const [x, y, rx, ry] of [[70, 80, 46, 24], [112, 92, 34, 20], [190, 190, 40, 22]]) { c.beginPath(); c.ellipse(x, y, rx, ry, 0.3, 0, Math.PI * 2); c.fill() }
  })
  clouds.wrapS = clouds.wrapT = RepeatWrapping
  const cloudy = new Mesh(new PlaneGeometry(21, 21), flat({ map: clouds, transparent: true, depthWrite: false, opacity: 0.55 }))
  cloudy.rotation.x = -Math.PI / 2
  cloudy.position.y = 0.008
  cloudy.userData.extra = true
  group.add(cloudy)

  const lawn = tufts()
  lawn.userData.extra = true
  const flags = salama()
  const home = urasa()
  // Урасы закрывают места, где картинка луга начинает повторяться зеркально
  home.position.set(-8.1, GROUND, -4.6)
  home.rotation.y = 1.05
  const second = home.clone()
  second.position.set(5.6, GROUND, -7.6)
  second.rotation.y = -0.62
  second.scale.setScalar(0.84)
  group.add(lawn, serge(), flags.group, home, second)

  const referee = new Crowd([{ x: 3.05, z: -1.7, y: GROUND, top: '#f4f6fa', bottom: '#26304a' }])
  group.add(referee.group)

  return {
    group, key: sun, background: new Color(SKY), fog: null,
    update(time, cheer) {
      referee.update(time, cheer)
      lawn.material.uniforms.time.value = time
      flags.update(time)
      clouds.offset.set(time * 0.008, time * 0.003)
    },
  }
}
