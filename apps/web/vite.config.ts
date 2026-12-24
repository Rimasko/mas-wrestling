import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { defineConfig } from 'vitest/config'
import type { ProxyOptions } from 'vite'

/**
 * Отпечаток исходников боя и протокола: сборки с разными числами развели бы бой, и в комнату они не сойдутся.
 * Меняется и от комментария; номер, который живёт дольше сборки, — `RULES` в packages/bout.
 */
function version(): string {
  const hash = createHash('sha256')
  for (const dir of ['../../packages/bout/src/', '../../packages/net/src/']) {
    const root = new URL(dir, import.meta.url)
    for (const file of readdirSync(root).filter((f) => f.endsWith('.ts')).sort()) hash.update(readFileSync(new URL(file, root)))
  }
  return hash.digest('hex').slice(0, 16)
}

/** Сервер Go при разработке. Без него отвечаем пустым 204, чтобы в консоли страницы не было ошибок. */
const server = (ws = false): ProxyOptions => ({
  target: `http://127.0.0.1:${process.env.MAS_API_PORT ?? 8787}`,
  ws,
  configure: (proxy) => {
    proxy.on('error', (_error, _req, res) => {
      if (!('writeHead' in res)) return void res.destroy()
      if (!res.headersSent) res.writeHead(204)
      res.end()
    })
  },
})

export default defineConfig(({ mode }) => ({
  base: './',
  assetsInclude: ['**/*.glb'],
  define: { __MAS_VERSION__: JSON.stringify(version()) },
  server: { proxy: { '/api': server(), '/ws': server(true) } },
  // `public/api/config` — пустой ответ для хостинга без сервера; в одном файле он не нужен.
  publicDir: mode === 'single' ? false : 'public',
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1200 },
  test: { environment: 'jsdom', include: ['test/**/*.test.ts'] },
}))
