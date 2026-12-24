import { execFileSync, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import type { Browser, BrowserContext, Page, WebSocketRoute } from '@playwright/test'

/*
 * Два браузера против настоящего сервера Go на 8787 (туда смотрит прокси Vite). Бой доводится
 * только нажатиями: правка состояния на одной стороне развела бы отпечатки.
 */
const PORT = Number(process.env.MAS_API_PORT ?? 8787)
const SERVER_DIR = fileURLToPath(new URL('../../../server', import.meta.url))

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const enter = (page: Page) => button(page, 'Нажми, чтобы начать').click({ timeout: 60_000 })
const view = (page: Page, expr: string) => page.evaluate(`(() => { const s = window.__mas.state(); return ${expr} })()`)
/** Поединок глазами симуляции, без зеркала: у обоих он обязан совпадать до последней цифры. */
const sim = (page: Page) => page.evaluate(`(() => {
  const m = window.__mas.room().online
  return { bout: m.bout, ended: m.ended, desync: m.desync, score: m.match.score, over: m.match.over, state: JSON.stringify(m.state) }
})()`) as Promise<{ bout: number; ended: boolean; desync: boolean; score: number[]; over: boolean; state: string }>

/** `true` — порт уже кем-то занят: чужой сервер не трогаем. */
const busy = () => new Promise<boolean>((resolve) => {
  const socket = createConnection(PORT, '127.0.0.1')
  socket.once('connect', () => { socket.destroy(); resolve(true) })
  socket.once('error', () => resolve(false))
})

let errors: string[]
let leaving = false
const watch = (page: Page) => {
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !leaving) errors.push(m.text()) })
}
/** Брошенные вкладки продолжали бы рисовать 3D и тормозить следующие тесты. */
let contexts: BrowserContext[] = []
test.beforeEach(() => { errors = []; leaving = false })
test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  expect(errors).toEqual([])
})

async function player(browser: Browser, url: string, prepare?: (page: Page) => Promise<unknown>): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  watch(page)
  await prepare?.(page)
  await page.addInitScript(() => {
    localStorage.setItem('mas.help', 'seen')
    // Два окна с программной 3D на одной машине: простая графика, чтобы тест мерил сеть, а не рендер.
    localStorage.setItem('mas.quality', 'low')
  })
  await page.goto(url)
  await enter(page)
  return page
}

/** Задержка в одну сторону на каждом отрезке: между игроками получается вдвое больше. */
const delayed = (ms: number) => (page: Page) => page.routeWebSocket(/\/ws\/room/, (ws) => {
  const server = ws.connectToServer()
  ws.onMessage((m) => { setTimeout(() => server.send(m), ms) })
  server.onMessage((m) => { setTimeout(() => ws.send(m), ms) })
})

async function lobby(browser: Browser, prepare?: (page: Page) => Promise<unknown>) {
  const host = await player(browser, '/', prepare)
  await button(host, 'Вдвоём по сети').click()
  await button(host, 'Создать комнату').click()
  const link = await host.getByLabel('Ссылка для друга').inputValue()
  const guest = await player(browser, link, prepare)
  await button(guest, 'Войти в комнату').click()
  return { host, guest }
}

async function begin(host: Page, guest: Page) {
  await button(host, 'Готов').click()
  await button(guest, 'Готов').click()
  await expect(host.locator('.hud')).toBeVisible()
  await expect(guest.locator('.hud')).toBeVisible()
}

const live = (page: Page) => expect.poll(() => view(page, 's.phase'), { timeout: 30_000 }).toBe('live')

/** Хозяин тянет, гость только держится на месте — схватка за хозяином. */
async function bout(host: Page, guest: Page) {
  await live(host)
  await host.keyboard.down('KeyJ')
  await expect(host.locator('.result')).toBeVisible({ timeout: 60_000 })
  await expect(guest.locator('.result')).toBeVisible({ timeout: 30_000 })
  await host.keyboard.up('KeyJ')
}

/** Оба подтвердили конец одной и той же схватки с одним состоянием. */
async function same(host: Page, guest: Page) {
  const [a, b] = [await sim(host), await sim(guest)]
  expect(a).toMatchObject({ ended: true, desync: false })
  expect(b).toEqual(a)
  return a
}

