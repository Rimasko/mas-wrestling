import { useEffect, useRef, useState } from 'react'
import { counter } from '../counter.ts'
import type { Snapshot } from '../game.ts'
import type { ArenaId } from '../scene/arenas/index.ts'
import { drawCard, victory } from '../share/card.ts'
import { createSharer } from '../share/send.ts'

interface Card {
  file: File
  url: string
}

export interface ShareFlow {
  /** Для кнопки на экране итога: `null` — картинка ещё рисуется, `undefined` — делиться нечем. */
  share: (() => void) | null | undefined
  /** Лист с картинкой там, где системного «Поделиться» нет. */
  sheet: Card | null
  close(): void
}

/** Картинка победы: рисуется заранее, пока игрок смотрит на итог. */
export function useShare(snapshot: Snapshot, o: {
  /** Есть чем делиться. */
  won: boolean
  /** Обогнали вызов: одна схватка, поединок не кончен. */
  outran: boolean
  arena: ArenaId
  name: string
}): ShareFlow {
  const [card, setCard] = useState<Card | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!o.won) return
    let live = true
    const { card, url } = victory(snapshot, {
      arena: o.arena, name: o.name, base: location.href.split(/[?#]/)[0]!, host: location.host,
    }, o.outran)!
    void drawCard(card).then(
      (blob) => { if (live) setCard({ file: new File([blob], 'mas.png', { type: 'image/png' }), url }) },
      () => {}, // Не нарисовалась — место под кнопку так и останется пустым.
    )
    return () => {
      live = false
      setCard(null)
      setOpen(false)
    }
  }, [o.won])
  const shown = useRef(card)
  shown.current = card
  const [sharer] = useState(() => createSharer<Card>(() => shown.current, () => counter.shared(), () => setOpen(true)))
  return {
    share: !o.won ? undefined : card ? () => sharer(card) : null,
    sheet: open ? card : null,
    close: () => setOpen(false),
  }
}
