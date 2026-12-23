import type { Quality } from '../../scene/view.ts'
import { tap } from '../tap.ts'
import { Controls } from './Controls.tsx'
import { Screen } from './Screen.tsx'

export interface SettingsProps {
  quality: Quality
  toggleQuality: () => void
  sound: boolean
  toggleSound: () => void
  onBack: () => void
}

// Музыки в игре нет, поэтому и переключателя нет. «Стереть прогресс» появится вместе с прогрессом.
export function Settings({ quality, toggleQuality, sound, toggleSound, onBack }: SettingsProps) {
  return (
    <Screen name="settings" title="Настройки" onBack={onBack}>
      <div className="row">
        <button className="btn" autoFocus {...tap(toggleQuality)}>Графика: {quality === 'high' ? 'полная' : 'простая'}</button>
        {/* Прямо из обработчика касания: позже браузер может не дать завести звук. */}
        <button className="btn" {...tap(toggleSound)}>Звук: {sound ? 'включён' : 'выключен'}</button>
      </div>
      <h3>Управление</h3>
      <Controls />
    </Screen>
  )
}
