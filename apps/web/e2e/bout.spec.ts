import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const state = (page: Page, expr: string) => page.evaluate(`(() => { const s = window.__mas.state(); return ${expr} })()`)
const phase = (page: Page, value: string) => expect.poll(() => state(page, 's.phase'), { timeout: 30_000 }).toBe(value)

let errors: string[]
test.beforeEach(async ({ page }) => {
  errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto('/')
})
test.afterEach(() => expect(errors).toEqual([]))

test('поединок доходит до конца и начинается заново', async ({ page }) => {
  await page.getByRole('button', { name: 'Лёгкий' }).click()
  for (const button of ['Дальше', 'Ещё раз']) {
    await phase(page, 'live')
    await state(page, 's.fighters[1].grip = 0')
    await expect(page.getByText('Ты вырвал мас')).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: button }).click()
  }
  await expect.poll(() => state(page, 's.phase')).not.toBe('over')
  expect(await page.evaluate('window.__mas.game.getSnapshot().match.score')).toEqual([0, 0])
})

test('клавиши в русской раскладке двигают и тянут', async ({ page }) => {
  await page.getByRole('button', { name: 'Лёгкий' }).click()
  await phase(page, 'live')
  await page.keyboard.down('KeyJ')
  await expect.poll(() => state(page, 's.fighters[0].pulling')).toBe(true)
  await page.keyboard.press('KeyD')
  await expect.poll(() => state(page, 's.fighters[0].x')).toBeGreaterThan(0.1)
  await page.keyboard.up('KeyJ')
  await expect.poll(() => state(page, 's.fighters[0].pulling')).toBe(false)
})

test('касание кнопок: тяга держится, отпускается', async ({ page }) => {
  await page.getByRole('button', { name: 'Лёгкий' }).click()
  await phase(page, 'live')
  const box = (await page.locator('[data-action=pull]').boundingBox())!
  await page.mouse.move(box.x + 50, box.y + 50)
  await page.mouse.down()
  await expect.poll(() => state(page, 's.fighters[0].pulling')).toBe(true)
  const brace = (await page.locator('[data-action=brace]').boundingBox())!
  await page.mouse.move(brace.x + 30, brace.y + 30)
  await expect.poll(() => state(page, 's.fighters[0].bracing')).toBe(true)
  await page.mouse.up()
  await expect.poll(() => state(page, 's.fighters[0].bracing')).toBe(false)
})

test('свёрнутая вкладка ставит паузу, время не идёт', async ({ page }) => {
  await page.getByRole('button', { name: 'Средний' }).click()
  await phase(page, 'live')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeVisible()
  const t = await state(page, 's.t')
  await page.waitForTimeout(700)
  expect(await state(page, 's.t')).toBe(t)
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await expect.poll(() => state(page, 's.t')).toBeGreaterThan(t as number)
})

