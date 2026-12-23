// Редкий снег в меню. Места и скорости считаются из номера: случайность тут не нужна.
const FLAKES = Array.from({ length: 28 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  size: 2 + (i % 3),
  time: `${9 + ((i * 7) % 8)}s`,
  delay: `${-((i * 13) % 17)}s`,
}))

export function Snow() {
  return (
    <div className="snow" aria-hidden="true">
      {FLAKES.map((f, i) => (
        <i key={i} style={{ left: f.left, width: f.size, height: f.size, animationDuration: f.time, animationDelay: f.delay }} />
      ))}
    </div>
  )
}
