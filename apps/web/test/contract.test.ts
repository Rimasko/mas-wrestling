import { expect, it } from 'vitest'
import { EVENTS } from '../src/counter.ts'

// Образец читают и тесты сервера: списки там записаны вручную. Обновить: vitest run -u test/contract.test.ts
it('события счётчика совпадают с сервером', async () => {
  await expect(`${JSON.stringify(EVENTS, null, 2)}\n`).toMatchFileSnapshot('../../../contract/events.json')
})
