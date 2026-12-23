import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMixer, soundUrls } from '../src/audio/mixer.ts'
import type { SoundId } from '../src/audio/mixer.ts'

/** Параметр узла: помнит, к чему его вели. */
const param = () => {
  const p = {
    value: 1,
    target: 1,
    setValueAtTime: (v: number) => { p.value = v },
    linearRampToValueAtTime: (v: number) => { p.target = v },
    setValueCurveAtTime: () => {},
    cancelScheduledValues: () => {},
  }
  return p
}

interface FakeSource {
  buffer: { duration: number; name: string } | null
  startedAt: number | null
  stoppedAt: number | null
  onended: (() => void) | null
  playbackRate: ReturnType<typeof param>
}

/** Поддельный Web Audio: звука нет, но видно, что запускали и что останавливали. */
function fakeAudio(opts: { broken?: string[] } = {}) {
  const contexts: FakeContext[] = []
  const sources: FakeSource[] = []
  class FakeContext {
    currentTime = 0
    state = 'suspended'
    destination = {}
    closed = false
    constructor() { contexts.push(this) }
    resume() { this.state = 'running'; return Promise.resolve() }
    suspend() { this.state = 'suspended'; return Promise.resolve() }
    close() { this.closed = true; return Promise.resolve() }
    createGain() { return { gain: param(), connect: () => {}, disconnect: () => {} } }
    createStereoPanner() { return { pan: param(), connect: () => {}, disconnect: () => {} } }
    createBufferSource() {
      const src = {
        buffer: null, startedAt: null, stoppedAt: null, onended: null, playbackRate: param(),
        connect: () => {}, disconnect: () => {},
        start: (at = 0) => { src.startedAt = at },
        stop: (at = 0) => { src.stoppedAt = at },
      } as FakeSource & Record<string, unknown>
      sources.push(src)
      return src
    }
    decodeAudioData(data: ArrayBuffer) {
      const name = new TextDecoder().decode(data)
      if (opts.broken?.includes(name)) return Promise.reject(new Error('битый файл'))
      return Promise.resolve({ duration: name.startsWith('amb') ? 12 : 0.5, name })
    }
  }
  vi.stubGlobal('AudioContext', FakeContext)
  return { contexts, sources }
}

const IDS: SoundId[] = ['che', 'step', 'fall', 'amb_pro', 'amb_gym']
/** Вместо MP3 — data-ссылка с именем звука. */
const link = (name: string) => `data:audio/mpeg;base64,${btoa(name)}`
const FILES = Object.fromEntries(IDS.map((id) => [id, [link(id)]]))
const settle = () => new Promise((r) => setTimeout(r, 0))
const gesture = async () => {
  window.dispatchEvent(new Event('pointerup'))
  await settle()
}
const named = (sources: FakeSource[], name: string) => sources.filter((s) => s.buffer?.name === name)

let mixers: ReturnType<typeof createMixer>[] = []
const make = (enabled = true) => {
  const m = createMixer(enabled, FILES)
  mixers.push(m)
  return m
}
afterEach(() => {
  mixers.forEach((m) => m.dispose())
  mixers = []
  vi.unstubAllGlobals()
})

