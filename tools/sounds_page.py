"""Страница, где слушают все дубли и выбирают замену: docs/sounds/listen.html.

python tools/sounds_page.py
Один файл без внешних ссылок, звук внутри как data:.
"""
import base64
import html
import json

import sounds

PAGE = sounds.ROOT / 'docs' / 'sounds' / 'listen.html'

# id: название и когда звучит
INFO = {
    'che': ('«Чэ!»', 'старт схватки'),
    'board_creak': ('Скрип доски', 'пока тянут оба или мас ушёл далеко'),
    'step': ('Шаг', 'шаг по доске; бегом тише и выше'),
    'jerk_hit': ('Рывок', 'обычный рывок'),
    'jerk_heavy': ('Тяжёлый рывок', 'рывок в шагающего'),
    'jerk_block': ('Рывок в упор', 'соперник упёрся'),
    'effort_hero': ('Выдох Айаала', 'когда дёргаешь ты'),
    'effort_champion': ('Выдох чемпиона', 'когда дёргает соперник'),
    'breath_tired': ('Тяжёлое дыхание', 'боец без сил'),
    'whistle': ('Свисток', 'фальстарт и второе предупреждение'),
    'fall': ('Падение', 'потерял баланс или вырвали мас'),
    'drag': ('Перетащили', 'перетянули через доску'),
    'mas_torn': ('Мас вырван', 'палку вырвали из рук'),
    'cheer_pro': ('Крик: профарена', 'конец схватки на профарене'),
    'cheer_gym': ('Крик: спортзал', 'конец схватки в спортзале'),
    'cheer_ysyakh': ('Крик: Ысыах', 'конец схватки на Ысыахе'),
    'amb_pro': ('Фон: профарена', 'всё время, в меню вдвое тише'),
    'amb_gym': ('Фон: спортзал', 'всё время, в меню вдвое тише'),
    'amb_ysyakh': ('Фон: Ысыах', 'всё время, в меню вдвое тише'),
    'ui_tap': ('Щелчок кнопки', 'меню, пауза, результат'),
}

