import { describe, expect, it } from 'vitest'
import { bestBout, challengeHash, challengeLabel, cleanName, parseChallenge, seconds, shareUrl, verdict, verdictTitle } from '../src/challenge.ts'
import type { Challenge } from '../src/challenge.ts'

const C: Challenge = { me: 'keskil', opp: 'ivan', level: 'normal', stage: null, arena: 'ysyakh', seed: -5, warnings: [1, 0], ms: 14230, rules: 1, name: 'Айта.л' }

describe('ссылка-вызов', () => {
  it('ссылка разбирается обратно', () => {
    expect(parseChallenge(challengeHash(C))).toEqual(C)
    expect(parseChallenge(challengeHash({ ...C, stage: 'final', name: '' }))).toEqual({ ...C, stage: 'final', name: '' })
  })
  it('мусор не проходит', () => {
    const bad = (from: string, to: string) => challengeHash(C).replace(from, to)
    for (const hash of ['', '#room=abcdefghabcdefgh.men', '#vs=', '#vs=2.x', bad('keskil', 'никто'), bad('ivan', 'keskil'),
      bad('ivan', 'tuyaara'), bad('normal', 'god'), bad('ysyakh', 'луна'), bad('14230', '0'), bad('14230', '1e9'), bad('.10.', '.19.'), bad('.10.', '.20.'), bad('%D0', '%ZZ'),
      bad('keskil', 'toString'), bad('normal', 'toString'), bad('.-.', '.toString.'), bad('.-5.', '.2147483648.'), bad('14230', '600001')]) {
      expect(parseChallenge(hash), hash).toBeNull()
    }
  })
  it('номер правил — целое от 1 до 9999, остальное не вызов', () => {
    const at = (rules: string) => parseChallenge(`#vs=1.keskil.ivan.easy.-.gym.5.00.60000.${rules}.Нина`)
    expect(at('1')!.rules).toBe(1)
    expect(at('9999')!.rules).toBe(9999)
    for (const bad of ['0', '01', '-1', '1e3', '10000', '', '0123456789abcde']) expect(at(bad), bad).toBeNull()
  })
  it('ссылка первой сборки, с отпечатком вместо номера, — вызов, но время не сравнить', () => {
    const old = parseChallenge('#vs=1.keskil.ivan.easy.-.gym.5.00.60000.0123456789abcdef.Нина')!
    expect(old).toMatchObject({ me: 'keskil', opp: 'ivan', ms: 60000, name: 'Нина' })
    expect(verdict(old, 0, 1000, 1)).toBe('incomparable')
  })
  it('имя чистится и режется', () => {
    expect(cleanName('  a\u0007\u202eb  ')).toBe('ab')
    expect([...cleanName('я'.repeat(1000))]).toHaveLength(20)
    expect(cleanName('<b>')).toBe('<b>') // текст, React экранирует
  })
  it('чужое длинное имя из ссылки режется, а половина суррогата не роняет сборку', () => {
    const long = challengeHash({ ...C, name: '' }) + encodeURIComponent('я'.repeat(1000))
    expect(parseChallenge(long)?.name).toBe('я'.repeat(20))
    expect(parseChallenge(challengeHash({ ...C, name: 'a\ud800' }))?.name).toBe('a')
  })
  it('невидимые знаки не считаются именем', () => {
    const invisible = '\u3164\u115f\uffa0\u2800\u2028\u2029\u034f\ufe0f\u200d'
    expect(cleanName(invisible)).toBe('')
    expect(cleanName(`${invisible}a${invisible}b${invisible}`)).toBe('ab')
  })
  it('мессенджер отрезал точку у пустого имени — вызов цел', () => {
    const hash = challengeHash({ ...C, name: '' })
    expect(hash.endsWith('.')).toBe(true)
    expect(parseChallenge(hash.slice(0, -1))).toEqual({ ...C, name: '' })
    expect(parseChallenge(hash.slice(0, -2))).toBeNull() // без номера правил — не вызов
  })
  it('ссылка с именем не кончается знаком препинания', () => {
    for (const name of ['Айта.', 'Айта)', "a!'(*", 'Айта_', 'Айта~', 'Айта-', '_a_~-']) {
      const hash = challengeHash({ ...C, name })
      expect(hash, name).not.toMatch(/[.!'()*_~-]$/)
      expect(parseChallenge(hash)?.name).toBe(name)
    }
  })
  it('адрес с меткой', () => {
    expect(shareUrl('https://x.test/', C)).toBe(`https://x.test/?from=challenge${challengeHash(C)}`)
    expect(shareUrl('https://x.test/', null)).toBe('https://x.test/?from=share')
  })
  it('лучшая — самая короткая', () => {
    const win = (ms: number) => ({ seed: ms, warnings: [0, 0] as [number, number], ms })
    expect(bestBout([win(20000), win(9000)])).toEqual(win(9000))
    expect(bestBout([])).toBeNull()
  })
  it('итог вызова', () => {
    const v = C.rules
    expect([verdict(C, 0, 12000, v), verdict(C, 0, 14249, v), verdict(C, 0, 16000, v), verdict(C, 1, 5000, v), verdict(C, null, 60000, v), verdict(C, 0, 1000, v + 1)])
      .toEqual(['faster', 'same', 'slower', 'lost', 'draw', 'incomparable'])
    expect(seconds(14230)).toBe('14,2')
  })
})

describe('подписи вызова', () => {
  const c: Challenge = {
    me: 'keskil', opp: 'ivan', level: 'easy', stage: null, arena: 'gym',
    seed: 5, warnings: [0, 0], ms: 14200, rules: 1, name: 'Нина',
  }

  it('на «против»: с именем, без имени и при других правилах', () => {
    expect(challengeLabel(c, c.rules)).toBe('Вызов от Нина: быстрее 14,2 с')
    expect(challengeLabel({ ...c, name: '' }, c.rules)).toBe('Вызов: быстрее 14,2 с')
    expect(challengeLabel(c, c.rules + 1)).toBe('Вызов от Нина: правила обновились, время не сравнить')
  })
  it('заголовок итога', () => {
    expect([
      verdictTitle('faster', 12000, c), verdictTitle('same', 14200, c), verdictTitle('slower', 16000, c),
      verdictTitle('lost', 9000, c), verdictTitle('draw', 9000, c), verdictTitle('incomparable', 9000, c),
    ]).toEqual([
      'Быстрее: 12,0 против 14,2', 'Столько же: 14,2 против 14,2', 'Медленнее: 16,0 против 14,2',
      'Схватка проиграна', 'Никто не победил', 'Правила обновились, время не сравнить',
    ])
  })
})
