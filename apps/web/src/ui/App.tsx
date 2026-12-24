import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createMatch, FIGHTER_IDS, FIGHTERS, RULES } from 'bout'
import type { FighterId, Level } from 'bout'
import { bracket, CHAMPION, nextBout, STAGE_ARENA, STAGES, playable } from 'tournament'
import type { Account } from '../account.ts'
import { ApiError, createRoom } from '../api.ts'
import type { Career } from '../career.ts'
import { challengeLabel, parseChallenge, verdict } from '../challenge.ts'
import type { Challenge } from '../challenge.ts'
import { counter } from '../counter.ts'
import type { Fight, Game } from '../game.ts'
import { bindKeyboard } from '../input/keyboard.ts'
import { connectRoom, parseRoomHash, roomHash } from '../net/online.ts'
import type { Invite, OnlineRoom } from '../net/online.ts'
import { ARENAS } from '../scene/arenas/index.ts'
import type { ArenaId } from '../scene/arenas/index.ts'
import { hasModel } from '../scene/roster.ts'
import type { Quality } from '../scene/view.ts'
import { drawCard, victory } from '../share/card.ts'
import { createSharer } from '../share/send.ts'
import { Hud } from './Hud.tsx'
import { NetStatus } from './NetStatus.tsx'
import { Pad } from './Pad.tsx'
import { helpSeen, save, savedArena, savedLevel, savedName, savedOpen, savedPair, savedQuality, savedSound } from './prefs.ts'
import { access } from './roster.ts'
import { AccountBox } from './screens/AccountBox.tsx'
import { Award } from './screens/Award.tsx'
import { Board } from './screens/Board.tsx'
import type { BoardTab } from './screens/Board.tsx'
import { Bracket } from './screens/Bracket.tsx'
import { ChallengeResult } from './screens/ChallengeResult.tsx'
import { Confirm } from './screens/Confirm.tsx'
import type { Question } from './screens/Confirm.tsx'
import { Help } from './screens/Help.tsx'
import { Login } from './screens/Login.tsx'
import { Menu } from './screens/Menu.tsx'
import { errorText, OnlineRoomScreen, OnlineSelect } from './screens/Online.tsx'
import { Pause } from './screens/Pause.tsx'
import { Privacy } from './screens/Privacy.tsx'
import { Result } from './screens/Result.tsx'
import { Select } from './screens/Select.tsx'
import { Settings } from './screens/Settings.tsx'
import { ShareSheet } from './screens/ShareSheet.tsx'
import { Splash } from './screens/Splash.tsx'
import { TournamentSelect } from './screens/TournamentSelect.tsx'
import { Versus } from './screens/Versus.tsx'
import { cupTitle, points, STAGE_NAMES } from './text.ts'
import { useInterrupts } from './useInterrupts.ts'
import { useStage } from './useStage.ts'

/** Страницы меню; бой, пауза и итог идут от состояния игры. */
type Page = 'splash' | 'menu' | 'settings' | 'select' | 'tournament' | 'bracket' | 'award' | 'board' | 'online' | 'login' | 'privacy'

const WITH_MODEL = FIGHTER_IDS.filter(hasModel)

/** Без комнаты подписываться не на что. */
const NO_ROOM = () => () => {}

/** Что стоит между меню и боем: справка перед самым первым боем, потом «против». */
interface Intro {
  step: 'help' | 'versus'
  fight: Fight
  subtitle: string
}

const INTERRUPTED = 'Схватка прервана и не состоялась: начнётся заново.'

