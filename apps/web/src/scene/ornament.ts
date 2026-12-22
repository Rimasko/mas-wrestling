import { CanvasTexture, SRGBColorSpace } from 'three'

/** Свой круглый орнамент по мотивам якутских завитков. Не повторяет эмблемы федераций. */
export function ornamentTexture(color: string, background: string | null): CanvasTexture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')!
  c.translate(size / 2, size / 2)
  if (background) {
    c.fillStyle = background
    c.beginPath()
    c.arc(0, 0, size / 2, 0, Math.PI * 2)
    c.fill()
  }
  c.strokeStyle = c.fillStyle = color
  c.lineCap = 'round'
  c.lineWidth = 14
  for (const r of [236, 206]) {
    c.beginPath()
    c.arc(0, 0, r, 0, Math.PI * 2)
    c.stroke()
  }
  for (let i = 0; i < 4; i++) {
    c.save()
    c.rotate((i * Math.PI) / 2)
    c.lineWidth = 16
    for (const s of [-1, 1]) {
      // Пара рогов-завитков от центра к краю
      c.beginPath()
      c.moveTo(0, -36)
      c.bezierCurveTo(0, -120, s * 30, -178, s * 78, -160)
      c.bezierCurveTo(s * 116, -144, s * 108, -92, s * 74, -96)
      c.bezierCurveTo(s * 48, -100, s * 54, -132, s * 76, -128)
      c.stroke()
    }
    c.beginPath()
    c.moveTo(0, -192)
    c.lineTo(13, -170)
    c.lineTo(0, -148)
    c.lineTo(-13, -170)
    c.fill()
    c.restore()
  }
  c.beginPath()
  c.arc(0, 0, 24, 0, Math.PI * 2)
  c.fill()
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
