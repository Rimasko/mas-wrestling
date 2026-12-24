import { expect, test } from '@playwright/test'

test('новый игрок по ссылке с меткой: открыл, загрузил, начал бой', async ({ page }) => {
  const sent: { tag: string; events: string[] }[] = []
  await page.route('**/api/**', (r) => r.fulfill({ status: 204 }))
  await page.route('**/api/events', (r) => {
    sent.push(r.request().postDataJSON())
    return r.fulfill({ status: 204 })
  })
  await page.goto('/?from=reel-test')
  await expect(page).not.toHaveURL(/from=/)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 60_000 })
  for (const name of ['Нажми, чтобы начать', 'Свободный бой', 'Лёгкий', 'Готов', 'Понятно']) await click(name)
  await expect.poll(() => sent.flatMap((b) => b.events), { timeout: 30_000 }).toEqual(['open', 'loaded', 'bout1_start'])
  expect(sent.map((b) => b.tag)).toEqual(sent.map(() => 'reel-test'))
})
