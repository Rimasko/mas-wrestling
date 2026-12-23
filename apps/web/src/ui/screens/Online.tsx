import { useRef, useState } from 'react'
import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import type { Quality } from 'net'
import type { Invite, OnlineState } from '../../net/online.ts'
import { FighterInfo } from '../FighterCard.tsx'
import { FighterGrid } from '../FighterGrid.tsx'
import { access } from '../roster.ts'
import { Screen } from './Screen.tsx'

export const QUALITY_TEXT: Record<Quality, string> = {
  unknown: 'Связь: проверяем', good: 'Связь хорошая', weak: 'Связь слабая', bad: 'Связь плохая', waiting: 'Нет данных соперника', offline: 'Нет связи',
}

export function errorText(code: string): string {
  return {
    version: 'У друга другая версия игры. Обновите страницу у обоих.',
    full: 'В комнате уже двое.',
    not_found: 'Комнаты нет: ссылка устарела.',
    fighter: 'Друг играет в другой группе. Выбери бойца из неё.',
    peer_gone: 'Друг вышел из комнаты.',
    expired: 'Комната закрылась по времени.',
    rate: 'Слишком много запросов. Подожди минуту.',
    busy: 'На сервере нет свободных комнат.',
  }[code] ?? 'Связь с сервером потеряна.'
}

/** Перед комнатой: выбрать, кем играть. По приглашению — только из группы друга. */
export function OnlineSelect({ invite, preferred, unlocked, beaten, error, busy, onStart, onBack }: {
  invite: Invite | null
  preferred: FighterId
  unlocked: readonly FighterId[]
  /** Побеждённые: часть из них ещё ждёт входа. */
  beaten: readonly FighterId[]
  error: string | null
  busy: boolean
  onStart: (fighter: FighterId) => void
  onBack: () => void
}) {
  const fits = (id: FighterId) => !invite || FIGHTERS[id].division === invite.division
  const [chosen, setChosen] = useState(() => (access(preferred, unlocked) === 'ready' && fits(preferred) ? preferred : unlocked.find(fits)!))
  return (
    <Screen name="online" title="Вдвоём по сети" onBack={onBack}>
      <FighterGrid chosen={chosen} state={(id) => (access(id, unlocked) === 'ready' && !fits(id) ? 'off' : access(id, unlocked, beaten))} onPick={setChosen} />
      {error && <p className="lead" role="alert">{errorText(error)}</p>}
      <button className="btn primary wide" autoFocus disabled={busy} onClick={() => onStart(chosen)}>
        {invite ? 'Войти в комнату' : 'Создать комнату'}
      </button>
    </Screen>
  )
}

/** Комната: ссылка, двое бойцов, готовность и качество связи. */
export function OnlineRoomScreen({ link, state, onReady, onLeave }: {
  link: string
  state: OnlineState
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
          <p role="status">{state.stage === 'connecting' ? 'Соединяемся…' : state.stage === 'alone' ? 'Отправь ссылку другу' : QUALITY_TEXT[state.quality]}</p>
          {state.quality === 'bad' && <p className="note">Задержка большая: играть будет неприятно.</p>}
          <button className="btn primary wide" disabled={state.stage !== 'lobby' || state.ready} onClick={onReady}>Готов</button>
          <button className="btn" onClick={onLeave}>Выйти</button>
        </div>
        <section className="card opp" aria-label="Друг">
          <small className="role">Друг</small>
          {friend ? <FighterInfo id={friend} /> : <p className="lead">ждём…</p>}
          {friend && <b className="state">{!state.peerOnline ? 'не на связи' : state.peerReady ? 'Готов' : 'выбирает'}</b>}
        </section>
      </div>
    </Screen>
  )
}
