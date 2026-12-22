import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { BoutState, EndReason, Level, MatchState } from 'bout'
import type { Game } from '../game.ts'
import { bindKeyboard } from '../input/keyboard.ts'
import { createBoutView } from '../scene/view.ts'
import { Hud } from './Hud.tsx'
import { Pad } from './Pad.tsx'
import { tap } from './tap.ts'

const LEVELS: [Level, string][] = [['easy', 'Лёгкий'], ['normal', 'Средний'], ['hard', 'Сильный']]
const PORTRAIT = '(orientation: portrait) and (max-width: 640px)'

const WIN: Record<EndReason, string> = {
  pulled: 'Ты перетянул соперника через доску.',
  torn: 'Ты вырвал мас у него из рук.',
  fell: 'Соперник потерял баланс и упал.',
  warnings: 'У соперника второе предупреждение.',
  time: '',
}
const LOSE: Record<EndReason, string> = {
  pulled: 'Тебя перетянули через доску. Береги силы: усталый тянет слабее.',
  torn: 'Мас вырвали из рук. Рывок опаснее всего, когда ты шагаешь.',
  fell: 'Ты потерял баланс. Когда соперник уходит вбок, догоняй его шагами.',
  warnings: 'Второе предупреждение. Начинай только после «Чэ!».',
  time: '',
}

function Menu({ game, level }: { game: Game; level: Level }) {
  return (
    <div className="sheet menu">
      <h1>MAS</h1>
      <p className="lead">Перетяни соперника, вырви мас или сбей его с баланса. Начинай по команде «Чэ!». Бой до двух побед.</p>
      <div className="levels" role="group" aria-label="Соперник">
        {LEVELS.map(([id, label]) => (
          <button key={id} className={id === level ? 'primary' : ''} onClick={() => game.start(id)}>{label}</button>
        ))}
      </div>
      <dl className="help">
        <div><dt>◀ ▶ <kbd>A</kbd><kbd>D</kbd></dt><dd>Шаг. Быстрые тапы — бег. Уйди вбок, и тяга станет сильнее.</dd></div>
        <div><dt>Тяга <kbd>J</kbd></dt><dd>Держи, чтобы тянуть. Тратит силы.</dd></div>
        <div><dt>Рывок <kbd>K</kbd></dt><dd>Бьёт по хвату. Лови момент, когда соперник шагает.</dd></div>
        <div><dt>Упор <kbd>L</kbd></dt><dd>Гасит рывок и возвращает силы.</dd></div>
      </dl>
    </div>
  )
}

function Result({ game, match, bout }: { game: Game; match: MatchState; bout: BoutState }) {
  const { winner } = bout
  const reason = bout.reason!
  const title = match.over
    ? match.winner === 0 ? 'Поединок твой!' : match.winner === 1 ? 'Поединок проигран' : 'Ничья в поединке'
    : winner === 0 ? 'Схватка твоя' : winner === 1 ? 'Схватка проиграна' : 'Никто не победил'
  const text = winner === 0 ? WIN[reason] : winner === 1 ? LOSE[reason] : reason === 'time' ? 'Время вышло, проиграли оба.' : 'Оба проиграли в одно мгновение.'
  return (
    <div className="sheet">
      <h2>{title}</h2>
      <p className="score">{match.score[0]} : {match.score[1]}</p>
      <p className="lead">{text}</p>
      <div className="levels">
        <button className="primary" autoFocus {...tap(() => (match.over ? game.start() : game.nextBout()))}>
          {match.over ? 'Ещё раз' : 'Дальше'}
        </button>
        <button {...tap(() => game.toMenu())}>Меню</button>
      </div>
    </div>
  )
}

export function App({ game }: { game: Game }) {
  const { screen, paused, level, match, bout } = useSyncExternalStore(game.subscribe, game.getSnapshot)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const [portrait, setPortrait] = useState(() => matchMedia(PORTRAIT).matches)

  useEffect(() => {
    let view: ReturnType<typeof createBoutView>
    try {
      view = createBoutView(canvas.current!)
    } catch (error) {
      console.error(error)
      setFailed(true)
      return
    }
    game.onFrame = (s, dt) => view.update(s, dt)
    game.onEvents.add(view.onEvent)
    const resize = () => view.resize(window.innerWidth, window.innerHeight)
    resize()
    window.addEventListener('resize', resize)
    let raf = requestAnimationFrame(function frame(now) {
      game.loop.frame(now)
      raf = requestAnimationFrame(frame)
    })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      game.onFrame = null
      game.onEvents.delete(view.onEvent)
      view.dispose()
    }
  }, [game])

  useEffect(() => bindKeyboard(window, game.input), [game])
  useEffect(() => {
    const hide = () => { if (document.hidden) game.pause() }
    const esc = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' || e.repeat) return
      if (game.getSnapshot().paused) game.resume()
      else game.pause()
    }
    const query = matchMedia(PORTRAIT)
    const turn = () => {
      setPortrait(query.matches)
      if (query.matches) game.pause()
    }
    const blur = () => game.pause()
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('blur', blur)
    window.addEventListener('keydown', esc)
    query.addEventListener('change', turn)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('blur', blur)
      window.removeEventListener('keydown', esc)
      query.removeEventListener('change', turn)
    }
  }, [game])

  return (
    <main>
      <canvas ref={canvas} />
      {screen !== 'menu' && <Hud game={game} match={match} bout={bout} />}
      {screen === 'bout' && !paused && <Pad game={game} />}
      {screen === 'menu' && <Menu game={game} level={level} />}
      {screen === 'result' && <Result game={game} match={match} bout={bout} />}
      {paused && (
        <div className="sheet">
          <h2>Пауза</h2>
          <div className="levels">
            <button className="primary" {...tap(() => game.resume())}>Продолжить</button>
            <button onClick={() => { game.resume(); game.toMenu() }}>Меню</button>
          </div>
        </div>
      )}
      {portrait && <div className="sheet solid"><h2>Поверните телефон</h2><p className="lead">Игра идёт горизонтально.</p></div>}
      {failed && <div className="sheet solid"><h2>3D не запустилось</h2><p className="lead">Включите аппаратное ускорение или откройте игру в другом браузере.</p></div>}
    </main>
  )
}
