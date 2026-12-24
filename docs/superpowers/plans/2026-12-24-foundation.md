# Фундамент: шесть правок

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** закрыть шесть мест, которые после прихода игроков и рассылки ссылок-вызовов чинить будет дороже.

**Architecture:** подход не меняется: чистое ядро боя, прогресс в браузере, сервер-ретранслятор. Базе добавляются миграции, серверу — свой подсчёт очков, правилам — номер, прогрессу — возврат из аккаунта, общим спискам — файлы-образцы, поединку — явный вид.

**Tech Stack:** Go 1.24 и `database/sql` (Turso и SQLite), TypeScript, React 19, vitest 5, Playwright, GitHub Actions.

**Spec:** раздел «Решения» ниже; основа — ревью архитектуры 24 декабря 2026 года.

## Порядок

| Задача | Пункт ревью | Что получится | Зависит от |
|---|---|---|---|
| 1 | 6 | явный вид поединка, счёт в одном месте, финал с ничьими не застревает | — |
| 2 | 3 | номер правил в ссылке-вызове | — |
| 3 | 1 | миграции базы | — |
| 4 | 5 | общие списки сверяются тестами, проверки на GitHub | — |
| 5 | 2, 4 | очки считает сервер; хранятся предупреждения, номер правил, `seed` и состав | 2, 3, 4 |
| 6 | 4 | старая сборка не стирает незнакомые записи | — |
| 7 | 4 | законченные турниры возвращаются из аккаунта | 5, 6 |
| 8 | 5 | счётчик видит расхождение боёв и падение игры | 4 |
| 9 | 6 | `App.tsx` разделён | 1 |

**Задачи 1 и 2 нужны до выкладки вызова по ссылке.** Пока ни одной ссылки не разослано, формат меняется бесплатно. Если вызов выйдет раньше, в задаче 2 `FORMAT` станет `'2'`, а ссылки формата `1` надо будет открывать как «время не сравнить».

## Решения

**1. Миграции.** Сейчас `schema.sql` состоит из `CREATE TABLE IF NOT EXISTS`: новая колонка в рабочей базе не появится, а тесты на пустой базе этого не заметят.
- Нумерованные файлы и таблица `schema_version`. Каждая миграция идёт в своей транзакции. Проверено 24 декабря: `ALTER TABLE` и `CREATE TABLE` откатываются и на Turso, и на SQLite.
- Миграции только добавляют: новая колонка допускает `NULL` или имеет `DEFAULT`. Тогда прежняя версия сервера работает с новой базой, и откат не требует трогать данные.
- Копию перед миграцией сервер не делает: скрипт выкладки уже кладёт её перед каждой заменой версии.

**2. Очки.** Сервер принял турнир на 9240 очков без побед при честном пределе 2220.
- Сервер сам выводит победы, счёт, кубок, переигровку и очки из схваток, а присланные значения не использует.
- Турнир, который по правилам сетки невозможен, не принимается.
- Выдуманные, но возможные схватки пройдут. Проверка записью нажатий — отдельная работа, когда за места будет награда. Для неё уже сейчас сохраняем `seed`, состав и номер правил: задним числом их не восстановить.

**3. Номер правил.** `__MAS_VERSION__` меняется от любого комментария в `bout` и `net`.
- `RULES` в `packages/bout` поднимается вручную, а забыть не даёт тест: он сравнивает отпечаток 288 боёв с записанным для этого номера.
- Номер идёт в ссылку-вызов и в каждую схватку турнира.
- **Комнаты остаются на `__MAS_VERSION__`.** Это отличается от ревью: лишняя смена отпечатка стоит там одной перезагрузки страницы, а пропущенная — разошедшегося боя.

**4. Прогресс.** Законченные турниры отдаются страницами отдельным запросом: вместе с ответом `/api/sync` они не поместились бы. Клиент просит их раз за запуск и только если на сервере их больше, чем здесь. Непонятные записи браузер хранит как есть. Уже выложенные сборки так не умеют: защита действует со следующей выкладки.

**5. Общие списки.** Файлы `contract/*.json` пишут тесты TypeScript, тесты Go их читают. На работающий сервер они не попадают: списки в коде остаются, расхождение ловит тест. e2e на GitHub не запускаются, они долгие.

**6. Вид поединка.** `Fight.kind` вместо пустого `onMatch` и флага `single`; `Fight.match` целиком вместо `score`, `warnings` и `untilWinner`. `App.tsx` делим только по границам, которые уже видны: комната, «Поделиться», экраны турнира.

**Не делаем:** бой на сервере, комнаты в базе, вторую машину, замену Turso, выкладку.

## Global Constraints

- Ветка `foundation`, основа — `main` (29b9509), вызов по ссылке в нём уже есть. В `main` не пишем, на GitHub отправляем только с согласия автора.
- Новых зависимостей нет.
- Запросы к базе проверяются на обоих движках (`each` в `store_test.go`).
- Миграции только добавляют; изданный файл миграции не правится.
- Репозиторий публичный: сведений о рабочей машине в нём нет.
- Интерфейс, комментарии, тесты и коммиты — на русском; относительные импорты с расширением.
- Правил и чисел боя план не меняет: `packages/bout/test/fingerprint.test.ts` и `packages/net/src/recording.ts` остаются прежними.
- После каждой задачи — `pnpm typecheck` и названные в ней тесты; полный прогон — в конце.

## Review Focus

