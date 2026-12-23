import { useEffect, useRef } from 'react'
import type { ServerConfig } from '../../api.ts'
import { NameField } from '../NameField.tsx'
import { Screen } from './Screen.tsx'

interface GoogleId {
  initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void
  renderButton(parent: HTMLElement, options: object): void
}
declare global {
  interface Window { google?: { accounts: { id: GoogleId } } }
}

/** Кнопка Google рисуется их скриптом; грузим его, только когда этот вход включён на сервере. */
function Google({ clientId, onCredential }: { clientId: string; onCredential: (c: string) => void }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const draw = () => {
      const id = window.google?.accounts.id
      if (!id || !host.current) return
      id.initialize({ client_id: clientId, callback: (r) => onCredential(r.credential) })
      id.renderButton(host.current, { theme: 'filled_black', size: 'large' })
    }
    if (window.google) return draw()
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.onload = draw
    document.head.append(script)
  }, [clientId])
  return <div ref={host} />
}

/** Показываются только включённые на сервере способы входа. */
export function Login({ config, notice, name, setName, onGoogle, onDev, onPrivacy, onSkip }: {
  config: ServerConfig
  notice: string | null
  name: string
  setName: (name: string) => void
  onGoogle: (credential: string) => void
  onDev: () => void
  onPrivacy: () => void
  onSkip: () => void
}) {
  const has = (p: ServerConfig['providers'][number]) => config.providers.includes(p)
  const go = (name: string) => () => location.assign(`api/auth/${name}/start?consent=1`)
  return (
    <Screen name="login" title="Сохранить результат в таблице?">
      <NameField name={name} setName={setName} />
      <div className="row">
        {has('google') && <Google clientId={config.googleClientId!} onCredential={onGoogle} />}
        {has('yandex') && <button className="btn primary" onClick={go('yandex')}>Яндекс ID</button>}
        {has('telegram') && <button className="btn primary" onClick={go('telegram')}>Telegram</button>}
        {has('dev') && <button className="btn primary" onClick={onDev}>Вход для разработки</button>}
      </div>
      <p className="note">Входя, ты соглашаешься на хранение перечисленного на странице «Что мы храним».</p>
      {notice && <p className="note" role="status">{notice}</p>}
      <div className="row">
        <button className="btn" autoFocus onClick={onSkip}>Не сейчас</button>
        <button className="btn" onClick={onPrivacy}>Что мы храним</button>
      </div>
    </Screen>
  )
}
