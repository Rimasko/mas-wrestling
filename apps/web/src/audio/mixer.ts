import { bytes } from '../bytes.ts'

export const SOUND_IDS = [
  'che', 'board_creak', 'step', 'jerk_hit', 'jerk_heavy', 'jerk_block', 'effort_hero', 'effort_champion',
  'breath_tired', 'whistle', 'fall', 'drag', 'mas_torn',
  'cheer_pro', 'cheer_gym', 'cheer_ysyakh', 'amb_pro', 'amb_gym', 'amb_ysyakh', 'ui_tap',
] as const

export type SoundId = (typeof SOUND_IDS)[number]
/** У звука может быть несколько дублей: каждый раз берётся случайный, но не тот же подряд. */
export type SoundFiles = Partial<Record<SoundId, string[]>>

export interface Mixer {
  play(id: SoundId, opts?: { gain?: number; rate?: number; pan?: number }): void
  /** Фон с перекрёстным затуханием петли 1,5 с; null — тишина. Арены переходят одна в другую за 2,5 с. */
  ambience(id: SoundId | null, gain?: number): void
  setEnabled(on: boolean): void
  /** Пауза игры и скрытая вкладка. */
  hold(on: boolean): void
  dispose(): void
}

/** Ссылки на звуки по именам файлов `<id>-<дубль>.mp3`. Чего в папке нет, то молчит. */
export function soundUrls(found: Record<string, string>): SoundFiles {
  const files: SoundFiles = {}
  for (const [path, url] of Object.entries(found)) {
    const id = /([a-z_]+)-\d+\.mp3$/.exec(path)?.[1] as SoundId | undefined
    if (id && SOUND_IDS.includes(id)) (files[id] ??= []).push(url)
  }
  return files
}

const FILES = soundUrls(import.meta.glob<string>('../assets/sound/*.mp3', { eager: true, query: '?url', import: 'default' }))

/** Файлы сведены к одной громкости; тут — кто в бою главный. Не указан — 1. */
const LEVEL: Partial<Record<SoundId, number>> = {
  step: 0.45, board_creak: 0.5, breath_tired: 0.45, ui_tap: 0.15, cheer_pro: 0.7, cheer_gym: 0.7, cheer_ysyakh: 0.7,
}
/** Одинаковых звуков разом, дальше вытесняется самый старый. */
const VOICES = 3
const LOOP_FADE = 1.5
const SWITCH = 2.5
/** Фон только угадывается за боем. */
const BED_LEVEL = 0.2
/** Браузер пускает звук только из касания или клавиши. Для пальца это отпускание, а не нажатие. */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']
/** Равная мощность: на стыке петли громкость не проваливается. */
const FADE_IN = Float32Array.from({ length: 33 }, (_, i) => Math.sin((i / 32) * (Math.PI / 2)))
const FADE_OUT = FADE_IN.slice().reverse()

interface Bed {
  id: SoundId
  out: GainNode
  sources: Set<AudioBufferSourceNode>
  /** Когда начинать следующий кусок петли. */
  next: number
  dead: boolean
}

