import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { FIGHTER_IDS, FIGHTERS } from 'bout'
import type { FighterId, Level } from 'bout'
import { bracket, CHAMPION, nextBout, STAGE_ARENA, STAGES } from 'tournament'
import type { Career } from '../career.ts'
import type { Fight, Game } from '../game.ts'
import { bindKeyboard } from '../input/keyboard.ts'
import { ARENAS } from '../scene/arenas/index.ts'
import type { ArenaId } from '../scene/arenas/index.ts'
import { hasModel } from '../scene/roster.ts'
import type { Quality } from '../scene/view.ts'
import { Hud } from './Hud.tsx'
import { Pad } from './Pad.tsx'
import { helpSeen, save, savedArena, savedLevel, savedPair, savedQuality, savedSound } from './prefs.ts'
import { access } from './roster.ts'
import { Award } from './screens/Award.tsx'
import { Board } from './screens/Board.tsx'
import type { BoardTab } from './screens/Board.tsx'
import { Bracket } from './screens/Bracket.tsx'
import { Confirm } from './screens/Confirm.tsx'
import type { Question } from './screens/Confirm.tsx'
import { Help } from './screens/Help.tsx'
import { Menu } from './screens/Menu.tsx'
import { Pause } from './screens/Pause.tsx'
import { Result } from './screens/Result.tsx'
import { Select } from './screens/Select.tsx'
import { Settings } from './screens/Settings.tsx'
import { Splash } from './screens/Splash.tsx'
import { TournamentSelect } from './screens/TournamentSelect.tsx'
import { Versus } from './screens/Versus.tsx'
import { cupTitle, points, STAGE_NAMES } from './text.ts'
import { useInterrupts } from './useInterrupts.ts'
import { useStage } from './useStage.ts'

/** Страницы меню; бой, пауза и итог идут от состояния игры. */
type Page = 'splash' | 'menu' | 'settings' | 'select' | 'tournament' | 'bracket' | 'award' | 'board'

const WITH_MODEL = FIGHTER_IDS.filter(hasModel)

/** Что стоит между меню и боем: справка перед самым первым боем, потом «против». */
interface Intro {
  step: 'help' | 'versus'
  fight: Fight
  subtitle: string
}

