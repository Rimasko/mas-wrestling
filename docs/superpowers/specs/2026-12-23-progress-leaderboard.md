# MAS: сохранение, победители, очки

## Решения

1. Очки даются только за турнир. Свободный бой и сеть в таблицу не идут.
2. Сначала всё хранится в браузере и там же показывается таблица. Сервер добавляется позже без смены формата записей.
3. Каждый турнир получает свой `id` в игре, поэтому повторная отправка ничего не удваивает.
4. Сервер принимает результат как есть.
5. **До запуска входа через Google и Telegram надо решить юридический вопрос** — см. раздел «Законы». Это важнее выбора базы.

## Формула очков

За выигранный поединок:

```
очки = вниз( (100 + чистая + скорость) × уровень )
чистая   = 50, если соперник не взял ни одной схватки, иначе 0
скорость = сумма по выигранным схваткам: 60 − вверх(секунды схватки)
уровень  = лёгкий 1 · средний 1,5 · сильный 2
```

- Схватка, выигранная по предупреждениям соперника, даёт скорость 0: там `t` — это время отсчёта, а не боя.
- Проигранный поединок даёт 0.
- За кубок: `300 × уровень`; если была переигровка — половина.
- Очки турнира = сумма поединков + бонус за кубок.

**Пример 1.** Средний уровень, четвертьфинал 2:0, схватки 17 и 22 с: (100 + 50 + 43 + 38) × 1,5 = **346**.

**Пример 2.** Сильный уровень, 2:1, выигранные схватки 12 и 9 с: (100 + 0 + 48 + 51) × 2 = **398**.

**Пример 3.** Весь турнир на среднем: 346; полуфинал 2:1 (20 и 31 с) — (100 + 40 + 29) × 1,5 = 253; финал 2:0 (14 и 19 с) — (100 + 50 + 46 + 41) × 1,5 = 355. Бонус 450. Итого **1404**. С переигровкой бонус 225, итого **1179**.

## Таблицы

| Вкладка | Что показывает |
|---|---|
| Победители | последние 20 выигранных кубков: имя игрока, боец, уровень, очки, дата |
| Лучшие | 20 лучших результатов, по одному на игрока |
| Мои | свои турниры |

Отдельно для мужской и женской сетки. В общие таблицы идут турниры с сеткой от 4. **Сезонов нет:** игроков мало, таблица будет пустой. Дата в записях есть, сезоны можно добавить запросом позже.

## Что хранится у гостя

`localStorage`, ключ `mas.progress.v1`:

```json
{
  "deviceId": "случайный uuid",
  "unlocked": ["ayaal", "tuyaara"],
  "current": { "id": "…", "division": "men", "level": "normal", "fighter": "ayaal", "seed": 123, "stage": 1, "replayUsed": false, "matches": [], "updatedAt": 0 },
  "finished": [
    { "id": "…", "division": "men", "size": 8, "level": "normal", "fighter": "ayaal", "champion": true,
      "replayUsed": false, "score": 1404, "finishedAt": 0,
      "matches": [ { "id": "…", "stage": 1, "opponent": "aisen", "won": true, "wins": 2, "losses": 0, "score": 346,
                     "bouts": [ { "winner": 0, "reason": "pulled", "seconds": 17 } ] } ] }
  ],
  "owner": null
}
```

- Писать после каждой схватки, чтобы закрытая вкладка не съела турнир.
- `crypto.randomUUID()` работает только по HTTPS и на `localhost`; при проверке с телефона по локальной сети нужен запасной вариант на `crypto.getRandomValues`.
- Хранилище может быть закрыто или очищено браузером: игра должна работать и без него.
- Настройки (`mas.arena`, `mas.quality`) остаются на устройстве и никуда не переезжают.

## Переезд в аккаунт

Игра шлёт `POST /api/sync` со всеми законченными турнирами, открытыми бойцами и текущим турниром.

| Что | Как объединяем |
|---|---|
| Законченные турниры | по `id`: есть — пропускаем, нет — добавляем. `id` чужого аккаунта — пропускаем |
| Открытые бойцы | объединение обоих списков |
| Незаконченный турнир | берём с более поздним `updatedAt` |
| Имя в таблице | серверное, если уже есть |

