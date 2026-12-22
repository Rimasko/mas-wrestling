"""Скачивает дубли по временным ссылкам в docs/sounds/takes/<id>/1..4.mp3.

python tools/fetch_sounds.py /путь/вне/репозитория/links.json

В файле {"generation_id": "ссылка", ...}. Номер дубля — место generation_id в manifest.json.
Ссылки дают доступ к файлам, поэтому в репозиторий их не класть и на экран не выводить.
Что уже скачано, не перекачивается.
"""
import json
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

import sounds

SHORTEST = 0.2


def probe(path):
    """Кодек и длина в секундах; ошибка, если файл не открывается как звук."""
    out = subprocess.run(
        ['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name:format=duration',
         '-of', 'json', str(path)], check=True, capture_output=True).stdout
    info = json.loads(out)
    return info['streams'][0]['codec_name'], float(info['format']['duration'])


def download(url, target):
    part = target.with_suffix('.part')
    converted = target.with_suffix('.tmp.mp3')
    try:
        with urllib.request.urlopen(url, timeout=60) as response, open(part, 'wb') as out:
            shutil.copyfileobj(response, out)
        codec, length = probe(part)
        if length <= SHORTEST:
            raise ValueError(f'короче {SHORTEST} с')
        if codec != 'mp3':
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(part), '-b:a', '192k', str(converted)], check=True)
            converted.replace(part)
        part.replace(target)
    finally:
        part.unlink(missing_ok=True)
        converted.unlink(missing_ok=True)


def reason(error):
    """Причина без текста исключения: в нём бывает сама ссылка."""
    if isinstance(error, ValueError) and str(error).startswith('короче'):
        return str(error)
    if isinstance(error, subprocess.CalledProcessError):
        return 'не открывается как звук'
    code = getattr(error, 'code', None)
    return f'HTTP {code}' if code else type(error).__name__


def fetch(path):
    path = Path(path).resolve()
    if path.is_relative_to(sounds.ROOT):
        sys.exit('Файл со ссылками должен лежать вне репозитория: ссылки нельзя коммитить')
    links = json.loads(path.read_text(encoding='utf-8'))
    failed, done, kept = [], 0, 0
    for sid, entry in sounds.load().items():
        for n, generation in enumerate(entry['generations'], 1):
            target = sounds.TAKES / sid / f'{n}.mp3'
            if target.exists():
                kept += 1
                continue
            if generation not in links:
                failed.append(f'{sid} {n}: нет ссылки для {generation}')
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            try:
                download(links[generation], target)
                done += 1
            except Exception as error:
                failed.append(f'{sid} {n}: {reason(error)}')
    for line in failed:
        print(line)
    print(f'Скачано {done}, уже было {kept}, не получилось {len(failed)}')
    return failed


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(1 if fetch(sys.argv[1]) else 0)
