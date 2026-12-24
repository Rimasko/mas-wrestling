import { useEffect, useState, useSyncExternalStore } from 'react'
import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import { ApiError, createRoom } from '../api.ts'
import { counter } from '../counter.ts'
import type { Game } from '../game.ts'
import { connectRoom, parseRoomHash, roomHash } from '../net/online.ts'
import type { Invite, OnlineRoom, OnlineState } from '../net/online.ts'

/** Без комнаты подписываться не на что. */
const NO_ROOM = () => () => {}

export const clearHash = () => history.replaceState(null, '', location.pathname + location.search)

export interface RoomFlow {
  room: OnlineRoom | null
  online: OnlineState | null
  invite: Invite | null
  /** Код своей открытой комнаты. */
  hosted: string | null
  error: string | null
  /** Комната создаётся. */
  busy: boolean
  /** Войти по приглашению, а без него — создать комнату. */
  enter(fighter: FighterId, target?: Invite | null): Promise<void>
  /** Пришла ссылка на комнату. */
  accept(invite: Invite): void
  /** Забыть комнату, не трогая адрес: в нём уже может быть другая ссылка. */
  drop(): void
  /** Выйти из комнаты и сетевого боя. Страницу выбирает вызвавший. */
  leave(): void
}

/** Всё о комнате, от ссылки до выхода. */
export function useRoom(game: Game, o: {
  /** Комната, в которую вернулись после перезагрузки. */
  resumed: OnlineRoom | null
  name: string
  /** Показывать ли свою комнату в общем списке. */
  open: boolean
}): RoomFlow {
  const [invite, setInvite] = useState<Invite | null>(() => parseRoomHash(location.hash))
  const [room, setRoom] = useState(o.resumed)
  const [hosted, setHosted] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const online = useSyncExternalStore(room?.subscribe ?? NO_ROOM, () => room?.getSnapshot() ?? null)

  const join = (target: Invite, fighter: FighterId) => {
    history.replaceState(null, '', roomHash(target))
    setInvite(target)
    setRoom(connectRoom(game, target.room, fighter, o.name))
  }
  const enter = async (fighter: FighterId, target = invite) => {
    setError(null)
    if (target) return join(target, fighter)
    setBusy(true)
    try {
      const code = await createRoom(o.open)
      setHosted(o.open ? code : null)
      join({ room: code, division: FIGHTERS[fighter].division }, fighter)
    } catch (error) {
      setError(error instanceof ApiError ? error.code : 'lost')
    }
    setBusy(false)
  }
  const drop = () => {
    room?.leave()
    setRoom(null)
    setInvite(null)
  }
  const leave = () => {
    if (game.getSnapshot().screen !== 'menu') game.toMenu()
    drop()
    setError(null)
    clearHash()
  }
  // Отказ по группе или занятой комнате не должен запирать: возвращаемся к выбору бойца.
  useEffect(() => {
    if (online?.error !== 'fighter' || !room) return
    room.leave()
    setRoom(null)
    setError('fighter')
  }, [online?.error])
  useEffect(() => { if (online?.desync) counter.desynced() }, [online?.desync])

  return { room, online, invite, hosted, error, busy, enter, accept: setInvite, drop, leave }
}
