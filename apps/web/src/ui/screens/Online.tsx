import { useEffect, useRef, useState } from 'react'
import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import type { Quality } from 'net'
import { openRooms } from '../../api.ts'
import type { OpenRoom } from '../../api.ts'
import type { Invite, OnlineState } from '../../net/online.ts'
import { FighterInfo } from '../FighterCard.tsx'
import { FighterGrid } from '../FighterGrid.tsx'
import { NameField } from '../NameField.tsx'
import { access } from '../roster.ts'
import { Screen } from './Screen.tsx'

export const QUALITY_TEXT: Record<Quality, string> = {
  unknown: 'Связь: проверяем', good: 'Связь хорошая', weak: 'Связь слабая', bad: 'Связь плохая', waiting: 'Нет данных соперника', offline: 'Нет связи',
}

export function errorText(code: string): string {
  return {
    version: 'У соперника другая версия игры. Обновите страницу у обоих.',
    full: 'В комнате уже двое.',
    not_found: 'Комнаты нет: ссылка устарела.',
    fighter: 'Соперник играет в другой группе. Выбери бойца из неё.',
    peer_gone: 'Соперник вышел из комнаты.',
    expired: 'Комната закрылась по времени.',
    rate: 'Слишком много запросов. Подожди минуту.',
    busy: 'На сервере нет свободных комнат.',
  }[code] ?? 'Связь с сервером потеряна.'
}

const REFRESH = 4000

/** `null` — список ещё не пришёл или сервер не ответил. Скрытая вкладка сервер не спрашивает. */
function useOpenRooms(on: boolean): OpenRoom[] | null {
  const [rooms, setRooms] = useState<OpenRoom[] | null>(null)
  useEffect(() => {
    if (!on) return
    let alive = true
    const load = () => {
      if (!document.hidden) void openRooms().then((r) => { if (alive) setRooms(r) }, () => { if (alive) setRooms(null) })
    }
    load()
    const timer = setInterval(load, REFRESH)
    document.addEventListener('visibilitychange', load)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [on])
  return rooms
}

const waitText = (seconds: number) => (seconds < 60 ? 'только что' : `ждёт ${Math.floor(seconds / 60)} мин`)

/** Перед комнатой: выбрать, кем играть, и создать комнату или войти в открытую. По приглашению — только бойцы его группы. */
export function OnlineSelect({ invite, preferred, unlocked, beaten, error, busy, open, setOpen, name, setName, onStart, onBack }: {
  invite: Invite | null
  preferred: FighterId
  unlocked: readonly FighterId[]
  /** Побеждённые: часть из них ещё ждёт входа. */
  beaten: readonly FighterId[]
  error: string | null
  busy: boolean
  /** Новая комната видна всем. */
  open: boolean
  setOpen: (open: boolean) => void
  name: string
  /** Нет у вошедшего: его имя меняется в настройках. */
  setName?: (name: string) => void
  /** С комнатой из списка или без неё — в приглашённую либо новую. */
  onStart: (fighter: FighterId, target?: Invite) => void
  onBack: () => void
}) {
  const fits = (id: FighterId) => !invite || FIGHTERS[id].division === invite.division
  const [chosen, setChosen] = useState(() => (access(preferred, unlocked) === 'ready' && fits(preferred) ? preferred : unlocked.find(fits)!))
  const { division } = FIGHTERS[chosen]
  const rooms = useOpenRooms(!invite)
  // Мужчины и женщины между собой не борются.
  const fitting = rooms?.filter((r) => FIGHTERS[r.fighter]?.division === division)
  return (
    <Screen name="online" title="Вдвоём по сети" onBack={onBack}>
      <div className="lounge">
        <FighterGrid chosen={chosen} state={(id) => (access(id, unlocked) === 'ready' && !fits(id) ? 'off' : access(id, unlocked, beaten))} onPick={setChosen} />
        {!invite && (
          <section className="rooms" aria-label="Открытые комнаты">
            <small>Ждут соперника</small>
            {fitting?.length ? (
              <ul>
                {fitting.map((r) => (
                  <li key={r.room}>
                    <span><b>{r.name || FIGHTERS[r.fighter].name}</b> {r.name && `${FIGHTERS[r.fighter].name}, `}{waitText(r.waiting)}</span>
                    <button className="btn" disabled={busy} aria-label={`Играть: ${r.name || FIGHTERS[r.fighter].name}`} onClick={() => onStart(chosen, { room: r.room, division })}>Играть</button>
                  </li>
                ))}
              </ul>
            ) : <p>{rooms ? 'Пока никого. Создай открытую комнату, и соперник найдёт её здесь.' : 'Ищем комнаты…'}</p>}
          </section>
        )}
      </div>
      {error && <p className="lead" role="alert">{errorText(error)}</p>}
      <div className="row create">
        {setName ? <NameField name={name} setName={setName} /> : <b className="name">{name}</b>}
        {!invite && (
          <div className="segmented" role="group" aria-label="Кто может войти">
            <button aria-pressed={!open} onClick={() => setOpen(false)}>По ссылке</button>
            <button aria-pressed={open} onClick={() => setOpen(true)}>Открытая</button>
          </div>
        )}
        <button className="btn primary wide" autoFocus disabled={busy} onClick={() => onStart(chosen)}>
          {invite ? 'Войти в комнату' : 'Создать комнату'}
        </button>
      </div>
    </Screen>
  )
}

/** Комната: ссылка, двое бойцов, готовность и качество связи. */
export function OnlineRoomScreen({ link, state, open, onReady, onLeave }: {
  link: string
  state: OnlineState
  /** Своя открытая комната: её видят все. */
  open: boolean
  onReady: () => void
  onLeave: () => void
}) {
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const [me, friend] = state.fighters
  // По http с телефона буфера обмена нет: остаётся выделить ссылку.
  const copy = () => {
    field.current!.select()
    void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {})
  }
  if (state.error) {
    return (
      <Screen name="online" title="Комната">
        <p className="lead" role="alert">{errorText(state.error)}</p>
        <button className="btn primary" autoFocus onClick={onLeave}>Назад</button>
      </Screen>
    )
  }
  return (
    <Screen name="online" title="Комната">
      <div className="invite">
        <input ref={field} readOnly value={link} aria-label="Ссылка для друга" onFocus={(e) => e.target.select()} />
        <button className="btn" onClick={copy}>{copied ? 'Скопировано' : 'Скопировать'}</button>
      </div>
      <div className="picker">
        <section className="card me" aria-label="Ты">
          <small className="role">Ты</small>
          <FighterInfo id={me} />
          <b className="state">{state.ready ? 'Готов' : 'Не готов'}</b>
        </section>
        <div className="middle">
          <p role="status">{state.stage === 'connecting' ? 'Соединяемся…' : state.stage === 'alone' ? open ? 'Комната в общем списке. Ждём соперника…' : 'Отправь ссылку другу' : QUALITY_TEXT[state.quality]}</p>
          {state.quality === 'bad' && <p className="note">Задержка большая: играть будет неприятно.</p>}
          <button className="btn primary wide" disabled={state.stage !== 'lobby' || state.ready} onClick={onReady}>Готов</button>
          <button className="btn" onClick={onLeave}>Выйти</button>
        </div>
        <section className="card opp" aria-label="Соперник">
          <small className="role">{state.peerName || 'Соперник'}</small>
          {friend ? <FighterInfo id={friend} /> : <p className="lead">ждём…</p>}
          {friend && <b className="state">{!state.peerOnline ? 'не на связи' : state.peerReady ? 'Готов' : 'выбирает'}</b>}
        </section>
      </div>
    </Screen>
  )
}
