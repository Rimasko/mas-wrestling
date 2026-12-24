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

test('пропавший экран и ошибка в файле игры видны счётчику, ошибка расширения — нет', async ({ page }) => {
  const sent: string[] = []
  await page.route('**/api/**', (r) => r.fulfill({ status: 204 }))
  await page.route('**/api/events', (r) => {
    sent.push(...r.request().postDataJSON().events)
    return r.fulfill({ status: 204 })
  })
  const fail = (file: string) => page.evaluate((filename) => { window.dispatchEvent(new ErrorEvent('error', { filename })) }, file)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Нажми, чтобы начать' })).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => sent).toContain('loaded')
  await fail('chrome-extension://q/x.js')
  await page.waitForTimeout(500)
  expect(sent).not.toContain('crash')
  await fail(new URL('/src/x.js', page.url()).href)
  await expect.poll(() => sent).toContain('crash')

  // То же с экраном React: новый игрок, снимок игры испорчен.
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.getByRole('button', { name: 'Нажми, чтобы начать' })).toBeVisible({ timeout: 60_000 })
  sent.length = 0
  await page.evaluate(`(() => {
    const { game } = window.__mas
    game.snapshot = null
    for (const fn of game.listeners) try { fn() } catch {}
  })()`)
  await expect(page.locator('#root')).toBeEmpty()
  await expect.poll(() => sent).toContain('crash')
})
