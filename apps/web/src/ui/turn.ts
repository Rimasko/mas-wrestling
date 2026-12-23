const UPRIGHT = '(orientation: portrait) and (max-width: 640px)'

/**
 * Игра горизонтальная, но встроенный браузер Instagram и телефон с запретом поворота остаются вертикальными.
 * Тогда поворачиваем саму страницу: `data-turn` кладёт `main` набок, верхом к правому краю экрана.
 * Отдаёт размер, в котором игра себя видит; единицы `--vw` и `--vh` считаются от него же.
 */
export function syncTurn(): [width: number, height: number] {
  const root = document.documentElement
  const turned = matchMedia(UPRIGHT).matches
  const [w, h] = turned ? [innerHeight, innerWidth] : [innerWidth, innerHeight]
  root.toggleAttribute('data-turn', turned)
  root.style.setProperty('--vw', `${w / 100}px`)
  root.style.setProperty('--vh', `${h / 100}px`)
  return [w, h]
}
