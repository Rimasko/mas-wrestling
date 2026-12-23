import { tap } from '../tap.ts'

export function Pause({ onResume, onSettings, onSurrender }: { onResume: () => void; onSettings: () => void; onSurrender: () => void }) {
  return (
    <div className="screen sheet pause-menu">
      <h2>Пауза</h2>
      <div className="row">
        <button className="btn primary" autoFocus {...tap(onResume)}>Продолжить</button>
        <button className="btn" {...tap(onSettings)}>Настройки</button>
        <button className="btn" {...tap(onSurrender)}>Сдаться</button>
      </div>
    </div>
  )
}
