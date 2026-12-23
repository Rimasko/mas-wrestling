import { createRoot } from 'react-dom/client'
import { Game } from './game.ts'
import './ui/fonts.css'
import './style.css'
import './ui/screens.css'
import { App } from './ui/App.tsx'

const game = new Game()
if (import.meta.env.DEV) {
  Object.assign(window, { __mas: { state: () => game.getSnapshot().bout, setSeed: (n: number) => game.setSeed(n), game } })
}
createRoot(document.getElementById('root')!).render(<App game={game} />)
