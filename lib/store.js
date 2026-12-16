/* ===========================================================================
 * lib/store.js  -  Dateibasierte Persistenz (mandantenfaehig, Welle 7)
 * ---------------------------------------------------------------------------
 * Speichert alle Daten als lesbare JSON-Dateien im Ordner ./data. Seit Welle 7
 * mandantenfaehig (Mehrfirmen):
 *   data/mandanten.json                                 - Index aller Mandanten
 *   data/mandanten/<mandantId>/unternehmen.json         - Stammdaten je Mandant
 *   data/mandanten/<mandantId>/abschluesse/<id>.json    - Abschluesse je Mandant
 *
 * Alle Funktionen nehmen einen optionalen mandantId-Parameter (Default
 * 'standard'). Ohne aktive Mandanten-Auswahl verhaelt sich der Server damit wie
 * vorher einfirmig - nur liegen die Daten unter mandanten/standard/.
 *
 * Beim init() wird ein altes, einfirmiges Layout (data/unternehmen.json +
 * data/abschluesse/) automatisch + verlustfrei nach mandanten/standard/
 * migriert (Pre-Backup, kopieren-nicht-verschieben, Verifikation; siehe
 * lib/mandanten-store-migration.js).
 *
 * Die Daten bleiben vollstaendig lokal. Der Ordner ./data kann mit jedem
 * Backup-Werkzeug gesichert oder mit Git versioniert werden.
 * ========================================================================= */
'use strict';

var fs = require('fs');
var path = require('path');
var Migration = require('./mandanten-store-migration.js');
var Transform = require('../public/shared/mandanten-migration.js');

var STANDARD = Transform.STANDARD_ID;            /* 'standard' */
var DATA = path.join(__dirname, '..', 'data');

/* Datenverzeichnis umstellen - primaer fuer Tests (Temp-Dir). */
function setDataDir(dir) { DATA = dir; }
function getDataDir() { return DATA; }

function sicher(id) {
  var s = String(id == null ? '' : id).replace(/[^A-Za-z0-9_.\-]/g, '_');
  /* Pfad-Traversal-Schutz: `sicher()` liefert genau EIN Pfadsegment (Slashes
   * werden zu '_'). Gefaehrlich sind nur reine Punkt-Segmente ('.', '..', ...),
   * die mit path.join aus dem Mandanten-/Abschluss-Verzeichnis ausbrechen
   * wuerden (z.B. mandant='..' -> data/mandanten/.. -> data/). Solche Segmente
   * auf STANDARD zuruecksetzen. Punkte INNERHALB eines Namens (v2.0) bleiben ok. */
  if (!s || /^\.+$/.test(s)) return STANDARD;
  return s;
}
function mandantenIndexDatei() { return path.join(DATA, 'mandanten.json'); }
/* Mandanten-IDs werden Verzeichnisnamen. Auf Dateisystemen ohne Unterscheidung
 * von Groß-/Kleinschreibung (macOS, Windows) teilten sich „Firma“ und „firma“
 * denselben Ordner. Eindeutigkeit deshalb ohne Groß-/Kleinschreibung prüfen;
 * Rückgabe: der bestehende Indexeintrag in anderer Schreibweise oder null. */
function schreibweiseKollision(id, liste) {
  var klein = String(id).toLowerCase(), exakt = false, anders = null;
  (liste || []).forEach(function (m) {
    if (!m || typeof m.id !== 'string') return;
    if (m.id === id) exakt = true;
    else if (m.id.toLowerCase() === klein) anders = anders || m;
  });
  return exakt ? null : anders;
}
function kollisionsFehler(id, m) {
  return Error('Mandant „' + id + '“ kollidiert mit dem bestehenden Mandanten „' + m.id +
    '“. Mandanten-IDs dürfen sich nicht nur in der Groß-/Kleinschreibung unterscheiden.');
}
function mandantDir(mandantId) {
  var k = schreibweiseKollision(sicher(mandantId), listeMandanten());
  if (k) throw kollisionsFehler(sicher(mandantId), k);
  var dir = path.join(DATA, 'mandanten', sicher(mandantId));
  // Complete the single-process file-store transaction before exposing either record.
  var file = path.join(dir,'rechnung.pending');
  if (fs.existsSync(file)) {
    var p=leseJSON(file,null);
    if(!p||p.abschluss.mandantId!==sicher(mandantId))throw Error('Rechnungsstand prüfen.');
    schreibeJSON(path.join(dir,'unternehmen.json'),p.unternehmen);
    schreibeJSON(path.join(dir,'abschluesse',sicher(p.abschluss.id)+'.json'),p.abschluss);
    fs.unlinkSync(file);
  }
  return dir;
}
function abschlDir(mandantId) { return path.join(mandantDir(mandantId), 'abschluesse'); }

