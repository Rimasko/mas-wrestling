import { Color, DataTexture, MeshBasicMaterial, MeshToonMaterial, NearestFilter, RedFormat } from 'three'
import type { MeshBasicMaterialParameters, MeshToonMaterialParameters } from 'three'

export const ramp = new DataTexture(new Uint8Array([90, 175, 255]), 3, 1, RedFormat)
ramp.minFilter = ramp.magFilter = NearestFilter
ramp.needsUpdate = true

const noOutline = { visible: false }

export const toon = (color: string) => new MeshToonMaterial({ color: new Color(color), gradientMap: ramp })

/** Тени как у бойцов, но без контура: фон должен быть тише. */
export function soft(params: MeshToonMaterialParameters): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: ramp, ...params })
  m.userData.outlineParameters = noOutline
  return m
}

/** Плоский цвет без света и контура. */
export function flat(params: MeshBasicMaterialParameters): MeshBasicMaterial {
  const m = new MeshBasicMaterial(params)
  m.userData.outlineParameters = noOutline
  return m
}
