import type { ReactNode } from 'react'
import type { Quality } from '../../scene/view.ts'
import { canFullscreen, needsHomeScreen, toggleFullscreen, useFullscreen } from '../fullscreen.ts'
import { tap } from '../tap.ts'
import { Controls } from './Controls.tsx'
import { Screen } from './Screen.tsx'

export interface SettingsProps {
  quality: Quality
  toggleQuality: () => void
  sound: boolean
  toggleSound: () => void
  /** Нет в паузе: стирать прогресс посреди поединка нечем оправдать. */
  onErase?: () => void
  /** Аккаунт и «что мы храним» — только при доступном сервере. */
  account?: ReactNode
  onBack: () => void
}

// Музыки в игре нет, поэтому и переключателя нет.
export function Settings({ quality, toggleQuality, sound, toggleSound, onErase, account, onBack }: SettingsProps) {
  const full = useFullscreen()
  return (
    <Screen name="settings" title="Настройки" onBack={onBack}>
      <div className="row">
        <button className="btn" autoFocus {...tap(toggleQuality)}>Графика: {quality === 'high' ? 'полная' : 'простая'}</button>
        {/* Прямо из обработчика касания: позже браузер может не дать завести звук. */}
        <button className="btn" {...tap(toggleSound)}>Звук: {sound ? 'включён' : 'выключен'}</button>
        {canFullscreen() && <button className="btn" {...tap(() => void toggleFullscreen())}>Полный экран: {full ? 'включён' : 'выключен'}</button>}
        {onErase && <button className="btn" onClick={onErase}>Стереть прогресс</button>}
      </div>
      {needsHomeScreen() && <p className="lead">Чтобы играть без полос браузера, нажми «Поделиться» → «На экран „Домой“» и открой игру оттуда.</p>}
      {account}
      <h3>Управление</h3>
      <Controls />
    </Screen>
  )
}
