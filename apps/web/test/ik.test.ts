import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { solveTwoBone } from '../src/scene/ik.ts'

const root = new Vector3(0, 1, 0)
const pole = new Vector3(0, 0, 1)

it('достаёт цель в пределах длины', () => {
  const target = new Vector3(0.3, 0.8, 0.1)
  const { joint, end } = solveTwoBone(root, target, pole, 0.3, 0.3)
  expect(end.distanceTo(target)).toBeLessThan(1e-4)
  expect(joint.distanceTo(root)).toBeCloseTo(0.3)
  expect(joint.distanceTo(end)).toBeCloseTo(0.3)
})
it('сустав сгибается в сторону полюса', () => {
  expect(solveTwoBone(root, new Vector3(0, 0.6, 0), pole, 0.3, 0.3).joint.z).toBeGreaterThan(0.1)
})
it('далёкая цель — рука прямая, без NaN', () => {
  const { end } = solveTwoBone(root, new Vector3(5, 1, 0), pole, 0.3, 0.3)
  expect(end.distanceTo(root)).toBeCloseTo(0.6)
})
it('цель в корне или вдоль полюса — без NaN', () => {
  for (const target of [root.clone(), new Vector3(0, 1, 0.4)]) {
    const { joint, end } = solveTwoBone(root, target, pole, 0.3, 0.3)
    for (const v of [...joint.toArray(), ...end.toArray()]) expect(Number.isFinite(v)).toBe(true)
  }
})