export function createMixer(enabled: boolean, files: SoundFiles = FILES, random: () => number = Math.random): Mixer {
  let ctx: AudioContext | null = null
  let held = false
  let wanted: SoundId | null = null
  let level = 1
  let bed: Bed | null = null
  const loading = new Map<SoundId, Promise<AudioBuffer[]>>()
  const buffers = new Map<SoundId, AudioBuffer[]>()
  const last = new Map<SoundId, AudioBuffer>()
  const voices = new Map<SoundId, AudioBufferSourceNode[]>()

  function load(id: SoundId): Promise<AudioBuffer[]> {
    let job = loading.get(id)
    if (!job) {
      const audio = ctx!
      // Битый дубль просто выпадает, остальные играют.
      job = Promise.all((files[id] ?? []).map((url) => bytes(url)
        .then((data) => audio.decodeAudioData(data))
        .catch(() => null)))
        .then((all) => {
          const good = all.filter((b) => b !== null)
          buffers.set(id, good)
          return good
        })
      loading.set(id, job)
    }
    return job
  }

  function choose(id: SoundId): AudioBuffer | undefined {
    const all = buffers.get(id) ?? []
    const fresh = all.length > 1 ? all.filter((b) => b !== last.get(id)) : all
    const buffer = fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))]
    if (buffer) last.set(id, buffer)
    return buffer
  }

  function unlock(): void {
    if (!enabled) return
    if (!ctx) {
      try {
        ctx = new AudioContext()
      } catch {
        return
      }
      // Эффекты декодируем заранее, фон — только тот, что нужен сейчас.
      for (const id of Object.keys(files) as SoundId[]) if (!id.startsWith('amb_')) void load(id)
      syncBed()
      if (held) void ctx.suspend().catch(() => {})
    }
    if (!held && ctx.state !== 'running') void ctx.resume().catch(() => {})
  }

  function ramp(param: AudioParam, to: number): void {
    const now = ctx!.currentTime
    const from = param.value
    param.cancelScheduledValues(now)
    param.setValueAtTime(from, now)
    param.linearRampToValueAtTime(to, now + SWITCH)
  }

  function segment(b: Bed, buffer: AudioBuffer, at: number, first: boolean): void {
    const source = ctx!.createBufferSource()
    const gain = ctx!.createGain()
    source.buffer = buffer
    const fade = Math.min(LOOP_FADE, buffer.duration * 0.45)
    // Первый кусок въезжает общей громкостью фона.
    if (!first) gain.gain.setValueCurveAtTime(FADE_IN, at, fade)
    gain.gain.setValueCurveAtTime(FADE_OUT, at + buffer.duration - fade, fade)
    source.connect(gain)
    gain.connect(b.out)
    source.onended = () => {
      b.sources.delete(source)
      gain.disconnect()
      // Следующий кусок заводим по часам звука: на паузе они стоят.
      if (!b.dead) segment(b, buffer, b.next, false)
    }
    b.sources.add(source)
    b.next = at + buffer.duration - fade
    source.start(at)
  }

  function dropBed(): void {
    if (!bed) return
    bed.dead = true
    ramp(bed.out.gain, 0)
    for (const s of bed.sources) s.stop(ctx!.currentTime + SWITCH)
    bed = null
  }

  function syncBed(): void {
    if (!ctx || !enabled) return
    if (bed && bed.id === wanted) {
      ramp(bed.out.gain, level * BED_LEVEL)
      return
    }
    const id = wanted
    if (!id) {
      dropBed()
      return
    }
    // Старый фон играет, пока новый не готов: между аренами нет провала.
    void load(id).then(([buffer]) => {
      if (!ctx || !enabled || wanted !== id || bed?.id === id) return
      dropBed()
      if (!buffer) return
      const out = ctx.createGain()
      out.gain.value = 0
      ramp(out.gain, level * BED_LEVEL)
      out.connect(ctx.destination)
      bed = { id, out, sources: new Set(), next: 0, dead: false }
      segment(bed, buffer, ctx.currentTime, true)
      segment(bed, buffer, bed.next, false)
    })
  }

  for (const type of GESTURES) window.addEventListener(type, unlock, true)

  return {
    play(id, { gain = 1, rate = 1, pan = 0 } = {}) {
      if (!enabled || held || !ctx) return
      const buffer = choose(id)
      if (!buffer) return
      const list = voices.get(id) ?? []
      voices.set(id, list)
      while (list.length >= VOICES) list.shift()!.stop()
      const source = ctx.createBufferSource()
      const volume = ctx.createGain()
      source.buffer = buffer
      source.playbackRate.value = rate
      volume.gain.value = gain * (LEVEL[id] ?? 1)
      source.connect(volume)
      if (pan && ctx.createStereoPanner) {
        const panner = ctx.createStereoPanner()
        panner.pan.value = pan
        volume.connect(panner)
        panner.connect(ctx.destination)
      } else volume.connect(ctx.destination)
      source.onended = () => {
        const i = list.indexOf(source)
        if (i >= 0) list.splice(i, 1)
        volume.disconnect()
      }
      list.push(source)
      source.start()
    },
    ambience(id, gain = 1) {
      if (id === wanted && gain === level) return
      wanted = id
      level = gain
      syncBed()
    },
    setEnabled(on) {
      if (on === enabled) return
      enabled = on
      if (on) {
        if (ctx) syncBed()
        unlock()
        return
      }
      for (const list of voices.values()) for (const s of list.splice(0)) s.stop()
      if (!ctx) return
      dropBed()
      void ctx.suspend().catch(() => {})
    },
    hold(on) {
      held = on
      if (!ctx || !enabled) return
      void (on ? ctx.suspend() : ctx.resume()).catch(() => {})
    },
    dispose() {
      for (const type of GESTURES) window.removeEventListener(type, unlock, true)
      enabled = false
      void ctx?.close().catch(() => {})
      ctx = null
      bed = null
    },
  }
}
