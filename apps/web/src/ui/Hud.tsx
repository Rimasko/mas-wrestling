import { useEffect, useRef } from 'react'
import { FIGHTERS, tuning } from 'bout'
import type { BoutEvent, BoutState, FighterId, MatchState, Side } from 'bout'
import type { Game } from '../game.ts'
import { tap } from './tap.ts'
import { past } from './text.ts'

const BARS = [
  ['grip', 'Хват'],
  ['balance', 'Баланс'],
  ['stamina', 'Силы'],
] as const

/** Ниже этого шкала краснеет. */
export const LOW = 30

/** Сколько секунд после начала схватки звучит «Олор!», дальше — «Бэлэм!» до самого «Чэ!». */
const SIT_TIME = 0.6

function Panel({ side, name, wins }: { side: Side; name: string; wins: number }) {
  return (
    <section className={`panel side${side}`} aria-label={name}>
      <header>
        <b>{name}</b>
        <span className="wins" aria-label={`Побед: ${wins}`}>
          <i className={wins > 0 ? 'on' : ''} />
          <i className={wins > 1 ? 'on' : ''} />
        </span>
      </header>
      {BARS.map(([key, label]) => (
        <div className={`bar ${key}`} key={key}>
          <span>{label}</span>
          <div className="track">
            {key === 'stamina' && <div className="cap" data-cap={side} />}
            <div className="fill" data-fill={`${side}-${key}`} />
          </div>
        </div>
      ))}
    </section>
  )
}

export function Hud({ game, match, bout, fighters, onExit }: {
  game: Game
  match: MatchState
  bout: BoutState
  fighters: readonly [FighterId, FighterId]
  /** В сети паузы нет: вместо неё кнопка выхода. */
  onExit?: () => void
}) {
  const [me, opp] = fighters
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = root.current!
    const get = (q: string) => el.querySelector<HTMLElement>(q)!
    const fills = ([0, 1] as const).map((side) => BARS.map(([key]) => [key, get(`[data-fill="${side}-${key}"]`)] as const))
    const caps = [get('[data-cap="0"]'), get('[data-cap="1"]')]
    const time = get('.time')
    const marker = get('.marker')
    const call = get('.call')
    const width = (node: HTMLElement, v: number) => { node.style.transform = `scaleX(${v / 100})` }
    let raf = 0
    let callUntil = 0

    const draw = () => {
      const s = game.getSnapshot().bout
      s.fighters.forEach((f, i) => {
        for (const [key, node] of fills[i]) {
          width(node, f[key])
          node.classList.toggle('low', f[key] < LOW)
        }
        width(caps[i], 100 - f.staminaMax)
      })
      time.textContent = s.phase === 'ready' ? '–' : String(Math.max(0, Math.ceil(tuning.TIME_LIMIT - s.t)))
      marker.style.left = `${50 - s.mas * 50}%`
      if (performance.now() > callUntil) {
        // Команды только на экране: правила и момент «Чэ!» они не трогают.
        const text = s.phase !== 'ready' ? '' : s.t < SIT_TIME ? 'Олор!' : 'Бэлэм!'
        if (call.textContent !== text) call.textContent = text
        if (call.className !== 'call wait') call.className = 'call wait'
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)

    const shout = (text: string, cls: string, ms: number) => {
      call.textContent = text
      call.className = `call ${cls}`
      callUntil = performance.now() + ms
    }
    const pop = (side: Side, text: string) => {
      const host = get(`.pops.side${side}`)
      const node = document.createElement('div')
      node.textContent = text
      host.prepend(node)
      while (host.children.length > 3) host.lastChild!.remove()
      setTimeout(() => node.remove(), 1100)
    }
    const onEvent = (e: BoutEvent, s: BoutState) => {
      if (e.type === 'go') shout('Чэ!', 'go', 650)
      if (e.type === 'falseStart') shout(e.side === 0 ? 'Рано! Шаг и рывок — после «Чэ!»' : `${FIGHTERS[opp].name} ${past(opp, 'поспешил')}`, 'warn', 900)
      if (e.type === 'jerk') {
        const target = s.fighters[e.side === 0 ? 1 : 0]
        if (target.bracing) pop(e.side, 'Рывок в упор')
        else if (target.stepLeft > 0) pop(e.side, 'Рывок на шаге!')
        else pop(e.side, 'Рывок')
      }
      if (e.type === 'cut') pop(e.side, 'Обман!')
      if (e.type === 'edge') pop(e.side, 'Край доски')
    }
    game.onEvents.add(onEvent)
    return () => {
      cancelAnimationFrame(raf)
      game.onEvents.delete(onEvent)
    }
  }, [game, bout, opp])

  return (
    <div className="hud" ref={root}>
      <Panel side={0} name={FIGHTERS[me].name} wins={match.score[0]} />
      <div className="center">
        <div className="time">–</div>
        <div className="mas" aria-hidden="true">
          <div className="marker" />
        </div>
        <button className="pause" {...tap(onExit ?? (() => game.pause()))} aria-label={onExit ? 'Выйти из боя' : 'Пауза'}>{onExit ? '✕' : 'II'}</button>
      </div>
      <Panel side={1} name={FIGHTERS[opp].name} wins={match.score[1]} />
      <div className="pops side0" />
      <div className="pops side1" />
      <div className="call wait" role="status" />
    </div>
  )
}
