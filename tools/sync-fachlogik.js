#!/usr/bin/env node
/* ===========================================================================
 * sync-fachlogik.js  -  spiegelt die gemeinsame Fachlogik nach public/shared
 * ---------------------------------------------------------------------------
 * Die Fachlogik, die OpenBilanz 2 und OpenBilanz 3 teilen, liegt nur noch an
 * EINER Stelle im Repository:  v3/packages/fachlogik/
 *
 * OpenBilanz 2 lädt dieselben Module weiterhin aus public/shared/ - im Browser
 * per <script src="shared/...">, in Node per require('./public/shared/...'),
 * offline über die Liste in public/sw.js. Dieses Skript erzeugt dafür echte
 * Kopien (keine Symlinks: public/ wird als statischer Ordner ausgeliefert und
 * vom Service Worker Datei für Datei gecacht). Die Kopien stehen in .gitignore
 * und tragen in der ersten Zeile einen Hinweis samt Prüfsumme der Quelle.
 *
 * Aufruf:
 *   node tools/sync-fachlogik.js           fehlende/veraltete Kopien erzeugen
 *   node tools/sync-fachlogik.js --check   nur prüfen, nichts schreiben
 *   node tools/sync-fachlogik.js --force   von Hand geänderte Kopien verwerfen
 *
 * server.js, tests/run.js und tests/browser.js rufen sync() beim Start selbst
 * auf; `npm start` und `npm test` brauchen deshalb keinen eigenen Schritt.
 *
 * Schutz vor versehentlichen Änderungen an den Kopien: Passt der Inhalt einer
 * Kopie nicht mehr zur Prüfsumme in ihrer Kopfzeile, wurde sie von Hand
 * bearbeitet. Dann bricht der Abgleich ab, statt die Änderung stillschweigend
 * zu überschreiben. Änderungen gehören in v3/packages/fachlogik/.
 *
 * Fehlt v3/packages/fachlogik/ (z. B. in einem Paket, das nur OpenBilanz 2
 * enthält), bleiben vorhandene Kopien unangetastet.
 * ========================================================================= */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var ROOT = path.join(__dirname, '..');
var QUELLE = path.join(ROOT, 'v3', 'packages', 'fachlogik');
var ZIEL = path.join(ROOT, 'public', 'shared');
var QUELLE_REL = 'v3/packages/fachlogik/';

/* Genau diese Module braucht OpenBilanz 2 aus der gemeinsamen Fachlogik. Die
 * Liste ist mit OpenBilanz 2 eingefroren. Module, die nur OpenBilanz 2 nutzt,
 * liegen weiter als normale, versionierte Dateien in public/shared/. */
var MODULE = [
  'ausgangsrechnung.js', 'autocomplete.js', 'belege.js',
  'berechnung.js', 'bilanz-pdf.js', 'buchungspruefung.js', 'closing.js',
  'datev.js', 'fileio.js', 'fristen.js', 'fx.js',
  'gdpdu.js', 'healthcheck.js', 'import-protokoll.js', 'importe.js',
  'journal.js', 'journalexport.js', 'kontenabschluss.js', 'mandanten-migration.js',
  'mt940.js', 'obz.js', 'palette.js', 'pdfa3.js',
  'positionen.js', 'pruefkette.js', 'skr04-glossar.js', 'skr04-voll.js',
  'skr04.js', 'stbpaket.js', 'steuer.js', 'taxonomie.js',
  'umbuchung.js', 'ustid.js', 'ustva.js',
  'validate-browser.js', 'version.js', 'vorlagen.js', 'xbrl.js',
  'xrechnung-cii.js', 'xrechnung-ubl.js', 'zugferd-pdf.js'
];

var KOPF = /^\/\* GENERIERT - NICHT BEARBEITEN\. Quelle: (\S+) \| neu erzeugen: node tools\/sync-fachlogik\.js \| sha256:([0-9a-f]{64}) \*\/\n/;

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function kopfzeile(name, quelltext) {
  return '/* GENERIERT - NICHT BEARBEITEN. Quelle: ' + QUELLE_REL + name +
    ' | neu erzeugen: node tools/sync-fachlogik.js | sha256:' + sha256(quelltext) + ' */\n';
}

