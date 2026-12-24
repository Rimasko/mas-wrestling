# Карточка победы и ссылка-вызов: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** победой можно поделиться картинкой, а друг по ссылке играет такую же схватку и пробует быстрее.

**Architecture:** все условия вызова лежат в хэше ссылки, сервер боя не знает. `Game` умеет одиночную схватку с заданным `seed` и помнит лучшую выигранную. Картинка рисуется в `canvas` заранее, пока игрок смотрит на итог.

**Tech Stack:** TypeScript, React, Canvas 2D, Web Share API, vitest, Playwright; Go для двух новых событий.

**Spec:** `docs/superpowers/specs/2026-12-24-challenge-design.md`

**Начинать после** слияния или поверх ветки `feat/counter` (план `2026-12-24-counter.md`): нужны `counter.ts`, `boot.ts` и приём событий.

## Global Constraints

- Ничего нового на сервере, кроме двух событий `share` и `challenge_open`. Без новых зависимостей.
- Ссылка: `<адрес игры>?from=challenge#vs=…`; без вызова — `?from=share`.
- Картинка 1080 × 1920. Имя игрока — не больше 20 знаков, без управляющих и невидимых символов.
- Кривая ссылка открывает игру как обычно.
- Вызов не меняет прогресс, очки, открытых бойцов и незаконченный турнир.
- `packages/bout` и `packages/net` не меняются: иначе разойдётся отпечаток правил.
- Интерфейс, комментарии, названия тестов и коммиты — на русском; импорты с расширением. Выкладка в план не входит.

## Review Focus

- Чужая ссылка с мусором, чужим бойцом, бойцами из разных групп, именем в килобайт или с `<>` — игра открывается, вёрстка цела. Тесты в задаче 1.
- Ссылка от старой версии правил — бой открывается, время не сравнивается. Тесты в задачах 1 и 5.
- Отмена в системном меню «Поделиться» — не ошибка и не запасной экран. Тест в задаче 4.
- `navigator.share` требует свежего нажатия: картинка готова заранее, вызов идёт прямо из `onClick`. Тест в задаче 4.
- Друг открыл вызов, когда у него идёт турнир или боец победителя не открыт — турнир цел, бой начинается. Тест в задаче 5.

---

### Task 1: Ссылка-вызов

**Files:**
- Create: `apps/web/src/challenge.ts`
- Test: `apps/web/test/challenge.test.ts`

**Interfaces — Produces:**

```ts
export interface BoutRecord { seed: number; warnings: [number, number]; ms: number }
export interface Challenge extends BoutRecord {
  me: FighterId; opp: FighterId; level: Level; stage: Stage | null; arena: ArenaId
  version: string; name: string
}
export type Verdict = 'faster' | 'same' | 'slower' | 'lost' | 'draw' | 'incomparable'
export function challengeHash(c: Challenge): string
export function parseChallenge(hash: string): Challenge | null
export function shareUrl(base: string, c: Challenge | null): string
export function cleanName(raw: string): string
export function bestBout(wins: readonly BoutRecord[]): BoutRecord | null
export function seconds(ms: number): string                       // '14,2'
export function verdict(c: Challenge, winner: Side | null, ms: number, version: string): Verdict
```

Формат: `#vs=1.<me>.<opp>.<level>.<stage или ->.<arena>.<seed>.<w0><w1>.<ms>.<version>.<encodeURIComponent(name)>`. Имя — всё после десятой точки. `seed` — целое 32-битное со знаком, `warnings` — по одной цифре 0 или 1, `ms` — целое от 1 до 600000, `version` — 16 шестнадцатеричных знаков. Бойцы из одной группы и разные. `seconds` округляет до десятых, сравнение в `verdict` идёт по округлённым.

- [ ] **Step 1: Написать тесты**

