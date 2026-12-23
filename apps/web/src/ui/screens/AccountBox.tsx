import { useState } from 'react'
import type { Me } from '../../api.ts'

/** Раздел настроек вошедшего: имя в таблице, выход и удаление. */
export function AccountBox({ me, onRename, onLogout, onRemove }: {
  me: Me
  onRename: (name: string) => Promise<string | null>
  onLogout: () => void
  onRemove: () => void
}) {
  const [name, setName] = useState(me.nickname)
  const [result, setResult] = useState('')
  return (
    <>
      <h3>Аккаунт</h3>
      <form className="invite" onSubmit={(e) => {
        e.preventDefault()
        void onRename(name).then((error) => setResult(error ?? 'Имя сохранено.'))
      }}>
        <input value={name} maxLength={20} aria-label="Имя в таблице" onChange={(e) => setName(e.target.value)} />
        <button className="btn" type="submit">Сохранить</button>
      </form>
      {result && <p className="note" role="status">{result}</p>}
      <div className="row">
        <button className="btn" onClick={onLogout}>Выйти из аккаунта</button>
        <button className="btn" onClick={onRemove}>Удалить аккаунт</button>
      </div>
    </>
  )
}
