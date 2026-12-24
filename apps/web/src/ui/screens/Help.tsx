import { Controls } from './Controls.tsx'
import { Screen } from './Screen.tsx'

export function Help({ single, onDone, onBack }: {
  /** Впереди вызов: в нём одна схватка. */
  single?: boolean
  onDone: () => void
  onBack: () => void
}) {
  return (
    <Screen name="first-help" title="Как бороться" onBack={onBack}>
      <p className="lead">Перетяни соперника, вырви мас или сбей его с баланса. Начинай по команде «Чэ!». {single ? 'Вызов — одна схватка.' : 'Бой до двух побед.'}</p>
      <Controls />
      <button className="btn primary wide" autoFocus onClick={onDone}>Понятно</button>
    </Screen>
  )
}