function leseJSON(datei, fallback) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw Error('Gespeicherte Daten nicht lesbar. Bitte Sicherung prüfen.'); }
}
function schreibeJSON(datei, obj) {
  /* Atomar: erst Temp-Datei, dann umbenennen (rename ist auf demselben
   * Dateisystem atomar) - ein Absturz laesst die bestehende Datei intakt. */
  var dir = path.dirname(datei);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  var tmp = datei + '.tmp-' + require('node:crypto').randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), {mode:0o600,flag:'wx'});
  fs.renameSync(tmp, datei);
}

/* ---- Init + Auto-Migration ------------------------------------------- */
function init() {
  if (!fs.existsSync(DATA)) fs.mkdirSync(DATA, { recursive: true });
  /* Altes einfirmiges Layout -> mandanten/standard/ (idempotent, mit Backup). */
  if (Migration.istAltesLayout(DATA)) {
    if (!Migration.migriereDateiLayout(DATA).migriert) throw Error('Migration unvollständig. Altdaten prüfen.');
  }
  if (!fs.existsSync(mandantenIndexDatei())) {
    schreibeJSON(mandantenIndexDatei(), []);
  }
}

/* ---- Mandanten-Index ------------------------------------------------- */
function listeMandanten() {
  return leseJSON(mandantenIndexDatei(), []) || [];
}
/* Stellt sicher, dass der Mandant im Index steht (Upsert ohne Ueberschreiben). */
function ensureMandant(mandantId, name) {
  var id = sicher(mandantId);
  var liste = listeMandanten();
  if (liste.some(function (m) { return m && m.id === id; })) return liste;
  var k = schreibweiseKollision(id, liste);
  if (k) throw kollisionsFehler(id, k);
  liste.push({
    id: id,
    name: name || (id === STANDARD ? 'Standard' : id),
    angelegtAm: new Date().toISOString()
  });
  schreibeJSON(mandantenIndexDatei(), liste);
  return liste;
}
function mandantAnlegen(name, idWunsch) {
  init();
  var id = sicher(idWunsch || name || ('m-' + Date.now()));
  var liste = listeMandanten();
  if (liste.some(function (m) { return m && m.id === id; })) {
    return { ok: false, grund: 'existiert', id: id };
  }
  var k = schreibweiseKollision(id, liste);
  if (k) return { ok: false, grund: 'existiert', id: k.id };
  ensureMandant(id, name);
  if (!fs.existsSync(abschlDir(id))) fs.mkdirSync(abschlDir(id), { recursive: true });
  return { ok: true, id: id, mandanten: listeMandanten() };
}

/* ---- Unternehmen (je Mandant) ---------------------------------------- */
function ladeUnternehmen(mandantId) {
  return leseJSON(path.join(mandantDir(mandantId), 'unternehmen.json'), null);
}
function speichereRechnung(u,a,m) {
  var dir=mandantDir(m), k=require('../public/shared/pruefkette.js');
  if(!a||!a.id||!u)throw Error('Rechnung unvollständig.');
  var alt=leseJSON(path.join(dir,'abschluesse',sicher(a.id)+'.json'),null);
  if(!alt)throw Error('Abschluss zuerst speichern.');
  require('../public/shared/ausgangsrechnung.js').pruefeVergabe(alt,a,listeAbschluesse(m));
  k.pruefeStand(alt,a,sicher(m));k.firma(ladeUnternehmen(m),u,sicher(m));
  a.mandantId=sicher(m);
  var paar={unternehmen:u,abschluss:a};
  schreibeJSON(path.join(dir,'rechnung.pending'),paar);
  mandantDir(m);
  return paar;
}
function speichereUnternehmen(obj, mandantId) {
  obj=JSON.parse(JSON.stringify(obj||{}));
  require('../public/shared/pruefkette.js').firma(ladeUnternehmen(mandantId),obj,sicher(mandantId));
  ensureMandant(mandantId, obj && (obj.name || obj.firma));
  schreibeJSON(path.join(mandantDir(mandantId), 'unternehmen.json'), obj);
  return obj;
}
function loescheUnternehmen(mandantId) {
  if (listeAbschluesse(mandantId).length) throw Error('Unternehmen hat noch Abschlüsse.');
  var datei = path.join(mandantDir(mandantId), 'unternehmen.json');
  if (fs.existsSync(datei)) { fs.unlinkSync(datei); return true; }
  return false;
}

