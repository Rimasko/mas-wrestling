import { counter, takeTag } from './counter.ts'

const url = new URL(location.href)
const tag = takeTag(url)
if (tag !== null) history.replaceState(null, '', url)
// Раньше игры: она заводит свои ключи `mas.*`, и новый игрок стал бы похож на старого.
counter.visit(tag)
// Отдельным куском: «открыл» уходит, не дожидаясь загрузки React и Three.js.
void import('./main.tsx')
