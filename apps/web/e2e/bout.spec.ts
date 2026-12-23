import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const state = (page: Page, expr: string) => page.evaluate(`(() => { const s = window.__mas.state(); return ${expr} })()`)
const phase = (page: Page, value: string) => expect.poll(() => state(page, 's.phase'), { timeout: 30_000 }).toBe(value)

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** Заставка: ждёт загрузку моделей и переходит в меню. */
const enter = (page: Page) => button(page, 'Нажми, чтобы начать').click({ timeout: 60_000 })
/** Из меню в свободный бой: выбор уровня, «Готов», «против» уходит само. */
const fight = async (page: Page, level = 'Лёгкий') => {
  await button(page, 'Свободный бой').click()
  await button(page, level).click()
  await button(page, 'Готов').click()
  await expect(page.locator('.hud')).toBeVisible()
}

/** Перезагрузка обрывает ещё идущую загрузку модели, и уходящая страница пишет об этом: это не ошибка игры. */
let leaving = false
const reload = async (page: Page) => {
  leaving = true
  await page.reload()
  leaving = false
}

let errors: string[]
test.beforeEach(async ({ page }, info) => {
  errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !leaving) errors.push(m.text()) })
  // Справка перед первым боем мешала бы каждому тесту; у неё свой.
  if (!info.title.startsWith('справка')) await page.addInitScript(() => localStorage.setItem('mas.help', 'seen'))
  // Эти тесты — про игру без сервера, а на 8787 может работать чужой: например, от online.spec.ts.
  await page.route('**/api/**', (r) => r.fulfill({ status: 204 }))
  await page.goto('/')
  await enter(page)
})
test.afterEach(() => expect(errors).toEqual([]))

test('поединок доходит до конца и начинается заново', async ({ page }) => {
  await fight(page)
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
  await fight(page)
  await phase(page, 'live')
  await page.keyboard.down('KeyJ')
  await expect.poll(() => state(page, 's.fighters[0].pulling')).toBe(true)
  await page.keyboard.press('KeyD')
  await expect.poll(() => state(page, 's.fighters[0].x')).toBeGreaterThan(0.1)
  await page.keyboard.up('KeyJ')
  await expect.poll(() => state(page, 's.fighters[0].pulling')).toBe(false)
})

/** Первое касание переключает строку клавиш на круги под пальцы. */
const touchMode = async (page: Page) => {
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' })))
  await expect(page.locator('.pad.touch')).toBeVisible()
}