TEMPLATE = """<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MAS: звуки на прослушивание</title>
<style>
:root { --bg: #f4f5f8; --card: #fff; --text: #141a26; --muted: #596479; --line: #d5dae4; --btn: #e9ecf3; --accent: #1d63d1; --on: #fff; }
@media (prefers-color-scheme: dark) { :root { --bg: #10151f; --card: #19202e; --text: #f3f5f9; --muted: #aeb9cc; --line: #2d374a; --btn: #2b3548; --accent: #2f7df6; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
main { max-width: 1100px; margin: 0 auto; padding: 16px 12px 40px; }
h1 { margin: 0 0 6px; font-size: 24px; } .intro { margin: 0 0 16px; color: var(--muted); max-width: 70ch; }
.list { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr)); }
article { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px; }
h2 { margin: 0; font-size: 17px; } h2 code { font-size: 12px; color: var(--muted); font-weight: 400; }
p { margin: 2px 0 8px; color: var(--muted); font-size: 13px; }
.row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; align-items: center; }
.row span { width: 100%; font-size: 12px; color: var(--muted); }
button { min-width: 48px; min-height: 44px; padding: 0 10px; border: 2px solid transparent; border-radius: 10px; background: var(--btn); color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
button.current { border-color: var(--accent); }
button.current::after { content: ' ●'; color: var(--accent); }
button.playing, button[aria-pressed='true'] { background: var(--accent); color: var(--on); }
button.playing::after { color: var(--on); }
button:focus-visible { outline: 3px solid #f4c25b; outline-offset: 2px; }
.empty { margin: 0; font-style: italic; }
footer { margin-top: 20px; display: grid; gap: 8px; justify-items: start; }
textarea { width: 100%; min-height: 110px; padding: 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: inherit; font: 14px/1.5 ui-monospace, Menlo, monospace; }
#copy { background: var(--accent); color: var(--on); padding: 0 18px; }
</style>
</head>
<body>
<main>
<h1>Звуки MAS</h1>
<p class="intro">Кнопки с номерами проигрывают дубли. Точка и рамка — дубль, который сейчас в игре. Если хочется другой, отметьте его в строке «Заменить на», можно несколько: в игре они чередуются, а внизу скопируйте свой выбор и пришлите.</p>
<div class="list" id="list">__CARDS__</div>
<footer>
<button id="copy">Скопировать мой выбор</button>
<div id="status" role="status"></div>
<textarea id="out" readonly aria-label="Мой выбор"></textarea>
</footer>
</main>
<script>
const AUDIO = __AUDIO__
const player = new Audio()
let playing = null
const out = document.getElementById('out')
const status = document.getElementById('status')
const choice = {}
try { Object.assign(choice, JSON.parse(localStorage.getItem('mas.sounds.choice') || '{}')) } catch {}

// Дублей можно отметить несколько: в игре они чередуются.
const picked = (id) => (choice[id] || '').split(',').filter((n) => AUDIO[id][n])
const stop = () => { player.pause(); playing?.classList.remove('playing'); playing = null }
player.addEventListener('ended', stop)

function show() {
  for (const b of document.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', String(b.dataset.pick ? picked(b.dataset.id).includes(b.dataset.pick) : !picked(b.dataset.id).length))
  out.value = Object.keys(AUDIO).filter((id) => picked(id).length).map((id) => id + ' ' + picked(id).join()).join('\\n')
  try { localStorage.setItem('mas.sounds.choice', JSON.stringify(choice)) } catch {}
}

document.getElementById('list').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  const { id, play, pick } = b.dataset
  if (play) {
    const again = playing === b
    stop()
    if (again) return
    player.src = AUDIO[id][play]
    playing = b
    b.classList.add('playing')
    player.play().catch(() => { stop(); status.textContent = 'Не получилось проиграть ' + id + ' ' + play })
  } else {
    if (pick) choice[id] = (picked(id).includes(pick) ? picked(id).filter((n) => n !== pick) : [...picked(id), pick]).sort((a, b) => a - b).join()
    else delete choice[id]
    status.textContent = ''
    show()
  }
})

document.getElementById('copy').addEventListener('click', async () => {
  if (!out.value) { status.textContent = 'Замен нет: всё остаётся как есть.'; return }
  try {
    await navigator.clipboard.writeText(out.value)
    status.textContent = 'Скопировано.'
  } catch {
    out.select()
    status.textContent = document.execCommand('copy') ? 'Скопировано.' : 'Выделено — скопируйте вручную.'
  }
})
show()
</script>
</body>
</html>
"""


def card(sid, entry, found, built):
    name, when = INFO[sid]
    head = f'<article data-sound="{sid}"><h2>{html.escape(name)} <code>{sid}</code></h2><p>{html.escape(when)}</p>'
    if not found:
        return head + '<p class="empty">Дублей пока нет: в игре тишина.</p></article>'
    plays = ''.join(
        f'<button data-id="{sid}" data-play="{n}" aria-label="Проиграть дубль {n}"'
        + (' class="current" title="сейчас в игре"' if built and n in entry['picked'] else '')
        + f'>{n}</button>' for n in found)
    picks = f'<button data-id="{sid}" data-pick="">Оставить</button>' + ''.join(
        f'<button data-id="{sid}" data-pick="{n}">{n}</button>' for n in found)
    return head + f'<div class="row">{plays}</div><div class="row"><span>Заменить на</span>{picks}</div></article>'


def build(page=None):
    cards, audio = [], {}
    for sid, entry in sounds.load().items():
        found = sounds.takes(sid)
        audio[sid] = {str(n): 'data:audio/mpeg;base64,' + base64.b64encode(p.read_bytes()).decode() for n, p in found.items()}
        cards.append(card(sid, entry, found, any(sounds.OUT.glob(f'{sid}-*.mp3'))))
    page = page or PAGE
    page.write_text(TEMPLATE.replace('__CARDS__', ''.join(cards)).replace('__AUDIO__', json.dumps(audio)), encoding='utf-8')
    print(f'{page}: {page.stat().st_size / 1024:.0f} КБ, дублей {sum(len(v) for v in audio.values())}')


if __name__ == '__main__':
    build()