- Рабочая база без `schema_version`, но с данными: сервер запускается, данные целы, новые колонки есть. Тест в задаче 3.
- Откат: старый сервер на новой базе запускается и пишет. Тест в задаче 3.
- Записи прежних сборок без `rules`, `seed`, `roster` и `warnings`: принимаются и возвращаются. Тесты в задачах 5 и 7.
- «Стереть прогресс» у вошедшего: турниры не возвращаются в ту же секунду, только при следующем запуске. Тест в задаче 7.
- Аккаунт сменился, пока шла загрузка истории: чужие турниры не попадают в прогресс. Тест в задаче 7.

---

### Task 1: Вид поединка и счёт в одном месте

**Files:**
- Modify: `apps/web/src/game.ts`, `apps/web/src/career.ts`, `apps/web/src/ui/App.tsx`
- Test: `apps/web/test/game.test.ts`, `apps/web/test/career.test.ts`

**Interfaces — Produces:**

```ts
export type FightKind = 'free' | 'tournament' | 'challenge'
export type Mode = FightKind | 'net'
export interface Fight {
  kind: FightKind
  fighters: [FighterId, FighterId]
  level: Level
  stage?: Stage
  arena?: ArenaId
  /** Поединок, который продолжается; без него — новый. */
  match?: MatchState
  seed?: number
  wins?: BoutRecord[]
  onStart?: () => void
  onBout?: (match: MatchState, bout: BoutState) => void
}
```

Из `Fight` уходят `score`, `warnings`, `untilWinner`, `single`, `onMatch`; из `Snapshot` — `single`.

- [ ] **Step 1: Написать тесты**

В `game.test.ts`:

```ts
it('финал 1:0 с двумя ничьими закончен: число схваток приходит вместе со счётом', () => {
  const game = new Game()
  const match = { ...createMatch(true), score: [1, 0] as [number, number], round: 2 }
  game.play({ kind: 'tournament', fighters: ['ayaal', 'dyuluur'], level: 'easy', match })
  run(game, () => snap(game).bout.phase === 'live')
  snap(game).bout.fighters[0].grip = 0
  snap(game).bout.fighters[1].grip = 0
  run(game, () => snap(game).screen === 'result')
  expect(snap(game).match).toMatchObject({ score: [1, 0], round: 3, over: true, winner: 0 })
  expect(match).toMatchObject({ score: [1, 0], round: 2 }) // переданный объект не изменился
})
```

В `career.test.ts`:

```ts
it('победа и две ничьи: экран и турнир заканчивают поединок вместе', () => {
  const career = new Career(memory())
  career.start('ayaal', 'easy')
  career.record(bout(0))
  career.record(Object.assign(bout(0), { winner: null }))
  expect(career.fight()!.match).toMatchObject({ score: [1, 0], round: 2, untilWinner: true })
  career.record(Object.assign(bout(0), { winner: null }))
  expect(career.getSnapshot().outcome!.match).toMatchObject({ won: true, wins: 1, losses: 0 })
})
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `pnpm --filter web exec vitest run test/game.test.ts test/career.test.ts`
Expected: FAIL в двух новых тестах: `over: false` и `match` равно `undefined`.

- [ ] **Step 3: Перевести `Game` и `Career`**

- `play` копирует `fight.match` вместе с массивами: `recordBout` меняет его на месте, а вызов повторяется из того же `Fight`.
- `mode` в снимке — `remote ? 'net' : this.fight.kind`.
- `nextBout` повторяет ту же схватку при `kind === 'challenge'`; новый поединок создаётся с прежним `untilWinner`.
- `Career.fight()` отдаёт `kind: 'tournament'` и `match: next.match`; пустой `onMatch` удалить.

- [ ] **Step 4: Перевести `App.tsx`**

- Свободный бой — `kind: 'free'`, `accept` — `kind: 'challenge'` и `match: { ...createMatch(), warnings: c.warnings }`.
- `snapshot.single` → `mode === 'challenge'`; `Help` получает `single={intro.fight.kind === 'challenge'}`.

- [ ] **Step 5: Поправить прежние тесты**

Вызовы `play` получают `kind`. `score: [1, 1], untilWinner: true` → `match: { ...createMatch(true), score: [1, 1], round: 2 }`. Проверка `onMatch` заменяется проверкой последнего `onBout`: `{ score: [2, 1], winner: 0, over: true }`. Проверки `single` заменяются на `mode`.

- [ ] **Step 6: Проверить**

Run: `pnpm typecheck && pnpm --filter web test`
Expected: PASS

Run: `pnpm --filter web exec playwright test --project=chromium challenge tournament`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add apps/web/src apps/web/test
git commit -m "fix(web): у поединка явный вид, счёт с ничьими не расходится с турниром"
```

---

### Task 2: Номер правил

**Files:**
- Create: `packages/bout/src/rules.ts`, `packages/bout/test/rules.test.ts`
- Modify: `packages/bout/src/index.ts`, `apps/web/src/challenge.ts`, `apps/web/src/share/card.ts`, `apps/web/src/ui/App.tsx`, `apps/web/src/ui/screens/ChallengeResult.tsx`, `apps/web/src/main.tsx`
- Modify: `AGENTS.md`, `docs/superpowers/specs/2026-12-24-challenge-design.md`
- Test: `apps/web/test/challenge.test.ts`, `apps/web/test/share.test.ts`, `apps/web/e2e/challenge.spec.ts`

