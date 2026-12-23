import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { FighterId } from 'bout'
import { createMixer } from '../audio/mixer.ts'
import type { Mixer } from '../audio/mixer.ts'
import { createSoundtrack } from '../audio/soundtrack.ts'
import type { Soundtrack } from '../audio/soundtrack.ts'
import type { Game } from '../game.ts'
import type { ArenaId } from '../scene/arenas/index.ts'
import { createBoutView } from '../scene/view.ts'
import type { BoutView, Quality } from '../scene/view.ts'
import { syncTurn } from './turn.ts'
import { savedArena, savedQuality, savedSound } from './prefs.ts'

export interface StageProps {
  arena: ArenaId
  quality: Quality
  sound: boolean
  fighters: [FighterId, FighterId]
  /** Не бой и не итог: камера облетает арену, фон тише. */
  menu: boolean
  /** Награждение этого бойца; null — обычная сцена. */
  award: FighterId | null
}

/** Сцена и звук: создаются один раз и дальше следуют за тем, что выбрано на экранах. */
export function useStage(game: Game, canvas: RefObject<HTMLCanvasElement | null>, { arena, quality, sound, fighters, menu, award }: StageProps) {
  const view = useRef<BoutView | null>(null)
  const audio = useRef<{ mixer: Mixer; track: Soundtrack } | null>(null)
  const [failed, setFailed] = useState(false)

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
    const resize = () => v.resize(...syncTurn())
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

  // Смена арены и графики пересобирает сцену, поэтому только по настоящему изменению.
  const shownArena = useRef(arena)
  useEffect(() => {
    if (shownArena.current === arena) return
    shownArena.current = arena
    view.current?.setArena(arena)
  }, [arena])
  const shownQuality = useRef(quality)
  useEffect(() => {
    if (shownQuality.current === quality) return
    shownQuality.current = quality
    view.current?.setQuality(quality)
  }, [quality])
  const [me, opp] = fighters
  useEffect(() => {
    view.current?.setFighters([me, opp])
    audio.current?.track.setFighters([me, opp])
  }, [me, opp])
  useEffect(() => {
    view.current?.setMenu(menu)
    audio.current?.track.setMenu(menu)
  }, [menu])
  useEffect(() => view.current?.setAward(award), [award])
  useEffect(() => audio.current?.track.setArena(arena), [arena])
  useEffect(() => audio.current?.mixer.setEnabled(sound), [sound])

  return {
    failed,
    /** Звать прямо из обработчика касания: позже браузер может не дать завести звук. */
    enableSound: (on: boolean) => audio.current?.mixer.setEnabled(on),
  }
}