export function App({ game, career, account, resumed }: {
  game: Game
  career: Career
  account: Account
  /** Комната, в которую вернулись после перезагрузки: заставку пропускаем. */
  resumed: OnlineRoom | null
}) {
  const snapshot = useSyncExternalStore(game.subscribe, game.getSnapshot)
  const { screen, paused, mode, match, bout, fighters, arena: fightArena } = snapshot
  const canvas = useRef<HTMLCanvasElement>(null)
  const [page, setPage] = useState<Page>(resumed ? 'online' : 'splash')
  const [intro, setIntro] = useState<Intro | null>(null)
  const [pauseSettings, setPauseSettings] = useState(false)
  const [arena, setArena] = useState(savedArena)
  const [level, setLevel] = useState(savedLevel)
  const [savedChoice, setPair] = useState(savedPair)
  const { progress, outcome, interrupted } = useSyncExternalStore(career.subscribe, career.getSnapshot)
  const { current, unlocked: beaten } = progress
  const unlocked = playable(progress)
  // Сохранённый выбор мог стать недоступен после «Стереть прогресс».
  const pair: [FighterId, FighterId] = access(savedChoice[0], unlocked) === 'ready' ? savedChoice : ['ayaal', 'dyuluur']
  const [question, setQuestion] = useState<Question | null>(null)
  const [boardTab, setBoardTab] = useState<BoardTab>('winners')
  const [quality, setQuality] = useState(savedQuality)
  const [sound, setSound] = useState(savedSound)
  const { held } = useInterrupts(game)
  const { config, me, notice: accountNotice } = useSyncExternalStore(account.subscribe, account.getSnapshot)
  const [invite, setInvite] = useState<Invite | null>(() => parseRoomHash(location.hash))
  const [room, setRoom] = useState(resumed)
  /** Вызов из ссылки: ждёт на заставке, идёт или показан на итоге. */
  const [challenge, setChallenge] = useState(() => parseChallenge(location.hash))
  const online = useSyncExternalStore(room?.subscribe ?? NO_ROOM, () => room?.getSnapshot() ?? null)
  const [name, setName] = useState(savedName)
  const [openRoom, setOpenRoom] = useState(savedOpen)
  /** Код своей открытой комнаты. */
  const [hosted, setHosted] = useState<string | null>(null)
  const [roomError, setRoomError] = useState<string | null>(null)
  const [entering, setEntering] = useState(false)
  /** Откуда пришли на вход и «что мы храним» — туда и возвращаемся. */
  const [back, setBack] = useState<Page>('menu')
  const loginDeclined = useRef(false)
  const inMenu = screen === 'menu'
  // Пришедшему по вызову заставка и сцена за ней готовят бойцов из ссылки: с ними начнётся первый бой.
  const splashPair: [FighterId, FighterId] = challenge ? [challenge.me, challenge.opp] : pair
  // Арену поединка задаёт турнир или комната; в меню и свободном бою — выбранная игроком.
  // В меню на площадке стоит выбранная пара, в бою — та, что борется.
  const finished = outcome?.finished ?? null
  const awarded = inMenu && page === 'award' && finished?.champion ? finished : null
  const { failed, enableSound } = useStage(game, canvas, {
    arena: fightArena ?? intro?.fight.arena ?? (awarded ? 'pro' : arena),
    quality, sound, menu: inMenu, award: awarded?.fighter ?? null,
    fighters: inMenu ? intro?.fight.fighters ?? (page === 'splash' ? splashPair : pair) : fighters,
  })

  useEffect(() => bindKeyboard(window, game.input), [game])
  useEffect(() => { if (!paused) setPauseSettings(false) }, [paused])
  // Перенос прогресса: после входа, при запуске и после каждого законченного турнира.
  useEffect(() => { if (me) void account.sync() }, [me?.id, progress.finished.length])
  // Новому аккаунту сервер даёт имя «Игрок 1234»: заменяем тем, как игрок уже назвался.
  useEffect(() => { if (me && name.trim() && /^Игрок \d{4}$/.test(me.nickname)) void account.rename(name) }, [me?.id])
  const canLogin = Boolean(config?.providers.length)
  // В меню вход виден всегда: на новом устройстве сохранять нечего, а вернуть свой прогресс надо.
  const canEnter = canLogin && !me
  // Есть ли что сохранить: законченный турнир или побеждённый боец, которого откроет вход.
  const waiting = beaten.some((id) => !unlocked.includes(id))
  const canSave = canEnter && (progress.finished.length > 0 || waiting)
  const beatenNote = (id: FighterId) => {
    const { name } = FIGHTERS[id]
    if (unlocked.includes(id)) return `Открыт боец: ${name}.`
    return `Боец побеждён: ${name}. ${canLogin ? 'Войди, чтобы открыть.' : 'Откроется, когда появится вход.'}`
  }

  const clearHash = () => history.replaceState(null, '', location.pathname + location.search)
  /** Вышли из вызова: перезагрузка не должна начинать его снова. Другую, вставленную тем временем ссылку не трогаем. */
  const dropChallenge = () => {
    setChallenge(null)
    if (challenge && JSON.stringify(parseChallenge(location.hash)) === JSON.stringify(challenge)) clearHash()
  }
  const joinRoom = (target: Invite, fighter: FighterId) => {
    history.replaceState(null, '', roomHash(target))
    setInvite(target)
    setRoom(connectRoom(game, target.room, fighter, me?.nickname ?? name))
  }
  const enterRoom = async (fighter: FighterId, target = invite) => {
    setRoomError(null)
    if (target) return joinRoom(target, fighter)
    setEntering(true)
    try {
      const code = await createRoom(openRoom)
      setHosted(openRoom ? code : null)
      joinRoom({ room: code, division: FIGHTERS[fighter].division }, fighter)
    } catch (error) {
      setRoomError(error instanceof ApiError ? error.code : 'lost')
    }
    setEntering(false)
  }
  const chooseName = (value: string) => { setName(value); save('name', value) }
  const chooseOpen = (open: boolean) => { setOpenRoom(open); save('room', open ? 'open' : 'link') }
  /** Из комнаты или сетевого боя в меню или к списку комнат. */
  const leaveRoom = (to: Page = 'menu') => {
    if (game.getSnapshot().screen !== 'menu') game.toMenu()
    room?.leave()
    setRoom(null)
    setInvite(null)
    setRoomError(null)
    clearHash()
    setPage(to)
  }
  // Отказ по группе или занятой комнате не должен запирать: возвращаемся к выбору бойца.
  useEffect(() => {
    if (online?.error !== 'fighter' || !room) return
    room.leave()
    setRoom(null)
    setRoomError('fighter')
  }, [online?.error])

  useEffect(() => { if (online?.desync) counter.desynced() }, [online?.desync])

  /** Вызов ведёт мимо меню сразу в бой. Боец — тот, что в ссылке, даже если он ещё не открыт. */
  const accept = (c: Challenge) => {
    setPage('menu')
    const fight: Fight = {
      kind: 'challenge', fighters: [c.me, c.opp], level: c.level, stage: c.stage ?? undefined, arena: c.arena,
      seed: c.seed, match: { ...createMatch(), warnings: c.warnings },
    }
    setIntro({ step: helpSeen() ? 'versus' : 'help', fight, subtitle: challengeLabel(c, RULES) })
  }
  useEffect(() => { if (challenge) counter.challengeOpened() }, [challenge])

  // Открыли ссылку или вставили её в эту же вкладку.
  const follow = useRef(() => {})
  follow.current = () => {
    if (game.getSnapshot().screen !== 'menu') return
    const vs = parseChallenge(location.hash)
    if (vs) {
      room?.leave()
      setRoom(null)
      setInvite(null)
      setChallenge(vs)
      if (page !== 'splash') accept(vs)
      return
    }
    const next = parseRoomHash(location.hash)
    if (!next) return
    if (challenge) {
      setChallenge(null)
      setIntro(null)
    }
    setInvite(next)
    setPage((p) => (p === 'splash' ? p : 'online'))
  }
  useEffect(() => {
    const onHash = () => follow.current()
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const enter = () => {
    // Вернулся от провайдера ни с чем: в меню он бы этого не заметил.
    if (canEnter && accountNotice) return open('login')
    if (challenge) return accept(challenge)
    setPage(invite ? 'online' : 'menu')
  }
  if (import.meta.env.DEV) Object.assign((window as unknown as { __mas: object }).__mas ?? {}, { room: () => room })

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
  const open = (to: 'login' | 'privacy') => {
    setBack(page === 'privacy' ? back : page === 'splash' ? 'menu' : page)
    setPage(to)
  }
  const accountBox = config && (
    <>
      {me && (
        <AccountBox
          me={me} onRename={(name) => account.rename(name)} onLogout={() => void account.logout()}
          onRemove={() => setQuestion({
            title: 'Удалить аккаунт?', yes: 'Удалить',
            text: 'Имя, результаты в общей таблице и сохранённый на сервере прогресс исчезнут. Вернуть их нельзя.',
            action: () => void account.remove(),
          })}
        />
      )}
      {accountNotice && <p className="note" role="status">{accountNotice}</p>}
      <div className="row">
        {canSave && <button className="btn" onClick={() => open('login')}>Войти</button>}
        <button className="btn" onClick={() => open('privacy')}>Что мы храним</button>
      </div>
    </>
  )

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
    dropChallenge()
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
    text: me
      ? 'Очистится только это устройство. Бойцы и очки в аккаунте останутся и вернутся при следующем запуске. Чтобы стереть и их, удали аккаунт.'
      : 'Открытые бойцы, турниры и очки на этом устройстве исчезнут. Вернуть их нельзя.',
    action: () => career.erase(),
  })
  const showBoard = (tab: BoardTab) => { setBoardTab(tab); setPage('board') }
  // Малая сетка в общие таблицы не идёт, поэтому после неё открываем «Мои».
  const toBoard = () => {
    const tab = finished && finished.size < 4 ? 'mine' : 'best'
    if (!canSave || loginDeclined.current) return showBoard(tab)
    // Один раз за визит предлагаем сохранить результат, дальше — только по кнопке.
    setBoardTab(tab)
    setBack('board')
    setPage('login')
  }

  const bracketScreen = () => {
    if (current) {
      const wins = current.matches.filter((m) => m.won).length
      const { stage, opponent, match: score } = nextBout(current)
      const last = current.matches.at(-1)
      const where = `${current.roster.length === 2 ? '' : `${STAGE_NAMES[STAGES[stage]]} · `}${ARENAS.find(([a]) => a === STAGE_ARENA[stage])![1]}`
      const notes = [`${where}. Соперник: ${FIGHTERS[opponent].name}.`]
      if (score.round > 0) notes.push(`Счёт поединка ${score.score[0]} : ${score.score[1]}.`)
      else if (last && !last.won) notes.push('Переиграй поединок. Бонус за кубок теперь вдвое меньше.')
      if (interrupted) notes.push(INTERRUPTED)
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
    for (const id of played ? outcome!.unlocked : []) notes.push(beatenNote(id))
    if (played && finished) notes.push(`Очки за турнир: ${finished.score}.`)
    else if (played && !played.won) notes.push('Есть одна переигровка. Бонус за кубок будет вдвое меньше.')
    return (
      <Result
        match={match} bout={bout} fighters={fighters} notes={notes}
        nextLabel={!match.over ? 'Дальше' : finished?.champion ? 'Награждение' : 'К сетке'}
        onNext={next} onMenu={match.over && finished?.champion ? undefined : () => leave('menu')} onShare={share}
      />
    )
  }

  const askLeave = () => setQuestion({
    title: 'Выйти из боя?', yes: 'Выйти', text: 'Паузы в сетевом бою нет. Соперник останется один.', action: () => leaveRoom(),
  })

  const netResult = () => {
    const gone = online?.gone ?? false
    const notes = gone ? ['Соперник вышел из игры.'] : online?.lost ? ['Связь с тобой пропала, поединок отдан сопернику.']
      : online?.desync ? ['Бой на ваших устройствах разошёлся: счёт может не совпасть. Лучше создать комнату заново.']
      : online && !online.peerOnline ? ['Соперник не на связи.'] : []
    return (
      <Result
        match={match} bout={bout} fighters={fighters} notes={notes}
        nextLabel={online?.wantsNext ? 'Ждём соперника…' : match.over ? 'Реванш' : 'Дальше'}
        onNext={gone || online?.lost ? undefined : () => game.nextBout()} onMenu={() => leaveRoom()} onShare={share}
      />
    )
  }

  /** Готовая картинка победы: рисуется заранее, пока игрок смотрит на итог. */
  const [card, setCard] = useState<{ file: File; url: string } | null>(null)
  const [shareSheet, setShareSheet] = useState(false)
  const answer = screen === 'result' && mode === 'challenge' && challenge
    ? verdict(challenge, bout.winner, Math.round(bout.t * 1000), RULES) : null
  /** Обогнали вызов — можно бросить свой. */
  const outran = answer === 'faster' || answer === 'incomparable'
  const won = screen === 'result' && (outran || (match.over && match.winner === 0))
  useEffect(() => {
    if (!won) return
    let live = true
    const { card, url } = victory(snapshot, {
      arena: fightArena ?? arena, name: me?.nickname ?? name,
      base: location.href.split(/[?#]/)[0]!, host: location.host,
    }, outran)!
    void drawCard(card).then(
      (blob) => { if (live) setCard({ file: new File([blob], 'mas.png', { type: 'image/png' }), url }) },
      () => {}, // Не нарисовалась — место под кнопку так и останется пустым.
    )
    return () => {
      live = false
      setCard(null)
      setShareSheet(false)
    }
  }, [won])
  const shownCard = useRef(card)
  shownCard.current = card
  const [sharer] = useState(() => createSharer<NonNullable<typeof card>>(
    () => shownCard.current, () => counter.shared(), () => setShareSheet(true),
  ))
  // `null` держит под кнопку место, пока картинка рисуется.
  const share = !won ? undefined : card ? () => sharer(card) : null

  const backFromIntro = () => {
    setIntro(null)
    dropChallenge()
  }

  // Escape: шаг назад в меню, в бою — пауза и обратно.
  const escape = useRef(() => {})
  escape.current = () => {
    if (question) setQuestion(null)
    else if (shareSheet) setShareSheet(false)
    else if (screen === 'bout') {
      if (mode === 'net') askLeave()
      else if (pauseSettings) setPauseSettings(false)
      else if (paused) game.resume()
      else game.pause()
    } else if (inMenu) {
      if (intro) backFromIntro()
      else if (page === 'online') leaveRoom()
      else if (page === 'login' || page === 'privacy') setPage(back)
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
      {!inMenu && <Hud game={game} match={match} bout={bout} fighters={fighters} onExit={mode === 'net' ? askLeave : undefined} />}
      {screen === 'bout' && !paused && <Pad game={game} />}
      {screen === 'bout' && mode === 'net' && online && !online.gone && <NetStatus state={online} />}

      {inMenu && !intro && page === 'splash' && <Splash key={splashPair.join()} pair={splashPair} onStart={enter} />}
      {mainMenu && (
        <Menu
          onContinue={current ? () => setPage('bracket') : undefined}
          onTournament={() => setPage('tournament')}
          onFree={() => setPage('select')}
          onLeaderboard={() => showBoard('winners')}
          onSettings={() => setPage('settings')}
          onOnline={config ? () => setPage('online') : undefined}
          onLogin={canEnter ? () => open('login') : undefined}
          notice={interrupted ? INTERRUPTED : undefined}
        />
      )}
      {inMenu && !intro && page === 'settings' && <Settings {...settings} account={accountBox} onErase={erase} onBack={() => setPage('menu')} />}
      {inMenu && !intro && page === 'online' && (room && online ? (
        <OnlineRoomScreen
          link={location.origin + location.pathname + roomHash(invite!)} state={online} open={hosted === invite!.room}
          onReady={() => room.ready()} onLeave={() => leaveRoom('online')}
        />
      ) : (
        <OnlineSelect
          key={invite?.room ?? ''} invite={invite} preferred={pair[0]} unlocked={unlocked} beaten={beaten} error={roomError} busy={entering}
          open={openRoom} setOpen={chooseOpen} name={me?.nickname ?? name} setName={me ? undefined : chooseName}
          onStart={(fighter, target) => void enterRoom(fighter, target)} onBack={() => leaveRoom()}
        />
      ))}
      {inMenu && !intro && page === 'login' && config && (
        <Login
          config={config} title={canSave ? 'Сохранить результат в таблице?' : 'Вход'} notice={accountNotice} name={name} setName={chooseName}
          onGoogle={(c) => void account.googleLogin(c).then(() => setPage(back))}
          onDev={() => void account.devLogin().then(() => setPage(back))}
          onPrivacy={() => setPage('privacy')}
          onSkip={() => { loginDeclined.current = true; setPage(back) }}
        />
      )}
      {inMenu && !intro && page === 'privacy' && <Privacy onBack={() => setPage(canEnter && back !== 'settings' ? 'login' : back)} />}
      {inMenu && !intro && page === 'tournament' && (
        <TournamentSelect
          preferred={pair[0]} unlocked={unlocked} beaten={beaten} level={level} setLevel={chooseLevel}
          onStart={newTournament} onBack={() => setPage('menu')}
        />
      )}
      {inMenu && !intro && page === 'bracket' && bracketScreen()}
      {awarded && (
        <Award
          fighter={awarded.fighter} score={awarded.score} beaten={outcome!.unlocked} note={beatenNote}
          newChampion={awarded.fighter === 'ayaal' && awarded.matches.at(-1)?.opponent === 'dyuluur'}
          onBoard={toBoard} onMenu={() => setPage('menu')}
        />
      )}
      {inMenu && !intro && page === 'board' && (
        <Board
          progress={progress} available={WITH_MODEL} initial={boardTab} online={config !== null}
          nickname={me?.nickname ?? 'Ты'} onLogin={canSave ? () => open('login') : undefined} onBack={() => setPage('menu')}
        />
      )}
      {inMenu && !intro && page === 'select' && (
        <Select
          pair={pair} setPair={choosePair} unlocked={unlocked} beaten={beaten} level={level} setLevel={chooseLevel} arena={arena} setArena={chooseArena}
          onReady={() => start({ kind: 'free', fighters: pair, level })} onBack={() => setPage('menu')}
        />
      )}
      {inMenu && intro?.step === 'help' && (
        <Help single={intro.fight.kind === 'challenge'} onBack={backFromIntro} onDone={() => { save('help', 'seen'); setIntro({ ...intro, step: 'versus' }) }} />
      )}
      {inMenu && intro?.step === 'versus' && (
        // Новая ссылка во время «против» — новый отсчёт: прежний начал бы старый бой.
        <Versus key={intro.subtitle + JSON.stringify(intro.fight)} pair={intro.fight.fighters} subtitle={intro.subtitle} held={held} onDone={() => launch(intro.fight)} />
      )}

      {screen === 'result' && (mode === 'net' ? netResult() : mode === 'tournament' ? tournamentResult() : mode === 'challenge' && challenge ? (
        <ChallengeResult
          challenge={challenge} match={match} bout={bout} fighters={fighters} onShare={share}
          onAgain={() => game.nextBout()} onMenu={() => leave('menu')}
        />
      ) : (
        <Result match={match} bout={bout} fighters={fighters} onNext={() => game.nextBout()} onMenu={() => game.toMenu()} onShare={share} />
      ))}
      {shareSheet && card && <ShareSheet image={card.file} url={card.url} onClose={() => setShareSheet(false)} />}
      {paused && !pauseSettings && (
        <Pause
          onResume={() => game.resume()} onSettings={() => setPauseSettings(true)}
          onSurrender={mode === 'tournament' ? surrender : () => leave('menu')}
        />
      )}
      {paused && pauseSettings && <Settings {...settings} onBack={() => setPauseSettings(false)} />}

      {!inMenu && online?.error && (
        <div className="sheet solid">
          <h2>Нет связи</h2>
          <p className="lead">{errorText(online.error)}</p>
          <button className="btn primary" autoFocus onClick={() => leaveRoom()}>В меню</button>
        </div>
      )}
      {question && <Confirm question={question} onClose={() => setQuestion(null)} />}

      {failed && <div className="sheet solid"><h2>3D не запустилось</h2><p className="lead">Включите аппаратное ускорение или откройте игру в другом браузере.</p></div>}
    </main>
  )
}
