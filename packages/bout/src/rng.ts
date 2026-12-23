/** mulberry32: состояние — одно число, поэтому его можно копировать вместе с боем. */
export const rngNext = (a: number): number => (a + 0x6d2b79f5) >>> 0

/** Число от 0 до 1 по уже продвинутому состоянию. */
export function rngValue(a: number): number {
  let t = a
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Одинаковый seed даёт одинаковую последовательность. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = rngNext(a)
    return rngValue(a)
  }
}