**Interfaces — Produces:**
- `export const RULES = 1` из `bout`
- `Challenge.rules: number` вместо `Challenge.version: string`
- `verdict(c: Challenge, winner: Side | null, ms: number, rules: number): Verdict`
- `challengeLabel(c: Challenge, rules: number): string`
- `window.__mas.rules` в режиме разработки

- [ ] **Step 1: Написать тест-сторож**

`packages/bout/test/rules.test.ts`. Лишние шаги только после «Чэ!»: до него это фальстарт, и четыре боя из пяти закончились бы предупреждениями.

```ts
/** Отпечаток каждого номера правил. Прежние строки не правим: по ним живут разосланные вызовы. */
const PRINTS: Record<number, string> = { 1: '' } // значение — из первого запуска, шаг 3

function print(): { hash: string; reasons: Set<string> } {
  let h = 0x811c9dc5
  let n = 0
  const reasons = new Set<string>()
  const feed = (v: unknown) => {
    const text = JSON.stringify(v)
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  }
  for (const level of ['easy', 'normal', 'hard'] as const) for (const stage of [undefined, 'quarterfinal', 'final'] as const) {
    for (const a of FIGHTER_IDS) for (const b of FIGHTER_IDS) {
      if (a === b || FIGHTERS[a].division !== FIGHTERS[b].division) continue
      const seed = ++n
      const s = createBout(seed, n % 4 === 0 ? [1, 0] : [0, 0], [FIGHTERS[a].stats, FIGHTERS[b].stats])
      const ai = [createFighterAi(0, a, level, seed * 2, stage), createFighterAi(1, b, level, seed * 2 + 1, stage)]
      const rng = createRng(seed + 99)
      for (let tick = 0; s.phase !== 'over'; tick++) {
        const mine = { ...ai[0].decide(s) }
        const theirs = ai[1].decide(s)
        if (s.phase === 'live' && rng() < 0.02) mine.step = rng() < 0.5 ? -1 : 1
        const events = tickBout(s, [mine, theirs])
        if (events.length) feed(events)
        if (tick % 30 === 0) feed(s)
      }
      feed(s)
      reasons.add(s.reason!)
    }
  }
  return { hash: (h >>> 0).toString(16), reasons }
}

it('бой идёт по правилам своего номера', () => {
  const { hash, reasons } = print()
  // Выборка не выродилась: бои кончаются по-разному.
  expect([...reasons]).toEqual(expect.arrayContaining(['fell', 'pulled', 'torn']))
  expect(hash, 'Бой изменился: подними RULES в src/rules.ts и допиши строку в PRINTS').toBe(PRINTS[RULES])
})
```

- [ ] **Step 2: Создать `rules.ts` и экспорт**

```ts
/**
 * Номер правил боя: растёт при любой правке, от которой тот же ввод даёт другой бой, — правил, чисел,
 * бойцов или соперника. По нему решают, сравнимы ли время вызова и очки турнира.
 */
export const RULES = 1
```

- [ ] **Step 3: Записать отпечаток**

Run: `pnpm --filter bout exec vitest run test/rules.test.ts`
Expected: FAIL с полученным значением. Внести его в `PRINTS[1]`, повторить — PASS.

- [ ] **Step 4: Проверить, что сторож ловит правку**

Временно поменять `JERK_DAMAGE` в `tuning.ts` с 7 на 8 — тест падает с подсказкой. Вернуть 7. Дописать комментарий в `fighters.ts` — тест проходит. Вернуть.

- [ ] **Step 5: Тесты вызова**

В `challenge.test.ts` образец `C` получает `rules: 1` вместо `version`. Добавить:

```ts
it('номер правил — целое от 1 до 9999, остальное не вызов', () => {
  const at = (rules: string) => parseChallenge(`#vs=1.keskil.ivan.easy.-.gym.5.00.60000.${rules}.Нина`)
  expect(at('1')!.rules).toBe(1)
  for (const bad of ['0', '01', '-1', '1e3', '10000', '', '0123456789abcdef']) expect(at(bad)).toBeNull()
})
```

`verdict` и `challengeLabel` проверяются с `c.rules` и `c.rules + 1`: второе — «правила обновились, время не сравнить».

- [ ] **Step 6: Перевести вызов на `RULES`**

Поле остаётся на прежнем месте в ссылке, разбор — `/^[1-9]\d{0,3}$/`. `card.ts`, `App.tsx` и `ChallengeResult.tsx` берут `RULES` из `bout`. В `e2e/challenge.spec.ts` помощник `version` читает `window.__mas.rules`. `__MAS_VERSION__` остаётся в `net/online.ts` и `api.ts`.

- [ ] **Step 7: Документы**

- `AGENTS.md`, раздел `packages/bout`: «Поменял ход боя — подними `RULES` и допиши отпечаток в `test/rules.test.ts`; прежние строки не правь».
- Спецификация вызова: «отпечаток правил боя (`__MAS_VERSION__`)» → «номер правил боя (`RULES`)».

- [ ] **Step 8: Проверить и закоммитить**

Run: `pnpm typecheck && pnpm --filter bout test && pnpm --filter web test`
Expected: PASS

Run: `pnpm --filter web exec playwright test --project=chromium challenge`
Expected: PASS

```bash
git add packages/bout apps/web AGENTS.md docs/superpowers/specs/2026-12-24-challenge-design.md
git commit -m "feat(bout): номер правил — вызов переживает правки, которые не меняют бой"
```

---

### Task 3: Миграции базы

**Files:**
- Create: `server/internal/store/migrate.go`, `server/internal/store/migrate_test.go`
- Move: `server/internal/store/schema.sql` → `server/internal/store/migrations/0001_init.sql` (содержимое прежнее)
- Modify: `server/internal/store/open.go`, `server/README.md`, `AGENTS.md`

**Interfaces — Produces:**
- `//go:embed migrations/*.sql` → `var migrations embed.FS`
- `func migrate(ctx context.Context, db *sql.DB, files fs.FS) error` — `files` содержит `migrations/NNNN_имя.sql`
- `Open(ctx, driverName, path)` — подпись прежняя, вместо `schema` вызывает `migrate`