После ответа в `owner` пишется id аккаунта. Если потом на этом устройстве войдёт другой человек, записи с чужим `owner` не отправляются. Нет сети — повторить при следующем запуске; благодаря `id` это безопасно.

## База

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id         TEXT PRIMARY KEY,
  nickname   TEXT NOT NULL,
  consent_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE identities (
  provider TEXT NOT NULL CHECK (provider IN ('google','yandex','telegram')),
  subject  TEXT NOT NULL,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, subject)
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE tournaments (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  division    TEXT NOT NULL,   -- men | women
  size        INTEGER NOT NULL,
  level       TEXT NOT NULL,
  fighter     TEXT NOT NULL,
  champion    INTEGER NOT NULL,
  replay_used INTEGER NOT NULL,
  score       INTEGER NOT NULL,
  finished_at INTEGER NOT NULL
);
CREATE INDEX tournaments_score ON tournaments (division, score DESC);
CREATE INDEX tournaments_winners ON tournaments (division, champion, finished_at DESC);

CREATE TABLE matches (
  id            TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage         INTEGER NOT NULL,
  opponent      TEXT NOT NULL,
  won           INTEGER NOT NULL,
  wins          INTEGER NOT NULL,
  losses        INTEGER NOT NULL,
  score         INTEGER NOT NULL,
  bouts         TEXT NOT NULL    -- JSON
);

CREATE TABLE progress (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  unlocked   TEXT NOT NULL,     -- JSON
  current    TEXT,              -- JSON
  updated_at INTEGER NOT NULL
);
```

Лучшие результаты:

```sql
SELECT u.nickname, t.fighter, t.level, MAX(t.score) AS score, t.finished_at
FROM tournaments t JOIN users u ON u.id = t.user_id
WHERE t.division = ? AND t.size >= 4
GROUP BY t.user_id ORDER BY score DESC LIMIT 20;
```

Выбор остальных колонок из строки с `MAX` — особенность SQLite; в Turso это надо проверить тестом.

## Запросы HTTP

Сессия — в cookie `HttpOnly; Secure; SameSite=Lax`, сайт и сервер на одном домене.

| Запрос | Что делает |
|---|---|
| `GET /api/leaderboard?board=best&division=men` | таблица, без входа |
| `GET /api/me` | кто я или 401 |
| `POST /api/auth/google` | принять ID-токен, создать сессию |
| `GET /api/auth/{yandex\|telegram}/start` и `…/callback` | вход с переходом |
| `PATCH /api/me` | сменить имя в таблице |
| `POST /api/sync` | отдать и получить прогресс |
| `POST /api/logout` | выйти |
| `DELETE /api/me` | удалить аккаунт и всё своё |

```http
GET /api/leaderboard?board=best&division=men

200
{ "rows": [ { "place": 1, "nickname": "Эрэл", "fighter": "ayaal", "level": "normal", "score": 1404, "finishedAt": 1798000000 } ] }
```

```http
POST /api/sync
{ "unlocked": ["ayaal","tuyaara"], "current": null, "tournaments": [ { "id": "…", "score": 1404, "…": "…" } ] }

