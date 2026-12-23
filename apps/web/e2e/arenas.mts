import { chromium } from '@playwright/test'
const out = process.argv[2]
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const p = await b.newPage({ viewport: { width: 844, height: 390 } })
p.on('console', (m) => m.type() === 'error' && console.log('ERR', m.text()))
p.on('pageerror', (e) => console.log('PAGEERR', e.message))
await p.addInitScript(() => localStorage.setItem('mas.help', 'seen'))
await p.goto('http://localhost:5199')
const enter = () => p.getByRole('button', { name: 'Нажми, чтобы начать' }).click({ timeout: 60_000 })
await enter()
for (const [id, name] of [['gym', 'Спортзал'], ['ysyakh', 'Ысыах'], ['pro', 'Профарена']]) {
  // Арену выбирают на экране бойцов, а снимок меню делаем, вернувшись назад.
  await p.getByRole('button', { name: 'Свободный бой' }).click()
  await p.getByRole('button', { name }).click()
  await p.getByRole('button', { name: '‹ Назад' }).click()
  await p.waitForTimeout(700)
  await p.screenshot({ path: `${out}/${id}-menu.jpg`, type: 'jpeg' })
  await p.getByRole('button', { name: 'Свободный бой' }).click()
  await p.getByRole('button', { name: 'Средний' }).click()
  await p.getByRole('button', { name: 'Готов' }).click()
  await p.locator('.hud').waitFor()
  await p.evaluate(`(() => { const g = window.__mas.game; g.loop.pause(); const s = window.__mas.state(); s.phase='live'; s.t=5; s.fighters[0].pulling=true; s.fighters[1].pulling=true; for (let i=0;i<40;i++) g.onFrame(s, 0.05) })()`)
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg' })
  await p.reload()
  await enter()
}
await b.close()
