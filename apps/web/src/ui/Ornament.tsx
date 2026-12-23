import { useEffect, useRef } from 'react'
import { drawOrnament } from '../scene/ornament.ts'

/** Тот же орнамент, что на аренах: рисуем кодом, отдельной картинки не нужно. */
export function Ornament({ color = '#f4c25b' }: { color?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!.getContext('2d')
    if (!c) return
    c.setTransform(1, 0, 0, 1, 256, 256)
    c.clearRect(-256, -256, 512, 512)
    drawOrnament(c, color)
  }, [color])
  return <canvas ref={ref} className="ornament" width={512} height={512} aria-hidden="true" />
}
