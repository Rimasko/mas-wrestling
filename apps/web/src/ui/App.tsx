import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { BoutState, EndReason, Level, MatchState } from 'bout'
import { createMixer } from '../audio/mixer.ts'
import type { Mixer } from '../audio/mixer.ts'
import { createSoundtrack } from '../audio/soundtrack.ts'
import type { Soundtrack } from '../audio/soundtrack.ts'
import type { Game } from '../game.ts'
import { bindKeyboard } from '../input/keyboard.ts'
import { ARENAS } from '../scene/arenas/index.ts'
import type { ArenaId } from '../scene/arenas/index.ts'
import { createBoutView } from '../scene/view.ts'
import type { BoutView, Quality } from '../scene/view.ts'
import { Hud } from './Hud.tsx'
import { Pad } from './Pad.tsx'
import { tap } from './tap.ts'

const LEVELS: [Level, string][] = [['easy', 'Лёгкий'], ['normal', 'Средний'], ['hard', 'Сильный']]
const ARENA_KEY = 'mas.arena'
const savedArena = (): ArenaId => {
  try {
    const id = localStorage.getItem(ARENA_KEY)
    if (ARENAS.some(([a]) => a === id)) return id as ArenaId
  } catch { /* хранилище может быть закрыто */ }
  return 'pro'
}
const QUALITY_KEY = 'mas.quality'
const savedQuality = (): Quality => {
  try { return localStorage.getItem(QUALITY_KEY) === 'low' ? 'low' : 'high' } catch { return 'high' }
}
const SOUND_KEY = 'mas.sound'
const savedSound = (): boolean => {
  try { return localStorage.getItem(SOUND_KEY) !== 'off' } catch { return true }
}
const PORTRAIT = '(orientation: portrait) and (max-width: 640px)'

const WIN: Record<EndReason, string> = {
  pulled: 'Ты перетянул соперника через доску.',
  torn: 'Ты вырвал мас у него из рук.',
  fell: 'Соперник потерял баланс и упал.',
  warnings: 'У соперника второе предупреждение.',
  time: '',
}
const LOSE: Record<EndReason, string> = {
  pulled: 'Тебя перетянули через доску. Усталый тянет слабее: отдыхай в упоре.',
  torn: 'Мас вырвали из рук. Рывок опаснее всего, когда ты шагаешь.',
  fell: 'Ты потерял баланс. Когда соперник уходит вбок, догоняй его шагами.',
  warnings: 'Второе предупреждение. Начинай только после «Чэ!».',
  time: '',
}

interface MenuProps {
  game: Game
  level: Level
  arena: ArenaId
  setArena: (id: ArenaId) => void
  quality: Quality
  setQuality: (q: Quality) => void
  sound: boolean
  toggleSound: () => void
}

function SoundToggle({ sound, toggle }: { sound: boolean; toggle: () => void }) {
  return <button className="toggle" {...tap(toggle)}>Звук: {sound ? 'включён' : 'выключен'}</button>
}