test('касание кнопок: тяга держится, отпускается', async ({ page }) => {
  await fight(page)
  await touchMode(page)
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
  await fight(page, 'Средний')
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

test.describe('экран остался вертикальным, как в браузере Instagram', () => {
  test.use({ viewport: { width: 390, height: 720 } })

  test('игра ложится набок, кнопки боя под пальцем, поворот экрана бой не прерывает', async ({ page }) => {
    await fight(page, 'Средний')
    await phase(page, 'live')
    expect(await page.locator('main > canvas').evaluate((c: HTMLCanvasElement) => c.clientWidth > c.clientHeight)).toBe(true)
    // Левый край игры — у верхнего края телефона, тяга — справа внизу, то есть внизу слева на экране.
    const pull = (await page.locator('[data-action=pull]').boundingBox())!
    const left = (await page.locator('[data-action=left]').boundingBox())!
    expect(left.y).toBeLessThan(200)
    expect(pull.y).toBeGreaterThan(520)
    expect(pull.x).toBeLessThan(150)
    await page.mouse.move(pull.x + pull.width / 2, pull.y + pull.height / 2)
    await page.mouse.down()
    await expect.poll(() => state(page, 's.fighters[0].pulling')).toBe(true)
    await page.mouse.up()
    await page.setViewportSize({ width: 720, height: 390 })
    await expect(page.locator('html')).not.toHaveAttribute('data-turn')
    await expect(page.getByRole('heading', { name: 'Пауза' })).toBeHidden()
  })

  test('меню и выбор бойца помещаются', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Нажми, чтобы начать' }).click()
    await page.getByRole('button', { name: 'Свободный бой' }).click()
    const go = (await page.getByRole('button', { name: 'Готов' }).boundingBox())!
    expect(go.x).toBeGreaterThanOrEqual(0)
    expect(go.x + go.width).toBeLessThanOrEqual(390)
    expect(go.y + go.height).toBeLessThanOrEqual(720)
  })
})

test.describe('на компьютере', () => {
  test.use({ hasTouch: false, isMobile: false, viewport: { width: 1280, height: 720 } })

  test('без касаний внизу строка клавиш, и она нажимается мышью', async ({ page }) => {
    await fight(page)
    await expect(page.locator('.pad.keys kbd')).toHaveText(['A', 'D', 'J', 'K', 'L'])
    await phase(page, 'live')
    await page.locator('[data-action=pull]').hover()
    await page.mouse.down()
    await expect.poll(() => state(page, 's.fighters[0].pulling')).toBe(true)
    await page.mouse.up()
    await expect.poll(() => state(page, 's.fighters[0].pulling')).toBe(false)
    await state(page, 's.fighters[0].stamina = 10')
    await expect(page.locator('[data-action=jerk]')).toHaveClass(/off/)
  })
})

test('кнопки управления не перекрывают друг друга и помещаются на экран', async ({ page }) => {
  await fight(page, 'Средний')
  await touchMode(page)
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
  await fight(page)
  await phase(page, 'live')
  await touchMode(page)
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
  await fight(page, 'Средний')
  await phase(page, 'live')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeVisible()
})

test('арену можно выбрать, выбор запоминается, бой идёт на каждой', async ({ page }) => {
  for (const name of ['Спортзал', 'Ысыах', 'Профарена']) {
    await button(page, 'Свободный бой').click()
    await button(page, name).click()
    await reload(page)
    await enter(page)
    await button(page, 'Свободный бой').click()
    await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Готов').click()
    await phase(page, 'live')
    await state(page, 's.fighters[1].balance = 0')
    await expect(page.getByText('потерял баланс')).toBeVisible({ timeout: 20_000 })
    await button(page, 'Меню').click()
  }
})
test('простая графика включается и запоминается', async ({ page }) => {
  await button(page, 'Настройки').click()
  await button(page, 'Графика: полная').click()
  await reload(page)
  await enter(page)
  await button(page, 'Настройки').click()
  await expect(button(page, 'Графика: простая')).toBeVisible()
  await button(page, '‹ Назад').click()
  await fight(page)
  await phase(page, 'live')
})

test('звук выключается в настройках меню и паузы и запоминается', async ({ page }) => {
  await button(page, 'Настройки').click()
  await button(page, 'Звук: включён').click()
  await reload(page)
  await enter(page)
  await button(page, 'Настройки').click()
  await expect(button(page, 'Звук: выключен')).toBeVisible()
  await button(page, '‹ Назад').click()
  await fight(page, 'Средний')
  await phase(page, 'live')
  await button(page, 'Пауза').click()
  await button(page, 'Настройки').click()
  await button(page, 'Звук: выключен').click()
  await reload(page)
  await enter(page)
  await button(page, 'Настройки').click()
  await expect(button(page, 'Звук: включён')).toBeVisible()
})

/**
 * Настоящий Web Audio и настоящая проводка игры. Звуки тут — тоны разной длины,
 * по длине видно, что заиграло. Тест подставляет их на лету, в игру они не попадают.
 */
test('бой со звуком идёт без ошибок: фон, «Чэ!», исход, пауза', async ({ page }) => {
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
    const names = ['che', 'mas_torn', 'fall', 'cheer_pro', 'amb_pro', 'amb_gym']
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
  await reload(page)
  await expect(button(page, 'Нажми, чтобы начать')).toBeVisible({ timeout: 60_000 })
  expect(swapped).toBe(true)
  const count = (id: string) => page.evaluate(`window.__audio.count('${id}')`)
  const running = () => page.evaluate(`window.__audio.contexts.map((c) => c.state).join()`)
  // Первое касание заводит звук: фон выбранной арены, второй не грузится.
  await enter(page)
  await expect.poll(running).toBe('running')
  await expect.poll(() => count('amb_pro')).toBe(2)
  await fight(page)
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
  await button(page, 'Меню').click()
  await button(page, 'Свободный бой').click()
  await button(page, 'Спортзал').click()
  await expect.poll(() => count('amb_gym')).toBeGreaterThan(0)
})

/** Страница не прокручивается, и каждая кнопка на ней целиком на экране. */
const fits = async (page: Page, name: string) => {
  const layer = page.locator(name)
  await expect(layer).toBeVisible()
  // Ждём, пока доедет переход между экранами.
  await layer.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)))
  expect(await layer.evaluate((e) => e.scrollHeight - e.clientHeight), name).toBeLessThanOrEqual(0)
  const outside = await layer.locator('button:not(.skip)').evaluateAll((els) => els
    .filter((e) => {
      const r = e.getBoundingClientRect()
      return r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5
    })
    .map((e) => e.textContent))
  expect(outside, name).toEqual([])
}

test('справка и все экраны помещаются на маленьком телефоне', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 })
  await fits(page, '.menu')
  await button(page, 'Настройки').click()
  await fits(page, '.settings')
  await button(page, '‹ Назад').click()
  await button(page, 'Свободный бой').click()
  await fits(page, '.select')
  await button(page, 'Готов').click()
  await fits(page, '.first-help')
  await button(page, 'Понятно').click()
  await expect(page.locator('.hud')).toBeVisible()
  await phase(page, 'live')
  await button(page, 'Пауза').click()
  await fits(page, '.pause-menu')
  await button(page, 'Настройки').click()
  await fits(page, '.settings')
  await page.keyboard.press('Escape')
  await button(page, 'Продолжить').click()
  await state(page, 's.fighters[1].grip = 0')
  await expect(button(page, 'Дальше')).toBeVisible({ timeout: 20_000 })
  await fits(page, '.result')
})

