/** Байты ассета по ссылке, которую дал Vite. */
export async function bytes(url: string): Promise<ArrayBuffer> {
  if (!url.startsWith('data:')) return (await fetch(url)).arrayBuffer()
  // В сборке одним файлом ассет лежит прямо в странице, а fetch там закрыт.
  const raw = atob(url.slice(url.indexOf(',') + 1))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer
}
