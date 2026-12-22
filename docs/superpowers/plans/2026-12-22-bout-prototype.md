# Прототип схватки MAS — план сборки

> **Для агентов:** план выполняется по задачам через superpowers:subagent-driven-development или superpowers:executing-plans. Шаги отмечаются чекбоксами.

**Цель:** играбельная в браузере схватка двух серых манекенов с выносливостью, бегом по доске и соперником-ИИ. Проверяем, хочется ли сыграть ещё раз.

**Архитектура:** логика боя — чистый TypeScript-пакет без DOM и Three.js, с фиксированным шагом 1/60 с и генератором случайных чисел от seed. Веб-приложение читает состояние боя, рисует его и отправляет ввод. ИИ отдаёт такой же ввод, как игрок, и не меняет состояние напрямую.

**Стек:** pnpm 10, TypeScript 7.1, Vite 8.4, React 19.3, Three.js 0.188 (WebGLRenderer, MeshToonMaterial, OutlineEffect), Vitest 5.1, Playwright 1.66, vite-plugin-singlefile 2.3.

**Спецификация:** https://claude.ai/artifact/QRFGiC5uacTbdABdJmuNvX, разделы «Схватка», «Технологии», «Этапы» (этап 1).

## Общие ограничения

- Node 22.12 или новее. Одна ссылка для компьютера, Android Chrome и iPhone Safari, телефон горизонтально.
- Без мистики. Вместо бойцов серые манекены; финальная графика, музыка, меню, вход, сервер и база в прототип не входят.
- Скручивания, «Ключ», «Стойка» и выбор хвата не входят.
- `packages/bout` не импортирует `three`, `react`, DOM, `Date` и `Math.random`.
- Все числа баланса лежат в одном файле `tuning.ts`. Ниже даны стартовые значения; задача 5 их подбирает.
- Тексты интерфейса на русском.
- Камера стоит за спиной игрока и выше него. Доска идёт по экрану слева направо, поэтому ◀ и ▶ совпадают с движением на экране.

## На что обратить внимание

1. Палец ушёл с кнопки, или система прервала касание (`pointercancel`): тяга и упор отпускаются, а не залипают. Задача 7.
2. Вкладка свёрнута или пришёл звонок: бой встаёт на паузу и не «догоняет» пропущенное время. Задача 8.
3. Два пальца сразу (держу «Тягу», тапаю ▶): работают оба. Задача 7.
4. Телефон повёрнут вертикально: бой на паузе, видна просьба повернуть. Задача 8.
5. Оба бойца проигрывают в одном тике: ничья в схватке, а не победа того, кто проверен первым. Задача 4.

## Файлы

| Файл | Ответственность |
|---|---|
| `packages/bout/src/types.ts` | типы состояния, ввода, событий |
| `packages/bout/src/tuning.ts` | все числа баланса |
| `packages/bout/src/rng.ts` | случайные числа от seed |
| `packages/bout/src/footwork.ts` | шаг, бег, край доски, инициатива |
| `packages/bout/src/forces.ts` | тяга, рывок, упор, выносливость, баланс |
| `packages/bout/src/bout.ts` | старт, тик, исход схватки |
| `packages/bout/src/match.ts` | счёт до двух побед |
| `packages/bout/src/ai.ts` | соперник |
| `apps/web/src/input/*` | клавиатура и касания → `Intent` |
| `apps/web/src/scene/*` | арена, манекены, IK, камера |
| `apps/web/src/ui/*` | показатели, кнопки, экраны |
| `apps/web/src/loop.ts` | фиксированный шаг, пауза |

---

### Задача 1: Каркас и движение по доске

