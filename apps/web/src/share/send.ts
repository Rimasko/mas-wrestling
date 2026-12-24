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