describe('микшер', () => {
  it('до первого касания контекста нет, после — есть и запущен', async () => {
    const audio = fakeAudio()
    make()
    expect(audio.contexts).toHaveLength(0)
    await gesture()
    expect(audio.contexts).toHaveLength(1)
    expect(audio.contexts[0].state).toBe('running')
  })

  it('выключенный ничего не создаёт', async () => {
    const audio = fakeAudio()
    const m = make(false)
    m.ambience('amb_pro')
    await gesture()
    m.play('step')
    expect(audio.contexts).toHaveLength(0)
    expect(audio.sources).toHaveLength(0)
  })

  it('четвёртый одинаковый звук останавливает первый', async () => {
    const audio = fakeAudio()
    const m = make()
    await gesture()
    for (let i = 0; i < 4; i++) m.play('step')
    m.play('fall')
    const steps = named(audio.sources, 'step')
    expect(steps.map((s) => s.stoppedAt !== null)).toEqual([true, false, false, false])
    expect(named(audio.sources, 'fall')[0].stoppedAt).toBeNull()
  })

  it('отзвучавшие не занимают место', async () => {
    const audio = fakeAudio()
    const m = make()
    await gesture()
    for (let i = 0; i < 3; i++) m.play('step')
    named(audio.sources, 'step')[0].onended!()
    m.play('step')
    expect(named(audio.sources, 'step').every((s) => s.stoppedAt === null)).toBe(true)
  })

  it('дважды тот же фон — второй не запускается', async () => {
    const audio = fakeAudio()
    const m = make()
    await gesture()
    m.ambience('amb_pro')
    await settle()
    const n = named(audio.sources, 'amb_pro').length
    m.ambience('amb_pro')
    m.ambience('amb_pro', 0.5)
    await settle()
    expect(named(audio.sources, 'amb_pro')).toHaveLength(n)
  })

  it('петля фона идёт с нахлёстом 1,5 с и продолжается', async () => {
    const audio = fakeAudio()
    const m = make()
    m.ambience('amb_pro')
    await gesture()
    const beds = () => named(audio.sources, 'amb_pro')
    expect(beds().map((s) => s.startedAt)).toEqual([0, 10.5])
    beds()[0].onended!()
    expect(beds().map((s) => s.startedAt)).toEqual([0, 10.5, 21])
  })

  it('смена фона: старый уходит за 0,8 с и не продолжается', async () => {
    const audio = fakeAudio()
    const m = make()
    await gesture()
    m.ambience('amb_pro')
    await settle()
    m.ambience('amb_gym')
    await settle()
    const old = named(audio.sources, 'amb_pro')
    expect(old.every((s) => s.stoppedAt === 0.8)).toBe(true)
    old[0].onended!()
    expect(named(audio.sources, 'amb_pro')).toHaveLength(old.length)
    expect(named(audio.sources, 'amb_gym').length).toBeGreaterThan(0)
  })

  it('быстрая смена арен не оставляет двух фонов', async () => {
    const audio = fakeAudio()
    const m = make()
    await gesture()
    m.ambience('amb_pro')
    m.ambience('amb_gym')
    await settle()
    expect(named(audio.sources, 'amb_pro')).toHaveLength(0)
    expect(named(audio.sources, 'amb_gym')).toHaveLength(2)
  })

  it('пауза стопорит контекст, касание на паузе его не будит', async () => {
    const audio = fakeAudio()
    const m = make()
    await gesture()
    m.hold(true)
    await gesture()
    expect(audio.contexts[0].state).toBe('suspended')
    m.play('step')
    expect(named(audio.sources, 'step')).toHaveLength(0)
    m.hold(false)
    expect(audio.contexts[0].state).toBe('running')
  })

  it('выключение останавливает всё, включение возвращает фон', async () => {
    const audio = fakeAudio()
    const m = make()
    await gesture()
    m.ambience('amb_pro')
    await settle()
    m.play('step')
    m.setEnabled(false)
    expect(audio.sources.every((s) => s.stoppedAt !== null)).toBe(true)
    const n = audio.sources.length
    m.play('step')
    expect(audio.sources).toHaveLength(n)
    m.setEnabled(true)
    await settle()
    expect(named(audio.sources, 'amb_pro').filter((s) => s.stoppedAt === null)).toHaveLength(2)
  })

  it('битый или отсутствующий файл — тишина без ошибок', async () => {
    const audio = fakeAudio({ broken: ['step', 'amb_pro'] })
    const m = make()
    await gesture()
    expect(() => {
      m.play('step')
      m.play('whistle')
      m.ambience('amb_pro')
    }).not.toThrow()
    await settle()
    expect(audio.sources).toHaveLength(0)
  })

  it('без Web Audio игра идёт молча', async () => {
    vi.stubGlobal('AudioContext', undefined)
    const m = make()
    await gesture()
    expect(() => {
      m.play('step')
      m.ambience('amb_pro')
      m.hold(true)
      m.setEnabled(false)
    }).not.toThrow()
  })

  it('дубли берёт случайно, но не один и тот же подряд; битый выпадает', async () => {
    const audio = fakeAudio({ broken: ['step3'] })
    const rolls = [0, 0, 0.99, 0.99]
    const m = createMixer(true, { step: ['step1', 'step2', 'step3', 'step4'].map(link) }, () => rolls.shift()!)
    mixers.push(m)
    await gesture()
    for (let i = 0; i < 4; i++) m.play('step')
    expect(audio.sources.map((s) => s.buffer!.name)).toEqual(['step1', 'step2', 'step4', 'step2'])
  })

  it('берёт только MP3 с известными именами и собирает дубли', () => {
    expect(soundUrls({
      '../assets/sound/step-1.mp3': 'a', '../assets/sound/step-2.mp3': 'b', '/assets/mas_torn-4.mp3': 'c',
      '../assets/sound/чужой-1.mp3': 'd', '../assets/sound/fall.mp3': 'e',
    })).toEqual({ step: ['a', 'b'], mas_torn: ['c'] })
  })
})