**Файлы:** создать `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `packages/bout/{package.json,src/types.ts,src/tuning.ts,src/footwork.ts,src/index.ts}`; тест `packages/bout/test/footwork.test.ts`.

**Интерфейсы, создаёт:**

```ts
export type Side = 0 | 1
export type Dir = -1 | 0 | 1
export interface Intent { pull: boolean; brace: boolean; jerk: boolean; step: Dir } // jerk и step — события одного тика
export interface Fighter {
  x: number                 // метры вдоль доски, общая ось обоих бойцов
  stepDir: Dir; stepLeft: number; stepRun: boolean; queued: Dir
  lastTapDir: Dir; sinceTap: number
  grip: number; balance: number; stamina: number; staminaMax: number
  exhausted: boolean; jerkCooldown: number; pulling: boolean; bracing: boolean
}
export function newFighter(): Fighter
export function updateFeet(f: Fighter, step: Dir, dt: number): { started: boolean; hitEdge: boolean }
export function updateLead(prev: Side | null, a: Fighter, b: Fighter, prevOffset: number): Side | null
```

**Числа `tuning.ts`:** `BOARD_HALF 0.8`, `STEP_LEN 0.16`, `STEP_TIME 0.22`, `RUN_STEP_TIME 0.14`, `RUN_TAP_WINDOW 0.30`, `LEAD_MIN 0.12`, `EXHAUSTED_STEP_MULT 1.6`.

Правила: во время шага `x` меняется линейно; один следующий тап запоминается; повторный тап в ту же сторону в пределах `RUN_TAP_WINDOW` делает шаг бегом. Инициатива у того, чей шаг увеличил расстояние `|a.x − b.x|`; если расстояние меньше `LEAD_MIN`, инициативы нет.

- [ ] **Шаг 1: тесты**

```ts
it('один тап — один шаг', () => { /* тап +1, 30 тиков */ expect(f.x).toBeCloseTo(0.16) })
it('второй быстрый тап — бег', () => { expect(f.stepRun).toBe(true) })
it('тап через 0.31 с — обычный шаг', () => { expect(f.stepRun).toBe(false) })
it('за край не выйти', () => { /* 20 тапов вправо */ expect(f.x).toBeLessThanOrEqual(0.8); expect(sawHitEdge).toBe(true) })
it('инициатива у того, кто ушёл', () => { expect(updateLead(null, a_at_0_16, b_at_0, 0)).toBe(0) })
it('соперник догнал — инициативы нет', () => { expect(updateLead(0, a_at_0_16, b_at_0_16, 0.16)).toBe(null) })
```

- [ ] **Шаг 2:** `pnpm --filter bout test` → FAIL, функций нет.
- [ ] **Шаг 3:** реализовать сигнатуры выше.
- [ ] **Шаг 4:** `pnpm --filter bout test` → PASS.
- [ ] **Шаг 5:** `git commit -m "feat(bout): шаги и бег по доске"`

### Задача 2: Силы, хват, баланс, выносливость

**Файлы:** создать `packages/bout/src/forces.ts`; тест `packages/bout/test/forces.test.ts`.

**Интерфейсы.** Берёт `Fighter`, `Intent`, `Side`. Создаёт:

```ts
export function pullForce(f: Fighter, isLead: boolean, offset: number): number
export function applyJerk(from: Fighter, to: Fighter): number // урон хвату; 0, если рывок недоступен
export function updateVitals(f: Fighter, ctx: { oppHasLead: boolean; oppPulling: boolean; offset: number }, dt: number): void
export function applyCut(runner: Fighter, chaser: Fighter, newDir: Dir): boolean // смена направления
```

**Числа:** сила: тяга 1.0, упор 0.6, покой 0.3; во время шага ×0.6; с инициативой ×(1 + 1.6·offset); без сил ×0.5. Рывок: урон 12, по шагающему ×2, по упёршемуся ×0.3, по обессиленному ×1.5, перезарядка 0.8 с. Баланс: −40·offset в секунду, если инициатива у соперника, ×1.5 при его тяге; +12/с при offset < 0.12; +20/с в упоре. Смена направления: −18 баланса, если преследователь ещё шагает в прежнюю сторону. Удар о край: −10 баланса. Выносливость: тяга −8/с, шаг −4, бег −8, рывок −12, покой +6/с, упор +14/с; максимум падает на 1/с до 60; на нуле боец обессилен до 20. Хват +2/с, когда не тянет.

- [ ] **Шаг 1: тесты**

```ts
it('рывок по шагающему вдвое сильнее', () => { expect(applyJerk(a, stepping)).toBe(24) })
it('упор гасит рывок', () => { expect(applyJerk(a, bracing)).toBeCloseTo(3.6) })
it('рывок на перезарядке не проходит', () => { applyJerk(a, b); expect(applyJerk(a, b)).toBe(0) })
it('рывку нужно 12 выносливости', () => { a.stamina = 11; expect(applyJerk(a, b)).toBe(0) })
it('баланс отстающего падает', () => { /* offset 0.5, 1 с */ expect(b.balance).toBeCloseTo(80) })
it('смена направления сбивает бегущего следом', () => { expect(applyCut(a, chasingRight, -1)).toBe(true); expect(chasingRight.balance).toBe(82) })
it('обессиленный отдыхает до 20', () => { /* 0 → 19 */ expect(f.exhausted).toBe(true); /* → 20 */ expect(f.exhausted).toBe(false) })
```

- [ ] **Шаг 2:** запустить → FAIL. **Шаг 3:** реализовать. **Шаг 4:** запустить → PASS.
- [ ] **Шаг 5:** `git commit -m "feat(bout): силы, хват, баланс, выносливость"`

### Задача 3: Старт по «Чэ!»

**Файлы:** создать `packages/bout/src/rng.ts`, `packages/bout/src/bout.ts`; тест `packages/bout/test/start.test.ts`.

**Интерфейсы, создаёт:**

```ts
export function createRng(seed: number): () => number // mulberry32
export type Phase = 'ready' | 'live' | 'over'
export type EndReason = 'pulled' | 'torn' | 'fell' | 'warnings' | 'time'
export type BoutEvent =
  | { type: 'go' } | { type: 'falseStart'; side: Side } | { type: 'jerk'; side: Side; damage: number }
  | { type: 'step'; side: Side; run: boolean } | { type: 'cut'; side: Side } | { type: 'edge'; side: Side }
  | { type: 'end'; winner: Side | null; reason: EndReason }
