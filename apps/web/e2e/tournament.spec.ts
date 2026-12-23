import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const state = (page: Page, expr: string) => page.evaluate(`(() => { const s = window.__mas.state(); return ${expr} })()`)
const phase = (page: Page, value: string) => expect.poll(() => state(page, 's.phase'), { timeout: 30_000 }).toBe(value)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const enter = (page: Page) => button(page, 'Нажми, чтобы начать').click({ timeout: 60_000 })
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mas.progress.v1')!))

/** Перезагрузка обрывает ещё идущую загрузку модели, и уходящая страница пишет об этом: это не ошибка игры. */
let leaving = false
const reload = async (page: Page) => {
  leaving = true
  await page.reload()
  leaving = false
}

let errors: string[]
test.beforeEach(async ({ page }) => {
  errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !leaving) errors.push(m.text()) })
  await page.addInitScript(() => localStorage.setItem('mas.help', 'seen'))
  // Эти тесты — про игру без сервера, а на 8787 может работать чужой: например, от online.spec.ts.
  await page.route('**/api/**', (r) => r.fulfill({ status: 204 }))
  await page.goto('/')
  await enter(page)
})
test.afterEach(() => expect(errors).toEqual([]))

const startTournament = async (page: Page) => {
  await button(page, 'Турнир').click()
  await button(page, 'К сетке').click()
  await expect(page.locator('.bracket')).toBeVisible()
}
const toPlatform = async (page: Page) => {
  await button(page, 'На помост').click()
  await expect(page.locator('.hud')).toBeVisible()
}
/** Доводит идущую схватку до конца: у проигравшего не остаётся хвата. */
const bout = async (page: Page, win: boolean) => {
  await expect.poll(() => page.evaluate('window.__mas.game.getSnapshot().screen')).toBe('bout')
  await phase(page, 'live')
  await state(page, `s.fighters[${win ? 1 : 0}].grip = 0`)
  await expect(page.locator('.result')).toBeVisible({ timeout: 20_000 })
}
/** Поединок всухую: две схватки. Останавливается на экране итога второй. */
const match = async (page: Page, win: boolean) => {
  await bout(page, win)
  await button(page, 'Дальше').click()
  await bout(page, win)
}

/** Начатый турнир с подставленным списком бойцов: так сетка не зависит от того, у кого уже есть модели. */
const inject = async (page: Page, roster = ['ayaal', 'dyuluur', 'aisen', 'keskil', 'ivan', 'sandal']) => {
  await page.evaluate((list) => localStorage.setItem('mas.progress.v1', JSON.stringify({
    deviceId: 'e2e',
    current: {
      id: 'e2e', division: 'men', level: 'normal', fighter: 'ayaal', seed: 5, updatedAt: 0,
      roster: list, matches: [], bouts: [],
    },
  })), roster)
  await reload(page)
  await enter(page)
  await button(page, 'Продолжить турнир').click()
}

test('турнир из меню: сетка по числу бойцов с моделями, до кубка', async ({ page }) => {
  await startTournament(page)
  await expect(heading(page, 'Кубок · мужчины')).toBeVisible()
  await expect(page.locator('.bracket .pair')).toHaveCount(7)
  for (const stage of ['Четвертьфинал', 'Полуфинал', 'Финал']) {
    await button(page, 'На помост').click()
    await expect(page.locator('.versus .subtitle')).toContainText(stage)
    await expect(page.locator('.hud')).toBeVisible()
    await match(page, true)
    await button(page, stage === 'Финал' ? 'Награждение' : 'К сетке').click()
  }
  await expect(heading(page, 'Победитель кубка')).toBeVisible()
  expect((await saved(page)).finished[0]).toMatchObject({ champion: true, size: 8 })
})

test('женский турнир: один финал за кубок', async ({ page }) => {
  await button(page, 'Турнир').click()
  await button(page, 'Туйаара').click()
  await button(page, 'К сетке').click()
  await expect(heading(page, 'Бой за кубок')).toBeVisible()
  await toPlatform(page)
  expect(await page.evaluate('window.__mas.game.getSnapshot().fighters')).toEqual(['tuyaara', 'sardaana'])
  await match(page, true)
  await button(page, 'Награждение').click()
  await expect(heading(page, 'Победитель кубка')).toBeVisible()
  expect((await saved(page)).finished[0]).toMatchObject({ champion: true, size: 2, division: 'women' })
})

test('вызов чемпиону: от выбора бойца до награждения и таблицы', async ({ page }) => {
  await button(page, 'Турнир').click()
  await expect(button(page, 'Дьулуур — закрыт, за кубок')).toBeDisabled()
  await button(page, '‹ Назад').click()
  await inject(page, ['ayaal', 'dyuluur'])
  await expect(heading(page, 'Вызов чемпиону')).toBeVisible()
  await toPlatform(page)
  await match(page, true)
  await expect(page.getByText('Боец побеждён: Дьулуур. Откроется, когда появится вход.')).toBeVisible()
  await expect(page.getByText(/Очки за турнир: \d+/)).toBeVisible()
  await button(page, 'Награждение').click()
  await expect(heading(page, 'Победитель кубка')).toBeVisible()
  await expect(page.getByText('новый чемпион')).toBeVisible()
  await expect(page.getByText('Боец побеждён: Дьулуур')).toBeVisible()
  await button(page, 'В таблицу').click()
  await expect(page.locator('.board tbody tr')).toHaveCount(1)
  await expect(page.locator('.board tbody tr')).toContainText('Кубок')
  // Сетка из двоих в общие таблицы не идёт.
  await button(page, 'Победители').click()
  await expect(page.locator('.board tbody tr')).toHaveCount(0)
  await button(page, 'Женская').click()
  // Женщин пока две: сетка в общую таблицу не идёт, и экран это объясняет.
  await expect(page.getByText('с сеткой от 4')).toBeVisible()
  await button(page, '‹ Назад').click()
  await expect(button(page, 'Продолжить турнир')).toBeHidden()
  await button(page, 'Свободный бой').click()
  // Гостю победа только запоминается.
  await expect(button(page, 'Дьулуур — побеждён, откроется после входа')).toBeDisabled()
  expect((await saved(page)).finished[0].champion).toBe(true)
})

