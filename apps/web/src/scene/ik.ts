import { Vector3 } from 'three'

/** Двухкостный IK: сустав лежит в плоскости цели и полюса, конец — на цели или на полной длине. */
export function solveTwoBone(
  root: Vector3, target: Vector3, pole: Vector3, l1: number, l2: number,
): { joint: Vector3; end: Vector3 } {
  const dir = target.clone().sub(root)
  const reach = dir.length()
  if (reach < 1e-6) dir.set(0, -1, 0)
  else dir.divideScalar(reach)
  const d = Math.min(Math.max(reach, Math.abs(l1 - l2) + 1e-5, 1e-5), l1 + l2)

  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir))
  if (bend.lengthSq() < 1e-8) {
    bend.set(Math.abs(dir.x) < 0.9 ? 1 : 0, Math.abs(dir.x) < 0.9 ? 0 : 1, 0)
    bend.addScaledVector(dir, -bend.dot(dir))
  }
  bend.normalize()

  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
  const side = Math.sqrt(Math.max(0, l1 * l1 - along * along))
  const joint = root.clone().addScaledVector(dir, along).addScaledVector(bend, side)
  const end = root.clone().addScaledVector(dir, d)
  return { joint, end }
}