/** Доигрывает поединок всухую с того счёта, что уже есть. */
async function match(host: Page, guest: Page) {
  for (;;) {
    await bout(host, guest)
    const result = await same(host, guest)
    if (result.over) return result
    await button(host, 'Дальше').click()
    await button(guest, 'Дальше').click()
    await expect(host.locator('.result')).toBeHidden()
    await expect(guest.locator('.result')).toBeHidden()
  }
}

test('без сервера пункта «Вдвоём по сети» нет', async ({ page }) => {
  test.skip(await busy(), `порт ${PORT} занят посторонним сервером`)
  watch(page)
  await page.goto('/')
  await enter(page)
  await expect(button(page, 'Свободный бой')).toBeVisible()
  await expect(button(page, 'Вдвоём по сети')).toBeHidden()
})

test.describe('с сервером', () => {
  let server: ChildProcess | undefined
  let dir = ''
  let skip = ''

  test.beforeAll(async () => {
    test.setTimeout(240_000)
    try {
      execFileSync('go', ['version'])
    } catch {
      skip = 'нет Go: сервер не из чего собрать'
      return
    }
    if (await busy()) {
      skip = `порт ${PORT} занят посторонним сервером`
      return
    }
    dir = mkdtempSync(join(tmpdir(), 'mas-e2e-'))
    // Собираем и запускаем сам файл: `go run` оставил бы после себя дочерний процесс.
    const binary = join(dir, 'mas-server')
    execFileSync('go', ['build', '-o', binary, '.'], { cwd: SERVER_DIR, stdio: 'inherit' })
    server = spawn(binary, [], {
      env: {
        ...process.env, MAS_ADDR: `127.0.0.1:${PORT}`, MAS_DB: join(dir, 'mas.db'), MAS_BACKUP_DIR: 'off',
        MAS_ALLOWED_ORIGINS: `http://localhost:${process.env.MAS_WEB_PORT ?? 5199}`, MAS_AUTH_DEV: '1',
      },
      stdio: 'ignore',
    })
    await expect.poll(busy, { timeout: 30_000 }).toBe(true)
  })
  test.beforeEach(() => test.skip(skip !== '', skip))
  test.afterAll(() => {
    server?.kill()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  test('комната по ссылке: ◀ ▶, поединок, совпавшие отпечатки и реванш', async ({ browser }) => {
    test.setTimeout(240_000)
    const { host, guest } = await lobby(browser)
    await begin(host, guest)
    await live(host)
    await live(guest)
    const arena = 'window.__mas.game.getSnapshot().arena'
    expect(await host.evaluate(arena)).toBeTruthy()
    expect(await guest.evaluate(arena)).toBe(await host.evaluate(arena))

    // Свой ▶ у каждого ведёт вправо на его экране, а у друга его боец уезжает влево.
    for (const [mover, other] of [[host, guest], [guest, host]]) {
      const from = (await view(mover, 's.fighters[0].x')) as number
      await mover.keyboard.press('KeyD')
      await expect.poll(() => view(mover, 's.fighters[0].x')).toBeGreaterThan(from + 0.05)
      await expect.poll(() => view(other, 's.fighters[1].x')).toBeLessThan(-from - 0.05)
      const right = (await view(mover, 's.fighters[0].x')) as number
      // Дольше окна двойного нажатия, иначе это был бы бег.
      await mover.waitForTimeout(500)
      await mover.keyboard.press('KeyA')
      await expect.poll(() => view(mover, 's.fighters[0].x')).toBeLessThan(right - 0.05)
    }

    const result = await match(host, guest)
    expect(result.score).toEqual([2, 0])
    await expect(host.getByRole('heading', { name: 'Поединок твой!' })).toBeVisible()
    await expect(guest.getByRole('heading', { name: 'Поединок проигран' })).toBeVisible()

    await button(host, 'Реванш').click()
    await button(guest, 'Реванш').click()
    await expect(host.locator('.result')).toBeHidden()
    await expect(guest.locator('.result')).toBeHidden()
    await live(guest)
    expect((await sim(guest)).score).toEqual([0, 0])
  })

  test('открытая комната видна в списке, закрытая — нет, занятая пропадает', async ({ browser }) => {
    test.setTimeout(150_000)
    const [host, guest] = await Promise.all([player(browser, '/'), player(browser, '/')])
    const asked = guest.waitForRequest(/api\/rooms\?version=/)
    await button(guest, 'Вдвоём по сети').click()
    const list = await asked
    await expect(guest.getByText('Пока никого.')).toBeVisible()
    await button(host, 'Вдвоём по сети').click()
    await button(host, 'Создать комнату').click()
    await expect(host.getByText('Отправь ссылку другу')).toBeVisible()
    await guest.waitForTimeout(5000)
    await expect(guest.getByText('Пока никого.')).toBeVisible()

    await button(host, 'Выйти').click()
    await host.getByLabel('Твоё имя').fill('Кюн')
    await button(host, 'Открытая').click()
    await button(host, 'Создать комнату').click()
    await expect(host.getByText('Комната в общем списке.')).toBeVisible()
    await guest.getByLabel('Твоё имя').fill('Эрэл')
    await button(guest, 'Играть: Кюн').click()
    await expect(host.getByText('Эрэл')).toBeVisible()
    await expect(guest.getByText('Кюн')).toBeVisible()
    // Третье окно с программной 3D грузилось бы минуту, поэтому список спрашиваем у сервера.
    const { rooms } = await (await guest.request.get(list.url())).json()
    expect(rooms).toEqual([])
  })

  test('с задержкой 120 мс в одну сторону итог у обоих тот же', async ({ browser }) => {
    test.setTimeout(240_000)
    const { host, guest } = await lobby(browser, delayed(60))
    await begin(host, guest)
    await expect(guest.locator('.net')).toHaveText(/Связь (слабая|плохая)/, { timeout: 15_000 })
    await live(guest)
    // Нажатия гостя доходят с опозданием и заставляют хозяина пересчитывать.
    await guest.keyboard.press('KeyD')
    await guest.keyboard.press('KeyK')
    expect((await match(host, guest)).score).toEqual([2, 0])
  })

  test('обрыв связи: «Ждём соперника», возвращение и тот же итог', async ({ browser }) => {
    test.setTimeout(240_000)
    let cut: () => void = () => {}
    let blocked = false
    const breakable = (page: Page) => page.routeWebSocket(/\/ws\/room/, (ws: WebSocketRoute) => {
      if (blocked) return void ws.close()
      const real = ws.connectToServer()
      // Хозяин подключается первым, поэтому `cut` достаётся гостю.
      cut = () => { blocked = true; void real.close(); void ws.close() }
      ws.onMessage((m) => real.send(m))
      real.onMessage((m) => ws.send(m))
    })
    const { host, guest } = await lobby(browser, breakable)
    await begin(host, guest)
    await live(guest)

    cut()
    await expect(host.getByText('Ждём соперника')).toBeVisible()
    await expect(guest.getByText('Восстанавливаем связь…')).toBeVisible()
    // Предсказание идёт ещё полсекунды после обрыва и только потом замирает.
    await host.waitForTimeout(1500)
    const frozen = await view(host, 's.t')
    await host.waitForTimeout(1000)
    expect(await view(host, 's.t')).toBe(frozen)

    blocked = false
    await expect(host.getByText('Ждём соперника')).toBeHidden()
    await expect(guest.getByText('Восстанавливаем связь…')).toBeHidden()
    expect((await match(host, guest)).score).toEqual([2, 0])
  })

  test('перезагрузка страницы возвращает на своё место, бой переигрывается', async ({ browser }) => {
    test.setTimeout(240_000)
    const { host, guest } = await lobby(browser)
    await begin(host, guest)
    await live(guest)
    leaving = true
    await guest.reload()
    leaving = false
    // Заставки нет: место в комнате ждать не станет.
    await expect(guest.locator('.hud')).toBeVisible({ timeout: 60_000 })
    // Переигровка идёт под номером через один, см. `timeout` в packages/net/src/match.ts.
    await expect.poll(async () => (await sim(guest)).bout, { timeout: 30_000 }).toBe(2)
    expect((await match(host, guest)).score).toEqual([2, 0])
  })

  test('соперник вышел и не вернулся: поединок оставшемуся, реванша нет', async ({ browser }) => {
    const { host, guest } = await lobby(browser)
    await begin(host, guest)
    await live(host)
    await guest.context().close()
    await expect(host.getByText('Соперник вышел из игры.')).toBeVisible({ timeout: 30_000 })
    await expect(host.getByRole('heading', { name: 'Поединок твой!' })).toBeVisible()
    await expect(button(host, 'Реванш')).toBeHidden()
    await button(host, 'Меню').click()
    await expect(button(host, 'Вдвоём по сети')).toBeVisible()
  })

  test('после неудачного входа игрок видит, что вход не удался', async ({ browser }) => {
    const page = await player(browser, '/?login=error')
    await expect(page.getByText('Войти не получилось. Попробуй ещё раз.')).toBeVisible()
    await button(page, 'Не сейчас').click()
    await expect(button(page, 'Свободный бой')).toBeVisible()
  })

  test('войти можно и на новом устройстве, где сохранять нечего', async ({ browser }) => {
    const page = await player(browser, '/')
    await button(page, 'Вход').click()
    await expect(page.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible()
    await button(page, 'Вход для разработки').click()
    await expect(button(page, 'Вход')).toBeHidden()
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mas.progress.v1')!).owner)).not.toBeNull()
  })

  /** Прогресс игрока с одним выигранным кубком. Сервер пересчитывает очки, поэтому турнир настоящий. */
  const played = (id: string) => {
    if (localStorage.getItem('mas.progress.v1')) return
    const bout = { winner: 0, reason: 'pulled', seconds: 17, warnings: [0, 0] }
    const match = (n: number, opponent: string) =>
      ({ id: `${id}:${n}`, stage: n + 1, opponent, won: true, wins: 2, losses: 0, score: 354, bouts: [bout, bout] })
    localStorage.setItem('mas.progress.v1', JSON.stringify({
      deviceId: id, unlocked: ['ayaal'], current: null, owner: null,
      finished: [{
        id, division: 'men', size: 4, level: 'normal', fighter: 'ayaal', champion: true, replayUsed: false, score: 1158, finishedAt: Date.now(),
        matches: [match(1, 'aisen'), match(2, 'dyuluur')],
      }],
    }))
  }

  test('турнир с одного устройства виден на другом', async ({ browser }) => {
    const id = `e2e-${Date.now()}`
    const signIn = async (page: Page) => {
      await button(page, 'Вход').click()
      await button(page, 'Вход для разработки').click()
      await expect(button(page, 'Вход')).toBeHidden()
    }
    const finished = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mas.progress.v1')!).finished.length)
    const first = await player(browser, '/', (p) => p.addInitScript(played, id))
    const moved = first.waitForResponse((r) => r.url().endsWith('/api/sync') && r.ok())
    await signIn(first)
    await moved
    // Вход-заглушка узнаёт игрока по deviceId, а прогресса на втором устройстве нет.
    const second = await player(browser, '/', (p) => p.addInitScript((id) => {
      if (!localStorage.getItem('mas.progress.v1')) localStorage.setItem('mas.progress.v1', JSON.stringify({ deviceId: id }))
    }, id))
    await signIn(second)
    await expect.poll(() => finished(second)).toBe(1)
    await button(second, 'Таблица').click()
    await button(second, 'Мои').click()
    await expect(second.locator('tbody tr')).toContainText('1158')
  })

  test('вход, перенос прогресса, общая таблица, имя и удаление аккаунта', async ({ browser }) => {
    const id = `e2e-${Date.now()}`
    const page = await player(browser, '/', (p) => p.addInitScript(played, id))
    await button(page, 'Вход').click()
    await page.getByLabel('Твоё имя').fill('Айта')
    await button(page, 'Вход для разработки').click()
    await expect(button(page, 'Вход')).toBeHidden()
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mas.progress.v1')!).owner)).not.toBeNull()

    await button(page, 'Настройки').click()
    const name = page.getByLabel('Имя в таблице')
    await expect(name).toHaveValue('Айта')
    await name.fill('Эрэл')
    await button(page, 'Сохранить').click()
    await expect(page.getByText('Имя сохранено.')).toBeVisible()
    await button(page, '‹ Назад').click()
    await button(page, 'Таблица').click()
    await button(page, 'Лучшие').click()
    await expect(page.getByText('Общая таблица.')).toBeVisible()
    await expect(page.locator('tbody tr', { hasText: 'Эрэл' })).toContainText('1158')
    await expect(page.locator('tfoot')).toContainText('Эрэл (твой лучший)')

    await button(page, '‹ Назад').click()
    await button(page, 'Настройки').click()
    await button(page, 'Удалить аккаунт').click()
    await button(page, 'Удалить').click()
    await expect(page.getByText('удалены')).toBeVisible()
  })
})