export interface BoutState {
  phase: Phase; t: number; goAt: number; mas: number // +1 у бойца 0, −1 у бойца 1
  fighters: [Fighter, Fighter]; lead: Side | null; warnings: [number, number]
  reacted: [boolean, boolean]; winner: Side | null; reason: EndReason | null; rng: () => number
}
export function createBout(seed: number, warnings?: [number, number]): BoutState
export function tickBout(s: BoutState, intents: [Intent, Intent]): BoutEvent[] // всегда 1/60 с
```

Команда звучит через 1.2–2.8 с. Новое нажатие до неё — фальстарт: предупреждение и новый отсчёт; второе предупреждение за поединок — поражение. Первое действие в пределах 0.5 с после команды сдвигает мас к себе на `0.15 × (1 − t/0.5)`.

- [ ] **Шаг 1: тесты**

```ts
it('одинаковый seed — одинаковый бой', () => { expect(run(7)).toEqual(run(7)) })
it('команда в пределах 1.2–2.8 с', () => { for (const s of seeds1to100) expect(inRange(s)).toBe(true) })
it('нажал раньше — предупреждение и новый отсчёт', () => { expect(s.warnings).toEqual([1, 0]); expect(s.phase).toBe('ready') })
it('второе предупреждение — поражение', () => { expect(s.winner).toBe(1); expect(s.reason).toBe('warnings') })
it('мгновенная реакция даёт 0.15', () => { expect(s.mas).toBeCloseTo(0.15, 1) })
```

- [ ] **Шаг 2:** → FAIL. **Шаг 3:** реализовать. **Шаг 4:** → PASS.
- [ ] **Шаг 5:** `git commit -m "feat(bout): старт и фальстарт"`

### Задача 4: Исход схватки и поединок

**Файлы:** изменить `packages/bout/src/bout.ts`; создать `packages/bout/src/match.ts`; тест `packages/bout/test/outcome.test.ts`.

**Интерфейсы, создаёт:**

```ts
export interface MatchState { score: [number, number]; round: number; warnings: [number, number]; winner: Side | null; over: boolean }
export function createMatch(): MatchState
export function recordBout(m: MatchState, b: BoutState): void
```

Мас движется на `(силаA − силаB) × 0.12` в секунду. Победа: мас на своей стороне (±1), хват соперника 0, баланс соперника 0. Лимит прототипа 60 с, затем проигрывают оба. Поединок до двух побед, максимум три схватки; при равном счёте после трёх победителя нет.

- [ ] **Шаг 1: тесты**

```ts
it('мас на моей стороне — победа', () => { expect(end).toEqual({ type: 'end', winner: 0, reason: 'pulled' }) })
it('хват 0 — мас вырван', () => { expect(s.reason).toBe('torn') })
it('баланс 0 — упал', () => { expect(s.reason).toBe('fell') })
it('оба упали в одном тике — ничья', () => { expect(s.winner).toBe(null) })
it('60 секунд — проиграли оба', () => { expect(s.winner).toBe(null); expect(s.reason).toBe('time') })
it('2:0 заканчивает поединок', () => { expect(m).toMatchObject({ winner: 0, over: true, round: 2 }) })
it('после конца тик ничего не меняет', () => { expect(tickBout(s, idle)).toEqual([]) })
```

- [ ] **Шаг 2:** → FAIL. **Шаг 3:** реализовать. **Шаг 4:** → PASS.
- [ ] **Шаг 5:** `git commit -m "feat(bout): исход схватки и счёт"`

### Задача 5: Соперник и подбор баланса

**Файлы:** создать `packages/bout/src/ai.ts`, `packages/bout/scripts/balance.ts`; тест `packages/bout/test/ai.test.ts`.

**Интерфейсы, создаёт:**

```ts
export type Level = 'easy' | 'normal' | 'hard'
export interface Ai { decide(s: BoutState): Intent }
export function createAi(side: Side, level: Level, seed: number): Ai
```

ИИ видит состояние с задержкой 0.45 / 0.30 / 0.20 с и ошибается в 30 / 15 / 6% решений (ошибка — случайное допустимое действие). Решение раз в 0.1 с, первое подходящее: обессилен или выносливость < 15 → упор; баланс < 30 → упор; соперник шагает и рывок готов → рывок с шансом 35%; инициатива у соперника и offset > 0.12 → шаг к нему; выносливость > 50 → шаг в сторону с шансом 15%; иначе тяга. На «Чэ!» реагирует через свою задержку. Фальстартов не делает.

- [ ] **Шаг 1: тесты**

```ts
it('догоняет ушедшего', () => { /* игрок делает 2 шага и ждёт 2 с */ expect(offset).toBeLessThan(0.12) })
it('видит шаг не раньше своей задержки', () => { expect(firstReactionTime).toBeGreaterThanOrEqual(0.30) })
it('устаёт и отдыхает', () => { expect(sawBraceWhenLowStamina).toBe(true) })
it('hard обыгрывает easy', () => { /* 200 боёв */ expect(hardWins).toBeGreaterThan(130) })
it('медиана схватки normal–normal 15–25 с', () => { expect(median).toBeGreaterThanOrEqual(15); expect(median).toBeLessThanOrEqual(25) })
it('ни один исход не занимает больше 70%', () => { expect(maxShare(['pulled','torn','fell'])).toBeLessThanOrEqual(0.7) })
```

- [ ] **Шаг 2:** → FAIL. **Шаг 3:** реализовать `ai.ts`.
- [ ] **Шаг 4:** `balance.ts` печатает по 200 боям медиану, доли исходов и победы. Менять только `tuning.ts`, пока все тесты не пройдут.
- [ ] **Шаг 5:** `git commit -m "feat(bout): соперник и баланс"`

### Задача 6: Сцена и манекены

**Файлы:** создать `apps/web/{package.json,index.html,vite.config.ts,src/main.tsx}`, `apps/web/src/scene/{ik.ts,mannequin.ts,arena.ts,view.ts}`; тест `apps/web/test/ik.test.ts`.

**Интерфейсы, создаёт:**

```ts
export function solveTwoBone(root: Vector3, target: Vector3, pole: Vector3, l1: number, l2: number): { joint: Vector3; end: Vector3 }
export interface BoutView { update(s: BoutState, dt: number): void; onEvent(e: BoutEvent): void; resize(w: number, h: number): void; dispose(): void }
export function createBoutView(canvas: HTMLCanvasElement): BoutView
```

Размеры: доска 2 м × 24 см, мас 50 см × 34 мм, помост 6×6 м. Манекены из капсул, `MeshToonMaterial` с трёхступенчатым `gradientMap` (NearestFilter), контур через `OutlineEffect`. У игрока синие шорты, у соперника красные. Кисти следуют за масом, стопы за доской; локти и колени считает `solveTwoBone`. Корпус отклоняется при тяге, падает при `fell`. Pixel ratio не выше 2.

- [ ] **Шаг 1: тесты**

```ts
it('достаёт цель в пределах длины', () => { expect(end.distanceTo(target)).toBeLessThan(1e-4) })
it('далёкая цель — рука прямая, без NaN', () => { expect(end.distanceTo(root)).toBeCloseTo(l1 + l2) })
it('цель в корне — без NaN', () => { expect(Number.isFinite(joint.x)).toBe(true) })
```

- [ ] **Шаг 2:** → FAIL. **Шаг 3:** реализовать. **Шаг 4:** → PASS.
- [ ] **Шаг 5:** снять кадры: старт, offset 0.4 вправо, `fell`. На каждом кисти касаются маса, стопы доски, видны оба бойца.
- [ ] **Шаг 6:** `git commit -m "feat(web): сцена и манекены"`

### Задача 7: Управление

**Файлы:** создать `apps/web/src/input/{input.ts,keyboard.ts,touch.tsx}`; тест `apps/web/test/input.test.ts`.

**Интерфейсы, создаёт:**

```ts
export type Action = 'left' | 'right' | 'pull' | 'jerk' | 'brace'
export class InputState { press(a: Action, id: string): void; release(id: string): void; releaseAll(): void; take(): Intent }
```

`take()` вызывается раз в тик и отдаёт `jerk` и `step` один раз. Клавиши по `event.code`: `KeyA`, `KeyD`, `KeyJ`, `KeyK`, `KeyL`, чтобы работала русская раскладка; автоповтор игнорируется. Касания на Pointer Events с `setPointerCapture`, `touch-action: none`. Слева ◀ ▶, справа «Тяга» (самая большая), «Рывок», «Упор»; кнопки не меньше 64 px, с отступом `env(safe-area-inset-*)`.

- [ ] **Шаг 1: тесты**

```ts
it('два пальца сразу', () => { i.press('pull','p1'); i.press('right','p2'); expect(i.take()).toMatchObject({ pull: true, step: 1 }) })
it('шаг отдаётся один раз', () => { i.press('left','p1'); i.take(); expect(i.take().step).toBe(0) })
it('pointercancel отпускает тягу', () => { fire('pointercancel'); expect(i.take().pull).toBe(false) })
it('автоповтор клавиши не шагает', () => { keydown('KeyD', { repeat: true }); expect(i.take().step).toBe(0) })
it('потеря фокуса отпускает всё', () => { window.dispatchEvent(new Event('blur')); expect(i.take().pull).toBe(false) })
```

- [ ] **Шаг 2:** → FAIL. **Шаг 3:** реализовать. **Шаг 4:** → PASS.
- [ ] **Шаг 5:** `git commit -m "feat(web): клавиатура и касания"`

### Задача 8: Игровой цикл, показатели, экраны

**Файлы:** создать `apps/web/src/loop.ts`, `apps/web/src/ui/{App.tsx,Hud.tsx,Result.tsx,Rotate.tsx}`; тесты `apps/web/test/loop.test.ts`, `apps/web/e2e/bout.spec.ts`.

**Интерфейсы, создаёт:**

```ts
export function createLoop(tick: () => void, render: (dt: number) => void): { frame(nowMs: number): void; pause(): void; resume(): void; readonly paused: boolean }
```

За кадр не больше 5 тиков. Экраны: старт (уровень соперника, подсказка управления), бой, итог схватки с причиной, итог поединка с кнопкой «Ещё раз». В бою видны хват, баланс и выносливость обоих, положение маса, счёт, время, крупное «Чэ!». Для тестов в dev-сборке `window.__mas = { state(), setSeed(n) }`.

- [ ] **Шаг 1: тесты цикла**

```ts
it('1 секунда — 60 тиков', () => { expect(ticks).toBe(60) })
it('пропуск 10 с — не больше 5 тиков', () => { expect(ticks).toBeLessThanOrEqual(5) })
it('на паузе не тикает', () => { expect(ticks).toBe(0) })
```

- [ ] **Шаг 2:** → FAIL. **Шаг 3:** реализовать цикл и экраны. **Шаг 4:** → PASS.
- [ ] **Шаг 5: Playwright** (Chromium и WebKit, 844×390): бой доходит до итога и «Ещё раз» начинает новый; при 390×844 видно «Поверните телефон» и `state().t` не растёт; при `visibilitychange` бой на паузе; ошибок в консоли нет.
- [ ] **Шаг 6:** `git commit -m "feat(web): играбельная схватка"`

### Задача 9: Ссылка для телефона и проверка вживую

**Файлы:** изменить `apps/web/vite.config.ts` (режим `single` с vite-plugin-singlefile); создать `README.md`.

- [ ] **Шаг 1:** `pnpm --filter web build --mode single` → один `dist/index.html` без внешних запросов.
- [ ] **Шаг 2:** опубликовать приватной страницей и открыть: бой запускается.
- [ ] **Шаг 3:** владелец играет на своём телефоне и на компьютере, минимум по 5 поединков.
- [ ] **Шаг 4:** записать ответы в план игры: хочется ли ещё; понятно ли, почему проиграл; успевает ли соперник; удобно ли тапать; плавно ли идёт.
- [ ] **Шаг 5:** `git commit -m "chore: сборка для телефона"`

**Готово, если** владельцу хочется сыграть ещё раз без графики и музыки. Если нет, меняем правила и `tuning.ts`, а не переходим к графике.