test('вертикальный телефон просит повернуть и держит паузу', async ({ page }) => {
  await page.getByRole('button', { name: 'Средний' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByText('Поверните телефон')).toBeVisible()
  const t = await state(page, 's.t')
  await page.waitForTimeout(500)
  expect(await state(page, 's.t')).toBe(t)
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(page.getByRole('button', { name: 'Продолжить' })).toBeVisible()
})

test('кнопки управления не перекрывают друг друга и помещаются на экран', async ({ page }) => {
  await page.getByRole('button', { name: 'Средний' }).click()
  for (const size of [{ width: 667, height: 375 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size)
    const boxes = await page.locator('[data-action]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))
    for (const [i, a] of boxes.entries()) {
      expect(a.width).toBeGreaterThanOrEqual(64)
      expect(a.left >= 0 && a.right <= size.width && a.bottom <= size.height).toBe(true)
      for (const b of boxes.slice(i + 1)) {
        const gap = Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2)
        expect(gap).toBeGreaterThanOrEqual((a.width + b.width) / 2 - 1)
      }
    }
  }
})

test('два пальца: тяга держится, вторым можно шагать и ставить паузу', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'настоящий мультитач эмулируется только через CDP')
  await page.getByRole('button', { name: 'Лёгкий' }).click()
  await phase(page, 'live')
  const cdp = await page.context().newCDPSession(page)
  const center = async (selector: string, id: number) => {
    const b = (await page.locator(selector).boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id }
  }
  const pull = await center('[data-action=pull]', 1)
  const right = await center('[data-action=right]', 2)
  const pause = await center('.pause', 3)
  const touch = (type: 'touchStart' | 'touchEnd', touchPoints: object[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never)
  await touch('touchStart', [pull])
  await touch('touchStart', [pull, right])
  await expect.poll(() => state(page, 's.fighters[0].x')).toBeGreaterThan(0.1)
  expect(await state(page, 's.fighters[0].pulling')).toBe(true)
  // touchEnd через CDP поднимает все пальцы сразу
  await touch('touchEnd', [])
  await touch('touchStart', [pull])
  await touch('touchStart', [pull, pause])
  await touch('touchEnd', [])
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeVisible()
})

test('потеря фокуса ставит паузу', async ({ page }) => {
  await page.getByRole('button', { name: 'Средний' }).click()
  await phase(page, 'live')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeVisible()
})

test('арену можно выбрать, выбор запоминается, бой идёт на каждой', async ({ page }) => {
  for (const name of ['Спортзал', 'Ысыах', 'Профарена']) {
    await page.getByRole('button', { name }).click()
    await page.reload()
    await expect(page.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Лёгкий' }).click()
    await phase(page, 'live')
    await state(page, 's.fighters[1].balance = 0')
    await expect(page.getByText('потерял баланс')).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Меню' }).click()
  }
})
test('простая графика включается и запоминается', async ({ page }) => {
  await page.getByRole('button', { name: 'Графика: полная' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Графика: простая' })).toBeVisible()
  await page.getByRole('button', { name: 'Лёгкий' }).click()
  await phase(page, 'live')
})

test('звук выключается в меню и в паузе и запоминается', async ({ page }) => {
  await page.getByRole('button', { name: 'Звук: включён' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Звук: выключен' })).toBeVisible()
  await page.getByRole('button', { name: 'Средний' }).click()
  await phase(page, 'live')
  await page.getByRole('button', { name: 'Пауза' }).click()
  await page.getByRole('button', { name: 'Звук: выключен' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Звук: включён' })).toBeVisible()
})

/**
 * Настоящий Web Audio и настоящая проводка игры. Звуки тут — тоны разной длины,
 * по длине видно, что заиграло. Тест подставляет их на лету, в игру они не попадают.
 */
test('бой со звуком идёт без ошибок: фон, «Чэ!», исход, щелчок, пауза', async ({ page }) => {
  let swapped = false
  await page.route('**/src/audio/mixer.ts*', async (route) => {
    const response = await route.fetch()
    const source = await response.text()
    const body = source.replace('files = FILES', 'files = window.__tones')
    swapped = body !== source
    await route.fulfill({ response, body })
  })
  await page.addInitScript(() => {
    // Длина в десятых долях секунды — это номер звука.
    const names = ['che', 'mas_torn', 'fall', 'cheer_pro', 'ui_tap', 'amb_pro', 'amb_gym']
    const length = (i: number) => (names[i].startsWith('amb') ? 20 + i : i + 1) / 10
    const tone = (seconds: number) => {
      const rate = 8000
      const n = Math.round(rate * seconds)
      const view = new DataView(new ArrayBuffer(44 + n * 2))
      const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
      text(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt ')
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
      view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true)
      view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 2, true)
      for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.sin(i / 3) * 3000, true)
      return `data:audio/wav;base64,${btoa(String.fromCharCode(...new Uint8Array(view.buffer)))}`
    }
    const log: string[] = []
    const contexts: AudioContext[] = []
    Object.assign(window, {
      __tones: Object.fromEntries(names.map((id, i) => [id, [tone(length(i))]])),
      __audio: { contexts, count: (id: string) => log.filter((d) => d === length(names.indexOf(id)).toFixed(1)).length },
    })
    const Real = window.AudioContext
    window.AudioContext = class extends Real {
      constructor() {
        super()
        contexts.push(this)
      }
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      log.push(this.buffer!.duration.toFixed(1))
      start.apply(this, args)
    }
  })
  await page.reload()
  expect(swapped).toBe(true)
  const count = (id: string) => page.evaluate(`window.__audio.count('${id}')`)
  const running = () => page.evaluate(`window.__audio.contexts.map((c) => c.state).join()`)
  // Первое касание заводит звук: фон выбранной арены, второй не грузится.
  await page.locator('h1').click()
  await expect.poll(running).toBe('running')
  await expect.poll(() => count('amb_pro')).toBe(2)
  await page.getByRole('button', { name: 'Лёгкий' }).click()
  await expect.poll(() => count('ui_tap')).toBe(1)
  await phase(page, 'live')
  expect(await count('che')).toBe(1)
  // Петля: кусок отзвучал — завёлся следующий.
  await expect.poll(() => count('amb_pro'), { timeout: 15_000 }).toBeGreaterThan(2)
  await page.getByRole('button', { name: 'Пауза' }).click()
  await expect.poll(running).toBe('suspended')
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await expect.poll(running).toBe('running')
  await state(page, 's.fighters[1].grip = 0')
  await expect(page.getByText('Ты вырвал мас')).toBeVisible({ timeout: 20_000 })
  for (const id of ['mas_torn', 'fall', 'cheer_pro']) expect(await count(id)).toBe(1)
  expect(await count('amb_gym')).toBe(0)
  await page.getByRole('button', { name: 'Меню' }).click()
  await page.getByRole('button', { name: 'Спортзал' }).click()
  await expect.poll(() => count('amb_gym')).toBeGreaterThan(0)
})

test('меню помещается на маленьком телефоне', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 })
  const menu = page.locator('.menu')
  expect(await menu.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0)
})
