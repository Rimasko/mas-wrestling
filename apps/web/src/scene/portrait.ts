import { Bone, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three'
import { OutlineEffect } from 'three/addons/effects/OutlineEffect.js'
import type { FighterId } from 'bout'
import { loadFighter } from './pair.ts'
import { release } from './release.ts'

/** Сторона квадратной картинки, точки. */
const SIZE = 192
const FOV = 30
/** Сколько метров по высоте попадает в кадр: голова и плечи. */
const FRAME = 0.62

interface Studio {
  /** Картинка-`data:` URL или null, если у бойца нет модели. */
  shoot(id: FighterId): Promise<string | null>
  /** Отдаёт WebGL-контекст. */
  close(): void
}

/**
 * Кэш поверх «студии». Снимки идут по одному через общий контекст, и он закрывается, когда очередь
 * опустела: браузер держит ограниченное число контекстов, и лишний отнял бы его у игры.
 */
export function createPortraits(open: () => Studio): (id: FighterId) => Promise<string | null> {
  const cache = new Map<FighterId, Promise<string | null>>()
  let studio: Studio | null = null
  let queue: Promise<unknown> = Promise.resolve()
  let waiting = 0
  return (id) => {
    let job = cache.get(id)
    if (job) return job
    waiting++
    job = queue
      .then(() => (studio ??= open()).shoot(id))
      .catch((e: unknown) => {
        // Неудачу не запоминаем: в следующий раз попробуем снова.
        cache.delete(id)
        console.error('Портрет не снялся', e)
        return null
      })
      .finally(() => {
        if (--waiting > 0) return
        studio?.close()
        studio = null
      })
    cache.set(id, job)
    queue = job
    return job
  }
}

function openStudio(): Studio {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.setSize(SIZE, SIZE, false)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.setClearColor(0x000000, 0)
  const effect = new OutlineEffect(renderer, { defaultThickness: 0.006, defaultColor: [0.05, 0.07, 0.11] })
  const scene = new Scene()
  const key = new DirectionalLight('#fff4e0', 2.2)
  key.position.set(1, 2, 2)
  scene.add(new HemisphereLight('#dfe8ff', '#4a4038', 1.6), key)
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 10)
  return {
    async shoot(id) {
      // Дальняя сторона — лицом к камере; поза не ставится, это кадр самой модели.
      const hero = await loadFighter(id, -1)
      if (!hero) return null
      scene.add(hero.group)
      try {
        hero.group.updateMatrixWorld(true)
        const head = hero.group.getObjectByName('head')
        if (!(head instanceof Bone)) throw new Error('В модели нет головы')
        const at = head.getWorldPosition(new Vector3())
        const distance = FRAME / 2 / Math.tan((FOV * Math.PI) / 360)
        camera.position.set(at.x + distance * 0.2, at.y, at.z + distance)
        camera.lookAt(at.x, at.y - 0.02, at.z)
        // OutlineEffect сам холст не очищает: без этого из-под бойца видно предыдущего.
        renderer.clear()
        effect.render(scene, camera)
        // Читать холст надо сразу: после возврата в цикл событий буфер может быть очищен.
        return renderer.domElement.toDataURL('image/png')
      } finally {
        scene.remove(hero.group)
        release(hero.group)
      }
    },
    close() {
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

/** Портрет бойца — кадр его 3D-модели. */
export const fighterPortrait = createPortraits(openStudio)