- [ ] **Step 1: Написать тесты**

`migrate_test.go`, на обоих движках. Помощник `legacy(t, driver) string` создаёт файл базы как на рабочей машине сейчас: выполняет `0001_init.sql` напрямую, без `schema_version`, и вставляет пользователя `u1` и турнир `t1`.

```go
// Рабочая база создана до миграций: таблицы есть, номера нет.
func TestOpenLegacyBase(t *testing.T) {
	for _, d := range Drivers {
		t.Run(d, func(t *testing.T) {
			path := legacy(t, d)
			for range 2 { // второй запуск ничего не повторяет
				s, err := Open(context.Background(), d, path)
				if err != nil {
					t.Fatal(err)
				}
				if count(t, s, "tournaments") != 1 || count(t, s, "users") != 1 {
					t.Fatal("данные пропали")
				}
				files, _ := fs.Glob(migrations, "migrations/*.sql")
				if count(t, s, "schema_version") != len(files) {
					t.Fatal("записаны не все миграции")
				}
				s.Close()
			}
		})
	}
}
```

Ещё три теста, `files` — `fstest.MapFS`:
- `TestMigrationIsAtomic`: `0002` состоит из `CREATE TABLE extra (x INTEGER)` и ошибочного запроса. `migrate` возвращает ошибку с именем файла, таблицы `extra` нет, `MAX(version)` равен 1. После исправления файла `migrate` проходит.
- `TestNewerBaseStillOpens` (откат): база с `0002 ALTER TABLE tournaments ADD COLUMN later TEXT` и версией 2 открывается набором из одной `0001`, `Sync` пишет турнир без ошибки.
- `TestMigrationNames`: имена в `migrations` подходят под `^\d{4}_[a-z0-9_]+\.sql$`, номера идут с 1 подряд.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `cd server && go test ./internal/store -run 'Migrat|Legacy|Newer'`
Expected: FAIL, `undefined: migrate`

- [ ] **Step 3: Написать `migrate`**

- `CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)`.
- Для каждого файла с номером больше `MAX(version)`: транзакция, запросы файла по прежнему делению на `;`, запись номера, `Commit`.
- Ошибка: `fmt.Errorf("миграция %s: %w", name, err)`; сервер с ней не запускается.
- База новее набора — строка в лог `база версии %d новее сервера (%d): работаем, миграции только добавляют` и продолжение.

- [ ] **Step 4: Проверить**

Run: `cd server && go vet ./... && go test ./...`
Expected: PASS

- [ ] **Step 5: Документы и коммит**

`server/README.md`, раздел «База и копии», и строка в `AGENTS.md`: как добавить миграцию, почему она только добавляет, почему изданный файл не правится, и что перед обновлением нужна копия.

```bash
git add server AGENTS.md
git commit -m "feat(server): миграции базы с номером версии"
```

---

### Task 4: Общие списки и проверки на GitHub

**Files:**
- Create: `contract/game.json`, `contract/events.json`, `contract/messages.json` (пишут тесты)
- Create: `packages/tournament/test/contract.test.ts`, `packages/net/test/contract.test.ts`, `apps/web/test/contract.test.ts`
- Create: `server/internal/game/contract_test.go`, `server/internal/api/contract_test.go`, `server/internal/rooms/contract_test.go`
- Create: `.github/workflows/check.yml`
- Modify: `packages/bout/src/types.ts`, `packages/tournament/src/progress.ts`, `packages/net/src/protocol.ts`, `apps/web/src/counter.ts`, `server/internal/game/game.go`, `server/internal/rooms/ws.go`, `AGENTS.md`

**Interfaces — Produces:**
- `bout`: `export const END_REASONS = ['pulled', 'torn', 'fell', 'warnings', 'time'] as const`, `type EndReason = (typeof END_REASONS)[number]`
- `net`: `export const RELAYED = ['in', 'hash', 'ping', 'pong', 'next', 'ready'] as const`; `(PeerMessage | PingMessage)['t']` должен совпадать с этим списком по типу
- `counter.ts`: `export const EVENTS`
- Go: `game.Levels`, `game.Reasons []string`, `func game.Reason(r string) bool`; `rooms.relayed []string` вместо строк в `switch`

- [ ] **Step 1: Тесты TypeScript пишут образцы**

```ts
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`

