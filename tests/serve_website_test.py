#!/usr/bin/env python3
"""Tests fuer tools/serve-website.py: der Start ohne Node darf nur mit
vollstaendiger und aktueller Fachlogik in public/shared/ weiterlaufen.

Aufruf:  python3 -I tests/serve_website_test.py   (laeuft auch in tests/run.js)
"""
import hashlib
import importlib.util
import os
import re
import shutil
import tempfile
import unittest
from unittest import mock

HIER = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HIER)
SPEC = importlib.util.spec_from_file_location('serve_website', os.path.join(REPO, 'tools', 'serve-website.py'))
SW = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SW)


def module_aus_sync():
    with open(os.path.join(REPO, 'tools', 'sync-fachlogik.js'), encoding='utf-8') as f:
        block = re.search(r'var MODULE = \[([^\]]*)\];', f.read()).group(1)
    return re.findall(r"'([^']+)'", block)


class OhneNode(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.root, 'tools'))
        shutil.copy(os.path.join(REPO, 'tools', 'sync-fachlogik.js'), os.path.join(self.root, 'tools'))
        self.quelle = os.path.join(self.root, 'v3', 'packages', 'fachlogik')
        self.ziel = os.path.join(self.root, 'public', 'shared')
        os.makedirs(self.quelle)
        os.makedirs(self.ziel)
        for name in module_aus_sync():
            self.schreibe(name, '/* ' + name + ' */\n')

    def tearDown(self):
        shutil.rmtree(self.root)

    def schreibe(self, name, text, kopie=True):
        with open(os.path.join(self.quelle, name), 'w', encoding='utf-8') as f:
            f.write(text)
        if kopie:
            kopf = ('/* GENERIERT - NICHT BEARBEITEN. Quelle: v3/packages/fachlogik/' + name +
                    ' | neu erzeugen: node tools/sync-fachlogik.js | sha256:' +
                    hashlib.sha256(text.encode('utf-8')).hexdigest() + ' */\n')
            with open(os.path.join(self.ziel, name), 'w', encoding='utf-8') as f:
                f.write(kopf + text)

    def starte(self):
        """fachlogik_spiegeln() wie auf einem Rechner ohne Node."""
        with mock.patch.object(SW, 'ROOT', self.root), \
                mock.patch.object(SW.subprocess, 'check_call', side_effect=FileNotFoundError):
            SW.fachlogik_spiegeln()

    def test_modulliste_aus_sync_skript(self):
        self.assertEqual(SW.fachlogik_module(self.root), module_aus_sync())
        self.assertIn('version.js', module_aus_sync())
        self.assertIn('xbrl.js', module_aus_sync())

    def test_vollstaendig_startet(self):
        self.assertEqual(SW.fachlogik_maengel(self.root), [])
        self.starte()

    def test_fehlendes_modul_trotz_version_js(self):
        os.remove(os.path.join(self.ziel, 'xbrl.js'))
        self.assertTrue(os.path.exists(os.path.join(self.ziel, 'version.js')))
        with self.assertRaises(SystemExit) as e:
            self.starte()
        self.assertIn('xbrl.js (fehlt)', str(e.exception.code))

    def test_veraltete_kopie(self):
        self.schreibe('datev.js', '/* neu */\n', kopie=False)
        self.assertEqual(SW.fachlogik_maengel(self.root), ['datev.js (veraltet)'])
        with self.assertRaises(SystemExit):
            self.starte()

    def test_ohne_quelle_genuegt_vorhandensein(self):
        shutil.rmtree(os.path.join(self.root, 'v3'))
        self.assertEqual(SW.fachlogik_maengel(self.root), [])
        os.remove(os.path.join(self.ziel, 'skr04.js'))
        self.assertEqual(SW.fachlogik_maengel(self.root), ['skr04.js (fehlt)'])

    def test_unlesbare_modulliste_bricht_ab(self):
        with open(os.path.join(self.root, 'tools', 'sync-fachlogik.js'), 'w', encoding='utf-8') as f:
            f.write('// keine Liste\n')
        with self.assertRaises(SystemExit) as e:
            self.starte()
        self.assertIn('Modulliste', str(e.exception.code))


if __name__ == '__main__':
    unittest.main()