200
{ "accepted": ["…"], "skipped": [], "unlocked": ["ayaal","tuyaara","aisen"], "current": null }
```

Даже без защиты от накрутки нужны мелочи: предел размера запроса (например 64 КБ), проверка типов, имя 2–20 знаков и вывод его только как текста.

## Turso и Go: что сейчас

- Для локальной базы в Go документация советует [`tursogo`](https://docs.turso.tech/sdk/go/quickstart): обычный `database/sql`, без CGO, с готовыми нативными библиотеками. `go-libsql` — это другой движок (форк SQLite) и требует CGO.
- Turso Database [ещё не дошла до 1.0](https://github.com/tursodatabase/turso#faq): часть возможностей экспериментальная, совместимость с SQLite не полная, авторы советуют держать отдельные резервные копии.
- Файл по умолчанию [открывает только один процесс](https://github.com/tursodatabase/turso/blob/main/docs/sql-reference/multiprocess-access.mdx): при работающем сервере нельзя зайти в базу второй программой.
- Представления (views) экспериментальные — в схеме их нет.

**Риски:** ошибки движка и потеря данных; несовпадения с SQLite; работа нативной библиотеки на Alpine (musl) — **не проверено**, берём образ на Debian slim.

**Запасной вариант:** обычный SQLite через [`modernc.org/sqlite`](https://pkg.go.dev/modernc.org/sqlite) (тоже без CGO, драйвер `sqlite`). Схема и запросы те же, меняются имя драйвера и строка подключения. Чтобы переход был дешёвым: только `database/sql`, без особенностей Turso, и один тест запросов, который гоняется на обоих.

**Копии:** раз в сутки [`VACUUM INTO`](https://github.com/tursodatabase/turso/blob/main/docs/sql-reference/statements/vacuum.mdx) из самого сервера и копия файла за пределы машины. Проверить, что на выбранной версии это не требует флага экспериментальной возможности, и хотя бы раз восстановиться из копии.

**Машина (оценка, не замер):** 1 виртуальное ядро, 512 МБ – 1 ГБ памяти, 10 ГБ диска, Docker, перед сервером Caddy или nginx для HTTPS. Нужен домен.

## Вход: что завести

| | Что сделать | Что проверяет сервер | Что берём |
|---|---|---|---|
| Google | OAuth-клиент «Web application», разрешённые адреса, экран согласия с политикой конфиденциальности ([инструкция](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)) | подпись, `aud`, `iss`, `exp`; CSRF при режиме с переходом ([инструкция](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)) | только `sub` |
| Яндекс ID | приложение на oauth.yandex.ru, точный Redirect URI, без лишних прав; желательно пройти проверку сервиса, иначе пользователь увидит предупреждение ([инструкция](https://yandex.ru/dev/id/doc/en/register-auth)) | `GET https://login.yandex.ru/info` с заголовком `Authorization: OAuth …` ([инструкция](https://yandex.com/dev/id/doc/en/user-information)) | только `id` |
| Telegram | бот в BotFather, «Login Widget», разрешённые адреса; вход по OpenID Connect с PKCE ([инструкция](https://core.telegram.org/bots/telegram-login)) | обмен кода на сервере, подпись по JWKS, `iss`, `aud`, `exp` | только `sub`, область `openid` |

Если используется всплывающее окно Telegram, заголовок `Cross-Origin-Opener-Policy: same-origin` ломает вход.

## Личные данные: минимум

Храним: случайный id, способ входа и номер пользователя у него, имя для таблицы (игрок придумывает сам; не подставлять настоящее), время согласия, игровые результаты. Не храним: почту, телефон, настоящее имя, фото, дату рождения; IP не пишем в базу, логи сервера чистим за несколько дней. Есть кнопка удаления аккаунта и короткая страница «что мы храним».

## Законы — проверить до запуска входа

**Это не юридическая консультация.** Я читал пересказы, а не сами законы.

- **Россия, вход через иностранные сервисы.** По [пересказу на ppt.ru](https://ppt.ru/art/internet/shtrafy-za-avtorizatsiyu-na-saytakh-cherez-inostrannye-servisy), владельцам российских сайтов нельзя пускать пользователей через иностранные сервисы: Яндекс ID разрешён, **Telegram и Google — нет**; с 7 июля 2026 года есть штрафы (для физлиц 10–20 тыс. рублей). Как это касается владельца не из России — там не разобрано.
- **Россия, хранение.** С 1 июля 2025 года персональные данные россиян при сборе должны [записываться и храниться в России](https://habr.com/ru/articles/943422).
- **Казахстан.** Данные должны храниться [в Казахстане](https://uppersetup.com/ru/blog/personal-data-and-localisation-in-kazakhstan-in-2026-law-no), нужно согласие с понятным сроком и возможностью отзыва.

Два требования о месте хранения для одной маленькой базы противоречат друг другу. Что проверить у юриста: кто по закону владелец сайта; где ставить машину; считается ли наш набор «номер у провайдера + выдуманное имя» персональными данными; нужно ли уведомление Роскомнадзора; какие кнопки входа показывать.

Поэтому в коде каждый способ входа включается настройкой отдельно. Telegram также стоит проверить на доступность у игроков из России — этого я не проверял.

## Что можно сделать до сервера

1. Турнир, формула очков и тесты на неё (в отдельном пакете без графики, рядом с `bout`).
2. `mas.progress.v1` и экран таблицы из своих результатов.
3. Награждение и открытие бойцов.

Всё это не зависит ни от законов, ни от выбора базы.
