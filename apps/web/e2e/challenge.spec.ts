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

/**
 * «Против» стоит две секунды, а тяжёлый кадр swiftshader занимает больше: опрос снаружи может его пропустить.
 * Поэтому страница сама запоминает подписи и по желанию вставляет следующую ссылку, пока идёт отсчёт.
 */
const watchVersus = (page: Page, paste = '') => page.evaluate((next) => {
  const seen: string[] = []
  Object.assign(window, { __versus: seen })
  new MutationObserver(() => {
    const text = document.querySelector('.versus .subtitle')?.textContent
    if (!text || seen.includes(text)) return
    seen.push(text)
    if (next && seen.length === 1) location.hash = next
  }).observe(document.body, { subtree: true, childList: true, characterData: true })
}, paste)
const versus = (page: Page) => expect.poll(() => page.evaluate('window.__versus'), { timeout: 20_000 })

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
  await version(page)
  await watchVersus(page)
  await enter(page)
  await versus(page).toContain('Вызов от Нина: быстрее 60,0 с')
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
  await watchVersus(page)
  // Боец победителя у друга ещё не открыт, а имени в ссылке нет.
  await page.evaluate("location.hash = '#vs=1.keskil.ivan.easy.-.gym.5.00.60000.0000000000000000.'")
  await versus(page).toContain('Вызов: правила обновились, время не сравнить')
  await win(page)
  await expect(page.getByRole('heading', { name: 'Правила обновились, время не сравнить' })).toBeVisible({ timeout: 20_000 })
  await button(page, 'Ещё раз').click()
  await win(page)
  await button(page, 'Меню').click()
  await expect(page).not.toHaveURL(/#vs=/)
  await expect(button(page, 'Продолжить турнир')).toBeVisible()
  expect(await progress(page)).toBe(before)
})

const link = (me: string, opp: string, v: unknown, seed = 5) => `#vs=1.${me}.${opp}.easy.-.gym.${seed}.00.60000.${v}.`

test('по ссылке заставка скачивает модели бойцов вызова', async ({ page }) => {
  const models: string[] = []
  // Только сами файлы: в режиме разработки Vite ещё просит модуль `….glb?import` каждого бойца.
  page.on('request', (r) => { const m = /(\w+)\.glb$/.exec(r.url()); if (m) models.push(m[1]!) })
  await page.goto(`/?from=challenge${link('keskil', 'ivan', '0000000000000000')}`)
  await expect(page.getByRole('button', { name: 'Нажми, чтобы начать' })).toBeVisible({ timeout: 60_000 })
  expect(models).toEqual(expect.arrayContaining(['ivan', 'keskil']))
})

test('новая ссылка во время «против» начинает уже новый бой', async ({ page }) => {
  await page.goto('/')
  await enter(page)
  const v = await version(page)
  await watchVersus(page, link('aisen', 'sandal', v, 6))
  await page.evaluate(`location.hash = '${link('keskil', 'ivan', v)}'`)
  await expect(page.locator('.hud')).toBeVisible({ timeout: 20_000 })
  expect(await page.evaluate('window.__mas.game.getSnapshot().fighters')).toEqual(['aisen', 'sandal'])
})

test('«Меню» после итога не стирает ссылку, вставленную тем временем', async ({ page }) => {
  await page.goto('/')
  await enter(page)
  const v = await version(page)
  await page.evaluate(`location.hash = '${link('keskil', 'ivan', v)}'`)
  await win(page)
  await expect(button(page, 'Меню')).toBeVisible({ timeout: 20_000 })
  const next = link('aisen', 'sandal', v, 6)
  await page.evaluate(`location.hash = '${next}'`)
  await button(page, 'Меню').click()
  await expect(button(page, 'Свободный бой')).toBeVisible()
  expect(await page.evaluate('location.hash')).toBe(next)
})

