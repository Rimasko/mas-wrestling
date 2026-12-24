import { counter, isOwnError, takeTag } from './counter.ts'

const url = new URL(location.href)
const tag = takeTag(url)
if (tag !== null) history.replaceState(null, '', url)
// Раньше игры: она заводит свои ключи `mas.*`, и новый игрок стал бы похож на старого.
counter.visit(tag)
// Вкладку на телефоне не закрывают сутками, а возврат на следующий день должен считаться.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') counter.wake()
})
window.addEventListener('error', (e) => { if (isOwnError(e.filename, location.origin)) counter.crashed() })
// Отдельным куском: «открыл» уходит, не дожидаясь загрузки React и Three.js.
void import('./main.tsx')
