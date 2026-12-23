"""Проверка tools/sounds.py на сигналах, которые тест делает сам во временной папке.

python tools/test_sounds.py
"""
import json
import math
import tempfile
import unittest
from array import array
from pathlib import Path

import sounds

RATE = sounds.RATE


def tone(seconds, amp=0.3):
    return [amp * math.sin(2 * math.pi * 440 * i / RATE) for i in range(int(seconds * RATE))]


def silence(seconds):
    return [0.0] * int(seconds * RATE)


class Sounds(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        sounds.TAKES, sounds.OUT, sounds.MANIFEST = root / 'takes', root / 'out', root / 'manifest.json'
        sounds.MANIFEST.write_text(json.dumps({'step': {'picked': [1], 'why': ''}, 'amb_pro': {'picked': [1], 'why': ''}}))

    def tearDown(self):
        self.tmp.cleanup()

    def take(self, sid, n, samples):
        path = sounds.TAKES / sid / f'{n}.mp3'
        path.parent.mkdir(parents=True, exist_ok=True)
        sounds.encode(array('f', samples), path, '128k')

    def test_measure(self):
        self.take('step', 1, silence(0.2) + tone(0.3) + silence(0.5))
        m = sounds.measure(sounds.TAKES / 'step' / '1.mp3')
        self.assertAlmostEqual(m['length'], 1.0, delta=0.1)
        self.assertAlmostEqual(m['attack'], 0.2, delta=0.05)
        self.assertAlmostEqual(m['peak'], -10.5, delta=1.5)
        self.assertAlmostEqual(m['tail'], 0.5, delta=0.08)
        self.assertEqual(m['hits'], 1)

    def test_suggest(self):
        self.take('step', 1, silence(0.3) + tone(0.2))
        self.take('step', 2, tone(0.1) + silence(0.3) + tone(0.1))
        self.take('step', 3, tone(0.2) + silence(0.2))
        self.take('amb_pro', 1, tone(2, 0.4) + tone(2, 0.04))
        self.take('amb_pro', 2, tone(4, 0.1))
        sounds.suggest()
        m = json.loads(sounds.MANIFEST.read_text())
        self.assertEqual(m['step']['picked'], [3])
        self.assertEqual(m['amb_pro']['picked'], [2])
        self.assertTrue(m['step']['why'])

    def test_build_trims_and_levels(self):
        self.take('step', 1, silence(0.4) + tone(0.2, 0.05) + silence(1))
        self.take('amb_pro', 1, tone(12, 0.5))
        sounds.build()
        step = sounds.measure(sounds.OUT / 'step-1.mp3')
        self.assertLess(step['attack'], 0.08)
        self.assertLess(step['length'], 0.45)
        self.assertAlmostEqual(step['lufs'], -16, delta=2)
        self.assertLessEqual(step['peak'], -0.9)
        amb = sounds.measure(sounds.OUT / 'amb_pro-1.mp3')
        self.assertAlmostEqual(amb['lufs'], -28, delta=1.5)
        self.assertAlmostEqual(amb['length'], 10, delta=0.2)

    def test_pick_rebuilds_one_file(self):
        self.take('step', 1, tone(0.1))
        self.take('step', 2, tone(0.3))
        sounds.pick(['step', '1,2'])
        self.assertEqual(json.loads(sounds.MANIFEST.read_text())['step']['picked'], [1, 2])
        self.assertEqual(sorted(p.name for p in sounds.OUT.glob('*')), ['step-1.mp3', 'step-2.mp3'])
        sounds.pick(['step', '2'])
        self.assertEqual([p.name for p in sounds.OUT.glob('*')], ['step-2.mp3'])
        with self.assertRaises(SystemExit):
            sounds.pick(['step', '4'])
        with self.assertRaises(SystemExit):
            sounds.pick(['нет', '1'])

    def test_no_takes_is_not_an_error(self):
        sounds.suggest()
        sounds.build()
        self.assertFalse(list(sounds.OUT.glob('*.mp3')) if sounds.OUT.exists() else [])


if __name__ == '__main__':
    unittest.main()