export function App({ game, career }: { game: Game; career: Career }) {
  const { screen, paused, mode, match, bout, fighters, arena: fightArena } = useSyncExternalStore(game.subscribe, game.getSnapshot)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [page, setPage] = useState<Page>('splash')
  const [intro, setIntro] = useState<Intro | null>(null)
  const [pauseSettings, setPauseSettings] = useState(false)
  const [arena, setArena] = useState(savedArena)
  const [level, setLevel] = useState(savedLevel)
  const [savedChoice, setPair] = useState(savedPair)
  const { progress, outcome, interrupted } = useSyncExternalStore(career.subscribe, career.getSnapshot)
  const { current, unlocked } = progress
  // Сохранённый выбор мог стать недоступен после «Стереть прогресс».
  const pair: [FighterId, FighterId] = access(savedChoice[0], unlocked) === 'ready' ? savedChoice : ['ayaal', 'dyuluur']
  const [question, setQuestion] = useState<Question | null>(null)
  const [boardTab, setBoardTab] = useState<BoardTab>('winners')
  const [quality, setQuality] = useState(savedQuality)
  const [sound, setSound] = useState(savedSound)
  const { portrait, held } = useInterrupts(game)
  const inMenu = screen === 'menu'
  // Арену поединка задаёт турнир или комната; в меню и свободном бою — выбранная игроком.
  // В меню на площадке стоит выбранная пара, в бою — та, что борется.
  const finished = outcome?.finished ?? null
  const awarded = inMenu && page === 'award' && finished?.champion ? finished : null
  const { failed, enableSound } = useStage(game, canvas, {
    arena: fightArena ?? intro?.fight.arena ?? (awarded ? 'pro' : arena),
    quality, sound, menu: inMenu, award: awarded?.fighter ?? null,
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
  const start = (fight: Fight, title = fight.stage ? STAGE_NAMES[fight.stage] : 'Свободный бой') => {
    const where = ARENAS.find(([a]) => a === (fight.arena ?? arena))![1]
    const subtitle = `${title} · ${where}`
    setIntro({ step: helpSeen() ? 'versus' : 'help', fight, subtitle })
  }
  const launch = (fight: Fight) => {
    setIntro(null)
    setPage('menu')
    game.play(fight)
  }

  /** Уйти из боя на страницу меню. */
  const leave = (to: Page) => {
    game.resume()
    game.toMenu()
    setPage(to)
  }
  const onStage = () => {
    const fight = career.fight()
    if (!fight) return
    // Один соперник — не «финал», а вызов.
    const only = current!.roster.length === 2
    start(fight, only ? cupTitle(2, current!.fighter === CHAMPION[current!.division], current!.division) : undefined)
  }
  const newTournament = (fighter: FighterId) => {
    const go = () => { if (career.start(fighter, level)) setPage('bracket') }
    if (!current) return go()
    setQuestion({
      title: 'Новый турнир?', yes: 'Начать новый', action: go,
      text: 'Незаконченный турнир пропадёт, его очки никуда не запишутся.',
    })
  }
  const surrender = () => setQuestion({
    title: 'Сдаться?', yes: 'Сдаться', text: 'Поединок будет засчитан как проигранный.',
    action: () => {
      career.surrender()
      leave('bracket')
    },
  })
  const erase = () => setQuestion({
    title: 'Стереть прогресс?', yes: 'Стереть',
    text: 'Открытые бойцы, турниры и очки на этом устройстве исчезнут. Вернуть их нельзя.',
    action: () => career.erase(),
  })
  const showBoard = (tab: BoardTab) => { setBoardTab(tab); setPage('board') }
  // Малая сетка в общие таблицы не идёт, поэтому после неё открываем «Мои».
  const toBoard = () => showBoard(finished && finished.size < 4 ? 'mine' : 'best')

  const bracketScreen = () => {
    if (current) {
      const wins = current.matches.filter((m) => m.won).length
      const { stage, opponent, match: score } = nextBout(current)
      const last = current.matches.at(-1)
      const where = `${current.roster.length === 2 ? '' : `${STAGE_NAMES[STAGES[stage]]} · `}${ARENAS.find(([a]) => a === STAGE_ARENA[stage])![1]}`
      const notes = [`${where}. Соперник: ${FIGHTERS[opponent].name}.`]
      if (score.round > 0) notes.push(`Счёт поединка ${score.score[0]} : ${score.score[1]}.`)
      else if (last && !last.won) notes.push('Переиграй поединок. Бонус за кубок теперь вдвое меньше.')
      if (interrupted) notes.push('Прерванная схватка засчитана как проигранная.')
      return (
        <Bracket
          rounds={bracket(current, wins)} division={current.division} level={current.level} fighter={current.fighter}
          champion={CHAMPION[current.division]} notes={notes}
          onFight={onStage} onBoard={toBoard} onBack={() => setPage('menu')}
        />
      )
    }
    if (!outcome?.finished) return null
    const done = outcome.finished
    return (
      <Bracket
        rounds={outcome.bracket} division={done.division} level={done.level} fighter={done.fighter}
        champion={CHAMPION[done.division]}
        notes={[done.champion ? `Кубок твой. Очки за турнир: ${done.score}.` : `Турнир окончен. Очки за турнир: ${done.score}.`]}
        onBoard={toBoard} onBack={() => setPage('menu')}
      />
    )
  }

  const tournamentResult = () => {
    const next = () => {
      if (!match.over) {
        const fight = career.fight()
        if (fight) game.play(fight)
      } else leave(finished?.champion ? 'award' : 'bracket')
    }
    const played = match.over ? outcome?.match : null
    const notes: string[] = []
    if (played?.won) notes.push(`За поединок: ${points(played.score)}.`)
    for (const id of played ? outcome!.unlocked : []) notes.push(`Открыт боец: ${FIGHTERS[id].name}.`)
    if (played && finished) notes.push(`Очки за турнир: ${finished.score}.`)
    else if (played && !played.won) notes.push('Есть одна переигровка. Бонус за кубок будет вдвое меньше.')
    return (
      <Result
        match={match} bout={bout} fighters={fighters} notes={notes}
        nextLabel={!match.over ? 'Дальше' : finished?.champion ? 'Награждение' : 'К сетке'}
        onNext={next} onMenu={match.over && finished?.champion ? undefined : () => leave('menu')}
      />
    )
  }

  // Escape: шаг назад в меню, в бою — пауза и обратно.
  const escape = useRef(() => {})
  escape.current = () => {
    if (question) setQuestion(null)
    else if (screen === 'bout') {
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
      {mainMenu && (
        <Menu
          onContinue={current ? () => setPage('bracket') : undefined}
          onTournament={() => setPage('tournament')}
          onFree={() => setPage('select')}
          onLeaderboard={() => showBoard('winners')}
          onSettings={() => setPage('settings')}
          notice={!interrupted ? undefined
            : current ? 'Прерванная схватка засчитана как проигранная.' : 'Турнир окончен: прерванная схватка засчитана как проигранная.'}
        />
      )}
      {inMenu && !intro && page === 'settings' && <Settings {...settings} onErase={erase} onBack={() => setPage('menu')} />}
      {inMenu && !intro && page === 'tournament' && (
        <TournamentSelect
          preferred={pair[0]} unlocked={unlocked} level={level} setLevel={chooseLevel}
          onStart={newTournament} onBack={() => setPage('menu')}
        />
      )}
      {inMenu && !intro && page === 'bracket' && bracketScreen()}
      {awarded && (
        <Award
          fighter={awarded.fighter} score={awarded.score} unlocked={outcome!.unlocked}
          newChampion={awarded.fighter === 'ayaal' && awarded.matches.at(-1)?.opponent === 'dyuluur'}
          onBoard={toBoard} onMenu={() => setPage('menu')}
        />
      )}
      {inMenu && !intro && page === 'board' && (
        <Board progress={progress} available={WITH_MODEL} initial={boardTab} onBack={() => setPage('menu')} />
      )}
      {inMenu && !intro && page === 'select' && (
        <Select
          pair={pair} setPair={choosePair} unlocked={unlocked} level={level} setLevel={chooseLevel} arena={arena} setArena={chooseArena}
          onReady={() => start({ fighters: pair, level })} onBack={() => setPage('menu')}
        />
      )}
      {inMenu && intro?.step === 'help' && (
        <Help onBack={() => setIntro(null)} onDone={() => { save('help', 'seen'); setIntro({ ...intro, step: 'versus' }) }} />
      )}
      {inMenu && intro?.step === 'versus' && (
        <Versus pair={intro.fight.fighters} subtitle={intro.subtitle} held={held} onDone={() => launch(intro.fight)} />
      )}

      {screen === 'result' && (mode === 'tournament' ? tournamentResult() : (
        <Result match={match} bout={bout} fighters={fighters} onNext={() => game.nextBout()} onMenu={() => game.toMenu()} />
      ))}
      {paused && !pauseSettings && (
        <Pause
          onResume={() => game.resume()} onSettings={() => setPauseSettings(true)}
          onSurrender={mode === 'tournament' ? surrender : () => leave('menu')}
        />
      )}
      {paused && pauseSettings && <Settings {...settings} onBack={() => setPauseSettings(false)} />}

      {question && <Confirm question={question} onClose={() => setQuestion(null)} />}

      {portrait && <div className="sheet solid"><h2>Поверните телефон</h2><p className="lead">Игра идёт горизонтально.</p></div>}
      {failed && <div className="sheet solid"><h2>3D не запустилось</h2><p className="lead">Включите аппаратное ускорение или откройте игру в другом браузере.</p></div>}
    </main>
  )
}
