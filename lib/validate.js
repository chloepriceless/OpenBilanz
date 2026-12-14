/* ===========================================================================
 * lib/validate.js  -  Validierung der E-Bilanz gegen die amtliche Taxonomie
 * ---------------------------------------------------------------------------
 * Prueft eine erzeugte XBRL-Instanz mit dem XBRL-Validator "Arelle" gegen die
 * amtliche E-Bilanz-Kerntaxonomie. So werden Fehler erkannt, BEVOR die
 * E-Bilanz ans Finanzamt geht.
 *
 * Voraussetzungen (siehe tools/setup-taxonomie.sh und README):
 *   - Arelle:     pip install arelle-release
 *   - Taxonomie:  das amtliche ZIP von esteuer.de / xbrl.de, abgelegt unter
 *                 ./taxonomie/  oder per Umgebungsvariable EBILANZ_TAXONOMIE
 *
 * Ist Arelle oder die Taxonomie nicht vorhanden, liefert das Modul einen
 * klaren Hinweis statt eines Fehlers (das Tool bleibt nutzbar).
 *
 * Auch als CLI nutzbar:  node lib/validate.js <xbrl-datei>
 * ========================================================================= */
'use strict';

var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');

/* Sucht das Taxonomie-Paket (ZIP) an den üblichen Orten. */
var _taxoCache = Object.create(null);
function findeTaxonomie(xml) {
  // A local override is explicit. Never derive paths from the instance document.
  if (process.env.EBILANZ_TAXONOMIE && fs.existsSync(process.env.EBILANZ_TAXONOMIE))
    return process.env.EBILANZ_TAXONOMIE;
  var version = '6.9';
  var ns = /xmlns(?::[\w.-]+)?\s*=\s*["']http:\/\/www\.xbrl\.de\/taxonomies\/de-gaap-ci-([^"']+)["']/.exec(xml || '');
  if (ns && ns[1] === '2026-04-01') version = '6.10';
  else if (ns && ns[1] !== '2025-04-01') return null;
  if (_taxoCache[version]) return _taxoCache[version];
  // NUR das projekteigene ./taxonomie durchsuchen — NICHT das world-writable /tmp:
  // ein dort von beliebigen Nutzern abgelegtes ZIP gelangte sonst ueber
  // Arelle --packages in den Validierungslauf (Code-/Pfad-Injektion).
  var ort = path.join(__dirname, '..', 'taxonomie');
  try {
    var dateien = fs.readdirSync(ort).filter(function (f) {
      return /taxonomy.*\.zip$/i.test(f) && (f.endsWith('-' + version + '.zip') || f.includes('-v' + version + '-'));
    });
    if (dateien.length) { _taxoCache[version] = path.join(ort, dateien.sort()[0]); return _taxoCache[version]; }
  } catch (e) { /* Ordner existiert nicht */ }
  return null;
}

/* Prueft, ob Arelle (Python) verfuegbar ist. Ergebnis wird gecacht, damit der
 * synchrone Python-Aufruf nicht bei jeder Anfrage den Event-Loop blockiert
 * (Arelle nachinstalliert -> Server neu starten). */
var _arelleCache;
function arelleDa() {
  if (_arelleCache === undefined) {
    try {
      cp.execSync('python3 -c "import arelle"', { stdio: 'ignore' });
      _arelleCache = true;
    } catch (e) { _arelleCache = false; }
  }
  return _arelleCache;
}

/* Parst die Arelle-Ausgabe in strukturierte Befunde. */
function parseArelle(ausgabe) {
  var fehler = [], hinweise = [];
  ausgabe.split(/\r?\n/).forEach(function (z) {
    var m = z.match(/^\[([^\]]*)\]\s*(.*)$/);
    if (!m) return;
    var code = m[1], text = m[2].trim();
    if (!code || code === 'info') { if (text) hinweise.push(text); return; }
    fehler.push({ code: code, text: text });
  });
  return { fehler: fehler, hinweise: hinweise };
}

/* Ein abgebrochener oder stummer Prozess ist kein positives Prüfergebnis. */
function bewerteLauf(ausgabe, code, signal) {
  var p = parseArelle(ausgabe);
  var beendet = !signal && code === 0 && p.hinweise.length > 0;
  p.ok = p.fehler.length ? false : beendet ? true : null;
  return p;
}

