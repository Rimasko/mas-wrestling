import { beforeEach, expect, it } from 'vitest'
import { InputState } from '../src/input/input.ts'
import { bindKeyboard } from '../src/input/keyboard.ts'
import { bindPad } from '../src/input/touch.ts'

let i: InputState
beforeEach(() => { i = new InputState(); document.body.innerHTML = '' })

it('два пальца сразу', () => {
  i.press('pull', 'p1')
  i.press('right', 'p2')
  expect(i.take()).toMatchObject({ pull: true, step: 1 })
})
it('шаг и рывок отдаются один раз', () => {
  i.press('left', 'p1')
  i.press('jerk', 'p2')
  expect(i.take()).toMatchObject({ step: -1, jerk: true })
  expect(i.take()).toMatchObject({ step: 0, jerk: false })
})
it('быстрые тапы между тиками не теряются', () => {
  i.press('left', 'p1'); i.release('p1'); i.press('left', 'p1'); i.release('p1')
  expect(i.take().step).toBe(-1)
  expect(i.take().step).toBe(-1)
  expect(i.take().step).toBe(0)
})
it('тяга держится, пока держит хоть один источник', () => {
  i.press('pull', 'p1'); i.press('pull', 'key')
  i.release('p1')
  expect(i.take().pull).toBe(true)
  i.release('key')
  expect(i.take().pull).toBe(false)
})
it('клавиши работают по физическому месту, автоповтор не шагает', () => {
  const off = bindKeyboard(window, i)
  const key = (type: string, code: string, init = {}) => window.dispatchEvent(new KeyboardEvent(type, { code, key: 'в', ...init }))
  key('keydown', 'KeyD')
  key('keydown', 'KeyD', { repeat: true })
  expect(i.take().step).toBe(1)
  expect(i.take().step).toBe(0)
  key('keydown', 'KeyJ')
  expect(i.take().pull).toBe(true)
  window.dispatchEvent(new Event('blur'))
  expect(i.take().pull).toBe(false)
  off()
})

function pad() {
  const el = document.createElement('div')
  el.innerHTML = '<button data-action="pull"></button><button data-action="brace"></button>'
  document.body.append(el)
  const [pull, brace] = [...el.children] as HTMLElement[]
  let under: Element = pull
  bindPad(el, i, () => under)
  const fire = (type: string, target: Element, id = 1) => {
    under = target
    const e = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(e, { pointerId: id, clientX: 0, clientY: 0 })
    el.dispatchEvent(e)
  }
  return { fire, pull, brace, el }
}
it('pointercancel отпускает тягу', () => {
  const { fire, pull } = pad()
  fire('pointerdown', pull)
  expect(i.take().pull).toBe(true)
  fire('pointercancel', pull)
  expect(i.take().pull).toBe(false)
})
it('палец скользит с тяги на упор', () => {
  const { fire, pull, brace } = pad()
  fire('pointerdown', pull)
  fire('pointermove', brace)
  expect(i.take()).toMatchObject({ pull: false, brace: true })
})
it('палец ушёл с кнопок — ничего не залипает', () => {
  const { fire, pull, el } = pad()
  fire('pointerdown', pull)
  fire('pointermove', el)
  expect(i.take()).toMatchObject({ pull: false, brace: false })
})

it('в поле ввода игровые клавиши печатают', () => {
  const off = bindKeyboard(window, i)
  const field = document.body.appendChild(document.createElement('input'))
  const e = new KeyboardEvent('keydown', { code: 'KeyA', bubbles: true, cancelable: true })
  field.dispatchEvent(e)
  expect([e.defaultPrevented, i.take().step]).toEqual([false, 0])
  off()
})
