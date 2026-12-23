import { describe, expect, test } from 'vitest'
import { expectedHashes, replayAll } from '../src/index.ts'

// Опыт 1 из docs/plans/4-online.md. То же в браузерах — apps/web/e2e/determinism.spec.ts.
describe('запись нажатий', () => {
  test('даёт записанные отпечатки', () => {
    expect(replayAll()).toEqual(expectedHashes())
    // Запись не выродилась в мгновенные фальстарты.
    for (const hashes of expectedHashes()) expect(hashes.length).toBeGreaterThan(5)
  })
})
