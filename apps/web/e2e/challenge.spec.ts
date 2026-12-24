import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const enter = (page: Page) => page.getByRole('button', { name: 'Нажми, чтобы начать' }).click({ timeout: 60_000 })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const progress = (page: Page) => page.evaluate("localStorage.getItem('mas.progress.v1')")
/** Игра подгружается отдельным куском уже после события load. */
const version = async (page: Page) => {
  await page.waitForFunction('window.__mas')
  return page.evaluate('window.__mas.version')
}
/** Доводит схватку по вызову до победы: у соперника не остаётся хвата. */
const win = async (page: Page) => {
  await expect(page.locator('.hud')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => page.evaluate('window.__mas.state().phase'), { timeout: 30_000 }).toBe('live')
  await page.evaluate('window.__mas.state().fighters[1].grip = 0')
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (r) => r.fulfill({ status: 204 }))
  await page.addInitScript(() => {
    localStorage.setItem('mas.help', 'seen')
    localStorage.setItem('mas.sound', 'off')
  })
})

test('вызов по ссылке: сразу бой, потом сравнение, турнир цел', async ({ page }) => {
  await page.goto('/')
  const v = await version(page)
  const before = await progress(page)
  await page.goto(`/?from=challenge#vs=1.keskil.ivan.easy.-.gym.5.00.60000.${v}.Нина`)
  await page.reload()
  await enter(page)
  await expect(page.getByText('Вызов от Нина: быстрее 60,0 с')).toBeVisible()
  await win(page)
  await expect(page.getByText(/^Быстрее: .* против 60,0$/)).toBeVisible({ timeout: 20_000 })
  await expect(button(page, 'Поделиться')).toBeVisible()
  await button(page, 'Меню').click()
  await expect(page).not.toHaveURL(/#vs=/)
  expect(await progress(page)).toBe(before)
})

test('вставленная ссылка старой версии при незаконченном турнире: бой без сравнения, турнир цел', async ({ page }) => {
  await page.goto('/')
  await enter(page)
  await button(page, 'Турнир').click()
  await button(page, 'К сетке').click()
  await expect(page.locator('.bracket')).toBeVisible()
  const before = await progress(page)
  // Боец победителя у друга ещё не открыт, а имени в ссылке нет.
  await page.evaluate("location.hash = '#vs=1.keskil.ivan.easy.-.gym.5.00.60000.0000000000000000.'")
  await expect(page.getByText('Вызов: правила обновились, время не сравнить')).toBeVisible()
  await win(page)
  await expect(page.getByRole('heading', { name: 'Правила обновились, время не сравнить' })).toBeVisible({ timeout: 20_000 })
  await button(page, 'Ещё раз').click()
  await win(page)
  await button(page, 'Меню').click()
  await expect(page).not.toHaveURL(/#vs=/)
  await expect(button(page, 'Продолжить турнир')).toBeVisible()
  expect(await progress(page)).toBe(before)
})
