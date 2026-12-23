import { createRoot } from 'react-dom/client'
import { Career } from './career.ts'
import { Game } from './game.ts'
import './ui/fonts.css'
import './style.css'
import './ui/screens.css'
import { App } from './ui/App.tsx'

const game = new Game()
// Создаётся один раз вне React: строгий режим дважды засчитал бы брошенную схватку.
const career = new Career()
if (import.meta.env.DEV) {
  Object.assign(window, { __mas: { state: () => game.getSnapshot().bout, setSeed: (n: number) => game.setSeed(n), game } })
}
createRoot(document.getElementById('root')!).render(<App game={game} career={career} />)
