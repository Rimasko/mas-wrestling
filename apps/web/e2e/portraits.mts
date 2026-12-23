// Переснимает портреты бойцов в src/assets/portrait. Нужен сервер разработки на 5199.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const out = new URL('../src/assets/portrait/', import.meta.url)
mkdirSync(out, { recursive: true })
// Без файла Vite не отдаст roster.ts, а у нового бойца снимка ещё нет: на время съёмки кладём пустой.
const roster = readFileSync(new URL('../src/scene/roster.ts', import.meta.url), 'utf8')
for (const [, name] of roster.matchAll(/assets\/portrait\/(\w+\.webp)/g)) {
  if (!existsSync(new URL(name, out))) writeFileSync(new URL(name, out), '')
}
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const p = await b.newPage()
// Пустая страница: сама игра здесь не нужна, только её модули.
await p.route('**/portraits', (r) => r.fulfill({ contentType: 'text/html', body: '' }))
await p.goto('http://localhost:5199/portraits')
const shots = await p.evaluate(`(async () => {
  const { openStudio } = await import('/src/scene/portrait.ts')
  const { ROSTER } = await import('/src/scene/roster.ts')
  const studio = openStudio()
  const all = {}
  for (const id of Object.keys(ROSTER)) all[id] = await studio.shoot(id)
  studio.close()
  return all
})()`) as Record<string, string>
for (const [id, url] of Object.entries(shots)) {
  const file = Buffer.from(url.split(',')[1], 'base64')
  writeFileSync(new URL(`${id}.webp`, out), file)
  console.log(id, file.length)
}
await b.close()
