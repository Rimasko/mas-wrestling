// Переписывает src/recording.ts: `node --experimental-strip-types scripts/record.ts` из packages/net.
// Нужно только после намеренной правки правил или чисел боя: старые отпечатки тогда перестают сходиться.
import { writeFileSync } from 'node:fs'
import { createBout, createFighterAi, createRng, FIGHTERS, tickBout } from '../../bout/src/index.ts'
import type { FighterId, Intent } from '../../bout/src/index.ts'
import { fromBits, toBits } from '../src/bits.ts'

// Динамический импорт: replay.ts сам читает recording.ts, а тот в первый раз может ещё не существовать.
const { replay } = await import('../src/replay.ts')

const BOUTS: [number, FighterId, FighterId][] = [[11, 'ayaal', 'dyuluur'], [2024, 'aisen', 'timir'], [777, 'tuyaara', 'sardaana']]

const runs = (bits: number[]) => {
  const out: [number, number][] = []
  for (const b of bits) {
    const last = out.at(-1)
    if (last?.[0] === b) last[1]++
    else out.push([b, 1])
  }
  return out
}

const records = BOUTS.map(([seed, a, b]) => {
  const ids = [a, b] as const
  const stats = [{ ...FIGHTERS[a].stats }, { ...FIGHTERS[b].stats }] as [typeof FIGHTERS['ayaal']['stats'], typeof FIGHTERS['ayaal']['stats']]
  const state = createBout(seed, [0, 0], stats)
  const ai = ids.map((id, i) => createFighterAi(i as 0 | 1, id, 'hard', seed + i + 1))
  const rng = createRng(seed + 99)
  const bits: [number[], number[]] = [[], []]
  while (state.phase !== 'over') {
    const intents = [0, 1].map((i) => {
      // Копия: в паузе ИИ отдаёт общий объект IDLE, и правка на месте испортила бы все следующие тики.
      const intent = { ...ai[i].decide(state) }
      // Лишние шаги, чтобы в записи были смены направления и бег; до «Чэ!» это фальстарт, поэтому только в бою.
      if (state.phase === 'live' && rng() < 0.02) intent.step = rng() < 0.5 ? -1 : 1
      const b2 = toBits(intent)
      bits[i].push(b2)
      return fromBits(b2)
    }) as [Intent, Intent]
    tickBout(state, intents)
  }
  const record = { seed, stats, inputs: [runs(bits[0]), runs(bits[1])] as [[number, number][], [number, number][]] }
  return { ...record, hashes: replay(record) }
})

writeFileSync(new URL('../src/recording.ts', import.meta.url), `// Файл получен scripts/record.ts, руками не править.
import type { Recorded } from './replay.ts'

export const RECORDING: Recorded[] = [
${records.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
]
`)
console.log(records.map((r) => `seed ${r.seed}: ${r.hashes.length} отпечатков`).join('\n'))