test('справка показывается только перед самым первым боем', async ({ page }) => {
  await button(page, 'Свободный бой').click()
  await button(page, 'Готов').click()
  await expect(page.getByRole('heading', { name: 'Как бороться' })).toBeVisible()
  await button(page, 'Понятно').click()
  await expect(page.locator('.hud')).toBeVisible()
  await reload(page)
  await enter(page)
  await button(page, 'Свободный бой').click()
  await button(page, 'Готов').click()
  await expect(page.locator('.versus')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Как бороться' })).toBeHidden()
})

test('выбранные бойцы доходят до «против» и боя, закрытые не выбираются', async ({ page }) => {
  await button(page, 'Свободный бой').click()
  await expect(button(page, 'Туйаара')).toBeEnabled()
  await expect(button(page, 'Кэскил — закрыт, победи')).toBeDisabled()
  await expect(button(page, 'Дьулуур — закрыт, за кубок')).toBeDisabled()
  // Дальше — за чемпиона, открытого кубком.
  await page.evaluate(() => localStorage.setItem('mas.progress.v1', JSON.stringify({ deviceId: 'e2e', unlocked: ['dyuluur'], owner: 'e2e' })))
  await reload(page)
  await enter(page)
  await button(page, 'Свободный бой').click()
  await button(page, 'Дьулуур').click()
  await expect(button(page, 'Ты: Дьулуур')).toBeVisible()
  await expect(button(page, 'Соперник: Айаал')).toBeVisible()
  await reload(page)
  await enter(page)
  await button(page, 'Свободный бой').click()
  await button(page, 'Готов').click()
  await expect(page.locator('.versus h2')).toHaveText(['Дьулуур', 'Айаал'])
  // Нажатие пропускает ожидание.
  await button(page, 'Начать бой').click()
  await expect(page.locator('.panel header b')).toHaveText(['Дьулуур', 'Айаал'])
  expect(await page.evaluate('window.__mas.game.getSnapshot().fighters')).toEqual(['dyuluur', 'ayaal'])
})

test('перед «Чэ!» на экране «Олор!», потом «Бэлэм!»', async ({ page }) => {
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { __calls: string[] }).__calls = [])
    new MutationObserver(() => {
      const text = document.querySelector('.call')?.textContent
      if (text && seen.at(-1) !== text) seen.push(text)
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  await fight(page)
  await phase(page, 'live')
  await expect.poll(() => page.evaluate('window.__calls.slice(0, 3)')).toEqual(['Олор!', 'Бэлэм!', 'Чэ!'])
})

test('с клавиатуры: от заставки до боя и назад по Escape', async ({ page }) => {
  await reload(page)
  await expect(button(page, 'Нажми, чтобы начать')).toBeFocused({ timeout: 60_000 })
  await page.keyboard.press('Enter')
  await expect(button(page, 'Турнир')).toBeFocused()
  // Safari не переходит по кнопкам табуляцией, поэтому фокус ставим напрямую.
  await button(page, 'Свободный бой').focus()
  await page.keyboard.press('Enter')
  await expect(button(page, 'Готов')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Турнир')).toBeFocused()
  await button(page, 'Свободный бой').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page.locator('.hud')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeHidden()
})

test('шрифты встроены и знают якутские буквы', async ({ page }) => {
  const loaded = await page.evaluate(async () => {
    const faces = await Promise.all(['700 20px Oswald', '500 15px "Golos Text"', '700 15px "Golos Text"']
      .map((font) => document.fonts.load(font, 'ҕҥөһү')))
    return faces.map((f) => f.length > 0 && f.every((face) => face.status === 'loaded'))
  })
  expect(loaded).toEqual([true, true, true])
})

test('полный экран включается из меню и настроек', async ({ page }) => {
  const enabled = await page.evaluate(() => document.fullscreenEnabled === true)
  test.skip(!enabled, 'браузер не умеет разворачивать страницу')
  const full = () => page.evaluate(() => document.fullscreenElement !== null)
  await button(page, 'На весь экран').click()
  await expect.poll(full).toBe(true)
  await button(page, 'Настройки').click()
  await button(page, 'Полный экран: включён').click()
  await expect.poll(full).toBe(false)
  await expect(button(page, 'Полный экран: выключен')).toBeVisible()
})

test('без полного экрана кнопки нет, в настройках подсказка', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }))
  await reload(page)
  await enter(page)
  await expect(button(page, 'На весь экран')).toHaveCount(0)
  await button(page, 'Настройки').click()
  await expect(page.getByText('открой игру оттуда')).toBeVisible()
})
