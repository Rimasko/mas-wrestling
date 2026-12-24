import { expect, it } from 'vitest'
import { RELAYED } from '../src/index.ts'

// Образец читают и тесты сервера: списки там записаны вручную. Обновить: vitest run -u test/contract.test.ts
it('виды сообщений совпадают с теми, что пересылает сервер', async () => {
  await expect(`${JSON.stringify(RELAYED, null, 2)}\n`).toMatchFileSnapshot('../../../contract/messages.json')
})
