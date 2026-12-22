import {
  AdditiveBlending, AmbientLight, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, CylinderGeometry,
  DirectionalLight, DoubleSide, Fog, Group, Mesh, MirroredRepeatWrapping, PlaneGeometry, Points, PointsMaterial, ShaderMaterial,
} from 'three'
import standsImage from '../../assets/arena/stands.webp'
import { paint, swapIn } from '../canvas.ts'
import { flat } from '../materials.ts'
import { drawOrnament } from '../ornament.ts'
import { Crowd } from '../people.ts'
import { createPlatform } from '../platform.ts'
import type { Arena } from './types.ts'

const NIGHT = '#0b111c'
const STAGE = 9
/** Картинка трибун 14 × 7,1 м: зрители в ней в натуральный рост.
 * Низ борта утоплен под пол: так первые ряды попадают в кадр боя. */
const STANDS = { radius: 7.4, width: 14, height: 7.1, sink: 0.62, arc: (Math.PI * 4) / 3 }

/** Луч софита: мягкие края, гаснет к полу, внутри медленно плывёт дымка. */
function beam(x: number, z: number, tx: number, tz: number, color: string, power: number): Mesh<CylinderGeometry, ShaderMaterial> {
  const height = 6.6
  const material = new ShaderMaterial({
    uniforms: { color: { value: new Color(color) }, power: { value: power }, time: { value: 0 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 color; uniform float power; uniform float time;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
        float h = clamp(1.0 + vP.y / ${height.toFixed(1)}, 0.0, 1.0);
        float haze = 0.8 + 0.2 * sin(vP.y * 1.7 + vP.x * 2.3 + time * 0.5) * sin(vP.z * 1.9 - time * 0.33);
        gl_FragColor = vec4(color * edge * (0.12 + 0.88 * h * h) * smoothstep(0.0, 0.25, h) * haze * power, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
  })
  material.userData.outlineParameters = { visible: false }
  const mesh = new Mesh(new CylinderGeometry(0.16, 1.5, height, 28, 1, true).translate(0, -height / 2, 0), material)
  mesh.position.set(x, 6.5, z)
  mesh.rotation.set(Math.atan2(z - tz, 6.5), 0, Math.atan2(tx - x, 6.5))
  return mesh
}

/** Глянцевый пол сцены: отсвет софитов, полосы бликов, тень вокруг помоста и кайма с орнаментом. */
const stageFloor = () => paint(1024, 1024, (c, w, h) => {
  const m = w / STAGE
  c.fillStyle = '#1b2638'
  c.fillRect(0, 0, w, h)
  const glow = c.createRadialGradient(w / 2, h / 2, w * 0.12, w / 2, h / 2, w * 0.56)
  glow.addColorStop(0, 'rgba(140,168,214,0.6)'); glow.addColorStop(0.62, 'rgba(84,112,160,0.26)'); glow.addColorStop(1, 'rgba(10,16,28,0.55)')
  c.fillStyle = glow
  c.fillRect(0, 0, w, h)
  for (const [x, width, a] of [[0.13, 0.05, 0.16], [0.21, 0.02, 0.1], [0.8, 0.03, 0.12], [0.87, 0.06, 0.17]]) {
    const g = c.createLinearGradient((x - width) * w, 0, (x + width) * w, 0)
    g.addColorStop(0, 'rgba(190,214,255,0)'); g.addColorStop(0.5, `rgba(190,214,255,${a})`); g.addColorStop(1, 'rgba(190,214,255,0)')
    c.fillStyle = g
    c.fillRect((x - width) * w, 0, width * 2 * w, h)
  }
  c.strokeStyle = 'rgba(8,13,22,0.55)'
  c.lineWidth = 2
  for (let i = 1; i < 6; i++) {
    c.beginPath(); c.moveTo((i * w) / 6, 0); c.lineTo((i * w) / 6, h); c.moveTo(0, (i * h) / 6); c.lineTo(w, (i * h) / 6); c.stroke()
  }
  // Кайма: ряд завитков вокруг помоста
  const r = 3.05 * m
  c.strokeStyle = 'rgba(196,178,140,0.5)'
  c.lineWidth = 3
  for (const k of [-0.17, 0.17]) c.strokeRect(w / 2 - r - k * m, h / 2 - r - k * m, 2 * (r + k * m), 2 * (r + k * m))
  for (let side = 0; side < 4; side++) {
    c.save()
    c.translate(w / 2, h / 2)
    c.rotate((side * Math.PI) / 2)
    for (let i = -11; i < 12; i++) {
      c.save()
      c.translate((i * r) / 11.6, -r)
      for (const s of [-1, 1]) {
        c.beginPath()
        c.moveTo(0, 13)
        c.bezierCurveTo(0, -10, s * 7, -15, s * 12, -7)
        c.bezierCurveTo(s * 13, 1, s * 5, 2, s * 6, -4)
        c.stroke()
      }
      c.restore()
    }
    c.restore()
  }
  c.filter = 'blur(14px)'
  c.fillStyle = 'rgba(3,6,12,0.75)'
  c.fillRect(w / 2 - 2.56 * m, h / 2 - 2.56 * m, 5.12 * m, 5.12 * m)
  c.filter = 'none'
})

/** Трибуны на случай, если картинка ещё не загрузилась. */
const stands = () => paint(1024, 440, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#080c15'); g.addColorStop(0.4, '#0e1624'); g.addColorStop(0.86, '#1a273c')
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
  for (let row = 0; row < 7; row++) {
    const y = h * (0.34 + row * 0.082)
    c.fillStyle = `rgb(${8 + row * 2},${12 + row * 3},${21 + row * 5})`
    c.fillRect(0, y + 20, w, 40)
    for (let i = 0; i < 46; i++) {
      const k = Math.sin(i * 12.9 + row * 78.2) * 0.5 + 0.5
      if (k < 0.12) continue
      const x = (i + 0.5 + (row % 2) * 0.5) * (w / 46)
      c.beginPath(); c.arc(x, y + 4 - k * 5, 6, 0, Math.PI * 2); c.fill()
      c.beginPath(); c.ellipse(x, y + 24 - k * 5, 11, 15, 0, 0, Math.PI * 2); c.fill()
    }
  }
  c.fillStyle = '#16213a'
  c.fillRect(0, h * 0.89, w, h * 0.11)
  c.fillStyle = 'rgba(150,180,230,0.35)'
  c.fillRect(0, h * 0.89, w, 2)
})

const cloth = () => paint(256, 512, (c, w, h) => {
  const shape = () => { c.beginPath(); c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w, h * 0.84); c.lineTo(w / 2, h); c.lineTo(0, h * 0.84); c.closePath() }
  shape()
  const g = c.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#2b2030'); g.addColorStop(1, '#5a3a45')
  c.fillStyle = g
  c.fill()
  c.save()
  shape(); c.clip()
  // Складки
  for (let i = 0; i < 5; i++) {
    const x = (i + 0.5) * (w / 5)
    const f = c.createLinearGradient(x - 26, 0, x + 26, 0)
    f.addColorStop(0, 'rgba(0,0,0,0.2)'); f.addColorStop(0.5, 'rgba(255,225,205,0.07)'); f.addColorStop(1, 'rgba(0,0,0,0.2)')
    c.fillStyle = f
    c.fillRect(x - 26, 0, 52, h)
  }
  c.restore()
  shape()
  c.strokeStyle = '#a98f78'
  c.lineWidth = 9
  c.stroke()
  for (const [y, k] of [[0.25, 0.24], [0.5, 0.36], [0.75, 0.24]]) {
    c.save()
    c.translate(w / 2, h * y)
    c.scale(k, k)
    drawOrnament(c, '#bfa78e')
    c.restore()
  }
})

export function createPro(): Arena {
  const group = new Group()
  const key = new DirectionalLight('#fff1d8', 3.1)
  key.position.set(-2.6, 5.4, 1.6)
  const rim = new DirectionalLight('#5fa0ff', 1.9)
  rim.position.set(1.6, 2.4, -5)
  group.add(new AmbientLight('#8ea6d8', 1.05), key, rim, createPlatform('#3f66a3', '#a34a48'))

  const stage = new Mesh(new BoxGeometry(STAGE, 0.3, STAGE), [0, 1, 2, 3, 4, 5].map((i) => (i === 2 ? flat({ map: stageFloor() }) : flat({ color: '#0f1726' }))))
  stage.position.y = -0.27
  const outer = paint(512, 512, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h / 2, w * 0.38, w / 2, h / 2, w * 0.48)
    g.addColorStop(0, '#0a101b'); g.addColorStop(1, '#17223a')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
  })
  const floor = new Mesh(new CircleGeometry(8, 40), flat({ map: outer }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.42
  group.add(stage, floor)

  const view = swapIn(stands(), standsImage)
  view.wrapS = MirroredRepeatWrapping
  view.repeat.x = (STANDS.arc * STANDS.radius) / STANDS.width
  view.offset.x = 0.5 - view.repeat.x / 2
  const back = new Mesh(
    new CylinderGeometry(STANDS.radius, STANDS.radius, STANDS.height, 40, 1, true, Math.PI - STANDS.arc / 2, STANDS.arc),
    flat({ map: view, side: BackSide, fog: false, color: '#c3c9d6' }),
  )
  back.position.y = STANDS.height / 2 - 0.42 - STANDS.sink
  group.add(back)

  // Пятно света на помосте
  const pool = paint(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 6, 128, 128, 128)
    g.addColorStop(0, 'rgba(255,236,196,0.34)'); g.addColorStop(0.45, 'rgba(190,205,255,0.14)'); g.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  const light = new Mesh(new PlaneGeometry(5, 5), flat({ map: pool, transparent: true, blending: AdditiveBlending, depthWrite: false }))
  light.rotation.x = -Math.PI / 2
  light.position.y = 0.007
  // Края помоста уходят в тень, взгляд остаётся в центре
  const dusk = paint(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 60, 128, 128, 180)
    g.addColorStop(0, 'rgba(5,9,20,0)'); g.addColorStop(1, 'rgba(5,9,20,0.62)')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  const edge = new Mesh(new PlaneGeometry(5, 5), flat({ map: dusk, transparent: true, depthWrite: false }))
  edge.rotation.x = -Math.PI / 2
  edge.position.y = 0.006
  group.add(edge, light)

  const beams = [
    beam(-3.6, -4.4, -0.9, -1.4, '#c4d8ff', 0.3), beam(3.4, -4.6, 1, -1.5, '#c4d8ff', 0.26),
    beam(-0.4, -3.8, 0, -0.6, '#ffe2ae', 0.26),
  ]
  group.add(...beams)

  const banners: Mesh[] = []
  const map = cloth()
  for (const [a, y] of [[-0.62, 2.9], [-0.2, 3.1], [0.22, 3.1], [0.64, 2.9], [1.15, 2.9]]) {
    const geo = new PlaneGeometry(1.05, 2.1, 6, 1).translate(0, -1.05, 0)
    const pos = geo.getAttribute('position')
    for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 8) * 0.05)
    const banner = new Mesh(geo, flat({ map, transparent: true, side: DoubleSide, fog: false }))
    banner.position.set(Math.sin(a) * 6.7, y + 0.3, -Math.cos(a) * 6.7)
    banner.rotation.y = -a
    banners.push(banner)
  }
  group.add(...banners)

  const scatter = (n: number, place: (i: number) => [number, number, number]) => {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array(Array.from({ length: n }, (_, i) => place(i)).flat()), 3))
    return geo
  }
  const points = (geo: BufferGeometry, color: string, size: number) => {
    const m = new PointsMaterial({ color, size, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false })
    m.userData.outlineParameters = { visible: false }
    return new Points(geo, m)
  }
  const flash = points(scatter(46, () => {
    const a = (Math.random() - 0.5) * STANDS.arc
    return [Math.sin(a) * 7.3, 0.5 + Math.random() * 2.6, -Math.cos(a) * 7.3]
  }), '#e6eeff', 0.07)
  const dust = points(scatter(34, () => [(Math.random() - 0.5) * 4.5, Math.random() * 3, -Math.random() * 4 + 0.6]), '#cddcff', 0.011)
  group.add(flash, dust)
  for (const o of [dust, ...beams]) o.userData.extra = true

  const referee = new Crowd([{ x: 3.05, z: -1.8, y: -0.12, top: '#2d3440', bottom: '#20252f' }])
  group.add(referee.group)

  return {
    group, key, background: new Color(NIGHT), fog: new Fog(NIGHT, 9, 20),
    update(time, cheer) {
      flash.material.opacity = 0.25 + 0.2 * Math.sin(time * 2.1) + cheer * (0.5 + 0.5 * Math.sin(time * 23))
      dust.position.set(Math.sin(time * 0.11) * 0.3, Math.sin(time * 0.17) * 0.18, 0)
      dust.material.opacity = 0.35
      beams.forEach((b, i) => {
        b.material.uniforms.time.value = time
        b.rotation.y = Math.sin(time * 0.25 + i * 2) * 0.05
      })
      banners.forEach((b, i) => { b.rotation.x = Math.sin(time * 0.7 + i * 1.7) * 0.02 })
    },
  }
}