test('проигрыш: одна переигровка, потом турнир окончен', async ({ page }) => {
  await startTournament(page)
  await toPlatform(page)
  await match(page, false)
  await expect(page.getByText('Есть одна переигровка')).toBeVisible()
  await button(page, 'К сетке').click()
  await expect(page.getByText('Переиграй поединок')).toBeVisible()
  await toPlatform(page)
  await match(page, false)
  await button(page, 'К сетке').click()
  await expect(page.getByText('Турнир окончен. Очки за турнир: 0.')).toBeVisible()
  await expect(button(page, 'На помост')).toBeHidden()
  await button(page, 'Меню').click()
  await expect(button(page, 'Продолжить турнир')).toBeHidden()
  const { current, finished } = await saved(page)
  expect([current, finished.length, finished[0].champion]).toEqual([null, 1, false])
})

test('перезагрузка посреди схватки: она не состоялась, счёт прежний', async ({ page }) => {
  await startTournament(page)
  await toPlatform(page)
  await bout(page, true)
  // Между схватками перезагрузка ничего не стоит.
  await reload(page)
  await enter(page)
  await button(page, 'Продолжить турнир').click()
  await expect(page.getByText('Счёт поединка 1 : 0.')).toBeVisible()
  await toPlatform(page)
  await phase(page, 'live')
  await reload(page)
  await enter(page)
  await expect(page.getByText('Схватка прервана и не состоялась')).toBeVisible()
  await expect(page.locator('.menu nav button').first()).toHaveText('Продолжить турнир')
  await button(page, 'Продолжить турнир').click()
  await expect(page.getByText('Счёт поединка 1 : 0.')).toBeVisible()
  await toPlatform(page)
  await expect(page.locator('.panel .wins')).toHaveText(['', ''])
  expect(await page.evaluate('window.__mas.game.getSnapshot().match.score')).toEqual([1, 0])
})

test('сдача в паузе проигрывает поединок, новый турнир и стирание переспрашивают', async ({ page }) => {
  await startTournament(page)
  await toPlatform(page)
  await phase(page, 'live')
  await button(page, 'Пауза').click()
  await button(page, 'Сдаться').click()
  await button(page, 'Отмена').click()
  await expect(heading(page, 'Пауза')).toBeVisible()
  await button(page, 'Сдаться').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Сдаться' }).click()
  await expect(page.getByText('Переиграй поединок')).toBeVisible()
  await button(page, '‹ Назад').click()
  await button(page, 'Турнир').click()
  await button(page, 'К сетке').click()
  await expect(page.getByRole('alertdialog')).toContainText('Незаконченный турнир пропадёт')
  await page.keyboard.press('Escape')
  expect((await saved(page)).current.replayUsed).toBe(true)
  await button(page, '‹ Назад').click()
  await button(page, 'Настройки').click()
  await button(page, 'Стереть прогресс').click()
  await button(page, 'Стереть').click()
  expect((await saved(page)).current).toBeNull()
  await button(page, '‹ Назад').click()
  await expect(button(page, 'Продолжить турнир')).toBeHidden()
})

test('сетка на 8: три стадии на трёх аренах до кубка', async ({ page }) => {
  await inject(page)
  await expect(heading(page, 'Кубок · мужчины')).toBeVisible()
  await expect(page.locator('.bracket .pair')).toHaveCount(7)
  for (const [stage, arena] of [['Четвертьфинал', 'gym'], ['Полуфинал', 'ysyakh'], ['Финал', 'pro']]) {
    await button(page, 'На помост').click()
    await expect(page.locator('.versus .subtitle')).toContainText(stage)
    await expect(page.locator('.hud')).toBeVisible()
    expect(await page.evaluate('window.__mas.game.getSnapshot().arena')).toBe(arena)
    await match(page, true)
    await button(page, stage === 'Финал' ? 'Награждение' : 'К сетке').click()
  }
  await expect(heading(page, 'Победитель кубка')).toBeVisible()
  await button(page, 'В таблицу').click()
  await expect(page.locator('.board tbody tr')).toHaveCount(1)
  await button(page, 'Победители').click()
  await expect(page.locator('.board tbody tr')).toContainText('Айаал')
})

/** Страница не прокручивается, и каждая кнопка на ней целиком на экране. */
const fits = async (page: Page, name: string) => {
  const layer = page.locator(name)
  await expect(layer).toBeVisible()
  await layer.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)))
  expect(await layer.evaluate((e) => e.scrollHeight - e.clientHeight), name).toBeLessThanOrEqual(0)
  const outside = await layer.locator('button').evaluateAll((els) => els
    .filter((e) => {
      const r = e.getBoundingClientRect()
      return r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5
    })
    .map((e) => e.textContent))
  expect(outside, name).toEqual([])
}

test('экраны турнира помещаются на маленьком телефоне', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 })
  await button(page, 'Турнир').click()
  await fits(page, '.select')
  await button(page, '‹ Назад').click()
  await inject(page)
  await fits(page, '.bracket')
  await button(page, '‹ Назад').click()
  await fits(page, '.menu')
  await button(page, 'Таблица').click()
  await fits(page, '.board')
})
