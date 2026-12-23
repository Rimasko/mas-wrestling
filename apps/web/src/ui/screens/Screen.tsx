import type { ReactNode } from 'react'

/** Полноэкранная страница меню: шапка с «Назад», содержимое по центру, изморозь по краю. */
export function Screen({ name, title, onBack, children }: { name: string; title?: string; onBack?: () => void; children: ReactNode }) {
  return (
    <div className={`screen sheet ${name}`}>
      <div className="content">
        {title && (
          <header className="head">
            {onBack && <button className="btn back" onClick={onBack}>‹ Назад</button>}
            <h2>{title}</h2>
          </header>
        )}
        {children}
      </div>
    </div>
  )
}