```ts
const C: Challenge = { me: 'keskil', opp: 'ivan', level: 'normal', stage: null, arena: 'ysyakh', seed: -5, warnings: [1, 0], ms: 14230, version: '0123456789abcdef', name: 'Айта.л' }

it('ссылка разбирается обратно', () => {
  expect(parseChallenge(challengeHash(C))).toEqual(C)
  expect(parseChallenge(challengeHash({ ...C, stage: 'final', name: '' }))).toEqual({ ...C, stage: 'final', name: '' })
})
it('мусор не проходит', () => {
  const bad = (from: string, to: string) => challengeHash(C).replace(from, to)
  for (const hash of ['', '#room=abcdefghabcdefgh.men', '#vs=', '#vs=2.x', bad('keskil', 'никто'), bad('ivan', 'keskil'),
    bad('ivan', 'tuyaara'), bad('normal', 'god'), bad('ysyakh', 'луна'), bad('14230', '0'), bad('14230', '1e9'), bad('.10.', '.19.'), bad('%D0', '%ZZ')]) {
    expect(parseChallenge(hash), hash).toBeNull()
  }
})
it('имя чистится и режется', () => {
  expect(cleanName('  a\u0007\u202eb  ')).toBe('ab')
  expect([...cleanName('я'.repeat(1000))]).toHaveLength(20)
  expect(cleanName('<b>')).toBe('<b>') // текст, React экранирует
})
it('адрес с меткой', () => {
  expect(shareUrl('https://x.test/', C)).toBe(`https://x.test/?from=challenge${challengeHash(C)}`)
  expect(shareUrl('https://x.test/', null)).toBe('https://x.test/?from=share')
})
it('лучшая — самая короткая', () => {
  const win = (ms: number) => ({ seed: ms, warnings: [0, 0] as [number, number], ms })
  expect(bestBout([win(20000), win(9000)])).toEqual(win(9000))
  expect(bestBout([])).toBeNull()
})
it('итог вызова', () => {
  const v = C.version
  expect([verdict(C, 0, 12000, v), verdict(C, 0, 14249, v), verdict(C, 0, 16000, v), verdict(C, 1, 5000, v), verdict(C, null, 60000, v), verdict(C, 0, 1000, 'f'.repeat(16))])
    .toEqual(['faster', 'same', 'slower', 'lost', 'draw', 'incomparable'])
  expect(seconds(14230)).toBe('14,2')
})
```

- [ ] **Step 2:** `pnpm --filter web exec vitest run test/challenge.test.ts` — FAIL (нет модуля).
- [ ] **Step 3:** Реализовать. Бойцы — `FIGHTERS`, арены — `ARENAS`, уровни — `LEVEL_NAMES`. `cleanName` убирает `\p{C}` и режет по кодовым точкам. Разбор не бросает.
- [ ] **Step 4:** Та же команда и `pnpm typecheck` — PASS.
- [ ] **Step 5:** `git commit -m "feat(web): ссылка-вызов: сборка и разбор"`

### Task 2: Одиночная схватка и лучшая победа в Game

**Files:**
- Modify: `apps/web/src/game.ts`
- Test: `apps/web/test/game.test.ts`

**Interfaces:**
- Consumes: `BoutRecord`, `bestBout` из задачи 1.
- Produces: `Fight.single?: boolean`; `Snapshot.best: BoutRecord | null`; `Snapshot.stage: Stage | null`; `Snapshot.single: boolean`.

`begin` запоминает `seed` и предупреждения схватки. Победа стороны 0 добавляет запись `{ seed, warnings, ms: Math.round(bout.t * 1000) }`; список очищается в `play`, `watch` и когда `nextBout` начинает поединок заново. По сети `best` всегда `null`. При `single` вызов `nextBout()` равен `play(тот же fight)`: тот же `seed`, те же предупреждения.

- [ ] **Step 1: Написать тесты** (помощники `run`, `win`, `snap` уже есть в файле)

```ts
describe('одиночная схватка', () => {
  const fight = { fighters: ['keskil', 'ivan'] as [FighterId, FighterId], level: 'normal' as const, seed: 77, warnings: [1, 0] as [number, number], single: true }
  it('«ещё раз» повторяет ту же схватку', () => {
    const game = new Game()
    game.play(fight)
    const first = hashBout(snap(game).bout)
    win(game, 1)
    game.nextBout()
    expect(hashBout(snap(game).bout)).toBe(first)
    expect(snap(game)).toMatchObject({ single: true, match: { score: [0, 0] } })
  })
  it('запись победы повторяет условия схватки', () => {
    const game = new Game()
    game.play(fight)
    win(game, 0)
    const { best, bout } = snap(game)
    expect(best).toEqual({ seed: 77, warnings: [1, 0], ms: Math.round(bout.t * 1000) })
  })
  it('новый поединок забывает прежние победы', () => {
    const game = new Game()
    game.play({ fighters: ['keskil', 'ivan'], level: 'easy' })
    win(game, 0)
    expect(snap(game).best).not.toBeNull()
    game.play({ fighters: ['keskil', 'ivan'], level: 'easy' })
    expect(snap(game).best).toBeNull()
  })
})
```

- [ ] **Step 2:** `pnpm --filter web exec vitest run test/game.test.ts` — FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** Та же команда и `pnpm typecheck` — PASS.
- [ ] **Step 5:** `git commit -m "feat(web): одиночная схватка и лучшая победа поединка"`

### Task 3: События `share` и `challenge_open`

**Files:**
- Modify: `server/internal/api/counters.go`, `server/internal/api/api_test.go`, `apps/web/src/counter.ts`
- Test: `apps/web/test/counter.test.ts`

**Interfaces — Produces:** в `Counter` методы `shared(): void` и `challengeOpened(): void`; в `CounterEvent` — `'share' | 'challenge_open'`.

Оба события — в конец списка колонок отчёта. Предел событий в запросе растёт с 8 до 10. Правила прежние: раз на браузер, молчат без `visit` и у нынешних игроков.

- [ ] **Step 1: Тесты.** В `TestEventsAndStats` дописать в ожидаемый заголовок `\tshare\tchallenge_open` и по `\t0\t0` в строку; добавить `s.want(204, …)` с десятью событиями разом. В `counter.test.ts`: «поделился и открыл вызов — по разу» (`visit`, `shared` дважды, `challengeOpened` дважды → каждое имя в `sent` один раз); «нынешний игрок молчит» (в storage `mas.help` → `sent` пуст).
- [ ] **Step 2:** `cd server && go test ./internal/api -run Events` и `pnpm --filter web exec vitest run test/counter.test.ts` — FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** Обе команды — PASS.
- [ ] **Step 5:** `git commit -m "feat: счётчик видит «Поделиться» и открытый вызов"`

### Task 4: Картинка и «Поделиться»

**Files:**
- Create: `apps/web/src/share/card.ts`, `apps/web/src/share/send.ts`, `apps/web/src/ui/screens/ShareSheet.tsx`
- Modify: `apps/web/src/ui/screens/Result.tsx`, `apps/web/src/ui/App.tsx`, `apps/web/src/ui/screens.css`
- Test: `apps/web/test/share.test.ts`

**Interfaces:**
- Consumes: `Challenge`, `shareUrl`, `cleanName`, `seconds`, `Snapshot.best`, `Snapshot.stage`, `counter.shared()`.
- Produces:

```ts
export interface CardData { fighter: FighterId; opponent: FighterId; score: [number, number] | null; name: string; ms: number | null; host: string }
export function cardText(d: CardData): { title: string; score: string | null; name: string | null; time: string | null; ask: string | null; host: string }
export function drawCard(d: CardData): Promise<Blob>
export function send(file: File, url: string): Promise<'shared' | 'cancelled' | 'fallback'>
// Result получает onShare?: () => void — кнопка «Поделиться»
```

`cardText`: `title` «Я победил» или «Я победила» (по группе, `past`), `time` «14,2 секунды», `ask` «Сможешь быстрее?»; без `ms` обе строки `null`. Название игры и портрет рисует `drawCard`.

Кнопка есть, когда поединок окончен моей победой (свободный бой, турнир, сеть). Картинка рисуется, как только такой итог показан; пока не готова, кнопки нет. Нажатие — обычный `onClick` (не `tap()`): от него зависит право на `navigator.share`. `counter.shared()` — в нажатии. Вызов строится только при `best` и режиме не `net`; арена — арена поединка или выбранная в меню; имя — из аккаунта, иначе введённое.

`ShareSheet` (запасной путь): картинка, «Удерживай, чтобы сохранить», кнопки «Скопировать ссылку» и «Закрыть».

- [ ] **Step 1: Написать тесты**

```ts
const data: CardData = { fighter: 'keskil', opponent: 'ivan', score: [2, 0], name: '', ms: 14230, host: 'x.test' }
it('текст карточки', () => {
  expect(cardText(data)).toEqual({ title: 'Я победил', score: '2 : 0', name: null, time: '14,2 секунды', ask: 'Сможешь быстрее?', host: 'x.test' })
  expect(cardText({ ...data, fighter: 'tuyaara', score: null, ms: null, name: 'Нина' }))
    .toEqual({ title: 'Я победила', score: null, name: 'Нина', time: null, ask: null, host: 'x.test' })
})

