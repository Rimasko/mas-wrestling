import { CanvasTexture, ImageLoader, RepeatWrapping, SRGBColorSpace } from 'three'
import type { Texture } from 'three'

/** Рисует текстуру кодом, без загрузки картинок. */
export function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!, w, h)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  if (repeat) {
    t.wrapS = t.wrapT = RepeatWrapping
    t.repeat.set(...repeat)
  }
  return t
}

/** Подменяет нарисованную кодом текстуру картинкой, когда та загрузится. Без сети остаётся рисунок. */
export function swapIn(texture: Texture, url: string): Texture {
  new ImageLoader().load(url, (image) => {
    texture.dispose()
    texture.image = image
    texture.needsUpdate = true
  })
  return texture
}
