/** Справка по управлению: в настройках и перед самым первым боем. */
export function Controls() {
  return (
    <dl className="help">
      <div><dt>Тяга <kbd>J</kbd></dt><dd>Держи, чтобы тянуть. Тратит силы.</dd></div>
      <div><dt>Упор <kbd>L</kbd></dt><dd>Держи, чтобы отдохнуть. Гасит рывок.</dd></div>
      <div><dt>◀ ▶ <kbd>A</kbd><kbd>D</kbd></dt><dd>Шаг. Сбоку тянешь сильнее. Он ушёл — догоняй.</dd></div>
      <div><dt>Рывок <kbd>K</kbd></dt><dd>Бей, когда соперник шагает.</dd></div>
    </dl>
  )
}