function Menu({ game, level, arena, setArena, quality, setQuality, sound, toggleSound }: MenuProps) {
  return (
    <div className="sheet menu">
      <h1>MAS</h1>
      <p className="lead">Перетяни соперника, вырви мас или сбей его с баланса. Начинай по команде «Чэ!». Бой до двух побед.</p>
      <div className="arenas" role="group" aria-label="Арена">
        {ARENAS.map(([id, label]) => (
          <button key={id} aria-pressed={id === arena} onClick={() => setArena(id)}>{label}</button>
        ))}
      </div>
      <div className="levels" role="group" aria-label="Соперник">
        {LEVELS.map(([id, label]) => (
          <button key={id} className={id === level ? 'primary' : ''} onClick={() => game.start(id)}>{label}</button>
        ))}
      </div>
      <dl className="help">
        <div><dt>Тяга <kbd>J</kbd></dt><dd>Держи, чтобы тянуть. Тратит силы.</dd></div>
        <div><dt>Упор <kbd>L</kbd></dt><dd>Держи, чтобы отдохнуть. Гасит рывок.</dd></div>
        <div><dt>◀ ▶ <kbd>A</kbd><kbd>D</kbd></dt><dd>Шаг. Сбоку тянешь сильнее. Он ушёл — догоняй.</dd></div>
        <div><dt>Рывок <kbd>K</kbd></dt><dd>Бей, когда соперник шагает.</dd></div>
      </dl>
      <div className="toggles">
        <button className="toggle" onClick={() => setQuality(quality === 'high' ? 'low' : 'high')}>
          Графика: {quality === 'high' ? 'полная' : 'простая'}
        </button>
        <SoundToggle sound={sound} toggle={toggleSound} />
      </div>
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
  const { screen, paused, level, match, bout, fighters, arena: fightArena } = useSyncExternalStore(game.subscribe, game.getSnapshot)
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef<BoutView | null>(null)
  const [arena, setArena] = useState(savedArena)
  const [quality, setQuality] = useState(savedQuality)
  const [failed, setFailed] = useState(false)
  const [portrait, setPortrait] = useState(() => matchMedia(PORTRAIT).matches)
  const [sound, setSound] = useState(savedSound)
  const audio = useRef<{ mixer: Mixer; track: Soundtrack } | null>(null)

  // Объявлен раньше сцены: она берёт звук из этой ссылки.
  useEffect(() => {
    const mixer = createMixer(savedSound())
    const track = createSoundtrack(mixer)
    audio.current = { mixer, track }
    const hold = () => mixer.hold(game.getSnapshot().paused || document.hidden)
    const unsubscribe = game.subscribe(hold)
    document.addEventListener('visibilitychange', hold)
    game.onEvents.add(track.onEvent)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', hold)
      game.onEvents.delete(track.onEvent)
      mixer.dispose()
      audio.current = null
    }
  }, [game])

  useEffect(() => {
    let v: BoutView
    try {
      v = createBoutView(canvas.current!, savedArena(), savedQuality())
      view.current = v
    } catch (error) {
      console.error(error)
      setFailed(true)
      return
    }
    game.onFrame = (s, dt) => {
      v.update(s, dt)
      audio.current?.track.onFrame(s, dt)
    }
    game.onEvents.add(v.onEvent)
    const resize = () => v.resize(window.innerWidth, window.innerHeight)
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
      game.onEvents.delete(v.onEvent)
      v.dispose()
      view.current = null
    }
  }, [game])

  // Арену поединка задаёт турнир или комната; в меню и свободном бою — выбранная игроком.
  const arenaNow = fightArena ?? arena
  const shownArena = useRef(arena)
  useEffect(() => {
    if (shownArena.current === arenaNow) return
    shownArena.current = arenaNow
    view.current?.setArena(arenaNow)
  }, [arenaNow])
  useEffect(() => {
    try { localStorage.setItem(ARENA_KEY, arena) } catch { /* не страшно, спросим снова */ }
  }, [arena])
  useEffect(() => {
    view.current?.setFighters(fighters)
    audio.current?.track.setFighters(fighters)
  }, [fighters])
  const shownQuality = useRef(quality)
  useEffect(() => {
    if (shownQuality.current === quality) return
    shownQuality.current = quality
    view.current?.setQuality(quality)
    try { localStorage.setItem(QUALITY_KEY, quality) } catch { /* не страшно */ }
  }, [quality])
  useEffect(() => view.current?.setMenu(screen === 'menu'), [screen])
  useEffect(() => audio.current?.track.setMenu(screen === 'menu'), [screen])
  useEffect(() => audio.current?.track.setArena(arenaNow), [arenaNow])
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

  // Прямо из обработчика касания: позже браузер может не дать завести звук.
  const toggleSound = () => {
    const on = !sound
    setSound(on)
    audio.current?.mixer.setEnabled(on)
    try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off') } catch { /* не страшно */ }
  }

  return (
    <main>
      <canvas ref={canvas} />
      {screen !== 'menu' && <Hud game={game} match={match} bout={bout} />}
      {screen === 'bout' && !paused && <Pad game={game} />}
      {screen === 'menu' && <Menu game={game} level={level} arena={arena} setArena={setArena} quality={quality} setQuality={setQuality} sound={sound} toggleSound={toggleSound} />}
      {screen === 'result' && <Result game={game} match={match} bout={bout} />}
      {paused && (
        <div className="sheet">
          <h2>Пауза</h2>
          <div className="levels">
            <button className="primary" {...tap(() => game.resume())}>Продолжить</button>
            <button onClick={() => { game.resume(); game.toMenu() }}>Меню</button>
          </div>
          <SoundToggle sound={sound} toggle={toggleSound} />
        </div>
      )}
      {portrait && <div className="sheet solid"><h2>Поверните телефон</h2><p className="lead">Игра идёт горизонтально.</p></div>}
      {failed && <div className="sheet solid"><h2>3D не запустилось</h2><p className="lead">Включите аппаратное ускорение или откройте игру в другом браузере.</p></div>}
    </main>
  )
}
