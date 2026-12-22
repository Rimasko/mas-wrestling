import { useEffect, useRef } from 'react'
import { tuning } from 'bout'
import type { BoutEvent, BoutState, MatchState, Side } from 'bout'
import type { Game } from '../game.ts'
import { tap } from './tap.ts'

const BARS = [
  ['grip', 'Хват'],
  ['balance', 'Баланс'],
  ['stamina', 'Силы'],
] as const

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

export function Hud({ game, match, bout }: { game: Game; match: MatchState; bout: BoutState }) {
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
          node.classList.toggle('low', f[key] < 30)
        }
        width(caps[i], 100 - f.staminaMax)
      })
      time.textContent = s.phase === 'ready' ? '–' : String(Math.max(0, Math.ceil(tuning.TIME_LIMIT - s.t)))
      marker.style.left = `${50 - s.mas * 50}%`
      if (performance.now() > callUntil) {
        call.textContent = s.phase === 'ready' ? 'Жди «Чэ!»' : ''
        call.className = 'call wait'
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
      if (e.type === 'falseStart') shout(e.side === 0 ? 'Рано! Шаг и рывок — после «Чэ!»' : 'Соперник поспешил', 'warn', 900)
      if (e.type === 'jerk') {
        const target = s.fighters[e.side === 0 ? 1 : 0]
        if (target.bracing) pop(e.side, 'Рывок в упор')
        else if (target.stepLeft > 0) pop(e.side, 'Рывок на шаге!')
        else pop(e.side, 'Рывок')
      }
      if (e.type === 'cut') pop(e.side, 'Обманул!')
      if (e.type === 'edge') pop(e.side, 'Край доски')
    }
    game.onEvents.add(onEvent)
    return () => {
      cancelAnimationFrame(raf)
      game.onEvents.delete(onEvent)
    }
  }, [game, bout])

  return (
    <div className="hud" ref={root}>
      <Panel side={0} name="Ты" wins={match.score[0]} />
      <div className="center">
        <div className="time">–</div>
        <div className="mas" aria-hidden="true">
          <div className="marker" />
        </div>
        <button className="pause" {...tap(() => game.pause())} aria-label="Пауза">II</button>
      </div>
      <Panel side={1} name="Соперник" wins={match.score[1]} />
      <div className="pops side0" />
      <div className="pops side1" />
      <div className="call wait" role="status" />
    </div>
  )
}
