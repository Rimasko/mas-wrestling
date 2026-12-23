import { cloneBout, createBout, hashBout, tickBout } from 'bout'
import type { FighterStats } from 'bout'
import { fromBits } from './bits.ts'
import { RECORDING } from './recording.ts'

export interface Recorded {
  seed: number
  stats: [FighterStats, FighterStats]
  /** Нажатия сторон сериями: [байт, сколько тиков подряд]. */
  inputs: [[number, number][], [number, number][]]
  /** Отпечатки каждую секунду и в конце схватки. */
  hashes: number[]
}

export const expand = (runs: [number, number][]): number[] => runs.flatMap(([bits, count]) => Array<number>(count).fill(bits))

/** Прогоняет запись и возвращает отпечатки: на любом устройстве они должны совпасть с записанными. */
export function replay(r: Omit<Recorded, 'hashes'>): number[] {
  const state = createBout(r.seed, [0, 0], r.stats)
  const [a, b] = [expand(r.inputs[0]), expand(r.inputs[1])]
  const hashes: number[] = []
  for (let f = 0; f < a.length && state.phase !== 'over'; f++) {
    tickBout(state, [fromBits(a[f]), fromBits(b[f])])
    if ((f + 1) % 60 === 0) hashes.push(hashBout(state))
  }
  hashes.push(hashBout(cloneBout(state)))
  return hashes
}

export const replayAll = (): number[][] => RECORDING.map(replay)
export const expectedHashes = (): number[][] => RECORDING.map((r) => r.hashes)
