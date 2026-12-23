import type { BoutState } from './types.ts'

/** Независимая копия боя: для отката в сетевой игре. */
export const cloneBout = (s: BoutState): BoutState => structuredClone(s)

/** Ключи по алфавиту: отпечаток не должен зависеть от того, в каком порядке собирали объект. */
function canon(v: unknown): string {
  if (typeof v !== 'object' || v === null) return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o).sort().map((k) => `${k}:${canon(o[k])}`).join(',')}}`
}

/** FNV-1a всего состояния, беззнаковое 32-битное число: устройства сверяют по нему, не разошлись ли бои. */
export function hashBout(s: BoutState): number {
  const text = canon(s)
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}
