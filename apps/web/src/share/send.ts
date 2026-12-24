/**
 * Нажатие «Поделиться». Пока карточка отправляется, повторные нажатия не считаются, а поздний отказ
 * не открывает запасной экран поверх уже другого итога.
 */
export function createSharer<C extends { file: File; url: string }>(
  current: () => C | null, started: () => void, fallback: () => void,
): (card: C) => void {
  let sending: C | null = null
  return (card) => {
    // Помним саму карточку: зависшая отправка прошлой не должна запирать кнопку новой.
    if (sending === card) return
    sending = card
    started()
    void send(card.file, card.url).then((sent) => {
      if (sending === card) sending = null
      if (sent === 'fallback' && current() === card) fallback()
    })
  }
}

/**
 * Системное «Поделиться» с картинкой. `navigator.share` живёт только в обработчике нажатия,
 * поэтому до него здесь нет ни одного `await`, а картинка приходит уже готовой.
 */
export async function send(file: File, url: string): Promise<'shared' | 'cancelled' | 'fallback'> {
  const data = { files: [file], url }
  try {
    if (!navigator.canShare?.(data)) return 'fallback'
    await navigator.share(data)
    return 'shared'
  } catch (error) {
    // Игрок сам закрыл меню: запасной экран был бы навязчивым.
    return error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'fallback'
  }
}
