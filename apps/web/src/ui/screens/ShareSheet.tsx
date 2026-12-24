import { useEffect, useState } from 'react'

/** Запасной путь, когда браузер не отдаёт файлы через «Поделиться»: картинку сохраняют пальцем. */
export function ShareSheet({ image, url, onClose }: { image: Blob; url: string; onClose: () => void }) {
  const [src, setSrc] = useState('')
  const [copy, setCopy] = useState<'idle' | 'done' | 'manual'>('idle')
  useEffect(() => {
    const next = URL.createObjectURL(image)
    setSrc(next)
    return () => URL.revokeObjectURL(next)
  }, [image])
  // Без HTTPS и во встроенных браузерах буфера нет: показываем ссылку, чтобы её скопировали руками.
  const copyLink = () => {
    if (!navigator.clipboard) return setCopy('manual')
    void navigator.clipboard.writeText(url).then(() => setCopy('done'), () => setCopy('manual'))
  }
  return (
    <div className="sheet solid share">
      {src && <img src={src} alt="Карточка победы" />}
      <p className="note">Удерживай, чтобы сохранить</p>
      {copy === 'manual' && <div className="invite"><input readOnly value={url} aria-label="Ссылка" onFocus={(e) => e.target.select()} /></div>}
      <div className="row">
        <button className="btn primary" autoFocus onClick={copyLink}>{copy === 'done' ? 'Скопировано' : 'Скопировать ссылку'}</button>
        <button className="btn" onClick={onClose}>Закрыть</button>
      </div>
    </div>
  )
}
