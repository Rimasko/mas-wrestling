import { syncRequest } from 'tournament'
import type { SyncRequest } from 'tournament'
import * as api from './api.ts'
import type { Me, ServerConfig } from './api.ts'
import type { Career } from './career.ts'

/** Пометка «входили»: без неё не спрашиваем «кто я», иначе браузер пишет 401 в консоль каждому гостю. */
const SIGNED_KEY = 'mas.signedIn'
/** Сервер берёт не больше 100 турниров и 64 КБ за раз; запас — на unlocked и незаконченный. */
const BATCH = 100
const BATCH_BYTES = 48_000

/** Делит перенос на посильные запросы; повтор на сервере безопасен. */
export function syncBatches({ tournaments, ...rest }: SyncRequest): SyncRequest[] {
  const batches: SyncRequest[] = [{ ...rest, tournaments: [] }]
  let size = 0
  for (const t of tournaments) {
    const bytes = JSON.stringify(t).length
    let batch = batches[batches.length - 1]
    if (batch.tournaments.length >= BATCH || (batch.tournaments.length > 0 && size + bytes > BATCH_BYTES)) {
      batch = { ...rest, tournaments: [] }
      batches.push(batch)
      size = 0
    }
    batch.tournaments.push(t)
    size += bytes
  }
  return batches
}

export interface AccountState {
  /** `null` — сервера нет. */
  config: ServerConfig | null
  me: Me | null
  /** Что сказать игроку: итог входа или переноса. */
  notice: string | null
}

const LOGIN_NOTES: Record<string, string> = {
  ok: 'Вход выполнен.',
  consent: 'Без согласия аккаунт не заводится.',
  error: 'Войти не получилось. Попробуй ещё раз.',
}

export class Account {
  private state: AccountState = { config: null, me: null, notice: null }
  private listeners = new Set<() => void>()
  private syncing: Promise<void> | null = null
  /** История в этом запуске больше не нужна: уже сверена или прогресс стёрли, и она вернула бы его в ту же секунду. */
  private checked = false

  constructor(private career: Career) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getSnapshot = () => this.state

  /** `login` — параметр `?login=` после возвращения от провайдера. */
  async init(login: string | null): Promise<void> {
    const config = await api.getConfig()
    this.set({ config, notice: login ? LOGIN_NOTES[login] ?? null : null })
    if (config?.providers.length && (login === 'ok' || this.signed())) await this.refresh()
  }

  devLogin(): Promise<void> {
    return this.enter(api.devLogin(this.career.getSnapshot().progress.deviceId))
  }
  googleLogin(credential: string): Promise<void> {
    return this.enter(api.googleLogin(credential))
  }

  private async enter(request: Promise<void>): Promise<void> {
    try {
      await request
      await this.refresh()
    } catch {
      this.set({ notice: LOGIN_NOTES.error })
    }
  }

  private async refresh(): Promise<void> {
    try {
      const me = await api.getMe()
      this.mark(true)
      this.checked = false
      this.set({ me })
    } catch (error) {
      // Сеть могла пропасть — тогда пометку оставляем и спросим при следующем запуске.
      if (error instanceof api.ApiError && error.status === 401) this.mark(false)
    }
  }

  /** Перенос прогресса. Вызовы, пришедшие во время переноса, ждут его и повторяют со свежими записями. */
  async sync(): Promise<void> {
    while (this.syncing) await this.syncing
    this.syncing = this.push().finally(() => { this.syncing = null })
    return this.syncing
  }

  private async push(): Promise<void> {
    const { me } = this.state
    if (!me) return
    const request = syncRequest(this.career.getSnapshot().progress, me.id)
    if (!request) return this.set({ notice: 'Записи на этом устройстве принадлежат другому аккаунту и не отправляются.' })
    try {
      let accepted = 0
      let total = 0
      for (const batch of syncBatches(request)) {
        const response = await api.sync(batch)
        this.career.merge(response, me.id)
        accepted += response.accepted.length
        total = response.total ?? 0
      }
      if (!this.checked && (total <= accepted || await this.pull(me.id))) this.checked = true
    } catch {
      // Нет сети или сервер занят: повторим при следующем запуске, по id ничего не удвоится.
      this.set({ notice: 'Прогресс пока не отправлен: попробуем позже.' })
    }
  }

  /** Забирает турниры с других устройств. `false` — не все: доберём при следующем переносе. */
  private async pull(accountId: string): Promise<boolean> {
    const list: unknown[] = []
    let after: string | null = null
    try {
      do {
        const page = await api.history(after)
        // Пока ждали, могли выйти или сменить аккаунт.
        if (this.state.me?.id !== accountId) return false
        list.push(...page.tournaments)
        after = page.next
      } while (after !== null)
      return true
    } catch {
      return false
    } finally {
      // Разом, а не по странице: каждая запись прогресса начинает новый перенос.
      if (!this.checked && this.state.me?.id === accountId) this.career.addHistory(list, accountId)
    }
  }

  /** «Стереть прогресс»: записи аккаунта вернутся при следующем запуске, не раньше. */
  erase(): void {
    this.checked = true
    this.career.erase()
  }

  /** Текст ошибки или `null`. */
  async rename(nickname: string): Promise<string | null> {
    try {
      this.set({ me: await api.rename(nickname) })
      return null
    } catch (error) {
      return error instanceof api.ApiError && error.code === 'nickname' ? 'Имя — от 2 до 20 знаков.' : 'Не получилось сохранить.'
    }
  }

  logout(): Promise<void> {
    return this.leave(api.logout(), 'Ты вышел из аккаунта.')
  }
  remove(): Promise<void> {
    return this.leave(api.deleteMe().then(() => this.career.disown()), 'Аккаунт и всё сохранённое на сервере удалены.')
  }

  private async leave(request: Promise<void>, notice: string): Promise<void> {
    try {
      await request
      this.mark(false)
      this.set({ me: null, notice })
    } catch {
      this.set({ notice: 'Не получилось: нет связи с сервером.' })
    }
  }

  private signed(): boolean {
    try { return localStorage.getItem(SIGNED_KEY) === '1' } catch { return false }
  }
  private mark(on: boolean): void {
    try {
      if (on) localStorage.setItem(SIGNED_KEY, '1')
      else localStorage.removeItem(SIGNED_KEY)
    } catch { /* без хранилища после перезагрузки придётся войти снова */ }
  }

  private set(patch: Partial<AccountState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.listeners) fn()
  }
}
