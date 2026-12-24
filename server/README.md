# Сервер MAS

Go-сервер: общая таблица, аккаунты и перенос прогресса, счётчик событий, комнаты для игры по сети (только пересылка сообщений), эхо для замера задержки и раздача собранной игры. Планы — в `docs/plans/3-progress-leaderboard.md` и `docs/plans/4-online.md`.

## Запуск

Нужен Go 1.24+. Из каталога `server`:

```bash
MAS_AUTH_DEV=1 MAS_ECHO=1 go run .              # http://localhost:8787
MAS_STATIC=../apps/web/dist go run .            # заодно раздавать игру (сначала pnpm build)
go vet ./... && go test -race ./...
go run ./cmd/echo-probe -url ws://127.0.0.1:8787/ws/echo -for 30s
```

При разработке с Vite (`pnpm dev`) добавь `MAS_ALLOWED_ORIGINS=http://localhost:5173` и проксируй `/api` и `/ws` на 8787, чтобы cookie шла с того же сайта.

## Настройки

Всё — переменные окружения. Включается значением `1`.

| Переменная | По умолчанию | Что это |
|---|---|---|
| `MAS_ADDR` | `127.0.0.1:8787` | где слушать |
| `MAS_PUBLIC_URL` | `http://localhost:8787` | адрес сайта: проверка `Origin`, `redirect_uri`, cookie `Secure` при `https` |
| `MAS_ALLOWED_ORIGINS` | пусто | дополнительные `Origin` через запятую |
| `MAS_DB_DRIVER` | `turso` | `turso` (tursogo) или `sqlite` (modernc.org/sqlite) |
| `MAS_DB` | `data/mas.db` | файл базы |
| `MAS_BACKUP_DIR` | `data/backups` | суточные копии, хранится 7; `off` — не делать. Без кавычек в пути |
| `MAS_STATIC` | пусто | каталог сборки игры |
| `MAS_TRUST_PROXY` | выкл | брать адрес клиента из `X-Forwarded-For` (нужно за Caddy/nginx, иначе лимиты общие на всех) |
| `MAS_ECHO` | выкл | `GET /ws/echo` для опыта с задержкой |
| `MAS_STATS_TOKEN` | пусто | ключ отчёта `GET /api/stats`, не короче 16 знаков; пусто — отчёта нет |
| `MAS_AUTH_GOOGLE` | выкл | + `MAS_GOOGLE_CLIENT_ID` |
| `MAS_AUTH_YANDEX` | выкл | + `MAS_YANDEX_CLIENT_ID`, `MAS_YANDEX_CLIENT_SECRET` |
| `MAS_AUTH_TELEGRAM` | выкл | + `MAS_TELEGRAM_CLIENT_ID`, `MAS_TELEGRAM_CLIENT_SECRET` |
| `MAS_AUTH_DEV` | выкл | вход-заглушка без провайдера; сервер не запустится, если слушает не localhost |

Секреты передавай окружением, в репозиторий не клади.

Redirect URI для кабинетов провайдеров: `<MAS_PUBLIC_URL>/api/auth/yandex/callback` и `…/telegram/callback`. Google входит кнопкой на странице, ему нужен только разрешённый адрес сайта.

## Счётчик событий

Браузер присылает события в `POST /api/events`, сервер хранит только суммы по дате первого визита и метке ссылки. Отчёт — текст с табуляцией; `days` — насколько старые когорты показывать (по умолчанию 60):

```bash
curl -H "Authorization: Bearer $MAS_STATS_TOKEN" <адрес>/api/stats
curl -H "Authorization: Bearer $MAS_STATS_TOKEN" "<адрес>/api/stats?days=7"
```

`return7` есть смысл смотреть только у когорт не моложе 7 дней: у свежих там ноль просто потому, что срок не подошёл.

## База и копии

Используется только `database/sql`; тесты запросов идут на обоих движках. Turso ещё не 1.0: держи копии, а при сбоях переключись на `MAS_DB_DRIVER=sqlite` (файл того же формата; сначала сделай копию вместе с `-wal`). Файл базы при работающем сервере второй программой не открывай.

Копия делается `VACUUM INTO` при запуске и дальше раз в сутки (проверка каждый час). **Уносить копии за пределы машины сервер не умеет** — настрой это отдельно (cron, rsync). Восстановление: остановить сервер, убрать `mas.db`, `mas.db-wal`, `mas.db-shm`, положить копию на место `mas.db`, запустить.

## Docker

```bash
docker build -t mas-server .
docker run -p 127.0.0.1:8787:8787 -e MAS_PUBLIC_URL=https://example.com -e MAS_TRUST_PROXY=1 \
  -v mas-data:/data -v "$PWD/../apps/web/dist:/srv/web:ro" mas-server
```

HTTPS даёт прокси перед сервером (Caddy или nginx); ему нужно пропускать WebSocket. Не добавляй `Cross-Origin-Opener-Policy: same-origin` — ломает вход Telegram. Логи сервера не содержат IP и токенов; логи прокси настрой и чисти сам.

## Что решает человек до запуска

- **Юрист:** кто по закону владелец сайта, где должна стоять машина и храниться данные, какие кнопки входа можно показывать (по пересказу закона, Google и Telegram на российском сайте запрещены), нужно ли уведомление Роскомнадзора. До ответа все способы входа выключены.
- **Домен и машина:** 1 ядро, 512 МБ – 1 ГБ, 10 ГБ; место выбрать по опыту с `echo-probe` из Якутии.
- **Ключи:** приложения в Google Cloud, oauth.yandex.ru, BotFather (Login Widget).
- **Страница «что мы храним»** и политика конфиденциальности (нужна для экрана согласия Google).
- Куда уносить копии базы.
