"""Дубли из ElevenLabs → звуки игры. Нужны только Python 3 и ffmpeg.

python tools/sounds.py measure          измерения каждого дубля
python tools/sounds.py suggest          выбрать дубли по измерениям (перезаписывает picked и why)
python tools/sounds.py build            собрать apps/web/src/assets/sound из выбранных
python tools/sounds.py pick step 1,3    взять дубли 1 и 3 (в игре чередуются случайно)
"""
import json
import math
import re
import subprocess
import sys
from array import array
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TAKES = ROOT / 'docs' / 'sounds' / 'takes'
MANIFEST = ROOT / 'docs' / 'sounds' / 'manifest.json'
OUT = ROOT / 'apps' / 'web' / 'src' / 'assets' / 'sound'

RATE = 44100
BUDGET = 700 * 1024
# Самое долгое, что остаётся в игре, секунды: иначе всё вместе не влезает в BUDGET.
LONGEST = {
    'che': 0.8, 'board_creak': 0.8, 'step': 0.35, 'jerk_hit': 0.45, 'jerk_heavy': 0.7, 'jerk_block': 0.4,
    'effort_hero': 0.6, 'effort_champion': 0.7, 'breath_tired': 2.0,
    'whistle': 2.0, 'fall': 0.7, 'drag': 1.1, 'mas_torn': 0.5, 'cheer_pro': 2.3, 'cheer_gym': 2.3,
    'cheer_ysyakh': 2.3, 'amb_pro': 10.0, 'amb_gym': 10.0, 'amb_ysyakh': 10.0, 'ui_tap': 0.2,
}
# Звуки, где по замыслу одно событие: второй удар — брак.
ONE_HIT = {
    'che', 'step', 'jerk_hit', 'jerk_heavy', 'jerk_block', 'effort_hero', 'effort_champion',
    'whistle', 'fall', 'mas_torn', 'ui_tap',
}
FAST_ATTACK = 0.06


def db(x):
    return 20 * math.log10(x) if x > 0 else -120.0


def decode(path):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'],
        check=True, capture_output=True).stdout
    return array('f', raw)


def encode(samples, path, bitrate):
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-',
         '-map_metadata', '-1', '-id3v2_version', '0', '-b:a', bitrate, str(path)],
        input=samples.tobytes(), check=True)


def lufs(samples):
    """Интегральная громкость. Короткий звук повторяем: по одному щелчку измеритель молчит."""
    if not samples:
        return -120.0
    loop = samples * max(1, math.ceil(3 * RATE / len(samples)))
    log = subprocess.run(
        ['ffmpeg', '-hide_banner', '-nostats', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-',
         '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'],
        input=loop.tobytes(), check=True, capture_output=True).stderr.decode()
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', log)[-1])


def windows(samples, seconds):
    n = int(seconds * RATE)
    return [samples[i:i + n] for i in range(0, len(samples) - n + 1, n)]


def loudest(chunk):
    return max(max(chunk), -min(chunk))


def bounds(samples, floor):
    """Первый и последний отсчёт громче floor дБ от пика."""
    limit = loudest(samples) * 10 ** (floor / 20)
    first = next((i for i, v in enumerate(samples) if abs(v) > limit), 0)
    last = next((i for i in range(len(samples) - 1, -1, -1) if abs(samples[i]) > limit), 0)
    return first, last


def count_hits(samples):
    """Отдельные удары: снова громко (−10 дБ от пика) после 100 мс тишины (−25 дБ)."""
    top = loudest(samples)
    hits, quiet = 0, 10
    for chunk in windows(samples, 0.01):
        level = db(loudest(chunk) / top) if top else -120
        if level > -10 and quiet >= 10:
            hits += 1
        quiet = quiet + 1 if level < -25 else 0
    return hits


def measure(path):
    s = decode(path)
    first, _ = bounds(s, -35)
    _, last = bounds(s, -45)
    rms = [db(math.sqrt(sum(v * v for v in w) / len(w))) for w in windows(s, 1.0)]
    mean = sum(rms) / len(rms) if rms else 0
    return {
        'length': len(s) / RATE,
        'attack': first / RATE,
        'peak': db(loudest(s)),
        'lufs': lufs(s),
        'tail': (len(s) - 1 - last) / RATE,
        'hits': count_hits(s),
        'spread': math.sqrt(sum((r - mean) ** 2 for r in rms) / len(rms)) if rms else 0.0,
    }


def load():
    return json.loads(MANIFEST.read_text(encoding='utf-8'))


def save(manifest):
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def takes(sid):
    return {int(p.stem): p for p in sorted((TAKES / sid).glob('*.mp3'))}


