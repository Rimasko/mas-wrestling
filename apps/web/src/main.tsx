import { RULES } from 'bout'
import { createRoot } from 'react-dom/client'
import { Account } from './account.ts'
import { Career } from './career.ts'
import { counter } from './counter.ts'
import { Game } from './game.ts'
import { connectRoom, parseRoomHash, savedRoom, tabStorage } from './net/online.ts'
import './ui/fonts.css'
import './style.css'
import './ui/screens.css'
import { App } from './ui/App.tsx'

const game = new Game()
counter.watch(game)
// Создаётся один раз вне React: строгий режим дважды засчитал бы брошенную схватку.
const career = new Career()
const account = new Account(career)
const url = new URL(location.href)
const login = url.searchParams.get('login')
// Итог входа показываем один раз: после перезагрузки он бы врал.
if (login) {
  url.searchParams.delete('login')
  history.replaceState(null, '', url)
}
void account.init(login)
if (import.meta.env.DEV) {
  Object.assign(window, { __mas: { state: () => game.getSnapshot().bout, setSeed: (n: number) => game.setSeed(n), game, rules: RULES } })
}
// Перезагрузили страницу из комнаты: входим обратно до сцены и моделей — сервер держит место
// всего 10 секунд, а они на слабом телефоне могут занять главный поток дольше.
const invite = parseRoomHash(location.hash)
const saved = invite && savedRoom(invite.room, tabStorage())
const resumed = saved ? connectRoom(game, saved.room, saved.fighter) : null
const root = createRoot(document.getElementById('root')!, {
  // Экран пропал целиком. Свой обработчик заменяет вывод React, поэтому в консоль пишем сами.
  onUncaughtError: (error, { componentStack }) => {
    counter.crashed()
    console.error(error, componentStack)
  },
})
const render = () => root.render(<App game={game} career={career} account={account} resumed={resumed} />)
if (resumed) void Promise.race([resumed.settled, new Promise((done) => setTimeout(done, 3000))]).then(render)
else render()
