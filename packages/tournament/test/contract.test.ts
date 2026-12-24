import { END_REASONS, FIGHTER_IDS, FIGHTERS, LEVELS } from 'bout'
import { expect, it } from 'vitest'

// Образец читают и тесты сервера: списки там записаны вручную. Обновить: vitest run -u test/contract.test.ts
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`

it('бойцы, уровни и причины конца совпадают с сервером', async () => {
  await expect(json({
    fighters: Object.fromEntries(FIGHTER_IDS.map((id) => [id, FIGHTERS[id].division])),
    levels: Object.keys(LEVELS),
    reasons: END_REASONS,
  })).toMatchFileSnapshot('../../../contract/game.json')
})
