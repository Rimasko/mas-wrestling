import type { Game } from './game.ts'

/*
 * Счётчик событий: сколько новых людей открыли игру, сыграли и вернулись. Сервер хранит только
 * суммы, поэтому «не больше раза на браузер» помнит сам браузер. Любая неполадка выключает
 * счётчик молча: игре он мешать не должен.
 */
export const EVENTS = ['open', 'loaded', 'bout1_start', 'bout1_end', 'match1_end', 'bout2_start', 'return1', 'return7', 'share', 'challenge_open', 'desync', 'crash'] as const
export type CounterEvent = (typeof EVENTS)[number]

export interface CounterBody {
  /** Дата первого визита, ГГГГ-ММ-ДД. */
  cohort: string
  tag: string
  events: CounterEvent[]
}
export interface CounterDeps {
  storage: Storage | null
  now: () => Date
  /** `true` — сервер принял. */
  send: (body: CounterBody) => Promise<boolean>
}
export interface Counter {
  /** Начало визита; до него остальные методы молчат. */
  visit(from: string | null): void
  loaded(): void
  /** Нажали «Поделиться». */
  shared(): void
  /** Открыли вызов по ссылке. */
  challengeOpened(): void
  /** Бой по сети разошёлся на двух устройствах. */
  desynced(): void
  /** Игра сломалась. Уходит только сам факт, без текста ошибки. */
  crashed(): void
  /** Вкладку снова видно: за это время мог начаться новый день. */
  wake(): void
  watch(game: Pick<Game, 'onEvents' | 'subscribe' | 'getSnapshot'>): void
}

const KEY = 'mas.counter'
const TAG = /^[a-z0-9-]{1,32}$/
/** Когорты старше 61 дня сервер отклоняет: без своего, чуть меньшего, срока повторяли бы вечно. */
const MAX_AGE = 59

interface State {
  first: string
  tag: string
  done: CounterEvent[]
  sent: CounterEvent[]
}

const pad = (n: number) => String(n).padStart(2, '0')
/** Дата по календарю телефона: «вернулся на следующий день» — это его день, а не день по UTC. */
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Сколько календарных дней от `first` до сегодня; перевод часов на это не влияет. */
const age = (first: string, now: Date) => (Date.parse(day(now)) - Date.parse(first)) / 86_400_000

const known = (list: unknown): list is CounterEvent[] => Array.isArray(list) && list.every((e) => EVENTS.includes(e))

/** Бросает на мусоре в ключе: тогда счётчик выключается, а не считает человека заново. */
function parse(raw: string): State {
  const s = JSON.parse(raw) as State
  if (Number.isNaN(Date.parse(s.first)) || !(s.tag === '' || TAG.test(s.tag)) || !known(s.done) || !known(s.sent)) {
    throw new Error('bad counter')
  }
  return s
}

/** Игрок, который был до счётчика: по ключам игры видно, что он не новый. */
function played(storage: Storage): boolean {
  for (let i = 0; i < storage.length; i++) {
    if (storage.key(i)?.startsWith('mas.')) return true
  }
  return false
}

export function createCounter({ storage, now, send }: CounterDeps): Counter {
  let on = false
  let busy = false
  /** Пока шёл запрос, появилось что досылать. */
  let again = false

  /** Читаем каждый раз заново: вторая вкладка пишет в тот же ключ. */
  const read = () => parse(storage!.getItem(KEY)!)
  const write = (s: State) => storage!.setItem(KEY, JSON.stringify(s))

  /** Всё, что трогает хранилище, идёт через это: его отказ выключает счётчик. */
  function safely(fn: () => void): void {
    try {
      fn()
    } catch {
      on = false
    }
  }

  function add(...events: CounterEvent[]): void {
    if (!on) return
    safely(() => {
      const s = read()
      const fresh = events.filter((e) => !s.done.includes(e))
      if (fresh.length) {
        s.done.push(...fresh)
        write(s)
      }
      // Даже без нового: могло остаться недосланное.
      flush()
    })
  }

  /** Один запрос за раз, иначе одно событие посчиталось бы дважды. */
  function flush(): void {
    if (!on) return
    if (busy) {
      again = true
      return
    }
    safely(() => {
      const s = read()
      const events = s.done.filter((e) => !s.sent.includes(e))
      if (!events.length || age(s.first, now()) > MAX_AGE) return
      busy = true
      void send({ cohort: s.first, tag: s.tag, events })
        .catch(() => false)
        .then((ok) => {
          busy = false
          if (ok) {
            safely(() => {
              const next = read()
              next.sent = [...new Set([...next.sent, ...events])]
              write(next)
            })
          }
          // Без нового события после отказа не повторяем: сервер может лежать долго.
          if (again) {
            again = false
            flush()
          }
        })
    })
  }

  /** `open` и возврат по сегодняшней дате; уже посчитанное второй раз не уходит. */
  function check(): void {
    if (!on) return
    safely(() => {
      const days = age(read().first, now())
      add('open', ...(days === 1 ? ['return1' as const] : days === 7 ? ['return7' as const] : []))
    })
  }

  return {
    visit(from) {
      if (!storage) return
      safely(() => {
        if (storage.getItem(KEY) === null) {
          if (played(storage)) return
          write({ first: day(now()), tag: from && TAG.test(from) ? from : '', done: [], sent: [] })
        }
        read()
        on = true
        check()
      })
    },
    loaded: () => add('loaded'),
    shared: () => add('share'),
    challengeOpened: () => add('challenge_open'),
    desynced: () => add('desync'),
    crashed: () => add('crash'),
    wake: check,
    watch(game) {
      game.onEvents.add((e) => {
        if (!on) return
        if (e.type === 'end') add('bout1_end')
        else if (e.type === 'go' || e.type === 'falseStart') {
          safely(() => add(read().done.includes('bout1_end') ? 'bout2_start' : 'bout1_start'))
        }
      })
      game.subscribe(() => {
        const { screen, match, bout } = game.getSnapshot()
        // Сдача и обрыв связи посреди схватки — не доигранный поединок.
        if (screen !== 'menu' && match.over && bout.phase === 'over') add('match1_end')
      })
    },
  }
}

/**
 * Ошибка из файлов игры, а не из расширения браузера. Адреса сайта мало: встроенные браузеры вставляют в страницу
 * свои скрипты, и те падают с её адресом.
 */
export const isOwnError = (filename: string, origin: string): boolean =>
  filename.startsWith(`${origin}/`) && /^[^?#]+\.[jt]sx?($|\?)/.test(filename)

/** Достаёт метку и убирает `from` из адреса; null — параметра не было. */
export function takeTag(url: URL): string | null {
  const from = url.searchParams.get('from')
  if (from === null) return null
  url.searchParams.delete('from')
  return TAG.test(from) ? from : ''
}

/** Сборка одним файлом живёт без сервера: ей и хранилище не нужно. */
function ownStorage(): Storage | null {
  if (import.meta.env.MODE === 'single') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Счётчик этой вкладки. */
export const counter: Counter = createCounter({
  storage: ownStorage(),
  now: () => new Date(),
  send: async (body) => {
    try {
      const res = await fetch('api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        // Последнее событие часто случается перед самым закрытием вкладки.
        keepalive: true,
      })
      return res.status === 204
    } catch {
      return false
    }
  },
})
