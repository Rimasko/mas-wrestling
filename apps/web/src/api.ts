import type { Division, FighterId, Level } from 'bout'
import type { SyncRequest, SyncResponse } from 'tournament'

/*
 * Запросы к серверу Go. Адреса относительные: сайт и сервер на одном домене, а статическая сборка
 * может лежать в подкаталоге. Без сервера игра обязана работать молча.
 */
export type Provider = 'google' | 'yandex' | 'telegram' | 'dev'
export interface ServerConfig {
  providers: Provider[]
  googleClientId?: string
}
export interface Me {
  id: string
  nickname: string
  providers: string[]
}
export interface LeaderRow {
  place: number
  nickname: string
  fighter: FighterId
  level: Level
  score: number
  finishedAt: number
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code)
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null) as { error?: string } | null
  if (!res.ok || data === null) throw new ApiError(res.status, data?.error ?? 'bad_reply')
  return data as T
}

/** `null` — сервера нет: сборка одним файлом, статический хостинг или не запущенный Go. */
export async function getConfig(): Promise<ServerConfig | null> {
  if (import.meta.env.MODE === 'single') return null
  try {
    const config = await call<ServerConfig | undefined>('GET', 'api/config')
    return Array.isArray(config?.providers) ? config : null
  } catch {
    return null
  }
}

export const getMe = () => call<Me>('GET', 'api/me')
export const rename = (nickname: string) => call<Me>('PATCH', 'api/me', { nickname })
export const deleteMe = () => call<void>('DELETE', 'api/me')
export const logout = () => call<void>('POST', 'api/logout')
export const sync = (request: SyncRequest) => call<SyncResponse>('POST', 'api/sync', request)
/** Законченные турниры аккаунта, старые первыми. Разбирает их `addHistory`: сервер может быть новее нас. */
export const history = (after: string | null) =>
  call<{ tournaments: unknown[]; next: string | null }>('GET', `api/tournaments${after === null ? '' : `?after=${encodeURIComponent(after)}`}`)
export const googleLogin = (credential: string) => call<void>('POST', 'api/auth/google', { credential, consent: true })
export const devLogin = (subject: string) => call<void>('POST', 'api/auth/dev', { subject, consent: true })
export interface OpenRoom {
  room: string
  fighter: FighterId
  name: string
  /** Сколько секунд ждёт соперника. */
  waiting: number
}
export const createRoom = async (open: boolean) => (await call<{ room: string }>('POST', 'api/rooms', { public: open })).room
/** Открытые комнаты той же сборки: с другой бой не сойдётся. */
export const openRooms = async () => (await call<{ rooms: OpenRoom[] }>('GET', `api/rooms?version=${__MAS_VERSION__}`)).rooms
export const leaderboard = async (board: 'best' | 'winners', division: Division) =>
  (await call<{ rows: LeaderRow[] }>('GET', `api/leaderboard?board=${board}&division=${division}`)).rows