/* Hauptfunktion. xml = XBRL-Instanz als String. callback(ergebnis). */
function pruefe(xml, callback) {
  var ergebnis = {
    arelleVerfuegbar: arelleDa(),
    taxonomiePaket: findeTaxonomie(xml),
    ok: null, fehler: [], hinweise: [], warnungen: []
  };

  if (!ergebnis.arelleVerfuegbar) {
    ergebnis.hinweise.push('Arelle ist nicht installiert. Fuer die Validierung gegen die ' +
      'amtliche Taxonomie:  pip install arelle-release');
    return callback(ergebnis);
  }
  if (!ergebnis.taxonomiePaket) {
    ergebnis.hinweise.push('Taxonomie-Paket nicht gefunden. Bitte das amtliche ZIP nach ' +
      './taxonomie/ legen (siehe tools/setup-taxonomie.sh).');
    return callback(ergebnis);
  }

  var tmp = path.join(os.tmpdir(), 'gmbh-ebilanz-' + Date.now() + '-' + process.pid +
    '-' + Math.random().toString(36).slice(2, 8) + '.xml');
  try { fs.writeFileSync(tmp, xml, {mode:0o600,flag:'wx'}); }
  catch (e) { ergebnis.hinweise.push('Temporaere Datei nicht schreibbar.'); return callback(ergebnis); }

  var args = ['-m', 'arelle.CntlrCmdLine', '--validate', '--file', tmp,
              '--packages', ergebnis.taxonomiePaket, '--internetConnectivity', 'offline'];
  var kind = cp.spawn('python3', args, { timeout: 240000 });
  var aus = '';
  // Einmal-Garantie: 'error' UND 'close' koennen beide feuern (z. B. Spawn-Fehler
  // + anschliessendes close) -> callback duerfte sonst zweimal laufen und im
  // HTTP-Handler 'headers already sent' ausloesen.
  var fertig = false;
  function abschluss() { if (fertig) return; fertig = true; try { fs.unlinkSync(tmp); } catch (x) {} callback(ergebnis); }
  kind.stdout.on('data', function (d) { aus += d; });
  kind.stderr.on('data', function (d) { aus += d; });
  kind.on('error', function (e) {
    ergebnis.hinweise.push('Arelle konnte nicht gestartet werden: ' + e.message);
    abschluss();
  });
  kind.on('close', function (code, signal) {
    if (fertig) return;
    var p = bewerteLauf(aus, code, signal);
    ergebnis.fehler = p.fehler;
    ergebnis.hinweise = ergebnis.hinweise.concat(p.hinweise.filter(function (h) {
      return /package|validated|loaded/i.test(h);
    }));
    ergebnis.ok = p.ok;
    if (p.ok === null) ergebnis.hinweise.push('Arelle hat die Prüfung nicht bestätigt. Bitte erneut prüfen.');
    abschluss();
  });
}

module.exports = { pruefe: pruefe, findeTaxonomie: findeTaxonomie,
                   arelleDa: arelleDa, parseArelle: parseArelle, bewerteLauf: bewerteLauf };

/* --- CLI ---------------------------------------------------------------- */
if (require.main === module) {
  var datei = process.argv[2];
  if (!datei) { console.error('Aufruf: node lib/validate.js <xbrl-datei>'); process.exit(2); }
  pruefe(fs.readFileSync(datei, 'utf8'), function (e) {
    console.log('Arelle verfuegbar :', e.arelleVerfuegbar);
    console.log('Taxonomie-Paket   :', e.taxonomiePaket || '(nicht gefunden)');
    e.hinweise.forEach(function (h) { console.log('  Hinweis:', h); });
    if (e.ok === true) console.log('\nERGEBNIS: gueltig - keine Beanstandungen.');
    else if (e.ok === false) {
      console.log('\nERGEBNIS: ' + e.fehler.length + ' Beanstandung(en):');
      e.fehler.forEach(function (f) { console.log('  [' + f.code + '] ' + f.text); });
    } else console.log('\nERGEBNIS: nicht geprueft (Voraussetzungen fehlen).');
    process.exit(e.ok === false ? 1 : 0);
  });
}