it('списки игры совпадают с сервером', async () => {
  await expect(json({
    fighters: Object.fromEntries(FIGHTER_IDS.map((id) => [id, FIGHTERS[id].division])),
    levels: Object.keys(LEVELS), reasons: END_REASONS,
  })).toMatchFileSnapshot('../../../contract/game.json')
})
```

`events.json` — массив `EVENTS`, `messages.json` — массив `RELAYED`. Путь считается от файла теста. Без `CI` отсутствующий файл создаётся, изменённый обновляет `vitest run -u`; при `CI=true` любое расхождение — ошибка.

- [ ] **Step 2: Тесты Go читают образцы**

Каждый читает `../../../contract/<файл>.json` и сравнивает целиком: `reflect.DeepEqual(game.Fighters, c.Fighters)`, `slices.Equal(events, want)`; для `Levels`, `Reasons` и `relayed` порядок не важен, сравниваются отсортированные копии. Нет файла — `t.Fatal`, а не пропуск.

- [ ] **Step 3: Убедиться, что расхождение ловится**

Run: `cd server && go test ./internal/game ./internal/api ./internal/rooms -run Contract`
Expected: сначала FAIL (`undefined: game.Levels`), после правки Go — PASS. Временно убрать `"share"` из `events` в `counters.go` — FAIL; вернуть.

- [ ] **Step 4: Проверки на GitHub**

```yaml
name: Проверки
on:
  push: { branches: [main] }
  pull_request:
permissions: { contents: read }
jobs:
  web:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with: { node-version: 22, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
  server:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    defaults: { run: { working-directory: server } }
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-go@v7
        with: { go-version-file: server/go.mod, cache-dependency-path: server/go.sum }
      - run: go vet ./...
      - run: go test -race ./...
```

Версия pnpm берётся из `packageManager`. Проверить файл можно только после отправки на GitHub, на это нужно согласие автора. Если на чужой машине упадёт `TestLeaderboardStaysFast`, сначала посмотреть время, а не поднимать порог.

- [ ] **Step 5: Проверить и закоммитить**

Run: `pnpm typecheck && CI=true pnpm test && (cd server && go test ./...)`
Expected: PASS

В `AGENTS.md` три напоминания «поправь и там, и там» дополнить: расхождение ловит `contract/`, обновить образец — `pnpm --filter <пакет> exec vitest run -u test/contract.test.ts`.

```bash
git add contract packages apps/web server .github AGENTS.md
git commit -m "test: общие списки игры и сервера сверяются, проверки на GitHub"
```

---

### Task 5: Очки считает сервер

**Files:**
- Create: `server/internal/api/score.go`, `server/internal/api/score_test.go`
- Create: `server/internal/store/migrations/0002_tournament_origin.sql`
- Create: `contract/tournaments.json` (пишет тест)
- Modify: `server/internal/api/sync.go`, `server/internal/api/api_test.go`, `server/internal/store/progress.go`, `server/internal/store/store_test.go`
- Modify: `packages/tournament/src/score.ts`, `packages/tournament/src/progress.ts`, `apps/web/src/career.ts`, `AGENTS.md`
- Test: `packages/tournament/test/contract.test.ts`, `packages/tournament/test/progress.test.ts`, `apps/web/test/career.test.ts`

**Interfaces:**
- Consumes: `RULES` (задача 2), миграции (задача 3), `game.Reason` (задача 4)
- Produces, TS: `BoutRecord.rules?: number`; `FinishedTournament.seed?: number`, `FinishedTournament.roster?: FighterId[]`
- Produces, Go:
  - `store.Bout` получает `Warnings [2]int` (`json:"warnings"`) и `Rules int` (`json:"rules,omitempty"`)
  - `store.Tournament` получает `Seed *int64` (`json:"seed,omitempty"`) и `Roster []string` (`json:"roster,omitempty"`)
  - `func recount(t *store.Tournament) bool` — `false`, если такого турнира быть не могло; иначе переписывает `Won`, `Wins`, `Losses`, `Score` поединков и `Champion`, `ReplayUsed`, `Score` турнира

- [ ] **Step 1: Клиент сохраняет происхождение**

Тесты: у турнира, доигранного через `recordTournamentBout`, есть `seed` и `roster` из `current`; `Career.record` и сдача пишут `rules: RULES`; `parseProgress` сохраняет все три поля и принимает записи без них.

Run: `pnpm --filter tournament test && pnpm --filter web exec vitest run test/career.test.ts`
Expected: FAIL, после правки — PASS.

- [ ] **Step 2: Образцы турниров**

`contract.test.ts` проигрывает через `startTournament` и `recordTournamentBout` и пишет `contract/tournaments.json` — массив `{ name, tournament }`:

| `name` | Что в нём |
|---|---|
| `кубок всухую` | сетка 8, `normal`, шесть побед |
| `кубок после переигровки` | сетка 4, `hard`, один проигранный поединок |
| `вызов чемпиону` | сетка 2, `easy` |
| `женский финал` | сетка 2, `tuyaara` |
| `вылет` | сетка 8, победа и два проигранных поединка |
| `ничьи` | сетка 2, схватки: победа, ничья, ничья |
| `сдача` | сетка 2, четыре схватки `{ winner: 1, reason: 'pulled', seconds: 0 }` |
| `дробные секунды и предупреждения` | `seconds: 16.2`, победа с `reason: 'warnings'` |

- [ ] **Step 3: Тесты сервера**

`score_test.go`:
- `TestRecountMatchesClient`: каждый турнир из образца; перед `recount` поля итогов испорчены (`Score = 9999`, `Won = !Won`, `Champion = !Champion`), после — равны образцу.
- `TestRecountRejects`, все `false`: 16 поединков без схваток (те самые 9240 очков); кубок без поединков; поединок после кубка; третий проигранный; незаконченный турнир; поединок, продолженный после двух побед; стадия не по порядку; соперник — сам игрок; повтор побеждённого соперника; другой соперник в переигровке.

- [ ] **Step 4: Написать `recount`**

```
stage = 1, 2 или 3 для сетки 8, 4, 2; losses = 0
для каждого поединка:
  если кубок уже взят (stage > 3) или losses == 2 → false
  m.Stage == stage, соперник не сам игрок и не из побеждённых;
    после поражения — тот же, что в проигранном поединке
  a, b — победы сторон; поединок кончается, когда max(a, b) == 2
    или сыграно не меньше трёх схваток и a != b;
    конец обязан прийтись ровно на последнюю схватку
  очки = a > b ? (100 + (b == 0 ? 50 : 0) + скорость) * k / 2 : 0, где k = 2, 3, 4
    скорость = сумма max(0, 60 - ceil(seconds)) по выигранным не из-за предупреждений
  победа → stage++, поражение → losses++
champion = stage > 3; без кубка нужно losses == 2
бонус = 150 * k, после поражения вдвое меньше
```

В `validTournament` остаются проверки формы: пределы `maxMatches = 4`, `maxBouts = 20`; `Warnings` 0–2; `Rules` 0–9999; `Reason` через `game.Reason`; `Seed` 0…2³²−1; `Roster`, если есть, — разные бойцы своей сетки, среди них игрок, размер соответствует `Size`. Константы очков уходят: предел теперь даёт сам пересчёт.

- [ ] **Step 5: Хранение**

`0002_tournament_origin.sql`:

```sql
-- Чтобы когда-нибудь пересчитать турнир: задним числом этого не узнать.
ALTER TABLE tournaments ADD COLUMN seed INTEGER;
ALTER TABLE tournaments ADD COLUMN roster TEXT;
```

`warnings` и `rules` ложатся в JSON `matches.bouts`, колонка не нужна. Тест в `store_test.go`: после `Sync` в базе есть `seed`, `roster`, предупреждения и номер правил; турнир без них пишет `NULL`.

- [ ] **Step 6: Поправить тесты API**

Постоянная `tournament` в `api_test.go` — невозможный турнир: один поединок и кубок. Заменить её турниром `вызов чемпиону` из образца. В `TestImpossibleResults` турнир с завышенным `score` теперь принимается, а в таблице стоит пересчитанное значение.

- [ ] **Step 7: Проверить и закоммитить**

Run: `pnpm typecheck && pnpm --filter tournament test && pnpm --filter web test && (cd server && go vet ./... && go test -race ./...)`
Expected: PASS

В `AGENTS.md` пункт про `score.ts`: «формула есть и в `server/internal/api/score.go`; сверяет `contract/tournaments.json`; меняешь формулу — подними `RULES`».

```bash
git add contract packages/tournament apps/web server AGENTS.md
git commit -m "feat(server): очки турнира считает сервер по схваткам"
```

---

### Task 6: Незнакомые записи не пропадают

**Files:**
- Modify: `packages/tournament/src/progress.ts`
- Test: `packages/tournament/test/progress.test.ts`

**Interfaces — Produces:**

```ts
/** Записи новее этой сборки: не показываем и не отправляем, но сохраняем как были. */
export interface Unread { finished: unknown[]; current: unknown; unlocked: string[] }
// Progress получает поле `unread: Unread`
export function serialize(p: Progress): string // его пишет saveProgress
```

- [ ] **Step 1: Написать тесты**

```ts
it('записи новой сборки переживают запуск старой', () => {
  const done = play(start(['ayaal', 'dyuluur']), win, win)
  const raw = JSON.parse(serialize(done))
  const future = { ...raw.finished[0], id: 'future', fighter: 'timir', season: 2 }
  raw.finished.push(future)
  raw.unlocked.push('timir')
  raw.current = { ...start().current, id: 'next', roster: ['ayaal', 'timir'] }
  raw.finished[0].season = 2
  raw.theme = 'снег'
  const p = parseProgress(JSON.stringify(raw), newId)
  expect(p.finished).toHaveLength(1)
  expect(p.current).toBeNull()
  expect(syncRequest(p, 'u1')!.tournaments).toHaveLength(1)
  const saved = JSON.parse(serialize(p))
  expect(saved.finished).toEqual(raw.finished)
  expect(saved.current).toEqual(raw.current)
  expect(saved.unlocked).toEqual(expect.arrayContaining(['timir', 'dyuluur']))
  expect(saved.theme).toBe('снег')
  expect(saved).not.toHaveProperty('unread')
})
```

Ещё два:
- новый турнир (`startTournament`) и турнир с сервера (`applySync`) заменяют непонятый `current`: после них `unread.current` равен `null`;
- турнир с незнакомой причиной конца схватки целиком уходит в `unread`, а не теряет эту схватку.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `pnpm --filter tournament exec vitest run test/progress.test.ts`
Expected: FAIL, `serialize` не определена

- [ ] **Step 3: Реализовать**

- Непонятая запись отличается от мусора так: турнир — объект с `id`, числовыми `score` и `finishedAt`; незаконченный — объект с `id`, числовыми `seed` и `updatedAt`; боец — строка `^[a-z0-9_-]{1,32}$`. Остальное отбрасывается, как сейчас.
- Внутри турнира разбор строгий: одна непонятая схватка, поединок или боец состава — непонята вся запись.
- Понятые записи возвращаются как `{ ...v, …проверенные поля }`, чтобы новые поля не терялись; так же `Progress`.
- `serialize` складывает `unread` обратно в `finished`, `current` и `unlocked`; ключ хранилища прежний.

- [ ] **Step 4: Поправить тест «испорченные части отбрасываются»**

`'kto'` и `current` с составом `['x']` теперь лежат в `unread`. `7`, `3`, `null` и `{ id: 'y' }` по-прежнему отбрасываются.

- [ ] **Step 5: Проверить и закоммитить**

Run: `pnpm typecheck && pnpm --filter tournament test && pnpm --filter web test`
Expected: PASS

```bash
git add packages/tournament
git commit -m "fix(tournament): старая сборка не стирает записи новой"
```

---

### Task 7: Турниры возвращаются из аккаунта

**Files:**
- Create: `server/internal/store/history.go`, `server/internal/api/history.go`
- Modify: `server/internal/store/progress.go`, `server/internal/api/api.go`, `packages/tournament/src/progress.ts`, `apps/web/src/api.ts`, `apps/web/src/career.ts`, `apps/web/src/account.ts`
- Create: `apps/web/test/account.test.ts`
- Test: `server/internal/store/store_test.go`, `server/internal/api/api_test.go`, `packages/tournament/test/progress.test.ts`, `apps/web/e2e/online.spec.ts`

**Interfaces — Produces:**
- `SyncResult.Total int` (`json:"total"`) — сколько турниров в аккаунте; в TS `SyncResponse.total?: number`, прежний сервер его не шлёт
- `type Cursor struct { FinishedAt int64; ID string }`
- `func (s *Store) History(ctx context.Context, userID string, after Cursor, limit int) ([]Tournament, error)` — по `finished_at, id`, поединки по `id`
- `GET /api/tournaments?after=<finishedAt>.<id>` → `{"tournaments": [...], "next": "<finishedAt>.<id>" | null}`, по 50, свой лимит 60 в минуту
- `addHistory(p: Progress, raw: readonly unknown[], accountId: string): Progress`
- `api.history(after: string | null): Promise<{ tournaments: unknown[]; next: string | null }>`
- `Career.addHistory(raw: readonly unknown[], accountId: string): void`

- [ ] **Step 1: Тесты сервера**

- `TestHistory` (оба движка): 120 турниров, у части одинаковый `finished_at`; страницы по 50 отдают все по разу и по порядку; чужих нет; поединки, `warnings`, `rules`, `seed` и `roster` целы; старая запись без них читается, `warnings` — `[0, 0]`.
- `TestHistoryStaysFast` — по образцу `TestLeaderboardStaysFast`, 2000 турниров у одного игрока.
- API: без входа 401; `after=мусор` — 400; последняя страница — `"next": null`; `/api/sync` отдаёт `total`.

Run: `cd server && go test ./internal/... -run 'History|Sync'`
Expected: FAIL, `s.History undefined`

- [ ] **Step 2: Реализовать сервер**

Условие страницы: `user_id = ? AND (finished_at > ? OR (finished_at = ? AND id > ?))`. Соединение одно, поэтому строки турниров дочитать и закрыть до запроса поединков; поединки — вторым запросом `WHERE tournament_id IN (…)`. `Total` — уже посчитанный в `Sync` `count`.

- [ ] **Step 3: Тесты клиента**

- `addHistory`: добавляет недостающие, не дублирует ни `finished`, ни `unread.finished`, порядок по `finishedAt`, незнакомые кладёт в `unread`; при другом `owner` возвращает тот же объект.
- `account.test.ts`, `api` подменён через `vi.mock`:
  - пустое устройство и `total: 3` → просит страницы до `next: null`, в прогрессе 3 турнира;
  - `total` равен числу принятых или его нет → истории не просит;
  - после `career.erase()` повторный `sync()` в том же запуске истории не просит, новый `Account` — просит;
  - ошибка на второй странице → первая сохранена, следующий `sync()` пробует снова;
  - пока шла страница, вышли из аккаунта → она не применяется.

- [ ] **Step 4: Реализовать клиент**

`Account.push` после всех пачек сравнивает `total` последнего ответа с суммой `accepted`. Больше — просит страницы и отдаёт каждую в `career.addHistory`. Признак «уже загружено» сбрасывается в `refresh()`, то есть при запуске и входе, и ставится только после последней страницы. После каждого ответа проверяется, что `me.id` прежний.

- [ ] **Step 5: Проверка на экране**

В `online.spec.ts`, рядом с «войти можно и на новом устройстве»: игрок с законченным турниром входит в новом контексте браузера и видит этот турнир во вкладке «Мои».

- [ ] **Step 6: Проверить и закоммитить**

Run: `pnpm typecheck && pnpm --filter tournament test && pnpm --filter web test && (cd server && go test -race ./...)`
Expected: PASS

Run: `pnpm --filter web exec playwright test --project=chromium online -g 'новом устройстве'`
Expected: PASS

```bash
git add server packages/tournament apps/web
git commit -m "feat: законченные турниры возвращаются из аккаунта"
```

---

### Task 8: Счётчик видит расхождение боёв и падение игры

**Files:**
- Modify: `apps/web/src/counter.ts`, `apps/web/src/boot.ts`, `apps/web/src/main.tsx`, `apps/web/src/ui/App.tsx`
- Modify: `apps/web/src/ui/screens/Privacy.tsx`, `apps/web/public/privacy.html`, `docs/superpowers/specs/2026-12-24-counter-design.md`
- Modify: `server/internal/api/counters.go`, `contract/events.json`
- Test: `apps/web/test/counter.test.ts`

**Interfaces — Produces:** события `desync` и `crash` в конце `EVENTS` и `events`; `Counter.desynced(): void`, `Counter.crashed(): void`; `isOwnError(filename: string, origin: string): boolean`

- [ ] **Step 1: Написать тесты**

- `crashed()` дважды — событие `crash` уходит один раз; `desynced()` так же.
- `isOwnError('https://a.b/assets/x.js', 'https://a.b')` — `true`; `''`, `'chrome-extension://q/x.js'` и `'https://a.b.evil/x.js'` — `false`.

- [ ] **Step 2: Реализовать**

- `boot.ts`: `window.addEventListener('error', …)` до загрузки игры, только для `isOwnError`: ошибки расширений браузера не наши.
- `main.tsx`: `createRoot(…, { onUncaughtError: (error, info) => { counter.crashed(); console.error(error, info.componentStack) } })`. Свой обработчик заменяет вывод React по умолчанию, поэтому пишем в консоль сами.
- `App.tsx`: эффект на `online?.desync`.
- Отправляется только имя события: ни текста ошибки, ни адреса страницы.

- [ ] **Step 3: Тексты**

В обоих описаниях счётчика и в спецификации: «Сколько людей открыли игру, сыграли, вернулись, поделились победой, открыли вызов, и у скольких игра сломалась или разошёлся бой по сети». В спецификации записать предел: считаются только новые игроки и только 59 дней, поэтому это признак беды, а не её размер.

- [ ] **Step 4: Проверить и закоммитить**

Run: `pnpm --filter web exec vitest run -u test/contract.test.ts && pnpm typecheck && pnpm --filter web test && (cd server && go test ./internal/api)`
Expected: PASS

```bash
git add apps/web server contract docs/superpowers/specs/2026-12-24-counter-design.md
git commit -m "feat: счётчик видит падение игры и разошедшийся бой"
```

---

### Task 9: Разделить `App.tsx`

Поведение не меняется, поэтому новых тестов нет: проверяют прежние.

**Files:**
- Create: `apps/web/src/ui/useRoom.ts`, `apps/web/src/ui/useShare.ts`, `apps/web/src/ui/screens/TournamentFlow.tsx`
- Modify: `apps/web/src/ui/App.tsx`, `AGENTS.md`

**Interfaces — Produces:**

```ts
// useRoom.ts: всё о комнате, от ссылки до выхода
export interface RoomFlow {
  room: OnlineRoom | null
  online: OnlineState | null
  invite: Invite | null
  hosted: string | null
  error: string | null
  busy: boolean
  enter(fighter: FighterId, target?: Invite | null): Promise<void>
  /** Пришла ссылка на комнату. */
  accept(invite: Invite): void
  /** Выйти из комнаты и сетевого боя. Страницу выбирает вызвавший. */
  leave(): void
}
export function useRoom(game: Game, o: { resumed: OnlineRoom | null; name: string; open: boolean }): RoomFlow

// useShare.ts: картинка победы и лист «Поделиться»
export function useShare(snapshot: Snapshot, o: {
  active: boolean; outran: boolean; arena: ArenaId; name: string
}): { share: (() => void) | undefined; sheet: { file: File; url: string } | null; close(): void }

// TournamentFlow.tsx
export function TournamentBracket(props: {
  career: CareerState; onFight(): void; onBoard(): void; onBack(): void
}): ReactNode
export function TournamentResult(props: {
  snapshot: Snapshot; outcome: BoutOutcome | null; beatenNote(id: FighterId): string
  onNext(): void; onMenu(): void; onShare?: () => void
}): ReactNode
```

- [ ] **Step 1: Снять исходное состояние**

Run: `pnpm --filter web exec playwright test --project=chromium online tournament challenge`
Expected: PASS. Если что-то падает до правки, сначала разобраться с этим.

- [ ] **Step 2: Вынести `useRoom`**, прогнать `playwright test --project=chromium online`, закоммитить: `refactor(web): комната отдельно от App`
- [ ] **Step 3: Вынести `useShare`**, прогнать `challenge`, закоммитить: `refactor(web): «Поделиться» отдельно от App`
- [ ] **Step 4: Вынести `TournamentFlow`**, прогнать `tournament`, закоммитить: `refactor(web): экраны турнира отдельно от App`

В `App.tsx` остаются выбор страницы, настройки, вызов и Escape. Порядок обработки в Escape прежний.

- [ ] **Step 5: Полный прогон**

Run: `pnpm typecheck`, `pnpm test`, `pnpm run balance`, `cd server && go vet ./... && go test -race ./...`, `pnpm e2e`
Expected: PASS в обоих браузерах.

---

## Выкладка: отдельно и только с согласия автора

Каждый шаг на машине ждёт своего «да».

1. Сначала сервер, потом игра: прежний сервер отклонит пачку с незнакомым событием счётчика целиком.
2. Перед заменой сервера проверить, что свежая копия базы есть. Это первая миграция на рабочих данных, поэтому сначала запустить новый сервер на скачанной копии.
3. В той же копии посмотреть, нет ли уже невозможных результатов. Прежние записи сервер не пересчитывает:

   ```sql
   SELECT id, level, size, score FROM tournaments WHERE score > 2220 OR (level = 'normal' AND score > 1665) OR (level = 'easy' AND score > 1110);
   ```

   Если найдутся, решение об удалении — за автором.
4. Откат возвращает прежнюю программу, базу не трогает: миграции только добавляют.
