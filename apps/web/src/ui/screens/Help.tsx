import { Controls } from './Controls.tsx'
import { Screen } from './Screen.tsx'

export function Help({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  return (
    <Screen name="first-help" title="Как бороться" onBack={onBack}>
      <p className="lead">Перетяни соперника, вырви мас или сбей его с баланса. Начинай по команде «Чэ!». Бой до двух побед.</p>
      <Controls />
      <button className="btn primary wide" autoFocus onClick={onDone}>Понятно</button>
    </Screen>
  )
}
