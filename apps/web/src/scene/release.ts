import { InstancedMesh, Mesh, Points, SkinnedMesh } from 'three'
import type { MeshBasicMaterial, Object3D } from 'three'

/** Освобождает память видеокарты под всё, что висит на объекте: сцена сама этого не делает. */
export function release(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh || o instanceof Points)) return
    o.geometry.dispose()
    if (o instanceof InstancedMesh) o.dispose()
    if (o instanceof SkinnedMesh) o.skeleton.dispose()
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      ;(m as MeshBasicMaterial).map?.dispose()
      m.dispose()
    }
  })
}
