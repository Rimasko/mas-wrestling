import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FighterId, Level } from 'bout'
import type { Fight, Game } from '../game.ts'
import { bindKeyboard } from '../input/keyboard.ts'
import { ARENAS } from '../scene/arenas/index.ts'
import type { ArenaId } from '../scene/arenas/index.ts'
import type { Quality } from '../scene/view.ts'
import { Hud } from './Hud.tsx'
import { Pad } from './Pad.tsx'
import { helpSeen, save, savedArena, savedLevel, savedPair, savedQuality, savedSound } from './prefs.ts'
import { Help } from './screens/Help.tsx'
import { Menu } from './screens/Menu.tsx'
import { Pause } from './screens/Pause.tsx'
import { Result } from './screens/Result.tsx'
import { Select } from './screens/Select.tsx'
import { Settings } from './screens/Settings.tsx'
import { Splash } from './screens/Splash.tsx'
import { Versus } from './screens/Versus.tsx'
import { STAGE_NAMES } from './text.ts'
import { useInterrupts } from './useInterrupts.ts'
import { useStage } from './useStage.ts'

/** Страницы меню; бой, пауза и итог идут от состояния игры. */
type Page = 'splash' | 'menu' | 'settings' | 'select'

/** Что стоит между меню и боем: справка перед самым первым боем, потом «против». */
interface Intro {
  step: 'help' | 'versus'
  fight: Fight
  subtitle: string
}

export function App({ game }: { game: Game }) {
  const { screen, paused, match, bout, fighters, arena: fightArena } = useSyncExternalStore(game.subscribe, game.getSnapshot)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [page, setPage] = useState<Page>('splash')
  const [intro, setIntro] = useState<Intro | null>(null)
  const [pauseSettings, setPauseSettings] = useState(false)
  const [arena, setArena] = useState(savedArena)
  const [level, setLevel] = useState(savedLevel)
  const [pair, setPair] = useState(savedPair)
  const [quality, setQuality] = useState(savedQuality)
  const [sound, setSound] = useState(savedSound)
  const { portrait, held } = useInterrupts(game)
  const inMenu = screen === 'menu'
  // Арену поединка задаёт турнир или комната; в меню и свободном бою — выбранная игроком.
  // В меню на площадке стоит выбранная пара, в бою — та, что борется.
  const { failed, enableSound } = useStage(game, canvas, {
    arena: fightArena ?? intro?.fight.arena ?? arena,
    quality, sound, menu: inMenu,
    fighters: inMenu ? intro?.fight.fighters ?? pair : fighters,
  })

  useEffect(() => bindKeyboard(window, game.input), [game])
  useEffect(() => { if (!paused) setPauseSettings(false) }, [paused])

  const chooseArena = (id: ArenaId) => { setArena(id); save('arena', id) }
  const chooseLevel = (id: Level) => { setLevel(id); save('level', id) }
  const choosePair = (next: [FighterId, FighterId]) => { setPair(next); save('pair', next.join()) }
  const toggleQuality = () => {
    const next: Quality = quality === 'high' ? 'low' : 'high'
    setQuality(next)
    save('quality', next)
  }
  const toggleSound = () => {
    setSound(!sound)
    enableSound(!sound)
    save('sound', sound ? 'off' : 'on')
  }
  const settings = { quality, toggleQuality, sound, toggleSound }

  /** Начать поединок: свободный бой и турнир идут через справку и «против». */
  const start = (fight: Fight) => {
    const where = ARENAS.find(([a]) => a === (fight.arena ?? arena))![1]
    const subtitle = `${fight.stage ? STAGE_NAMES[fight.stage] : 'Свободный бой'} · ${where}`
    setIntro({ step: helpSeen() ? 'versus' : 'help', fight, subtitle })
  }
  const launch = (fight: Fight) => {
    setIntro(null)
    setPage('menu')
    game.play(fight)
  }

  // Escape: шаг назад в меню, в бою — пауза и обратно.
  const escape = useRef(() => {})
  escape.current = () => {
    if (screen === 'bout') {
      if (pauseSettings) setPauseSettings(false)
      else if (paused) game.resume()
      else game.pause()
    } else if (inMenu) {
      if (intro) setIntro(null)
      else if (page !== 'splash') setPage('menu')
    }
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.code === 'Escape' && !e.repeat) escape.current() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  const mainMenu = inMenu && !intro && page === 'menu'
  return (
    <main className={mainMenu ? 'at-menu' : ''} data-quality={quality}>
      <canvas ref={canvas} />
      {!inMenu && <Hud game={game} match={match} bout={bout} fighters={fighters} />}
      {screen === 'bout' && !paused && <Pad game={game} />}

      {inMenu && !intro && page === 'splash' && <Splash onStart={() => setPage('menu')} />}
      {mainMenu && <Menu onFree={() => setPage('select')} onSettings={() => setPage('settings')} />}
      {inMenu && !intro && page === 'settings' && <Settings {...settings} onBack={() => setPage('menu')} />}
      {inMenu && !intro && page === 'select' && (
        <Select
          pair={pair} setPair={choosePair} level={level} setLevel={chooseLevel} arena={arena} setArena={chooseArena}
          onReady={() => start({ fighters: pair, level })} onBack={() => setPage('menu')}
        />
      )}
      {inMenu && intro?.step === 'help' && (
        <Help onBack={() => setIntro(null)} onDone={() => { save('help', 'seen'); setIntro({ ...intro, step: 'versus' }) }} />
      )}
      {inMenu && intro?.step === 'versus' && (
        <Versus pair={intro.fight.fighters} subtitle={intro.subtitle} held={held} onDone={() => launch(intro.fight)} />
      )}

      {screen === 'result' && (
        <Result match={match} bout={bout} fighters={fighters} onNext={() => game.nextBout()} onMenu={() => game.toMenu()} />
      )}
      {paused && !pauseSettings && (
        <Pause
          onResume={() => game.resume()} onSettings={() => setPauseSettings(true)}
          onSurrender={() => { game.resume(); game.toMenu() }}
        />
      )}
      {paused && pauseSettings && <Settings {...settings} onBack={() => setPauseSettings(false)} />}

      {portrait && <div className="sheet solid"><h2>Поверните телефон</h2><p className="lead">Игра идёт горизонтально.</p></div>}
      {failed && <div className="sheet solid"><h2>3D не запустилось</h2><p className="lead">Включите аппаратное ускорение или откройте игру в другом браузере.</p></div>}
    </main>
  )
}
