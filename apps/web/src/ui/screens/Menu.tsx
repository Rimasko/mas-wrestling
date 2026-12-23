import { canFullscreen, toggleFullscreen, useFullscreen } from '../fullscreen.ts'
import { Snow } from '../Snow.tsx'

export interface MenuActions {
  /** Турнир, сеть и таблица появляются в меню, только когда им передан обработчик. */
  onContinue?: () => void
  onTournament?: () => void
  onFree: () => void
  onOnline?: () => void
  onLeaderboard?: () => void
  onSettings: () => void
  /** Есть, когда сервер умеет входить, а игрок ещё не вошёл. */
  onLogin?: () => void
  /** Что случилось, пока игрока не было. */
  notice?: string
}

export function Menu({ onContinue, onTournament, onFree, onOnline, onLeaderboard, onSettings, onLogin, notice }: MenuActions) {
  const full = useFullscreen()
  const items = [
    ['Продолжить турнир', onContinue],
    ['Турнир', onTournament],
    ['Свободный бой', onFree],
    ['Вдвоём по сети', onOnline],
    ['Таблица', onLeaderboard],
  ].filter((item): item is [string, () => void] => typeof item[1] === 'function')
  return (
    <div className="screen menu">
      <Snow />
      <div className="content">
        <h1>MAS</h1>
        <nav>
          {items.map(([label, action], i) => (
            <button key={label} className={i === 0 ? 'btn primary' : 'btn'} autoFocus={i === 0} onClick={action}>{label}</button>
          ))}
        </nav>
        {notice && <p className="notice" role="status">{notice}</p>}
        {onLogin && <button className="btn login" onClick={onLogin}>Вход</button>}
        {canFullscreen() && (
          <button className="btn gear full" aria-label={full ? 'Выйти из полного экрана' : 'На весь экран'} onClick={() => void toggleFullscreen()}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={full ? 'M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6' : 'M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6'} />
            </svg>
          </button>
        )}
        <button className="btn gear" aria-label="Настройки" onClick={onSettings}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="6.5" />
            <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22M5 5l2.4 2.4M16.6 16.6L19 19M19 5l-2.4 2.4M7.4 16.6L5 19" />
          </svg>
        </button>
      </div>
    </div>
  )
}