/* Zustand einer Kopie: 'aktuell', 'fehlt', 'veraltet' (Quelle wurde geändert)
 * oder 'bearbeitet' (Kopie passt nicht mehr zu ihrer eigenen Prüfsumme). */
function zustand(ziel, name, quelltext) {
  var datei = path.join(ziel, name);
  if (!fs.existsSync(datei)) return 'fehlt';
  var kopie = fs.readFileSync(datei, 'utf8');
  var m = KOPF.exec(kopie);
  /* Kopie ohne Kopfzeile, z. B. aus einem Stand vor der Zusammenführung:
   * unverändert übernehmen wir sie stillschweigend, sonst gilt sie als
   * bearbeitet. */
  if (!m) return kopie === quelltext ? 'veraltet' : 'bearbeitet';
  if (sha256(kopie.slice(m[0].length)) !== m[2]) return 'bearbeitet';
  return kopie === kopfzeile(name, quelltext) + quelltext ? 'aktuell' : 'veraltet';
}

function schreibe(ziel, name, quelltext) {
  var datei = path.join(ziel, name);
  /* Erst vollständig schreiben, dann umbenennen: ein parallel startender
   * Prozess (Server und Tests) liest nie eine halbe Datei. */
  var temp = datei + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, kopfzeile(name, quelltext) + quelltext);
  fs.renameSync(temp, datei);
}

/* Gleicht public/shared mit der Quelle ab. Optionen: check (nur prüfen),
 * force (bearbeitete Kopien überschreiben); quelle und ziel ersetzen die
 * Ordner (nur für Tests). Wirft bei einem Problem einen Error mit
 * verständlicher Meldung. */
function sync(optionen) {
  optionen = optionen || {};
  var quellOrdner = optionen.quelle || QUELLE, ziel = optionen.ziel || ZIEL;
  var ergebnis = { geschrieben: [], aktuell: [], ohneQuelle: false };

  if (!fs.existsSync(quellOrdner)) {
    var fehlend = MODULE.filter(function (name) { return !fs.existsSync(path.join(ziel, name)); });
    if (fehlend.length) {
      throw new Error('Fachlogik fehlt: ' + QUELLE_REL + ' ist nicht vorhanden und in public/shared/ fehlen ' +
        fehlend.join(', ') + '.');
    }
    ergebnis.ohneQuelle = true;
    ergebnis.aktuell = MODULE.slice();
    return ergebnis;
  }

  var bearbeitet = [], offen = [];
  MODULE.forEach(function (name) {
    var quelle = path.join(quellOrdner, name);
    if (!fs.existsSync(quelle)) throw new Error('Fachlogik fehlt: ' + QUELLE_REL + name);
    var quelltext = fs.readFileSync(quelle, 'utf8');
    var z = zustand(ziel, name, quelltext);
    if (z === 'aktuell') { ergebnis.aktuell.push(name); return; }
    if (z === 'bearbeitet' && !optionen.force) { bearbeitet.push(name); return; }
    if (optionen.check) { offen.push(name + ' (' + z + ')'); return; }
    schreibe(ziel, name, quelltext);
    ergebnis.geschrieben.push(name);
  });

  if (bearbeitet.length) {
    throw new Error('Von Hand geändert: public/shared/{' + bearbeitet.join(', ') + '}. ' +
      'Diese Dateien werden aus ' + QUELLE_REL + ' erzeugt. Änderung dorthin übertragen, ' +
      'danach mit "node tools/sync-fachlogik.js --force" neu erzeugen.');
  }
  if (offen.length) {
    throw new Error('public/shared/ weicht von ' + QUELLE_REL + ' ab: ' + offen.join(', ') +
      '. Neu erzeugen mit "node tools/sync-fachlogik.js".');
  }
  return ergebnis;
}

module.exports = { sync: sync, MODULE: MODULE, QUELLE: QUELLE, ZIEL: ZIEL, kopfzeile: kopfzeile };

if (require.main === module) {
  try {
    var args = process.argv.slice(2);
    var r = sync({ check: args.indexOf('--check') >= 0, force: args.indexOf('--force') >= 0 });
    console.log(r.ohneQuelle
      ? 'Fachlogik: ' + QUELLE_REL + ' nicht vorhanden, vorhandene Kopien in public/shared/ bleiben.'
      : 'Fachlogik: ' + r.geschrieben.length + ' erzeugt, ' + r.aktuell.length + ' aktuell (public/shared/).');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
