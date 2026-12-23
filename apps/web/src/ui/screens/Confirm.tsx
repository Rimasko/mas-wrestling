import { tap } from '../tap.ts'

export interface Question {
  title: string
  text: string
  yes: string
  action: () => void
}

/** Переспрашиваем перед тем, что не отменить. Курсор стоит на отказе. */
export function Confirm({ question: { title, text, yes, action }, onClose }: { question: Question; onClose: () => void }) {
  return (
    <div className="screen sheet confirm" role="alertdialog" aria-label={title}>
      <h2>{title}</h2>
      <p className="lead">{text}</p>
      <div className="row">
        <button className="btn primary" autoFocus {...tap(onClose)}>Отмена</button>
        <button className="btn" {...tap(() => { onClose(); action() })}>{yes}</button>
      </div>
    </div>
  )
}
