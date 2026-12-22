"""Проверка tools/fetch_sounds.py на ссылках file:// — без внешней сети.

python tools/test_fetch_sounds.py
"""
import json
import math
import tempfile
import unittest
from array import array
from pathlib import Path

import fetch_sounds
import sounds


class Fetch(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        sounds.TAKES, sounds.MANIFEST = self.root / 'takes', self.root / 'manifest.json'
        sounds.MANIFEST.write_text(json.dumps({'step': {'generations': ['a', 'b', 'c', 'd']}}))

    def tearDown(self):
        self.tmp.cleanup()

    def source(self, name, seconds, ext='mp3'):
        path = self.root / f'{name}.{ext}'
        samples = array('f', [0.3 * math.sin(i / 10) for i in range(int(seconds * sounds.RATE))])
        sounds.encode(samples, path, '128k')
        return path.as_uri()

    def run_with(self, links):
        path = self.root / 'links.json'
        path.write_text(json.dumps(links))
        return fetch_sounds.fetch(path)

    def take(self, n):
        return sounds.TAKES / 'step' / f'{n}.mp3'

    def test_lays_out_by_manifest_order(self):
        links = {g: self.source(g, s) for g, s in zip('abcd', (0.3, 0.5, 0.7, 0.9))}
        links['чужой'] = links['a']
        self.assertEqual(self.run_with(links), [])
        for n, seconds in enumerate((0.3, 0.5, 0.7, 0.9), 1):
            self.assertAlmostEqual(fetch_sounds.probe(self.take(n))[1], seconds, delta=0.08)

    def test_existing_is_not_fetched_again(self):
        self.take(1).parent.mkdir(parents=True)
        self.take(1).write_bytes(Path(self.root / 'x').name.encode())
        self.run_with({'a': self.source('a', 0.5)})
        self.assertEqual(self.take(1).read_bytes(), b'x')

    def test_bad_links_leave_no_files_and_do_not_leak(self):
        junk = self.root / 'junk.mp3'
        junk.write_text('<html>403</html>')
        failed = self.run_with({
            'a': junk.as_uri(),
            'b': self.source('b', 0.05),
            'c': (self.root / 'нет?Signature=secret').as_uri(),
        })
        self.assertEqual(len(failed), 4)
        self.assertNotIn('secret', ' '.join(failed))
        self.assertEqual(list((sounds.TAKES / 'step').iterdir()), [])

    def test_links_inside_repository_are_refused(self):
        with self.assertRaises(SystemExit):
            fetch_sounds.fetch(sounds.ROOT / 'docs' / 'sounds' / 'links.json')


if __name__ == '__main__':
    unittest.main()
