import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

// Опыт 1 из docs/plans/4-online.md: одна и та же запись нажатий должна дать в браузере те же
// отпечатки, что в Node (packages/net/test/replay.test.ts проверяет их там).
const MODULE = `/@fs${fileURLToPath(new URL('../../../packages/net/src/replay.ts', import.meta.url))}`

test('запись боя даёт в браузере те же отпечатки, что в Node', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async (url) => {
    const m = await import(/* @vite-ignore */ url)
    return { got: m.replayAll(), expected: m.expectedHashes() }
  }, MODULE)
  expect(result.expected.length).toBeGreaterThan(0)
  expect(result.got).toEqual(result.expected)
})