def table():
    for sid in load():
        for n, path in takes(sid).items():
            m = measure(path)
            print(f"{sid:16} {n}  длина {m['length']:5.2f} с  атака {m['attack'] * 1000:5.0f} мс  "
                  f"пик {m['peak']:6.1f} дБ  {m['lufs']:6.1f} LUFS  тишина в конце {m['tail']:4.2f} с  "
                  f"ударов {m['hits']}  разброс {m['spread']:4.1f} дБ")


def suggest():
    manifest = load()
    for sid, entry in manifest.items():
        found = {n: measure(p) for n, p in takes(sid).items()}
        if not found:
            print(f'{sid}: дублей нет')
            continue
        if sid.startswith('amb_'):
            n = min(found, key=lambda k: found[k]['spread'])
            why = f"по измерениям, не на слух: самый ровный, разброс {found[n]['spread']:.1f} дБ по окнам 1 с"
        else:
            def score(k):
                m = found[k]
                second = sid in ONE_HIT and m['hits'] > 1
                return (second, m['attack'] > FAST_ATTACK, m['attack'])
            n = min(found, key=score)
            m = found[n]
            why = f"по измерениям, не на слух: атака {m['attack'] * 1000:.0f} мс, ударов {m['hits']}"
            if score(n)[0] or score(n)[1]:
                why += '; все дубли нарушают критерий (атака до 60 мс, один удар), взят лучший'
        entry['picked'], entry['why'] = [n], why
        print(f'{sid}: {n} — {why}')
    save(manifest)


def build_one(sid, n):
    source = takes(sid).get(n)
    if not source:
        sys.exit(f'Нет дубля {TAKES / sid / f"{n}.mp3"}')
    s = decode(source)
    loop = sid.startswith('amb_')
    if not loop:
        # Тишину в начале и в конце убираем, перед атакой оставляем 5 мс.
        first, _ = bounds(s, -35)
        _, last = bounds(s, -45)
        s = s[max(0, first - int(0.005 * RATE)):last + int(0.02 * RATE)]
    s = s[:int(LONGEST.get(sid, 3.0) * RATE)]
    if not loop:
        fade = min(int(0.04 * RATE), len(s))
        for i in range(fade):
            s[len(s) - 1 - i] *= i / fade
    target, bitrate = (-28, '64k') if loop else (-16, '96k')
    peak = db(loudest(s))
    # Острые удары до цели не дотянуть одним усилением: пики срезает ограничитель, но не больше чем на 6 дБ.
    gain = min(target - lufs(s), -1.5 - peak + 6)
    limit = 10 ** (-1.5 / 20)
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f'{sid}-{n}.mp3'
    for _ in range(4):
        raw = subprocess.run(
            ['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-',
             '-af', f'volume={gain:.2f}dB,alimiter=limit={limit:.4f}:level=false:attack=1:release=50',
             '-f', 'f32le', '-'],
            input=s.tobytes(), check=True, capture_output=True).stdout
        encode(array('f', raw), out, bitrate)
        over = db(loudest(decode(out))) + 1
        if over <= 0:
            break
        # MP3 поднимает пики при кодировании.
        limit *= 10 ** (-(over + 0.2) / 20)
    print(f'{sid}: дубль {n} → {out.stat().st_size / 1024:.1f} КБ')


def total():
    size = sum(p.stat().st_size for p in OUT.glob('*.mp3')) if OUT.exists() else 0
    print(f'Всего {size / 1024:.0f} КБ из {BUDGET // 1024}')
    if size > BUDGET:
        sys.exit('Звуки не влезают в бюджет')


def build_sound(sid, numbers):
    for old in OUT.glob(f'{sid}-*.mp3'):
        old.unlink()
    for n in numbers:
        build_one(sid, n)


def build():
    for sid, entry in load().items():
        if takes(sid):
            build_sound(sid, entry['picked'])
        else:
            print(f'{sid}: дублей нет, в игре будет тишина')
    total()


def pick(args):
    if not args or len(args) % 2:
        sys.exit('Как выбирать: python tools/sounds.py pick step 1,3')
    manifest = load()
    for sid, chosen in zip(args[::2], args[1::2]):
        numbers = sorted({int(n) if n.isdigit() else 0 for n in chosen.split(',')})
        if sid not in manifest or not set(numbers) <= set(takes(sid)):
            sys.exit(f'Нет такого дубля: {sid} {chosen}')
        manifest[sid]['picked'], manifest[sid]['why'] = numbers, 'выбран вручную'
        build_sound(sid, numbers)
    save(manifest)
    total()


if __name__ == '__main__':
    command, *rest = sys.argv[1:] or ['help']
    commands = {'measure': table, 'suggest': suggest, 'build': build}
    if command == 'pick':
        pick(rest)
    elif command in commands:
        commands[command]()
    else:
        sys.exit(__doc__)