/* ---- Abschluesse (je Mandant) ---------------------------------------- */
function listeAbschluesse(mandantId) {
  var dir = abschlDir(mandantId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(function (f) { return /\.json$/.test(f); })
    .map(function (f) { return leseJSON(path.join(dir, f), null); })
    .filter(Boolean)
    .sort(function (a, b) { return (a.stichtag || '').localeCompare(b.stichtag || ''); });
}
function ladeAbschluss(id, mandantId) {
  var a = leseJSON(path.join(abschlDir(mandantId), sicher(id) + '.json'), null);
  /* Defensive Quergriff-Sperre (W4, symmetrisch zum Browser): ein Satz mit
   * FREMDER mandantId wird nicht herausgegeben. Alt-Saetze ohne das Feld gelten
   * als passend (kein Bruch bestehender Daten). */
  if (a && a.mandantId && a.mandantId !== sicher(mandantId)) return null;
  return a;
}
function speichereAbschluss(objIn, mandantId) {
  ensureMandant(mandantId);
  /* Klonen statt mutieren (symmetrisch zu store-idb.js) - sonst veraendert
   * der Store still das Objekt des Aufrufers. */
  var obj = JSON.parse(JSON.stringify(objIn || {}));
  if (!obj.id) obj.id = 'A-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  var alt = leseJSON(path.join(abschlDir(mandantId), sicher(obj.id) + '.json'), null);
  require('../public/shared/pruefkette.js').pruefeStand(alt, obj, sicher(mandantId));
  obj.mandantId = sicher(mandantId);   /* W4: mandantId am Satz fuehren (Symmetrie + Quergriff-Sperre) */
  schreibeJSON(path.join(abschlDir(mandantId), sicher(obj.id) + '.json'), obj);
  return obj;
}
function leereMandant(m) {
  var dir=mandantDir(m);
  if(!fs.existsSync(dir))return true;
  listeAbschluesse(m).forEach(function(a){require('../public/shared/pruefkette.js').pruefeStand(a,null,sicher(m));});
  var work=fs.mkdtempSync(path.join(DATA,'.entfernt-'));
  var ziel=path.join(work,'archiv');
  fs.renameSync(dir,ziel);
  fs.rmSync(work,{recursive:true});
  return true;
}
function loescheAbschluss(id, mandantId) {
  var datei = path.join(abschlDir(mandantId), sicher(id) + '.json');
  require('../public/shared/pruefkette.js').pruefeStand(leseJSON(datei, null), null, sicher(mandantId));
  if (fs.existsSync(datei)) { fs.unlinkSync(datei); return true; }
  return false;
}

module.exports = {
  setDataDir: setDataDir,
  getDataDir: getDataDir,
  sicher: sicher,                                  /* exportiert fuer Sicherheits-Tests */
  STANDARD: STANDARD,
  init: init,
  listeMandanten: listeMandanten,
  mandantAnlegen: mandantAnlegen,
  ladeUnternehmen: ladeUnternehmen,
  speichereRechnung: speichereRechnung,
  speichereUnternehmen: speichereUnternehmen,
  loescheUnternehmen: loescheUnternehmen,
  listeAbschluesse: listeAbschluesse,
  ladeAbschluss: ladeAbschluss,
  speichereAbschluss: speichereAbschluss,
  leereMandant: leereMandant,loescheAbschluss: loescheAbschluss
};
