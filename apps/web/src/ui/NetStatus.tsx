import type { OnlineState } from '../net/online.ts'
import { QUALITY_TEXT } from './screens/Online.tsx'

/** Значок связи в сетевом бою и «Ждём соперника», пока бой замер. Нажатия не перехватывает. */
export function NetStatus({ state }: { state: OnlineState }) {
  const stuck = state.waiting || state.quality === 'waiting' || state.quality === 'offline'
  return (
    <>
      <p className={`net ${state.quality}`}>{QUALITY_TEXT[state.quality]}</p>
      {stuck && <p className="net-wait" role="status">{state.quality === 'offline' ? 'Восстанавливаем связь…' : 'Ждём соперника'}</p>}
    </>
  )
}
