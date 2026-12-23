import { chromium } from '@playwright/test'
const out = process.argv[2]
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const p = await b.newPage({ viewport: { width: 844, height: 390 } })
p.on('console', (m) => m.type() === 'error' && console.log('ERR', m.text()))
p.on('pageerror', (e) => console.log('PAGEERR', e.message))
await p.addInitScript(() => localStorage.setItem('mas.help', 'seen'))
await p.goto('http://localhost:5199')
await p.getByRole('button', { name: 'Нажми, чтобы начать' }).click({ timeout: 60_000 })
await p.waitForTimeout(1500)
await p.screenshot({ path: `${out}/menu.jpg`, type: 'jpeg' })
await p.getByRole('button', { name: 'Свободный бой' }).click()
await p.getByRole('button', { name: 'Средний' }).click()
await p.getByRole('button', { name: 'Готов' }).click()
await p.locator('.hud').waitFor()
await p.waitForTimeout(300)
await p.screenshot({ path: `${out}/ready.jpg`, type: 'jpeg' })
const pose = async (name: string, fn: string, wait = 500) => {
  await p.evaluate(`(() => { const g = window.__mas.game; g.loop.paused || (g.loop.pause()); const s = window.__mas.state(); s.phase='live'; s.t=5; ${fn} })()`)
  // при паузе вид получает dt = 0, поэтому двигаем его напрямую
  await p.evaluate(`(() => { const g = window.__mas.game; for (let i=0;i<30;i++) g.onFrame(window.__mas.state(), 0.05) })()`)
  await p.waitForTimeout(wait)
  await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg' })
}
await pose('pull', 's.fighters[0].pulling = true; s.fighters[1].pulling = true; s.mas = 0.2')
// Кадры взрыва: событие, затем шаги по 40 мс
const fx = async (prefix: string, setup: string, event: string, times: number[]) => {
  await p.evaluate(`(() => { const g = window.__mas.game; const s = window.__mas.state(); s.phase='live'; ${setup}; for (let i=0;i<20;i++) g.onFrame(s, 0.05); for (const f of g.onEvents) f(${event}, s) })()`)
  let at = 0
  for (const t of times) {
    await p.evaluate(`window.__mas.game.onFrame(window.__mas.state(), ${t - at})`)
    at = t
    await p.screenshot({ path: `${out}/${prefix}${Math.round(t * 1000)}.jpg`, type: 'jpeg' })
  }
}
await fx('hit', 's.fighters[1].pulling=true; s.fighters[0].pulling=false', "{type:'jerk',side:1,damage:7}", [0.04, 0.12, 0.22])
await fx('block', 's.fighters[1].bracing=true; s.fighters[1].pulling=false', "{type:'jerk',side:0,damage:2}", [0.05])
await p.evaluate("window.__mas.state().reason='torn'; window.__mas.state().winner=0")
await fx('torn', "s.fighters[1].bracing=false; s.fighters[0].pulling=true", "(s.phase='over', {type:'end',winner:0,reason:'torn'})", [0.05, 0.2, 0.4, 0.85])
await b.close()
