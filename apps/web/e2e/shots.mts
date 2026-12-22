import { chromium } from '@playwright/test'
const out = process.argv[2]
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const p = await b.newPage({ viewport: { width: 844, height: 390 } })
p.on('console', (m) => m.type() === 'error' && console.log('ERR', m.text()))
p.on('pageerror', (e) => console.log('PAGEERR', e.message))
await p.goto('http://localhost:5199')
await p.waitForTimeout(1500)
await p.screenshot({ path: `${out}/menu.jpg`, type: 'jpeg' })
await p.getByRole('button', { name: 'Средний' }).click()
await p.waitForTimeout(700)
await p.screenshot({ path: `${out}/ready.jpg`, type: 'jpeg' })
const pose = async (name: string, fn: string, wait = 500) => {
  await p.evaluate(`(() => { const g = window.__mas.game; g.loop.paused || (g.loop.pause()); const s = window.__mas.state(); s.phase='live'; s.t=5; ${fn} })()`)
  // при паузе вид получает dt = 0, поэтому двигаем его напрямую
  await p.evaluate(`(() => { const g = window.__mas.game; for (let i=0;i<30;i++) g.onFrame(window.__mas.state(), 0.05) })()`)
  await p.waitForTimeout(wait)
  await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg' })
}
await pose('pull', 's.fighters[0].pulling = true; s.fighters[1].bracing = true; s.mas = 0.3')
await pose('offset', 's.fighters[0].x = 0.48; s.fighters[1].x = 0.05; s.lead = 0; s.fighters[1].balance = 35; s.fighters[1].pulling = false')
await pose('losing', 's.fighters[0].x = -0.4; s.fighters[1].x = -0.4; s.lead = null; s.mas = -0.95; s.fighters[1].pulling = true; s.fighters[0].pulling=false')
await pose('fell', "s.fighters[0].x = 0.4; s.fighters[1].x = -0.05; s.mas=0.2; s.phase='over'; s.winner=0; s.reason='fell'")
await pose('torn', "s.phase='over'; s.winner=0; s.reason='torn'")
await pose('pulled', "s.phase='over'; s.reason='pulled'; s.winner=1; s.mas=-1; s.fighters[0].x=s.fighters[1].x=0")
await b.close()