const file = new File(['x'], 'mas.png', { type: 'image/png' })
const nav = (over: Partial<Navigator>) => vi.stubGlobal('navigator', over)
it('системное меню', async () => {
  const share = vi.fn(async () => {})
  nav({ canShare: () => true, share })
  expect(await send(file, 'u')).toBe('shared')
  expect(share).toHaveBeenCalledWith({ files: [file], url: 'u' })
})
it('отмена — не запасной путь', async () => {
  nav({ canShare: () => true, share: async () => { throw new DOMException('', 'AbortError') } })
  expect(await send(file, 'u')).toBe('cancelled')
})
it('не умеет или отказал — запасной путь', async () => {
  nav({})
  expect(await send(file, 'u')).toBe('fallback')
  nav({ canShare: () => false, share: async () => {} })
  expect(await send(file, 'u')).toBe('fallback')
  nav({ canShare: () => true, share: async () => { throw new DOMException('', 'NotAllowedError') } })
  expect(await send(file, 'u')).toBe('fallback')
})
```

- [ ] **Step 2:** `pnpm --filter web exec vitest run test/share.test.ts` — FAIL.
- [ ] **Step 3:** Реализовать. `send` вызывает `navigator.share` без `await` до него. Шрифты и цвета — как на экранах (`ui/fonts.css`, `screens.css`); перед рисованием дождаться `document.fonts.ready` и `decode()` портрета.
- [ ] **Step 4:** Та же команда и `pnpm typecheck` — PASS.
- [ ] **Step 5:** Снять картинку для мужского и женского бойца (с временем и без) через браузер и посмотреть: текст помещается, имя в 20 знаков не выходит за края.
- [ ] **Step 6:** `git commit -m "feat(web): карточка победы и «Поделиться»"`

### Task 5: Принять вызов

**Files:**
- Modify: `apps/web/src/ui/App.tsx`, `apps/web/src/ui/screens/Result.tsx` или Create: `apps/web/src/ui/screens/ChallengeResult.tsx`, `apps/web/src/main.tsx` (в режиме разработки `__mas.version`)
- Create: `apps/web/e2e/challenge.spec.ts`

**Interfaces — Consumes:** `parseChallenge`, `verdict`, `seconds`, `Fight.single`, `Snapshot.single`, `counter.challengeOpened()`, `Versus`, `Help`.

Поток: ссылка разбирается при запуске и по `hashchange` (как комнаты); `counter.challengeOpened()` — один раз на разобранную. С заставки вместо меню — справка (если не видел), затем «против» с подписью «Вызов от <имя>: быстрее 14,2 с» (без имени — «Вызов: быстрее 14,2 с»). Бой: `{ fighters: [me, opp], level, stage, arena, seed, warnings, single: true }`, без `onStart`, `onBout`, `onMatch`. Боец берётся без проверки `unlocked`, сохранённая пара не меняется. «Меню» и выход убирают `#vs=` из адреса. Чужая версия правил: подпись и итог «Правила обновились, время не сравнить».

