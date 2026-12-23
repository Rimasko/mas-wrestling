// Снимки всех экранов в трёх размерах: node --experimental-strip-types e2e/screens.mts <существующая папка>
import { chromium } from '@playwright/test'

const out = process.argv[2]
const url = process.env.URL ?? 'http://localhost:5199'
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const [width, height] of [[844, 390], [667, 375], [1440, 900]]) {
  const context = await b.newContext({ viewport: { width, height } })
  const p = await context.newPage()
  p.on('console', (m) => m.type() === 'error' && console.log('ERR', m.text()))
  p.on('pageerror', (e) => console.log('PAGEERR', e.message))
  const button = (name: string) => p.getByRole('button', { name, exact: true })
  const shot = async (name: string, wait = 600) => {
    await p.waitForTimeout(wait)
    await p.screenshot({ path: `${out}/${width}-${name}.jpg`, type: 'jpeg', quality: 80 })
  }
  await p.goto(url)
  await button('Нажми, чтобы начать').waitFor({ timeout: 60_000 })
  await shot('01-splash')
  await button('Нажми, чтобы начать').click()
  await shot('02-menu', 1500)
  await button('Настройки').click()
  await shot('03-settings')
  await button('‹ Назад').click()
  await button('Свободный бой').click()
  await shot('04-select', 1500)
  await p.getByRole('button', { name: /^Соперник:/ }).click()
  await shot('05-select-opp')
  await button('Готов').click()
  await shot('06-help')
  await button('Понятно').click()
  await shot('07-versus', 900)
  await p.locator('.hud').waitFor()
  await shot('08-ready', 200)
  await p.evaluate("window.__mas.state().phase = 'live'")
  await shot('09-bout')
  await button('Пауза').click()
  await shot('10-pause')
  await button('Настройки').click()
  await shot('11-pause-settings')
  await button('‹ Назад').click()
  await button('Продолжить').click()
  await p.evaluate("(() => { const s = window.__mas.state(); s.phase = 'live'; s.fighters[1].grip = 0 })()")
  await button('Дальше').waitFor({ timeout: 30_000 })
  await shot('12-result')
  if (width < 900) {
    await p.setViewportSize({ width: height, height: width })
    await shot('13-portrait')
  }
  await context.close()
}
await b.close()
