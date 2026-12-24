import { FIGHTERS } from 'bout'
import type { FighterId } from 'bout'
import splash from '../assets/ui/splash.webp'
import { cleanName, seconds, shareUrl } from '../challenge.ts'
import type { Snapshot } from '../game.ts'
import type { ArenaId } from '../scene/arenas/types.ts'
import { drawOrnament } from '../scene/ornament.ts'
import { ROSTER } from '../scene/roster.ts'
import { past } from '../ui/text.ts'

export interface CardData {
  fighter: FighterId
  opponent: FighterId
  score: [number, number] | null
  name: string
  /** Лучшая схватка; без неё на картинке нет ни времени, ни вызова. */
  ms: number | null
  host: string
}

/**
 * Что показать и куда позвать после выигранного поединка; `null` — делиться нечем.
 * По сети вызова нет: живого соперника не повторить. `beaten` — выигран чужой вызов: там одна
 * схватка, поэтому поединок не кончается и счёта на картинке нет.
 */
export function victory(
  s: Pick<Snapshot, 'screen' | 'mode' | 'match' | 'fighters' | 'level' | 'stage' | 'best'>,
  here: { arena: ArenaId; name: string; base: string; host: string },
  beaten = false,
): { card: CardData; url: string } | null {
  if (s.screen !== 'result' || !(beaten || (s.match.over && s.match.winner === 0))) return null
  const [me, opp] = s.fighters
  const best = s.mode === 'net' ? null : s.best
  const name = cleanName(here.name)
  return {
    card: { fighter: me, opponent: opp, score: beaten ? null : [...s.match.score], name, ms: best?.ms ?? null, host: here.host },
    url: shareUrl(here.base, best && { ...best, me, opp, level: s.level, stage: s.stage, arena: here.arena, name, version: __MAS_VERSION__ }),
  }
}

export function cardText(d: CardData) {
  return {
    title: `Я ${past(d.fighter, 'победил')}`,
    score: d.score && `${d.score[0]} : ${d.score[1]}`,
    name: d.name || null,
    time: d.ms === null ? null : `${seconds(d.ms)} секунды`,
    ask: d.ms === null ? null : 'Сможешь быстрее?',
    host: d.host,
  }
}

const W = 1080
const H = 1920
/** Ширина, за которую текст не выходит. */
const WIDE = 960
// Те же цвета, что в style.css и screens.css: canvas переменных CSS не читает.
const NIGHT = '#0e1522'
const SNOW = '#f2f6fa'
const RIME = '#aeb9cc'
const BIRCH = '#e2b97a'
const BARK = '#6b4223'
const GOLD = '#f4c25b'
const MINE = '#8dbbff'
const THEIRS = '#ff9d98'

const display = (size: number) => `700 ${size}px Oswald, 'Arial Narrow', sans-serif`
const body = (size: number, weight = 700) => `${weight} ${size}px 'Golos Text', system-ui, sans-serif`

/** Картинка не загрузилась — карточка обойдётся без неё. */
async function load(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return null
  const image = new Image()
  image.src = src
  try {
    await image.decode()
    return image
  } catch {
    return null
  }
}

/** Карточка 1080 × 1920 под сторис. */
export async function drawCard(d: CardData): Promise<Blob> {
  const text = cardText(d)
  const mine = FIGHTERS[d.fighter].name.toUpperCase()
  const theirs = FIGHTERS[d.opponent].name.toUpperCase()
  // Шрифты делятся на наборы по знакам и сами для canvas не грузятся: называем весь текст карточки.
  const all = ['MAS МАС-РЕСТЛИНГ ПРОТИВ', mine, theirs, ...Object.values(text)].join(' ')
  const used = all + all.toUpperCase()
  await Promise.all([display(100), body(50), body(50, 500)].map((font) => document.fonts.load(font, used).catch(() => [])))
  await document.fonts.ready
  const [back, portrait] = await Promise.all([load(splash), load(ROSTER[d.fighter]?.portrait)])

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d')!
  c.textAlign = 'center'

  /** Строка с тенью; не влезает — уменьшаем кегль, а не сплющиваем буквы. */
  const line = (value: string, x: number, y: number, size: number, font: (size: number) => string, color: string, max = WIDE) => {
    c.font = font(size)
    const width = c.measureText(value).width
    if (width > max) c.font = font(Math.floor((size * max) / width))
    c.fillStyle = 'rgb(5 7 11 / 0.7)'
    c.fillText(value, x, y + size * 0.06)
    c.fillStyle = color
    c.fillText(value, x, y)
  }

  c.fillStyle = NIGHT
  c.fillRect(0, 0, W, H)
  if (back) {
    const scale = Math.max(W / back.width, H / back.height)
    c.drawImage(back, (W - back.width * scale) / 2, (H - back.height * scale) / 2, back.width * scale, back.height * scale)
    const shade = c.createLinearGradient(0, 0, 0, H)
    shade.addColorStop(0, 'rgb(14 21 34 / 0.35)')
    shade.addColorStop(0.55, 'rgb(14 21 34 / 0.6)')
    shade.addColorStop(1, 'rgb(14 21 34 / 0.92)')
    c.fillStyle = shade
    c.fillRect(0, 0, W, H)
  }

  // Верх и низ сторис закрывают кнопки приложения: важное держим между 100 и 1800.
  c.save()
  c.translate(W / 2, 160)
  c.scale(0.24, 0.24)
  drawOrnament(c, GOLD)
  c.restore()
  line('MAS', W / 2, 350, 130, display, BIRCH)
  line('МАС-РЕСТЛИНГ', W / 2, 410, 40, display, SNOW)
  line(text.title.toUpperCase(), W / 2, 550, 120, display, SNOW)

  // Без имени и времени портрет и счёт опускаются к середине: пустой низ смотрится оборванным.
  const drop = (text.name ? 0 : 40) + (text.time ? 0 : 130)
  const foot = 1250 + drop
  const size = 660
  if (portrait) c.drawImage(portrait, (W - size) / 2, foot - size, size, size)
  // Портрет обрезан по грудь: брусок прикрывает срез.
  c.fillStyle = BARK
  c.fillRect((W - size) / 2 - 40, foot, size + 80, 10)

  line(mine, 250, foot + 95, 66, display, MINE, 380)
  line(theirs, W - 250, foot + 95, 66, display, THEIRS, 380)
  if (text.score) line(text.score, W / 2, foot + 100, 84, display, SNOW, 200)
  else line('ПРОТИВ', W / 2, foot + 88, 40, display, RIME, 200)

  if (text.name) line(text.name, W / 2, foot + 190, 54, body, RIME)
  if (text.time) {
    line(text.time, W / 2, 1585, 120, display, GOLD)
    line(text.ask!, W / 2, 1685, 62, display, SNOW)
  }
  line(text.host, W / 2, 1800, 46, body, BIRCH)

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('карточка не нарисовалась'))), 'image/png')
  })
}