Заголовки итога по `verdict`: «Быстрее: 12,0 против 14,2», «Столько же: 14,2 против 14,2», «Медленнее: 16,0 против 14,2», «Схватка проиграна», «Никто не победил», «Правила обновились, время не сравнить». Кнопки «Ещё раз» и «Меню»; «Поделиться» при `faster` и при победе с `incomparable`, с новым вызовом из `best` и `score: null`.

- [ ] **Step 1: Написать e2e**

```ts
import { expect, test } from '@playwright/test'

test('вызов по ссылке: сразу бой, потом сравнение, турнир цел', async ({ page }) => {
  await page.route('**/api/**', (r) => r.fulfill({ status: 204 }))
  await page.addInitScript(() => localStorage.setItem('mas.help', 'seen'))
  await page.goto('/')
  const version = await page.evaluate('window.__mas.version')
  const before = await page.evaluate("localStorage.getItem('mas.progress.v1')")
  await page.goto(`/?from=challenge#vs=1.keskil.ivan.easy.-.gym.5.00.60000.${version}.Нина`)
  await page.reload()
  await page.getByRole('button', { name: 'Нажми, чтобы начать' }).click({ timeout: 60_000 })
  await expect(page.getByText('Вызов от Нина: быстрее 60,0 с')).toBeVisible()
  await expect(page.locator('.hud')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => page.evaluate('window.__mas.state().phase'), { timeout: 30_000 }).toBe('live')
  await page.evaluate('window.__mas.state().fighters[1].grip = 0')
  await expect(page.getByText(/^Быстрее: .* против 60,0$/)).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Меню' }).click()
  await expect(page).not.toHaveURL(/#vs=/)
  expect(await page.evaluate("localStorage.getItem('mas.progress.v1')")).toBe(before)
})
```

- [ ] **Step 2:** `pnpm --filter web exec playwright test --project=chromium challenge.spec.ts` — FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** Та же команда — PASS.
- [ ] **Step 5:** Полный прогон: `pnpm typecheck && pnpm test`, `pnpm build && pnpm build:single`, `pnpm e2e`, в `server` — `go vet ./... && go test -race ./...`.
- [ ] **Step 6:** `git commit -m "feat(web): вызов по ссылке ведёт сразу в бой"`

## После плана

До выкладки проверить на настоящем телефоне «Поделиться» и сохранение картинки, в том числе во встроенном браузере Instagram.
