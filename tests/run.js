/* ===========================================================================
 * tests/run.js  -  Test-Suite der OpenBilanz
 * ---------------------------------------------------------------------------
 * Zero-Dependency-Testlauf. Prueft Rechenkern, Kontenmapping, Taxonomie,
 * XBRL-Erzeugung und Steuerberechnung.
 *
 *   node tests/run.js          (oder: npm test)
 *
 * Die tiefe XBRL-Validierung gegen die amtliche Taxonomie erfolgt zusätzlich
 * mit Arelle - siehe lib/validate.js.
 * ========================================================================= */
'use strict';

/* Die mit OpenBilanz 3 geteilte Fachlogik liegt in v3/packages/fachlogik/.
 * Vor dem ersten require die Kopien in public/shared/ erzeugen bzw. prüfen
 * (siehe tools/sync-fachlogik.js). */
var FachlogikSync = require('../tools/sync-fachlogik.js');
FachlogikSync.sync();

var Positionen = require('../public/shared/positionen.js');
var Berechnung = require('../public/shared/berechnung.js');
var Taxonomie  = require('../public/shared/taxonomie.js');
var SKR04      = require('../public/shared/skr04.js');
var Abschluss  = require('../public/shared/kontenabschluss.js');
var Umbuchung  = require('../public/shared/umbuchung.js');
var Steuer     = require('../public/shared/steuer.js');
var Ustva      = require('../public/shared/ustva.js');
var Mt940      = require('../public/shared/mt940.js');
var Datev      = require('../public/shared/datev.js');
var JournalExport = require('../public/shared/journalexport.js');
var Gdpdu      = require('../public/shared/gdpdu.js');
var Pruefkette = require('../public/shared/pruefkette.js');
var XBRL       = require('../public/shared/xbrl.js');
var Importe    = require('../public/shared/importe.js');
var XRechnungUBL = require('../public/shared/xrechnung-ubl.js');
var XRechnungCII = require('../public/shared/xrechnung-cii.js');
var Ausgangsrechnung = require('../public/shared/ausgangsrechnung.js');
var UstId = require('../public/shared/ustid.js');
var Fx    = require('../public/shared/fx.js');
var Palette = require('../public/shared/palette.js');
var Vorlagen = require('../public/shared/vorlagen.js');
var Autocomplete = require('../public/shared/autocomplete.js');
var BuchungsPruefung = require('../public/shared/buchungspruefung.js');
var Fristen = require('../public/shared/fristen.js');
var StbPaket = require('../public/shared/stbpaket.js');
var Belege = require('../public/shared/belege.js');
var Closing = require('../public/shared/closing.js');
var Validate = require('../lib/validate.js');
var HealthCheck = require('../public/shared/healthcheck.js');
var Belegnummern = require('../public/shared/belegnummern.js');
var MandantenMigration = require('../public/shared/mandanten-migration.js');
var ImportProtokoll = require('../public/shared/import-protokoll.js');
var Store = require('../lib/store.js');
var UnterschriftPdf = require('../public/shared/unterschrift-pdf.js');
var OBZ = require('../public/shared/obz.js');

var tests = [], pass = 0, fail = 0;
function test(name, fn) { tests.push({ name: name, fn: fn }); }
function eq(a, b, msg) {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Math.abs(a - b) > 0.005) throw new Error((msg || '') + ' erwartet ' + b + ', war ' + a);
  } else if (a !== b) throw new Error((msg || '') + ' erwartet ' + b + ', war ' + a);
}
function ok(c, msg) { if (!c) throw new Error(msg || 'Bedingung nicht erfuellt'); }

/* Tests, die eine optionale devDependency (pdf-lib, fake-indexeddb) brauchen,
 * werden lokal ohne `npm install` ÜBERSPRUNGEN — aber in CI (Umgebungsvariable
 * CI gesetzt, nach `npm ci`) MÜSSEN sie laufen. Fehlt die Abhängigkeit dort, ist
 * das ein HARTER Fehler statt eines stillen grünen Skips (sonst bliebe CI grün,
 * obwohl IDB-Migration und PDF/ZUGFeRD-Erzeugung in Wahrheit ungetestet sind). */
function skipDep(name, dep) {
  if (process.env.CI) {
    test(name + ' [CI: ' + dep + ' fehlt — npm ci nicht gelaufen?]', function () {
      throw new Error('In CI darf der ' + dep + '-abhängige Test nicht übersprungen ' +
        'werden — devDependency fehlt (npm ci ausführen).');
    });
  } else {
    test(name + ' (übersprungen: ' + dep + ' nicht installiert)', function () {});
  }
}

/* ---- Test-Umgebung: Node-Polyfills für Browser-APIs (NUR Tests) -------
 * obz.js nutzt Web Crypto + btoa/atob; importe.js parseCamt/parseIbkrFlex nutzen
 * DOMParser. In neueren Node-Versionen sind Crypto/btoa bereits global; DOMParser
 * fehlt immer. Diese Shims existieren ausschliesslich für die Test-Suite und
 * berühren den Auslieferungs-Code nicht. */
if (typeof global.crypto === 'undefined' || !global.crypto.subtle) {
  try { global.crypto = require('crypto').webcrypto; } catch (e) {}
}
if (typeof global.btoa === 'undefined') {
  global.btoa = function (s) { return Buffer.from(s, 'binary').toString('base64'); };
}
if (typeof global.atob === 'undefined') {
  global.atob = function (b) { return Buffer.from(b, 'base64').toString('binary'); };
}
if (typeof global.DOMParser === 'undefined') {
  /* Minimaler XML-Parser, NUR für die Tests von parseCamt/parseIbkrFlex. Deckt
   * wohlgeformtes XML (Elemente, Text, Attribute, Namespace-Präfixe, self-closing)
   * ab - genug für die getElementsByTagName('*')/localName/textContent/getAttribute-
   * Nutzung der Importe. Kein vollwertiger Parser (keine CDATA, kein '>' in Attr-Werten). */
  global.DOMParser = function () {};
  global.DOMParser.prototype.parseFromString = function (xml) {
    function unesc(s) {
      return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    }
    xml = String(xml).replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
    var doc = { localName: '#document', nodes: [] }, stack = [doc], i = 0, n = xml.length;
    while (i < n) {
      if (xml.charAt(i) === '<') {
        var gt = xml.indexOf('>', i);
        if (gt < 0) throw new Error('XML');
        var tag = xml.slice(i + 1, gt); i = gt + 1;
        if (tag.charAt(0) === '/') { stack.pop(); if (!stack.length) throw new Error('XML'); continue; }
        var self = tag.slice(-1) === '/'; if (self) tag = tag.slice(0, -1);
        var sp = tag.search(/\s/);
        var name = sp < 0 ? tag : tag.slice(0, sp);
        var attrsStr = sp < 0 ? '' : tag.slice(sp);
        var local = name.indexOf(':') >= 0 ? name.split(':').pop() : name;
        var attrs = {}, aRe = /([\w.\-:]+)\s*=\s*"([^"]*)"/g, am;
        while ((am = aRe.exec(attrsStr))) {
          var k = am[1], kl = k.indexOf(':') >= 0 ? k.split(':').pop() : k;
          attrs[k] = unesc(am[2]); attrs[kl] = unesc(am[2]);
        }
        var el = { localName: local, attrs: attrs, nodes: [] };
        stack[stack.length - 1].nodes.push({ el: el });
        if (!self) stack.push(el);
      } else {
        var lt = xml.indexOf('<', i); if (lt < 0) lt = n;
        var t = xml.slice(i, lt); i = lt;
        if (t) stack[stack.length - 1].nodes.push({ text: unesc(t) });
      }
    }
    if (stack.length !== 1) throw new Error('XML unbalanced');
    function textContent(node) {
      var s = ''; (node.nodes || []).forEach(function (c) { s += c.el ? textContent(c.el) : c.text; });
      return s;
    }
    function descend(node, out) {
      (node.nodes || []).forEach(function (c) { if (c.el) { out.push(c.el); descend(c.el, out); } });
      return out;
    }
    descend(doc, []).forEach(function (node) {
      node.children = node.nodes.filter(function (c) { return c.el; }).map(function (c) { return c.el; });
      node.textContent = textContent(node);
      node.getAttribute = function (k) { return node.attrs && node.attrs[k] != null ? node.attrs[k] : null; };
      node.getElementsByTagName = function (nm) {
        var all = descend(node, []);
        return nm === '*' ? all : all.filter(function (e) { return e.localName === nm; });
      };
    });
    doc.getElementsByTagName = function (nm) {
      if (nm === 'parsererror') return [];
      var all = descend(doc, []);
      return nm === '*' ? all : all.filter(function (e) { return e.localName === nm; });
    };
    return doc;
  };
}

/* ---- Rechenkern: Bilanz / § 272 HGB ---------------------------------- */
test('Eröffnungsbilanz Teileinzahlung ist ausgeglichen', function () {
  var eb = { art: 'EROEFFNUNGSBILANZ', kapital: { gezeichnet: 25000, eingezahlt: 12500,
    eingefordertOffen: 0 }, werte: { aktiva: { 'B.IV': 12500 }, passiva: {}, guv: {} } };
  var r = Berechnung.berechne(eb).bilanz;
  ok(r.ausgeglichen, 'Bilanz nicht ausgeglichen');
  eq(r.summeAktiva, 12500, 'Summe Aktiva');
  eq(r.passiva['P.A.I'], 12500, 'Eingefordertes Kapital (P.A.I)');
  eq(r.kapital.nichtEingefordert, 12500, 'nicht eingeforderte Einlagen');
});
test('§ 272: eingefordertes, nicht eingezahltes Kapital in B.II', function () {
  var eb = { art: 'EROEFFNUNGSBILANZ', kapital: { gezeichnet: 25000, eingezahlt: 12500,
    eingefordertOffen: 5000 }, werte: { aktiva: { 'B.IV': 12500 }, passiva: {}, guv: {} } };
  var r = Berechnung.berechne(eb).bilanz;
  ok(r.ausgeglichen, 'Bilanz nicht ausgeglichen');
  eq(r.aktiva['B.II'], 5000, 'B.II enthaelt eingefordertes Kapital');
  eq(r.passiva['P.A.I'], 17500, 'Eingefordertes Kapital');
  eq(r.summeAktiva, 17500, 'Summe Aktiva');
});
test('§ 268 Abs. 3: nicht durch EK gedeckter Fehlbetrag (konsistente Bücher -> ausgeglichen)', function () {
  // Stammkapital 25.000 aufgezehrt durch Verlust 85.000 -> EK = -60.000.
  // Konsistente Bücher: Aktiva 5.000 = EK -60.000 + Verbindlichkeiten 65.000.
  // § 268 Abs. 3: der Fehlbetrag (60.000) erscheint als Aktivposten F, die Bilanz
  // bleibt ausgeglichen (Bilanzsumme beidseitig 65.000).
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 5000 }, passiva: { 'P.C.4': 65000 },
      guv: { 'gkv.8': 85000 } } };
  var r = Berechnung.berechne(ja).bilanz;
  eq(r.fehlbetrag, 60000, 'Fehlbetrag');
  eq(r.summeAktiva, 65000, 'Summe Aktiva (inkl. Fehlbetrag)');
  eq(r.summePassiva, 65000, 'Summe Passiva (negatives EK auf Aktivseite reklassifiziert)');
  ok(r.ausgeglichen, 'Bilanz trotz Fehlbetrag ausgeglichen');
});
test('§ 268 Abs. 3: inkonsistente überschuldete Bücher werden korrekt als unausgeglichen erkannt', function () {
  // Gleiches EK -60.000, aber Verbindlichkeiten 125.000 statt 65.000 -> Bücher sind
  // real um 60.000 unausgeglichen (Aktiva 5.000 != EK -60.000 + Verb 125.000 = 65.000).
  // Regression-Schutz: die Doppelzählung des negativen EK (§ 268 Abs. 3) darf diese
  // Inkonsistenz NICHT mehr zufällig zu "ausgeglichen" kaschieren.
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 5000 }, passiva: { 'P.C.4': 125000 },
      guv: { 'gkv.8': 85000 } } };
  var r = Berechnung.berechne(ja).bilanz;
  ok(!r.ausgeglichen, 'inkonsistente Bücher müssen als unausgeglichen gelten');
  eq(r.differenz, -60000, 'Differenz = -60.000 (fehlende Aktiva)');
});

/* ---- Geführte Umbuchung zwischen eigenen Konten ---------------------- */
test('Umbuchung direkt: Soll = Ziel, Haben = Quelle (Aktiv an Aktiv)', function () {
  var r = Umbuchung.buchungen({ von: '1800', nach: '1810', betrag: 500, datum: '2026-03-01', stamp: 7 });
  ok(r.ok, 'ok'); eq(r.buchungen.length, 1, 'eine Buchung');
  eq(r.buchungen[0].soll, '1810', 'Soll = Ziel'); eq(r.buchungen[0].haben, '1800', 'Haben = Quelle');
  eq(r.buchungen[0].betrag, 500, 'Betrag');
  ok(r.buchungen[0].text.indexOf('1800') >= 0, 'Default-Text nennt Quelle');
});
test('Umbuchung über Geldtransit 1460: zwei Sätze, 1460 nettet auf 0', function () {
  var r = Umbuchung.buchungen({ von: '1800', nach: '1600', betrag: 200, ueberTransit: true, stamp: 3 });
  ok(r.ok, 'ok'); eq(r.buchungen.length, 2, 'zwei Buchungen');
  eq(r.buchungen[0].soll, '1460', '1: Soll 1460'); eq(r.buchungen[0].haben, '1800', '1: Haben Quelle');
  eq(r.buchungen[1].soll, '1600', '2: Soll Ziel'); eq(r.buchungen[1].haben, '1460', '2: Haben 1460');
  // 1460-Saldo: einmal Soll (Eingang) + einmal Haben (Ausgang) = 0
  var transitSaldo = r.buchungen.reduce(function (s, b) {
    return s + (b.soll === '1460' ? b.betrag : 0) - (b.haben === '1460' ? b.betrag : 0);
  }, 0);
  eq(transitSaldo, 0, '1460 nettet auf 0');
});
test('Umbuchung: eigener Transitkonto-Override', function () {
  var r = Umbuchung.buchungen({ von: '1800', nach: '1810', betrag: 50, ueberTransit: true, transitKonto: '1461', stamp: 1 });
  eq(r.buchungen[0].soll, '1461', 'Override-Transitkonto');
});
test('Umbuchung: identische Konten / Betrag 0 / fehlende Konten werden abgelehnt', function () {
  ok(!Umbuchung.buchungen({ von: '1800', nach: '1800', betrag: 100 }).ok, 'identisch abgelehnt');
  ok(!Umbuchung.buchungen({ von: '1800', nach: '1810', betrag: 0 }).ok, 'Betrag 0 abgelehnt');
  ok(!Umbuchung.buchungen({ von: '', nach: '1810', betrag: 100 }).ok, 'fehlende Quelle abgelehnt');
  ok(!Umbuchung.buchungen({ von: '1800', nach: '1810', betrag: -5 }).ok, 'negativer Betrag abgelehnt');
});

/* ---- OBZ-Sicherung: Pack/Entpack-Roundtrip (Daten + Krypto) ---------- */
test('OBZ: unverschlüsselter Roundtrip erhält Unternehmen + Abschlüsse', function () {
  var daten = { unternehmen: { name: 'Test GmbH' }, abschluesse: [{ id: 'A-1', stichtag: '2025-12-31' }] };
  return OBZ.packen(daten).then(function (bytes) {
    ok(bytes && bytes.length > 0, 'Bytes erzeugt');
    return OBZ.entpacken(bytes, function () { return ''; });
  }).then(function (snap) {
    eq(snap.unternehmen.name, 'Test GmbH', 'Unternehmen erhalten');
    eq(snap.abschluesse.length, 1, 'Abschluss erhalten');
    eq(snap.abschluesse[0].id, 'A-1', 'Abschluss-ID erhalten');
  });
});
test('OBZ: verschlüsselter Roundtrip (AES-GCM/PBKDF2), Klartext nicht lesbar', function () {
  var daten = { unternehmen: { name: 'Geheim GmbH' }, abschluesse: [] };
  return OBZ.packen(daten, 'pw-123').then(function (bytes) {
    var txt = Buffer.from(bytes).toString('utf8');
    ok(txt.indexOf('Geheim GmbH') < 0, 'Klartext nicht im verschlüsselten Umschlag');
    ok(/"verschluesselt":\s*true/.test(txt), 'als verschlüsselt markiert');
    return OBZ.entpacken(bytes, function () { return 'pw-123'; });
  }).then(function (snap) {
    eq(snap.unternehmen.name, 'Geheim GmbH', 'nach Entschlüsselung erhalten');
  });
});
test('OBZ: falsches Passwort wird abgewiesen (GCM-Integritätsprüfung)', function () {
  return OBZ.packen({ unternehmen: { name: 'X' }, abschluesse: [] }, 'richtig').then(function (bytes) {
    return OBZ.entpacken(bytes, function () { return 'falsch'; }).then(function () {
      throw new Error('hätte fehlschlagen müssen');
    }, function (e) { ok(/Passwort/i.test(e.message), 'sprechender Passwort-Fehler'); });
  });
});
test('OBZ: ungültige Datei wird abgewiesen', function () {
  return OBZ.entpacken(new TextEncoder().encode('kein obz'), function () { return ''; }).then(function () {
    throw new Error('hätte fehlschlagen müssen');
  }, function (e) { ok(/obz|Sicherung|Format/i.test(e.message), 'sprechender Format-Fehler'); });
});

/* ---- Bankimport-Parser: CAMT.053 + IBKR-Flex (DOMParser-basiert) ----- */
var CAMT_FIXTURE =
  '<?xml version="1.0"?>\n' +
  '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt>' +
  '<Ntry><Amt Ccy="EUR">1500,00</Amt><CdtDbtInd>CRDT</CdtDbtInd>' +
  '<BookgDt><Dt>2025-03-01</Dt></BookgDt><NtryDtls><TxDtls>' +
  '<RltdPties><Dbtr><Nm>Kunde Müller</Nm></Dbtr></RltdPties>' +
  '<RmtInf><Ustrd>Rechnung 2025-007</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>' +
  '<Ntry><Amt Ccy="EUR">89,90</Amt><CdtDbtInd>DBIT</CdtDbtInd>' +
  '<BookgDt><Dt>2025-03-02</Dt></BookgDt><NtryDtls><TxDtls>' +
  '<RmtInf><Ustrd>Hosting Hetzner</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>' +
  '</Stmt></BkToCstmrStmt></Document>';
test('Importe.parseCamt: CAMT.053 Ein-/Ausgang, Betrag, Datum, Partner, Zweck', function () {
  var r = Importe.parseCamt(CAMT_FIXTURE);
  ok(!r.fehler, 'kein Fehler');
  eq(r.tx.length, 2, 'zwei Umsätze');
  eq(r.tx[0].eingang, true, 'CRDT -> Eingang');
  eq(r.tx[0].betrag, 1500, 'Betrag 1500 (Komma-Dezimal)');
  eq(r.tx[0].datum, '2025-03-01', 'Buchungsdatum aus BookgDt');
  ok(r.tx[0].partner.indexOf('Müller') >= 0, 'Partner aus Nm');
  ok(r.tx[0].zweck.indexOf('2025-007') >= 0, 'Zweck aus Ustrd');
  eq(r.tx[1].eingang, false, 'DBIT -> Ausgang');
  eq(r.tx[1].betrag, 89.90, 'Betrag 89,90');
});
test('Importe.parseCamt: Kontowährung und Buchungsbetrag von Transaktionsdetails trennen', function () {
  var auszug = CAMT_FIXTURE.replace('<Stmt>', '<Stmt><Acct><Ccy>EUR</Ccy></Acct>')
    .replace('<TxDtls>', '<TxDtls><AmtDtls><TxAmt><Amt Ccy="USD">1600</Amt></TxAmt></AmtDtls>');
  var r = Importe.parseCamt(auszug);
  eq(r.tx.length, 2, 'Zwei EUR-Umsätze');
  eq(r.tx[0].betrag, 1500, 'EUR-Betrag am Umsatz');
  ok(Importe.parseCamt(auszug.replace('<Ccy>EUR', '<Ccy>USD')).fehler, 'Dollarkonto');
  ok(Importe.parseCamt(auszug.replace('Ccy="EUR"', 'Ccy="USD"')).fehler, 'Umsatz in USD');
  ok(Importe.parseCamt(auszug.replace('Ccy="EUR"', '')).fehler, 'Keine eindeutige Währung am Umsatz');
  ok(Importe.parseCamt(auszug.replace('<Amt Ccy="EUR">1500,00</Amt>', '')).fehler, 'Betrag nur am Einzelposten');
});
test('Importe: verschiedene Konten nicht in einer gemeinsamen Vorschau zusammenführen', function () {
  function statement(id) {
    return /<Stmt>[\s\S]*?<\/Stmt>/.exec(CAMT_FIXTURE)[0].replace('<Stmt>',
      '<Stmt><Acct><Id><IBAN>' + id + '</IBAN></Id><Ccy>EUR</Ccy></Acct>');
  }
  function camt(second) {
    return Importe.parseCamt('<Document>' + statement('DE00 0001') + statement(second) + '</Document>');
  }
  eq(camt('DE000001').tx.length, 4, 'Dasselbe Konto mit und ohne Leerzeichen');
  ok(camt('DE000002').fehler, 'Zwei IBAN');
  ok(camt('').fehler, 'Zweite Kennung fehlt');
  function flex(second) {
    return Importe.parseIbkrFlex('<Flex><FlexStatement accountId="U001">' +
      '<CashTransaction amount="10" dateTime="20260217"/></FlexStatement>' +
      '<FlexStatement accountId="' + second + '"><Trade tradeDate="20260312" netCash="-12.30"/></FlexStatement></Flex>');
  }
  eq(flex('U001').tx.length, 2, 'Zwei Berichte eines Kontos');
  ok(flex('U002').fehler, 'Zwei Depots');
  ok(Importe.parseIbkrFlex('<Flex><Trade accountId="U001" tradeDate="20260312" netCash="-12.30"/>' +
    '<CashTransaction accountId="U002" amount="10" dateTime="20260217"/></Flex>').fehler, 'Zwei Einzelkonten');
});
test('Importe.parseCamt: Nicht-XML und fehlende Ntry werden abgewiesen', function () {
  ok(Importe.parseCamt('kein xml hier').fehler, 'kein XML/keine Ntry -> Fehler');
  ok(Importe.parseCamt('<Document></Document>').fehler, 'keine Ntry -> Fehler');
});
test('Importe.parseCamt: 0,00-Umsatz wird übersprungen und gezählt', function () {
  var ntry = /<Ntry>[\s\S]*?<\/Ntry>/.exec(CAMT_FIXTURE)[0];
  var nullNtry = ntry.replace(/(<Amt[^>]*>)[^<]*(<\/Amt>)/, '$10.00$2');
  var r = Importe.parseCamt(CAMT_FIXTURE.replace(ntry, ntry + nullNtry));
  ok(!r.fehler, r.fehler);
  eq(r.uebersprungen, 1);
  eq(r.tx.length, Importe.parseCamt(CAMT_FIXTURE).tx.length, 'Nullzeile nicht übernommen');
});
var IBKR_FIXTURE =
  '<FlexQueryResponse><FlexStatements><FlexStatement>' +
  '<Trades><Trade buySell="BUY" quantity="10" symbol="AAPL" tradeDate="20250115" netCash="-1500.50"/></Trades>' +
  '<CashTransactions>' +
  '<CashTransaction type="Dividends" amount="42.00" symbol="AAPL" dateTime="20250120" description="AAPL Dividend"/>' +
  '<CashTransaction type="Withholding Tax" amount="-6.30" symbol="AAPL" dateTime="20250120" description="Tax"/>' +
  '</CashTransactions></FlexStatement></FlexStatements></FlexQueryResponse>';
test('Importe.parseIbkrFlex: Trade + Dividende + Quellensteuer korrekt gemappt', function () {
  var r = Importe.parseIbkrFlex(IBKR_FIXTURE);
  ok(!r.fehler, 'kein Fehler');
  eq(r.tx.length, 3, 'Trade + 2 Cash-Transaktionen');
  eq(r.tx[0].eingang, false, 'Kauf (netCash<0) -> Ausgang');
  eq(r.tx[0].betrag, 1500.50, 'Trade-Betrag absolut');
  eq(r.tx[0].kontoHint, '1510', 'Wertpapier-Kontohint');
  var div = r.tx.filter(function (t) { return t.kontoHint === '7010'; })[0];
  ok(div && div.eingang, 'Dividende -> 7010, Eingang');
  var tax = r.tx.filter(function (t) { return t.kontoHint === '7639'; })[0];
  ok(tax && !tax.eingang, 'Quellensteuer -> 7639 (anrechenbare ausländische QSt), Ausgang');
  ok(!r.tx.some(function (t) { return t.kontoHint === '7600'; }),
     'keine Buchung auf 7600 (Körperschaftsteuer) durch den Import');
});
test('Importe.parseIbkrFlex: Datum, Uhrzeit und Centbeträge vor der Übernahme prüfen', function () {
  function cash(day, amount) {
    return '<CashTransaction type="Dividends" currency="EUR" dateTime="' + day + '" amount="' + amount + '"/>';
  }
  function parse(row) {
    return Importe.parseIbkrFlex('<Flex>' + cash('20260101', '120') + row + '</Flex>');
  }
  ['20240301;153059', '2024-03-01 15:30:59', '20240301,153059', '20240301153059',
   '2024-03-01T15:30:59', '20240301'].forEach(function (value) {
    var r = parse(cash(value, '-12.34000') + cash(value, '0.0000'));
    eq(r.tx[1].datum, '2024-03-01', value);
    eq(r.tx[1].betrag, 12.34, value);
    eq(r.tx[1].eingang, false, value);
    eq(r.uebersprungen, 1, 'Nullzeile');
  });
  ['2026-03-1;13:12:34', '20260229', '20260101;250000', '20260301,12:62:00',
   '01/02/2026', '20260301abc', ''].forEach(function (value) {
    var r = parse(cash(value, '12.30'));
    ok(r.fehler && !r.tx, 'Kein Teilimport bei Datumsfehler ' + value);
  });
  ['10.075', '-10.005', '1e3', '11.00.00', ''].forEach(function (value) {
    var r = parse(cash('20260301', value));
    ok(r.fehler && !r.tx, 'Kein Teilimport bei fehlerhaftem Betrag ' + value);
  });
  ok(parse('<Trade tradeDate="20260229" netCash="-1.23"/>').fehler, 'Handelstag');
  ok(parse('<Trade tradeDate="20260228" netCash="-1.235"/>').fehler, 'Handelsbetrag');
  var trades = parse('<Trade dateTime="20260228;075005" netCash="-12.35"/>').tx;
  eq(trades.find(function (t) { return t.kontoHint === '1510'; }).datum, '2026-02-28', 'Datum mit Zeit');
});
test('Importe.parseIbkrFlex: leere Datei wird abgewiesen', function () {
  ok(Importe.parseIbkrFlex('<FlexQueryResponse></FlexQueryResponse>').fehler, 'keine Trades -> Fehler');
});
test('Importe.parseIbkrFlex: Zinsaufwand (Broker Interest Paid, amount<0) -> 7300, Habenzins -> 7100', function () {
  var xml = '<FlexQueryResponse><FlexStatements><FlexStatement><CashTransactions>' +
    '<CashTransaction type="Broker Interest Paid" amount="-12.34" dateTime="20250131" description="Margin"/>' +
    '<CashTransaction type="Credit Interest" amount="5.00" dateTime="20250131" description="Cash"/>' +
    '</CashTransactions></FlexStatement></FlexStatements></FlexQueryResponse>';
  var r = Importe.parseIbkrFlex(xml);
  ok(!r.fehler, 'kein Fehler');
  var paid = r.tx.filter(function (t) { return /Broker Interest Paid/.test(t.zweck); })[0];
  eq(paid.kontoHint, '7300', 'Schuldzins (amount<0) -> Aufwandskonto 7300, nicht Ertrag 7100');
  eq(paid.eingang, false, 'Ausgang');
  var credit = r.tx.filter(function (t) { return /Credit Interest/.test(t.zweck); })[0];
  eq(credit.kontoHint, '7100', 'Habenzins (amount>0) -> Ertragskonto 7100');
});

/* ---- Bank-Gegenkonto-Heuristik (bankKontoVorschlag) ------------------ */
test('Importe.bankKontoVorschlag: eingebaute Regeln treffen', function () {
  eq(Importe.bankKontoVorschlag('Miete Büro März', false), '6310', 'Miete -> 6310');
  eq(Importe.bankKontoVorschlag('Telekom Rechnung', false), '6805', 'Telekom -> 6805');
  eq(Importe.bankKontoVorschlag('Hetzner Server', false), '6300', 'Hosting -> 6300');
  eq(Importe.bankKontoVorschlag('Gehalt Mitarbeiter', false), '6020', 'Gehalt -> 6020');
  eq(Importe.bankKontoVorschlag('Finanzamt Umsatzsteuer', false), '3700', 'Finanzamt -> 3700');
  eq(Importe.bankKontoVorschlag('Gewerbesteuer Stadt', false), '7610', 'GewSt -> 7610');
  eq(Importe.bankKontoVorschlag('Zinsen', true), '7100', 'Zins-Eingang -> 7100');
  eq(Importe.bankKontoVorschlag('Zinsen', false), '7300', 'Zins-Ausgang -> 7300');
});
test('Importe.bankKontoVorschlag: Nutzerregel hat Vorrang, sonst Default', function () {
  eq(Importe.bankKontoVorschlag('XY Spezial', false, [{ muster: 'spezial', konto: '6855' }]), '6855', 'Nutzerregel schlägt Default');
  eq(Importe.bankKontoVorschlag('Komplett unbekannt', true), '1200', 'Default Eingang -> 1200 (Forderung ausgleichen)');
  eq(Importe.bankKontoVorschlag('Komplett unbekannt', false), '6300', 'Default Ausgang -> 6300');
});
test('Importe.bankKontoVorschlag: spezifische Steuerregeln vor Finanzamt und Lohn', function () {
  eq(Importe.bankKontoVorschlag('Finanzamt Körperschaftsteuer Q1', false), '7600', 'KSt-Vorauszahlung');
  eq(Importe.bankKontoVorschlag('FINANZAMT KOERPERSCHAFTSTEUER', false), '7600', 'ohne Umlaut');
  eq(Importe.bankKontoVorschlag('Finanzamt Solidaritätszuschlag', false), '7608', 'Soli');
  eq(Importe.bankKontoVorschlag('Finanzamt Lohnsteuer 03/2026', false), '3730', 'Lohnsteuer ist kein Gehalt');
  eq(Importe.bankKontoVorschlag('Finanzamt Gewerbesteuer', false), '7610', 'GewSt');
  eq(Importe.bankKontoVorschlag('Finanzamt Umsatzsteuer', false), '3700', 'USt bleibt 3700');
});
test('Importe.bankBuchungen: brutto in Netto und Steuer teilen, ohne Satz unverändert', function () {
  var ein = Importe.bankBuchungen({ datum: '2026-03-01', betrag: 119, eingang: true, zweck: 'Bar' },
    { bankKonto: '1800', konto: '4400', satz: 19 });
  eq(ein.length, 2);
  eq(ein[0].soll, '1800'); eq(ein[0].haben, '4400'); eq(ein[0].betrag, 100);
  eq(ein[1].soll, '1800'); eq(ein[1].haben, '3806'); eq(ein[1].betrag, 19);
  var aus = Importe.bankBuchungen({ datum: '2026-03-01', betrag: 10.7, eingang: false, zweck: 'Buch' },
    { bankKonto: '1800', konto: '6300', satz: 7 });
  eq(aus[0].soll, '6300'); eq(aus[0].haben, '1800'); eq(aus[0].betrag, 10);
  eq(aus[1].soll, '1401'); eq(aus[1].betrag, 0.7);
  var klein = Importe.bankBuchungen({ betrag: 119, eingang: false }, { konto: '6300', satz: 19, kleinunternehmer: true });
  eq(klein.length, 1, '§ 19: kein Vorsteuer-Split'); eq(klein[0].betrag, 119);
  var ohne = Importe.bankBuchungen({ betrag: 50, eingang: true }, { konto: '1200' });
  eq(ohne.length, 1); eq(ohne[0].haben, '1200'); eq(ohne[0].betrag, 50);
});
test('Importe.bankBuchungen: kein USt-Split auf Forderungen/Verbindlichkeiten, Satz passt zum Erlöskonto', function () {
  var zahlung = { datum: '2026-03-01', betrag: 119, eingang: true, zweck: 'Zahlung RE-1' };
  var fehler = '';
  try { Importe.bankBuchungen(zahlung, { bankKonto: '1800', konto: '1200', satz: 19 }); }
  catch (e) { fehler = e.message; }
  ok(/1200/.test(fehler) && /bereits mit der Rechnung gebucht/.test(fehler), 'Forderung 1200 mit 19 % abgelehnt: ' + fehler);
  ok(Importe.bankSteuerFehler('1200', true, 7), '1200 mit 7 % abgelehnt');
  eq(Importe.bankSteuerFehler('1200', true, 0), '', 'ohne Satz erlaubt');
  ok(Importe.bankSteuerFehler('4400', true, 7), '4400 (19 %) mit 7 % abgelehnt');
  eq(Importe.bankSteuerFehler('4300', true, 7), '', '4300 mit 7 % erlaubt');
  ok(Importe.bankSteuerFehler('4830', true, 19), 'Ertrag ohne UStVA-Satz abgelehnt');
  ok(Importe.bankSteuerFehler('3300', false, 19), 'Verbindlichkeit 3300 ohne Vorsteuer-Split');
  ok(Importe.bankSteuerFehler('1800', false, 19), 'Geldkonto ohne Split');
  ok(Importe.bankSteuerFehler('4400', false, 19), 'Ausgang auf Erlöskonto ohne Vorsteuer-Split');
  eq(Importe.bankSteuerFehler('6300', false, 19), '', 'Aufwand mit Vorsteuer');
  eq(Importe.bankSteuerFehler('0420', false, 19), '', 'Anlagegut mit Vorsteuer');
  eq(Importe.bankSteuerFehler('1186', false, 19), '', 'geleistete Anzahlung mit Vorsteuer');
  var ausgleich = Importe.bankBuchungen(zahlung, { bankKonto: '1800', konto: '1200', satz: 0 });
  eq(ausgleich.length, 1); eq(ausgleich[0].haben, '1200'); eq(ausgleich[0].betrag, 119, 'Forderung brutto ausgeglichen');
});
test('ImportProtokoll.dubletten: Bankzeilen über importFp, DATEV über Datum/Betrag/Konten', function () {
  var t = { datum: '2026-03-01', betrag: 50, eingang: false, partner: 'Hetzner', zweck: 'Server  März' };
  var buchungen = [{ datum: '2026-03-01', betrag: 50, soll: '6300', haben: '1800',
    importFp: ImportProtokoll.bankFingerabdruck(t) }];
  var d = ImportProtokoll.dubletten('bank', [t, Object.assign({}, t, { betrag: 51 })], buchungen);
  ok(d[0] && !d[1], 'gleicher Umsatz erkannt, anderer Betrag nicht');
  var dv = ImportProtokoll.dubletten('datev', [{ datum: '2026-03-01', betrag: 50, soll: '6300', haben: '1800' },
    { datum: '2026-03-01', betrag: 50, soll: '6310', haben: '1800' }], buchungen);
  ok(dv[0] && !dv[1], 'DATEV-Abgleich über Konten');
  ok(!ImportProtokoll.dubletten('datev', [buchungen[0]], [Object.assign({ storniert: true }, buchungen[0])])[0],
    'stornierte Buchung zählt nicht');
});

/* ---- Closing-Checkliste: bisher ungetestete Prüfpunkte --------------- */
test('Closing.pruefeJaReadiness: Rechnungsabgrenzung erkennt 1900/3900', function () {
  var mit = Closing.pruefeJaReadiness({ buchungen: [{ soll: '1900', haben: '1800', betrag: 100 }], werte: {} });
  var rap = mit.filter(function (x) { return /Rechnungsabgrenzung/.test(x.titel); })[0];
  ok(rap && rap.detail.indexOf('1900') >= 0, 'detail nennt vorhandenes 1900');
  var ohne = Closing.pruefeJaReadiness({ buchungen: [], werte: {} });
  var rap2 = ohne.filter(function (x) { return /Rechnungsabgrenzung/.test(x.titel); })[0];
  ok(rap2 && /abgrenzen/.test(rap2.detail), 'ohne RAP -> Erinnerungstext (§ 250 HGB)');
});
test('Closing.pruefeJaReadiness: Bilanz-ausgeglichen-Punkt nur mit werte', function () {
  var mit = Closing.pruefeJaReadiness({ buchungen: [], werte: {} });
  ok(mit.some(function (x) { return x.titel === 'Bilanz ausgeglichen'; }), 'mit werte -> Punkt vorhanden');
  var ohne = Closing.pruefeJaReadiness({ buchungen: [] });
  ok(!ohne.some(function (x) { return x.titel === 'Bilanz ausgeglichen'; }), 'ohne werte -> kein Punkt');
});
/* ---- Review-Nacharbeiten: neue Plausibilitäts-Warnungen ---------------- */
test('BuchungsPruefung: 2910 im Haben löst Hinweis aus (§ 272: Konto führt Soll-Saldo)', function () {
  var pr = BuchungsPruefung.pruefe({ datum: '2026-01-05', betrag: 1000, soll: '1800', haben: '2910' }, {});
  ok(pr.ok, 'weiche Warnung, kein harter Fehler');
  ok(pr.warnungen.some(function (w) { return w.indexOf('2910 im Haben') >= 0; }), '2910-Haben-Hinweis');
  var pr2 = BuchungsPruefung.pruefe({ datum: '2026-01-05', betrag: 1000, soll: '2910', haben: '2900' }, {});
  ok(!pr2.warnungen.some(function (w) { return w.indexOf('2910 im Haben') >= 0; }),
     '2910 im Soll (Normalfall Gründung) ohne diesen Hinweis');
});
test('Prüfung: direkt erfasster Oberposten-Wert + belegte Unterposten wird gemeldet', function () {
  // B.II direkt 5.000 erfasst UND B.II.1 mit 300 belegt -> baumSummen nimmt die
  // Kindersumme (300), die 5.000 verfallen still. Seit Review-Nacharbeit: Warnung.
  var eb = { art: 'EROEFFNUNGSBILANZ', kapital: { gezeichnet: 25000, eingezahlt: 25000,
    eingefordertOffen: 0 },
    werte: { aktiva: { 'B.II': 5000, 'B.II.1': 300, 'B.IV': 24700 }, passiva: {}, guv: {} } };
  var p = Berechnung.pruefe(eb);
  ok(p.meldungen.some(function (m) {
    return m.text.indexOf('B.II') >= 0 && m.text.indexOf('ignoriert') >= 0;
  }), 'Konflikt-Warnung für B.II');
  // Gegenprobe: ohne Doppel-Eingabe keine solche Warnung
  var eb2 = { art: 'EROEFFNUNGSBILANZ', kapital: { gezeichnet: 25000, eingezahlt: 25000,
    eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 25000 }, passiva: {}, guv: {} } };
  ok(!Berechnung.pruefe(eb2).meldungen.some(function (m) {
    return m.text.indexOf('ignoriert') >= 0;
  }), 'keine Konflikt-Warnung ohne Doppel-Eingabe');
});

/* ---- Fristen: Aufstellungsfrist nach Größenklasse (§ 264 Abs. 1 HGB) -- */
test('Fristen: Aufstellung 6 Monate (kleine KapG) vs. 3 Monate (mittelgroße)', function () {
  function aufstellungsFrist(groessenklasse) {
    var f = Fristen.naechsteFristen({}, [{ id: 'A-1', art: 'JAHRESABSCHLUSS',
      stichtag: '2025-12-31', groessenklasse: groessenklasse }], '2026-01-15');
    return f.filter(function (x) { return x.art === 'aufstellung'; })[0];
  }
  eq(aufstellungsFrist('KLEIN').frist, '2026-06-30', 'kleine KapG: 6 Monate (S. 4)');
  eq(aufstellungsFrist('KLEINST').frist, '2026-06-30', 'Kleinst: 6 Monate');
  eq(aufstellungsFrist(undefined).frist, '2026-06-30', 'ohne Einstufung: 6 Monate (Default kleine GmbH)');
  eq(aufstellungsFrist('MITTEL').frist, '2026-03-31', 'mittelgroße KapG: 3 Monate (S. 3)');
  eq(aufstellungsFrist('GROSS').frist, '2026-03-31', 'große KapG: 3 Monate');
  ok(/S\. 3/.test(aufstellungsFrist('MITTEL').paragraph), 'Paragraph nennt Satz 3');
});

/* ---- SKR04-Konten-Glossar (eigene Erklärtexte) ----------------------- */
test('SKR04Glossar: jede Glossar-Nummer existiert im Kontenrahmen', function () {
  var G = require('../public/shared/skr04-glossar.js');
  var nrs = G.nummern();
  ok(nrs.length >= 134, 'Vollabdeckung: mindestens 134 Konten erklärt (sind ' + nrs.length + ')');
  var fehlend = nrs.filter(function (n) { return !SKR04.kontoFinden(n); });
  eq(fehlend.length, 0, 'verwaiste Glossar-Nummern: ' + fehlend.join(','));
});
test('SKR04Glossar: Vollabdeckung — jedes kuratierte SKR04-Konto hat eine Erklärung', function () {
  var G = require('../public/shared/skr04-glossar.js');
  var ohne = SKR04.KONTEN.filter(function (k) { return !G.hatErklaerung(k.nr); });
  eq(ohne.length, 0, 'kuratierte Konten ohne Glossar-Erklärung: ' +
     ohne.map(function (k) { return k.nr; }).join(','));
});
test('SKR04Glossar: Texte substanziell, API liefert null für Unbekanntes', function () {
  var G = require('../public/shared/skr04-glossar.js');
  var zuKurz = G.nummern().filter(function (n) { return (G.erklaerung(n) || '').length < 40; });
  eq(zuKurz.length, 0, 'zu kurze Texte: ' + zuKurz.join(','));
  ok(G.hatErklaerung('1460'), 'Geldtransit hat Erklärung');
  ok(/§ 272/.test(G.erklaerung('2910')), '2910 nennt § 272 (ausstehende Einlagen)');
  ok(/§ 146/.test(G.erklaerung('1600')), 'Kasse nennt § 146 AO (Kassensturz)');
  eq(G.erklaerung('9999'), null, 'unbekanntes Konto -> null');
  eq(G.hatErklaerung('9999'), false, 'hatErklaerung false');
});
test('SKR04Glossar: kein Konto doppelt, Kernkonten der GmbH abgedeckt', function () {
  var G = require('../public/shared/skr04-glossar.js');
  var kern = ['1800', '1600', '1460', '2900', '2910', '1406', '3806', '4400', '6300', '7600', '7610', '9000',
              '0100', '0143', '0200', '0240', '0800', '1000', '1240', '1950', '2930', '3000', '3250',
              '3460', '4820', '5100', '6200', '6221', '6905', '7200', '7639'];
  var fehlt = kern.filter(function (n) { return !G.hatErklaerung(n); });
  eq(fehlt.length, 0, 'Kernkonten ohne Erklärung: ' + fehlt.join(','));
});

test('Closing.hatKonto/summeKonto: Saldo korrekt, Storno ignoriert', function () {
  var bu = [{ soll: '1800', haben: '4400', betrag: 100 },
            { soll: '6300', haben: '1800', betrag: 30, storniert: true }];
  ok(Closing.hatKonto(bu, '1800'), 'hatKonto findet 1800');
  ok(!Closing.hatKonto(bu, '6300'), 'storniertes 6300 zählt nicht');
  eq(Closing.summeKonto(bu, '1800').saldo, 100, 'Saldo 1800 (Storno ignoriert)');
});

/* ---- Rechenkern: GuV -------------------------------------------------- */
test('GuV Gesamtkostenverfahren: Jahresüberschuss', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    werte: { aktiva: {}, passiva: {}, guv: { 'gkv.1': 100000, 'gkv.6': 60000,
      'gkv.8': 15000, 'gkv.14': 5000 } } };
  var g = Berechnung.rechneGuv(ja);
  eq(g.werte['gkv.15'], 20000, 'Ergebnis nach Steuern');
  eq(g.jahresergebnis, 20000, 'Jahresüberschuss');
});
test('GuV Kleinst-verkürzt (§ 275 Abs. 5)', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'KLEINST',
    werte: { aktiva: {}, passiva: {}, guv: { 'kst.1': 50000, 'kst.4': 30000, 'kst.7': 3000 } } };
  var g = Berechnung.rechneGuv(ja);
  eq(g.jahresergebnis, 17000, 'Jahresüberschuss Kleinst');
});
test('Jahresüberschuss fliesst in P.A.V', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 45000 }, passiva: {}, guv: { 'gkv.1': 50000, 'gkv.8': 30000 } } };
  var r = Berechnung.berechne(ja);
  eq(r.bilanz.passiva['P.A.V'], 20000, 'Jahresüberschuss in P.A.V');
});

/* ---- Größenklassen § 267/267a -------------------------------------- */
test('Größenklasse: Kleinst (neue Schwellen ab 2024)', function () {
  var k = Berechnung.bestimmeGroessenklasse(
    { bilanzsumme: 400000, umsatz: 800000, arbeitnehmer: 8 }, '2026-01-01', {});
  eq(k.klasse, 'KLEINST', 'Klasse'); eq(k.schwellensatz, 'neu', 'Schwellensatz');
});
test('Größenklasse: klein bei Ueberschreiten von 2 Kleinst-Schwellen', function () {
  // Bilanzsumme und Umsatz über Kleinst-Grenze -> 2-von-3-Regel -> klein
  var k = Berechnung.bestimmeGroessenklasse(
    { bilanzsumme: 2000000, umsatz: 2000000, arbeitnehmer: 8 }, '2026-01-01', {});
  eq(k.klasse, 'KLEIN', 'zwei Kleinst-Schwellen ueberschritten -> klein');
});
test('Größenklasse: alte Schwellen vor 2024', function () {
  var k = Berechnung.bestimmeGroessenklasse(
    { bilanzsumme: 400000, umsatz: 800000, arbeitnehmer: 8 }, '2022-01-01', {});
  eq(k.schwellensatz, 'alt', 'vor 2024 -> alte Schwellen');
});

/* ---- Pruefungen ------------------------------------------------------- */
test('Prüfung meldet unausgeglichene Bilanz', function () {
  var eb = { art: 'EROEFFNUNGSBILANZ', kapital: { gezeichnet: 25000, eingezahlt: 25000,
    eingefordertOffen: 0 }, werte: { aktiva: { 'B.IV': 99999 }, passiva: {}, guv: {} } };
  var p = Berechnung.pruefe(eb);
  ok(p.meldungen.some(function (m) { return m.stufe === 'fehler'; }), 'Fehler erwartet');
});
test('Prüfung: Eigenkapitalquote unter 10 % wird gemeldet', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 500000 }, passiva: { 'P.C.4': 475000 }, guv: {} } };
  var p = Berechnung.pruefe(ja);
  ok(p.meldungen.some(function (m) { return m.text.indexOf('Eigenkapitalquote') >= 0; }),
     'EK-Quoten-Warnung erwartet');
});
test('Prüfung: Gewinn ohne Steuerrückstellung wird gemeldet', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 85000 }, passiva: {}, guv: { 'gkv.1': 100000, 'gkv.8': 40000 } } };
  var p = Berechnung.pruefe(ja);
  ok(p.meldungen.some(function (m) { return m.text.indexOf('Steuerrückstellung') >= 0; }),
     'Hinweis auf fehlende Steuerrückstellung erwartet');
});
test('Prüfung: gebuchte Steuerrückstellung unterdrückt den Steuer-Hinweis', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 92000 }, passiva: { 'P.B.2': 7000 },
      guv: { 'gkv.1': 100000, 'gkv.8': 40000 } } };
  var p = Berechnung.pruefe(ja);
  ok(!p.meldungen.some(function (m) { return m.text.indexOf('Steuerrückstellung') >= 0; }),
     'kein Steuer-Hinweis bei vorhandener Rückstellung');
});
test('Prüfung: Abschreibungen ohne Anlagevermögen werden gemeldet', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 74000 }, passiva: { 'P.B.2': 7000 },
      guv: { 'gkv.1': 50000, 'gkv.7': 8000 } } };
  var p = Berechnung.pruefe(ja);
  ok(p.meldungen.some(function (m) { return m.text.indexOf('Abschreibungen') >= 0 &&
     m.text.indexOf('Anlagevermögen') >= 0; }), 'Abschreibungs-Hinweis erwartet');
});
test('Prüfung: Beteiligungserträge ohne Finanzanlagen werden gemeldet', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 60000 }, passiva: { 'P.B.2': 5000 }, guv: { 'gkv.9': 30000 } } };
  var p = Berechnung.pruefe(ja);
  ok(p.meldungen.some(function (m) { return m.text.indexOf('Finanzanlagen (A.III)') >= 0; }),
     'Hinweis auf fehlende Finanzanlagen erwartet');
});
test('Prüfung: Wertpapier-UV (B.III) erinnert an Niederstwertprinzip', function () {
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.III': 50000, 'B.IV': 30000 },
      passiva: { 'P.B.2': 5000 }, guv: { 'gkv.1': 80000, 'gkv.8': 25000 } } };
  var p = Berechnung.pruefe(ja);
  ok(p.meldungen.some(function (m) { return m.stufe === 'info' &&
     m.text.indexOf('Niederstwertprinzip') >= 0; }),
     'Niederstwert-Hinweis bei Wertpapier-UV erwartet');
  // Kein Hinweis, wenn keine WP-UV-Bestände
  var leer = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 30000 }, passiva: { 'P.B.2': 5000 }, guv: {} } };
  ok(!Berechnung.pruefe(leer).meldungen.some(function (m) {
     return m.text.indexOf('Niederstwertprinzip') >= 0; }),
     'kein Niederstwert-Hinweis ohne WP-UV');
});
test('Prüfung: Vorjahresabweichung über 20 % nur mit Vorjahr', function () {
  var vorjahr = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 100000 }, passiva: { 'P.C.4': 75000 }, guv: {} } };
  var ja = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 150000 }, passiva: { 'P.C.4': 125000 }, guv: {} } };
  ok(!Berechnung.pruefe(ja).meldungen.some(function (m) { return m.text.indexOf('Vorjahr') >= 0; }),
     'ohne Vorjahr kein Abweichungs-Hinweis');
  var mit = Berechnung.pruefe(ja, vorjahr);
  ok(mit.meldungen.some(function (m) { return m.stufe === 'info' &&
     m.text.indexOf('Bilanzsumme') >= 0; }), 'Abweichungs-Hinweis mit Vorjahr erwartet');
});

/* ---- SKR04-Kontenmapping (Integritaet) ------------------------------- */
test('SKR04: 6855 (Nebenkosten Geldverkehr) ist vorhanden', function () {
  var k = SKR04.kontoFinden('6855');
  ok(k, 'Konto 6855 fehlt');
  eq(k.seite, 'AUFWAND', 'seite');
  eq(k.kat, 'sonstaufwand', 'kat');
});
/* ---- T1: Vollständiger SKR04-Kontenrahmen (skr04-voll.js) ------------- */
test('SKR04-VOLL: 6420 (Beiträge) ist wähl-/buchbar + korrekt zugeordnet', function () {
  var k = SKR04.kontoFinden('6420');
  ok(k, 'Konto 6420 (Beiträge) fehlt — Christins Auslöser-Konto');
  eq(k.seite, 'AUFWAND', '6420 ist Aufwand');
  ok(SKR04.KAT_GUV[k.kat], '6420: kat muss gültig sein, war ' + k.kat);
  ok(SKR04.alleKonten().some(function (x) { return x.nr === '6420'; }), '6420 in Auswahlliste');
});
test('SKR04-VOLL: Auswahlliste deckt den vollen Kontenrahmen ab', function () {
  ok(SKR04.alleKonten().length > 800, 'alleKonten zu klein: ' + SKR04.alleKonten().length);
});
test('SKR04-VOLL: KEIN Verpuffen — jedes Konto hat eine gültige Bilanz-/GuV-Zuordnung', function () {
  var alle = Positionen.AKTIVA.concat(Positionen.PASSIVA);
  SKR04.alleKonten().forEach(function (k) {
    if (k.seite === 'EBK') return;            // reines Verrechnungskonto, by design ohne pos
    if (k.seite === 'AKTIV' || k.seite === 'PASSIV') {
      ok(k.pos, 'Konto ' + k.nr + ' ohne pos (würde verpuffen)');
      ok(Positionen.finde(alle, k.pos), 'Konto ' + k.nr + ': ungültige Position ' + k.pos);
    } else if (k.seite === 'ERTRAG' || k.seite === 'AUFWAND') {
      ok(SKR04.KAT_GUV[k.kat], 'Konto ' + k.nr + ': ungültige Kategorie ' + k.kat + ' (würde verpuffen)');
    } else {
      ok(false, 'Konto ' + k.nr + ': unbekannte seite ' + k.seite);
    }
  });
});
test('SKR04-VOLL: kuratierte Sonderfälle gewinnen gegen die generierte Liste', function () {
  eq(SKR04.kontoFinden('1460').pos, 'B.IV', '1460 Geldtransit muss B.IV bleiben (nicht ERPNext-B.II)');
  eq(SKR04.kontoFinden('3070').pos, 'P.B.3', '3070 sonstige Rückstellungen muss P.B.3 bleiben');
  eq(SKR04.kontoFinden('1180').pos, 'B.I', '1180 Anz. auf Vorräte muss B.I bleiben (nicht ERPNext-A.I)');
});
test('SKR04-VOLL: Kontonummern in der gesamten Auswahlliste eindeutig', function () {
  var seen = {};
  SKR04.alleKonten().forEach(function (k) {
    ok(!seen[k.nr], 'Doppelte Kontonummer ' + k.nr + ' in alleKonten()');
    seen[k.nr] = true;
  });
});
test('SKR04-VOLL: Stichprobe weiterer Standard-Konten buchbar + plausibel', function () {
  var p = SKR04.kontoFinden('6310');   // Miete (sonst. Aufw.)
  ok(p && p.seite === 'AUFWAND', '6310 fehlt/falsch');
  var f = SKR04.kontoFinden('1200');   // Forderungen aLuL (kuratiert)
  ok(f && f.pos === 'B.II', '1200 falsch');
});
/* ---- Kontenabschluss: Salden -> Werte (vorzeichenrichtig, Kontra-Konten) -- */
test('Abschluss: normales Ertrags-/Aufwandskonto landet korrekt', function () {
  var w = Abschluss.salden2werte({
    '4400': { soll: 0, haben: 1000 },   // Umsatz (Haben)
    '6420': { soll: 50, haben: 0 }      // Beiträge (Aufwand, Soll)
  }, { guvVerfahren: 'GKV' });
  eq(w.guv[SKR04.KAT_GUV.umsatz.GKV], 1000, 'Umsatz');
  eq(w.guv[SKR04.KAT_GUV.sonstaufwand.GKV], 50, 'Aufwand');
});
test('Abschluss: Kontra-Konto (gewährter Skonto) MINDERT den Umsatz, nicht addiert', function () {
  // Bug-Regression: früher Math.abs -> Skonto wurde aufaddiert (1200) -> Bilanz-Bruch.
  var w = Abschluss.salden2werte({
    '4400': { soll: 0, haben: 1000 },   // Umsatz 1000
    '4730': { soll: 200, haben: 0 }     // gewährter Skonto 200 (kat=umsatz, Soll-Saldo)
  }, { guvVerfahren: 'GKV' });
  eq(w.guv[SKR04.KAT_GUV.umsatz.GKV], 800, 'Umsatz netto nach Erlösschmälerung');
});
test('Abschluss: erhaltener Skonto mindert den Materialaufwand', function () {
  var w = Abschluss.salden2werte({
    '5200': { soll: 1000, haben: 0 },   // Wareneingang 1000 (material, Soll)
    '5730': { soll: 0, haben: 100 }     // erhaltener Skonto 100 (material, Haben-Saldo)
  }, { guvVerfahren: 'GKV' });
  eq(w.guv[SKR04.KAT_GUV.material.GKV], 900, 'Material netto nach erhaltenem Skonto');
});
test('Abschluss: Bilanz bleibt ausgeglichen trotz Kontra-Buchung', function () {
  // Bank an Umsatz 1000, gewährter Skonto 4730 an Bank 200 -> Bank 800, Ergebnis 800.
  var w = Abschluss.salden2werte({
    '1800': { soll: 1000, haben: 200 }, // Bank: +800
    '4400': { soll: 0, haben: 1000 },
    '4730': { soll: 200, haben: 0 }
  }, { guvVerfahren: 'GKV' });
  var aktiva = w.aktiva['B.IV'] || 0;
  var ergebnis = (w.guv[SKR04.KAT_GUV.umsatz.GKV] || 0);
  eq(aktiva, 800, 'Bank-Aktiva');
  eq(aktiva - ergebnis, 0, 'Aktiva = Ergebnis (ohne EK) -> ausgeglichen');
});
test('Abschluss: 2900 -> kapitalGezeichnet, EBK/P.A.I/P.A.V werden übersprungen', function () {
  var w = Abschluss.salden2werte({
    '2900': { soll: 0, haben: 25000 },  // Stammkapital
    '9000': { soll: 0, haben: 25000 }   // EBK -> ignoriert
  }, { guvVerfahren: 'GKV' });
  eq(w.kapitalGezeichnet, 25000, 'gezeichnetes Kapital');
  ok(!w.passiva['P.A.I'], 'P.A.I wird automatisch berechnet, nicht aggregiert');
});
test('Abschluss: 2908 und weitere Kapitalkonten (P.A.I) zählen zum gezeichneten Kapital', function () {
  // Kapitalerhöhung aus Gesellschaftsmitteln: 2960 an 2908 10.000 (§ 57c GmbHG)
  var w = Abschluss.salden2werte({
    '1800': { soll: 25000, haben: 0 },
    '2900': { soll: 0, haben: 25000 },
    '2960': { soll: 10000, haben: 20000 },
    '2908': { soll: 0, haben: 10000 }
  }, { guvVerfahren: 'GKV' });
  eq(w.kapitalGezeichnet, 35000, '2900 + 2908');
  eq(w.passiva['P.A.III'], 10000, 'Gewinnrücklage nach Umwandlung');
  var a = { art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV', erfassungsmodus: 'BUCHHALTUNG',
    kapital: { gezeichnet: w.kapitalGezeichnet, nichtEingefordert: 0, eingezahlt: w.kapitalGezeichnet },
    werte: { aktiva: { 'B.IV': 45000 }, passiva: w.passiva, guv: {} } };
  ok(Berechnung.berechne(a).bilanz.ausgeglichen, 'Bilanz geht mit 2908 auf');
  // Vermerkposten 2906/2907 heben sich gegenseitig auf
  eq(Abschluss.salden2werte({ '2900': { haben: 25000 }, '2906': { soll: 5000 }, '2907': { haben: 5000 } })
    .kapitalGezeichnet, 25000, 'Vermerk-Paar neutral');
  eq(Abschluss.salden2werte({ '1800': { soll: 1 } }).kapitalGezeichnet, null, 'ohne Kapitalkonto null');
});
test('Abschluss: Bank im Haben und USt im Soll werden umgegliedert', function () {
  var w = Abschluss.salden2werte({
    '1800': { soll: 1000, haben: 3000 },   // Kontokorrent überzogen: -2.000
    '1810': { soll: 500, haben: 0 },       // zweites Bankkonto im Guthaben
    '3820': { soll: 800, haben: 0 },       // USt-Vorauszahlungen übersteigen die USt
    '3806': { soll: 0, haben: 300 },
    '3300': { soll: 100, haben: 0 },       // debitorischer Kreditor
    '4400': { soll: 0, haben: 1700 }
  }, { guvVerfahren: 'GKV' });
  eq(w.aktiva['B.IV'], 500, 'nur das Guthaben unter B.IV');
  eq(w.passiva['P.C.2'], 2000, 'überzogenes Konto unter Verbindlichkeiten ggü. Kreditinstituten');
  // 3820 (800) und 3806 (300) werden verrechnet: 500 + 3300 (100) als sonstige Vermögensgegenstände
  eq(w.aktiva['B.II'], 600, 'USt-Saldo 500 und 3300 (100) als sonstige Vermögensgegenstände');
  ok(w.passiva['P.C.8'] === undefined, 'USt 3806 ist mit den Vorauszahlungen verrechnet');
  ok(w.passiva['P.C.4'] === undefined, 'kein negativer Lieferantenposten');
  eq(w.umgliederungen.length, 3, 'Umgliederungen werden genannt');
  eq(w.fehler.length, 0, 'nach Umgliederung kein negativer Posten');
  var kn = XBRL.kontennachweis({ buchungen: [{ soll: '4400', haben: '1800', betrag: 50 }] });
  ok(kn.some(function (g) { return g.position === 'P.C.2' && g.konten[0].nr === '1800'; }),
    'Kontennachweis führt das überzogene Konto unter P.C.2');
});
/* Umsatzsteuer-Verrechnung (§ 246 Abs. 2 HGB i. V. m. § 16 Abs. 2 UStG, § 226 AO): ein Saldo für alle
 * Umsatzsteuer- und Vorsteuerkonten gegenüber dem Finanzamt. */
test('Abschluss: Umsatzsteuer, Vorsteuer und Vorauszahlungen werden zu einem Saldo verrechnet', function () {
  var w = Abschluss.salden2werte({
    '1406': { soll: 500 }, '3806': { haben: 800 }, '3820': { soll: 100 },
    '1800': { soll: 200 }
  });
  eq(w.passiva['P.C.8'], 200, 'ein Saldo 800 - 500 - 100 unter P.C.8');
  ok(w.aktiva['B.II'] === undefined, 'keine Steuerforderung unter B.II');
  ok(w.umgliederungen.some(function (t) { return /1406, 3806, 3820/.test(t) && /P\.C\.8/.test(t); }),
     'Verrechnung wird genannt');
  eq(w.fehler.length, 0);
  // umgekehrt: Vorsteuerüberhang -> B.II
  var r = Abschluss.salden2werte({ '1406': { soll: 800 }, '3806': { haben: 500 }, '3820': { soll: 100 },
    '1800': { haben: 400 } });
  eq(r.aktiva['B.II'], 400, 'Erstattungsanspruch 800 + 100 - 500 unter B.II');
  ok(r.passiva['P.C.8'] === undefined, 'keine Steuerverbindlichkeit unter P.C.8');
  // Kontennachweis: jedes verrechnete Konto steht beim verrechneten Saldo
  var nach = function (konten, ust) {
    return konten.map(function (nr) { return Abschluss.ausweis(SKR04.kontoFinden(nr), 1, ust).pos; }).join(',');
  };
  eq(nach(['1406', '3806', '3820', '1401', '3801', '1421', '3830'], -200), 'P.C.8,P.C.8,P.C.8,P.C.8,P.C.8,P.C.8,P.C.8');
  eq(nach(['1406', '3806', '3820'], 400), 'B.II,B.II,B.II');
  eq(Abschluss.ustNetto({ '1406': { soll: 500 }, '3806': { haben: 800 }, '3820': { soll: 100 }, '3730': { haben: 50 } }),
     -200, 'Lohnsteuer 3730 nicht verrechnet');
  // eigenes Konto folgt seiner Vorlage
  SKR04.setEigene([{ nr: '3806X', name: 'USt 19 % Shop', seite: 'PASSIV', pos: 'P.C.8', vorlage: '3806' }]);
  try {
    eq(Abschluss.salden2werte({ '1406': { soll: 500 }, '3806X': { haben: 300 } }).aktiva['B.II'], 200, 'eigenes USt-Konto');
  } finally { SKR04.setEigene([]); }
});
test('Abschluss: andere Steuern und Verbindlichkeiten werden nicht mit der Umsatzsteuer verrechnet', function () {
  var w = Abschluss.salden2werte({
    '1406': { soll: 900 }, '3806': { haben: 300 },     // Vorsteuerüberhang 600
    '3730': { haben: 200 },                             // Lohnsteuer: eigene Verbindlichkeit
    '1435': { soll: 50 },                               // Gewerbesteuerüberzahlung: eigene Forderung
    '3810': { haben: 70 }                               // USt nicht fällig: noch keine Aufrechnungslage
  });
  eq(w.aktiva['B.II'], 650, 'USt-Saldo 600 + GewSt 50');
  eq(w.passiva['P.C.8'], 270, 'Lohnsteuer 200 + nicht fällige USt 70 unverrechnet');
  var kn = XBRL.kontennachweis({ buchungen: [
    { soll: '1406', haben: '1800', betrag: 900 }, { soll: '1800', haben: '3806', betrag: 300 },
    { soll: '6020', haben: '3730', betrag: 200 } ] });
  var pos = {};
  kn.forEach(function (g) { g.konten.forEach(function (k) { pos[k.nr] = g.position; }); });
  eq(pos['1406'] + ',' + pos['3806'] + ',' + pos['3730'], 'B.II,B.II,P.C.8', 'Kontennachweis beim verrechneten Saldo');
});
test('Abschluss/XBRL: eigene USt-Konten aus den Unternehmensdaten werden ohne Registrierung verrechnet', function () {
  // Server (v2 /api/xbrl, /api/validate) registriert keine eigenen Konten: die
  // Fachlogik nimmt sie aus unternehmen.eigeneKonten, ohne globalen Zustand.
  var eig = [{ nr: '3870', name: 'USt eigen', vorlage: '3806', seite: 'PASSIV', pos: 'P.C.8' }];
  var a = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31', gjVon: '2025-01-01', gjBis: '2025-12-31',
    guvVerfahren: 'GKV', kapital: { gezeichnet: 25000, eingezahlt: 25000 }, buchungen: [
      { id: 'B-1', datum: '2025-01-02', soll: '1800', haben: '2900', betrag: 25000 },
      { id: 'B-2', datum: '2025-03-01', soll: '1200', haben: '4400', betrag: 1000 },
      { id: 'B-3', datum: '2025-03-01', soll: '1200', haben: '3870', betrag: 190 },
      { id: 'B-4', datum: '2025-03-02', soll: '1406', haben: '1800', betrag: 50 } ] };
  // Werte wie im Browser (dort sind die eigenen Konten registriert)
  SKR04.setEigene(eig);
  try { Abschluss.uebernehmen(a); } finally { SKR04.setEigene([]); }
  eq(a.werte.passiva['P.C.8'], 140, 'USt 190 - VSt 50 verrechnet');
  ok(!SKR04.kontoFinden('3870'), 'nicht global registriert');
  var kn = XBRL.kontennachweis(a, eig), pos = {};
  kn.forEach(function (g) { g.konten.forEach(function (k) { pos[k.nr] = g.position; }); });
  eq(pos['1406'] + ',' + pos['3870'], 'P.C.8,P.C.8', 'Kontennachweis beim verrechneten Saldo');
  eq(Abschluss.ustNetto({ '1406': { soll: 50 }, '3870': { haben: 190 } }, eig), -140, 'ustNetto mit eigenen Konten');
  eq(Abschluss.salden2werte({ '1406': { soll: 50 }, '3870': { haben: 190 }, '1800': { soll: 140 } },
    { eigeneKonten: eig }).passiva['P.C.8'], 140, 'salden2werte mit eigenen Konten');
  ok(Abschluss.werteAbgleich(a, eig).aktuell, 'Abgleich mit eigenen Konten aktuell');
  var u = { steuernummer: '1234567890123', eigeneKonten: eig };
  var x = XBRL.erzeugeXBRL(u, a);
  ok(!x.warnungen.some(function (w) { return /Kontensalden/.test(w); }), 'keine Fehlwarnung: ' + x.warnungen.join(' | '));
  ok(/Konto 3870 USt eigen = -190\.00 EUR/.test(x.xml), 'eigenes Konto im Kontennachweis');
  ok(!SKR04.kontoFinden('3870'), 'auch nach dem Export nicht registriert');
  // ein anderer Mandant ohne dieses Konto sieht es nicht
  ok(!XBRL.kontennachweis(a, []).some(function (g) {
    return g.konten.some(function (k) { return k.nr === '3870'; }); }), 'keine Übernahme zwischen Mandanten');
});
test('Abschluss: Wertberichtigungen und Kasse werden nicht umgegliedert', function () {
  // 1248 Einzelwertberichtigung im Haben mindert die Forderungen, statt eine Verbindlichkeit zu werden.
  var w = Abschluss.salden2werte({ '1200': { soll: 1000 }, '1248': { haben: 100 }, '4400': { haben: 900 } });
  eq(w.aktiva['B.II'], 900, 'Forderungen netto nach Wertberichtigung');
  ok(w.passiva['P.C.8'] === undefined, 'keine fiktive sonstige Verbindlichkeit');
  eq(w.umgliederungen.length, 0, 'Kontrakonto wird nicht umgegliedert');
  ok(Abschluss.ausweis(SKR04.kontoFinden('1248'), -100).pos === 'B.II', 'Kontennachweis behält 1248 unter B.II');
  // Eigenes Konto mit Vorlage 1248 folgt der Vorlage; eigenes Bankkonto (Vorlage 1800) wird umgegliedert.
  ok(!Abschluss.ausweis({ nr: '1249X', name: 'EWB Kunde', seite: 'AKTIV', pos: 'B.II', eigen: true, vorlage: '1248' }, -50).umgegliedert,
    'eigenes Konto mit Vorlage 1248 bleibt');
  ok(Abschluss.ausweis({ nr: '1801', name: 'Hausbank', seite: 'AKTIV', pos: 'B.IV', eigen: true, vorlage: '1800' }, -50).umgegliedert,
    'eigenes Bankkonto wird umgegliedert');
  // Kasse im Haben ist keine Verbindlichkeit gegenüber Kreditinstituten, sondern ein Fehler.
  var k = Abschluss.salden2werte({ '1800': { soll: 500 }, '1600': { haben: 50 }, '4400': { haben: 450 } });
  ok(k.passiva['P.C.2'] === undefined, 'Kasse nicht unter P.C.2');
  eq(k.aktiva['B.IV'], 450, 'Kasse bleibt unter B.IV');
  ok(k.fehler.length === 1 && /1600/.test(k.fehler[0]), 'negativer Kassenbestand wird als Fehler gemeldet');
  // Forderung im Haben (kreditorischer Debitor) bleibt umgliederbar.
  eq(Abschluss.salden2werte({ '1200': { haben: 200 }, '1800': { soll: 200 } }).passiva['P.C.8'], 200,
    'kreditorischer Debitor unter sonstigen Verbindlichkeiten');
});
test('Abschluss: negativer Posten ohne Umgliederungsregel ist ein Fehler', function () {
  var w = Abschluss.salden2werte({ '1000': { soll: 0, haben: 400 }, '4400': { soll: 400 } });
  eq(w.aktiva['B.I'], -400, 'Vorräte negativ');
  ok(w.fehler.length === 1 && /B\.I /.test(w.fehler[0]), 'Fehler für B.I');
  var p = Berechnung.pruefe({ art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    werte: { aktiva: { 'B.I': -400 }, passiva: {}, guv: {} } });
  ok(p.meldungen.some(function (m) { return m.stufe === 'fehler' && /B\.I \(/.test(m.text); }),
    'Plausibilitätsprüfung meldet negativen Posten als Fehler');
  ok(!p.meldungen.some(function (m) { return /Aktivposten B \(/.test(m.text); }), 'nur der tiefste Posten');
});
test('Abschluss: veraltete Werte nach späterer Buchung werden erkannt (Export-Abgleich)', function () {
  var a = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31', gjVon: '2025-01-01', gjBis: '2025-12-31',
    guvVerfahren: 'GKV', kapital: { gezeichnet: 25000, eingezahlt: 25000 },
    werte: { aktiva: { 'B.IV': 99 }, passiva: {}, guv: {} } };
  ok(Abschluss.werteAbgleich(a).aktuell && !Abschluss.werteAbgleich(a).pruefbar,
    'Direkteingabe ohne Buchungen wird nicht gestört');
  a.buchungen = [{ id: 'B-1', datum: '2025-01-02', soll: '1800', haben: '2900', betrag: 25000 },
                 { id: 'B-2', datum: '2025-03-01', soll: '1800', haben: '4400', betrag: 1000 }];
  ok(!Abschluss.werteAbgleich(a).aktuell, 'Buchungen ohne Übernahme sind nicht aktuell');
  Abschluss.uebernehmen(a);
  eq(a.werte.aktiva['B.IV'], 26000, 'Übernahme');
  ok(Abschluss.werteAbgleich(a).aktuell, 'nach Übernahme aktuell');
  var u = { steuernummer: '1234567890123' };
  ok(!XBRL.erzeugeXBRL(u, a).warnungen.some(function (w) { return /Kontensalden/.test(w); }), 'keine Warnung');
  a.buchungen.push({ id: 'B-3', datum: '2025-06-01', soll: '6310', haben: '1800', betrag: 400 });
  var abg = Abschluss.werteAbgleich(a);
  ok(!abg.aktuell, 'spätere Buchung macht die Werte veraltet');
  ok(abg.abweichungen.some(function (d) { return d.bereich === 'aktiva' && d.pos === 'B.IV' &&
    d.gespeichert === 26000 && d.gebucht === 25600; }), 'Abweichung Bank benannt');
  ok(abg.abweichungen.some(function (d) { return d.bereich === 'guv'; }), 'Abweichung GuV benannt');
  ok(XBRL.erzeugeXBRL(u, a).warnungen.some(function (w) { return /Kontensalden der Buchungen/.test(w); }),
    'E-Bilanz warnt vor veralteten Werten (Server sperrt Download mit Warnungen ohne Bestätigung)');
  a.werte.aktiva['B.IV'] = 25600;
  ok(!Abschluss.werteAbgleich(a).aktuell, 'auch die GuV muss stimmen');
  var stornoPaar = JSON.parse(JSON.stringify(a));
  Abschluss.uebernehmen(stornoPaar);
  stornoPaar.buchungen.push({ id: 'B-4', datum: '2025-06-02', soll: '1800', haben: '6310', betrag: 400, stornoVon: 'B-3' });
  stornoPaar.buchungen[2].storniert = true;
  ok(!Abschluss.werteAbgleich(stornoPaar).aktuell, 'Storno ändert die Salden ebenfalls');
});
test('AfA: Plan je Geschäftsjahr bei abweichendem GJ (01.07.-30.06.), monatsgenau', function () {
  var an = { anschaffungskosten: 12000, nutzungsdauer: 4, anschaffungsdatum: '2025-10-15', methode: 'linear' };
  var gj = { gjBeginnMonat: Abschluss.gjBeginnAusEnde('2026-06-30') };
  eq(gj.gjBeginnMonat, 7, 'GJ-Ende Juni -> Beginn Juli');
  var p = Abschluss.afaPlan(an, gj);
  eq(p[0].jahr, 2026, 'erstes GJ endet 2026');
  eq(p[0].monate, 9, 'Oktober bis Juni');
  eq(p[0].afa, 2250, '12.000 / 4 * 9/12');
  eq(Abschluss.afaImJahr(an, 2027, gj).afa, 3000, 'volles GJ 2027');
  eq(p[p.length - 1].monate, 3, 'Rest im fünften GJ');
  eq(Abschluss.afaKumuliert(an, 2030, gj), 12000, 'voll abgeschrieben');
  // Kalenderjahr (Standard) unverändert
  var k = Abschluss.afaPlan(an);
  eq(k[0].jahr, 2025, ''); eq(k[0].afa, 750, '3 Monate 2025');
  // Abgang 10.08.2027 liegt im GJ 2028 (07/2027-06/2028), 2 Monate
  var ab = Object.assign({}, an, { abgangDatum: '2027-08-10' });
  eq(Abschluss.abgangsJahr(ab, gj), 2028, 'Abgangs-GJ');
  var pa = Abschluss.afaPlan(ab, gj), z = pa[pa.length - 1];
  ok(z.abgang && z.jahr === 2028 && z.monate === 2, 'Plan endet im Abgangs-GJ nach 2 Monaten');
  eq(z.afa, 500, 'zeitanteilige AfA im Abgangsjahr');
  eq(Abschluss.restbuchwertAbgang(ab, gj), 12000 - 2250 - 3000 - 500, 'Restbuchwert');
  // Teilwertabschreibung 01.09.2026 gehört ins GJ 2027
  var tw = Object.assign({}, an, { teilwertDatum: '2026-09-01', teilwertBetrag: 1000 });
  eq(Abschluss.afaImJahr(tw, 2027, gj).teilwert, 1000, 'Teilwert-AfA im GJ 2027');
  eq(Abschluss.afaImJahr(tw, 2026, gj).teilwert, 0, 'nicht im GJ 2026');
  eq(Abschluss.anschaffungsJahr(an, gj), 2026, 'Anschaffungs-GJ');
  eq(Abschluss.gjStart(2026, gj), '2025-07-01', 'GJ-Beginn');
  eq(Abschluss.gjJahr('2026-06-30', gj), 2026, ''); eq(Abschluss.gjJahr('2026-07-01', gj), 2027, '');
});
test('AfA: degressiv im Geschäftsjahr, erstes GJ zeitanteilig', function () {
  var an = { anschaffungskosten: 10000, nutzungsdauer: 10, anschaffungsdatum: '2025-07-01', methode: 'degressiv' };
  eq(Abschluss.afaPlan(an)[0].afa, 1500, 'Kalenderjahr: 30 % * 6/12');
  var gj = { gjBeginnMonat: 4 };   // GJ 01.04.-31.03.: Juli 2025 liegt im GJ 2026, 9 Monate
  var p = Abschluss.afaPlan(an, gj);
  eq(p[0].jahr, 2026, ''); eq(p[0].monate, 9, ''); eq(p[0].afa, 2250, '30 % * 9/12');
  eq(p[1].afa, 2325, '30 % vom Restbuchwert 7.750');
});
test('§ 272: Konto 2910 (ausstehende Einlagen, nicht eingefordert) verpufft NICHT', function () {
  // Gründungsbuchung: Bank 12500 + 2910 12500 an 2900 25000
  var w = Abschluss.salden2werte({
    '1800': { soll: 12500, haben: 0 },
    '2910': { soll: 12500, haben: 0 },   // nicht eingeforderte ausstehende Einlagen (Soll-Saldo)
    '2900': { soll: 0, haben: 25000 }
  }, { guvVerfahren: 'GKV' });
  eq(w.kapitalGezeichnet, 25000, 'gezeichnetes Kapital aus 2900');
  eq(w.kapitalNichtEingefordert, 12500, '2910-Saldo -> nicht eingefordert (nicht verpufft)');
  eq(w.aktiva['B.IV'], 12500, 'Bank-Einzahlung');
});
test('§ 272: Buchungs-Modus — gebuchtes 2910 ergibt eingefordertes Kapital + ausgeglichene Bilanz', function () {
  var a = {
    kapital: { gezeichnet: 25000, nichtEingefordert: 12500, eingezahlt: 12500 },
    werte: { aktiva: { 'B.IV': 12500 }, passiva: {}, guv: {} },
    erfassungsmodus: 'BUCHHALTUNG', guvVerfahren: 'GKV'
  };
  var r = Berechnung.berechne(a);
  eq(r.bilanz.kapital.nichtEingefordert, 12500, 'nicht eingefordert aus Buchung');
  eq(r.bilanz.kapital.eingefordertesKapital, 12500, 'eingefordertes Kapital = Nennbetrag ./. nicht eingefordert');
  eq(r.bilanz.passiva['P.A.I'], 12500, 'P.A.I = eingefordertes Kapital');
  eq(r.bilanz.summeAktiva, r.bilanz.summePassiva, 'Bilanz ausgeglichen');
});
test('§ 272: Eingabe-Modus ignoriert ein gebuchtes nichtEingefordert (kein Sticky-State)', function () {
  // Ohne erfassungsmodus BUCHHALTUNG wird nichtEingefordert aus den Eingaben abgeleitet.
  var k = Berechnung.kapitalRechnen(
    { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0, nichtEingefordert: 9999 });
  eq(k.nichtEingefordert, 0, 'voll eingezahlt -> nicht eingefordert 0, stale 9999 ignoriert');
});
test('SKR04: jedes Konto-pos ist eine gueltige HGB-Position', function () {
  var alle = Positionen.AKTIVA.concat(Positionen.PASSIVA);
  SKR04.KONTEN.forEach(function (k) {
    if (k.seite === 'AKTIV' || k.seite === 'PASSIV') {
      ok(k.pos, 'Konto ' + k.nr + ' ohne pos');
      ok(Positionen.finde(alle, k.pos), 'Konto ' + k.nr + ': unbekannte Position ' + k.pos);
    }
  });
});
test('SKR04: jede GuV-Kategorie ist in KAT_GUV definiert', function () {
  SKR04.KONTEN.forEach(function (k) {
    if (k.seite === 'ERTRAG' || k.seite === 'AUFWAND') {
      ok(SKR04.KAT_GUV[k.kat], 'Konto ' + k.nr + ': unbekannte Kategorie ' + k.kat);
    }
  });
});
test('SKR04: Kontonummern eindeutig', function () {
  var seen = {};
  SKR04.KONTEN.forEach(function (k) {
    ok(!seen[k.nr], 'Doppelte Kontonummer ' + k.nr);
    seen[k.nr] = true;
  });
});
test('SKR04: KAT_GUV-Ziele sind gueltige GuV-Positionen', function () {
  ['GKV', 'UKV', 'KLEINST'].forEach(function (v) {
    var schema = Positionen.guvSchema(v);
    Object.keys(SKR04.KAT_GUV).forEach(function (kat) {
      var id = SKR04.KAT_GUV[kat][v];
      ok(schema.some(function (p) { return p.id === id; }),
         'KAT_GUV.' + kat + '.' + v + ' -> unbekannte Position ' + id);
    });
  });
});
test('SKR04: vermögensverwaltende Konten vorhanden', function () {
  ok(SKR04.vvKonten().length >= 10, 'zu wenige vv-Konten');
  ok(SKR04.kontoFinden('0820'), 'Beteiligungen (0820) fehlt');
  ok(SKR04.kontoFinden('7000'), 'Erträge aus Beteiligungen (7000) fehlt');
});
test('SKR04: Wertpapier-Abgang hat Ertrags- und Verlustkonto (Trading-GmbH)', function () {
  var ertrag = SKR04.kontoFinden('4906'), verlust = SKR04.kontoFinden('6905');
  ok(ertrag, 'Konto 4906 (Erträge aus Abgang Umlaufvermögen) fehlt');
  ok(verlust, 'Konto 6905 (Verluste aus Abgang Umlaufvermögen) fehlt');
  eq(ertrag.seite, 'ERTRAG', '4906 ist ein Ertragskonto');
  eq(verlust.seite, 'AUFWAND', '6905 ist ein Aufwandskonto');
  ok(verlust.vv, '6905 ist für die vermögensverwaltende GmbH markiert');
});
test('SKR04: Konto für anrechenbare ausländische Quellensteuer (7639)', function () {
  var k = SKR04.kontoFinden('7639');
  ok(k, 'Konto 7639 (anrechenbare ausländische Quellensteuer) fehlt');
  eq(k.seite, 'AUFWAND', '7639 ist ein Aufwandskonto');
  eq(k.kat, 'ertragsteuer', '7639 zählt zu den Steuern vom Einkommen und Ertrag');
});
test('SKR04: mehrere Bankkonten für verschiedene Banken', function () {
  ['1800', '1810', '1820', '1830', '1840'].forEach(function (nr) {
    var k = SKR04.kontoFinden(nr);
    ok(k, 'Bankkonto ' + nr + ' fehlt');
    eq(k.pos, 'B.IV', 'Bankkonto ' + nr + ' muss auf Position B.IV zeigen');
  });
});
test('SKR04: Eröffnungsbilanzkonto 9000 ohne Bilanzseite', function () {
  var ebk = SKR04.kontoFinden('9000');
  ok(ebk, 'Konto 9000 (EBK) fehlt');
  eq(ebk.seite, 'EBK', 'Konto 9000 muss seite EBK haben (kein AKTIV/PASSIV)');
  ok(!ebk.pos && !ebk.kat, 'EBK darf keine Bilanz-/GuV-Zuordnung haben');
});
test('SKR04: EB_KONTO-Mapping verweist auf gültige Positionen und Bestandskonten', function () {
  var alle = Positionen.AKTIVA.concat(Positionen.PASSIVA);
  ok(SKR04.EB_KONTO, 'EB_KONTO-Mapping fehlt');
  Object.keys(SKR04.EB_KONTO).forEach(function (pos) {
    ok(Positionen.finde(alle, pos), 'EB_KONTO: unbekannte HGB-Position ' + pos);
    var konto = SKR04.kontoFinden(SKR04.EB_KONTO[pos]);
    ok(konto, 'EB_KONTO[' + pos + '] -> Konto ' + SKR04.EB_KONTO[pos] + ' fehlt');
    ok(konto.seite === 'AKTIV' || konto.seite === 'PASSIV',
       'EB_KONTO[' + pos + '] -> Konto ' + konto.nr + ' ist kein Bestandskonto');
  });
});

/* ---- Taxonomie-Mapping ----------------------------------------------- */
test('Taxonomie: Bilanz-Elemente sind nicht leer', function () {
  Object.keys(Taxonomie.BILANZ).forEach(function (id) {
    ok(typeof Taxonomie.BILANZ[id] === 'string' && Taxonomie.BILANZ[id].length > 3,
       'Element für ' + id + ' ungueltig');
  });
  ok(Taxonomie.BILANZ['AKTIVA_SUMME'] === 'bs.ass', 'Bilanzsumme Aktiva');
  ok(Taxonomie.BILANZ['PASSIVA_SUMME'] === 'bs.eqLiab', 'Bilanzsumme Passiva');
});
test('Taxonomie: GuV-Elemente sind nicht leer', function () {
  Object.keys(Taxonomie.GUV).forEach(function (id) {
    ok(typeof Taxonomie.GUV[id] === 'string' && Taxonomie.GUV[id].length > 3,
       'GuV-Element für ' + id + ' ungueltig');
  });
});
test('Taxonomie: UKV-Umsatzerlöse auf gültiges COGS-Element (grossOpProfit, nicht grossTradingProfit)', function () {
  // grossTradingProfit existiert in der Kerntaxonomie NUR unter operatingTC (GKV);
  // unter operatingCOGS (UKV) heißt der Zweig grossOpProfit. Ein COGS+grossTradingProfit-
  // Mapping erzeugt ein in der amtlichen XSD unbekanntes Element -> ERiC/Arelle lehnt ab.
  Object.keys(Taxonomie.GUV).forEach(function (id) {
    ok(!/operatingCOGS\.grossTradingProfit/.test(Taxonomie.GUV[id]),
       id + ' nutzt grossTradingProfit unter operatingCOGS — existiert nicht in der Kerntaxonomie');
  });
  eq(Taxonomie.guvElement('ukv.1'), 'is.netIncome.regular.operatingCOGS.grossOpProfit.netSales',
     'UKV-Umsatzerlöse auf das in der XSD vorhandene COGS-netSales-Element');
});

/* ---- XBRL-Erzeugung --------------------------------------------------- */
test('XBRL: reine Instanz enthaelt xbrli:xbrl und Fakten', function () {
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2026-12-31', gjVon: '2026-01-01',
    gjBis: '2026-12-31', groessenklasse: 'KLEINST', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 40000 }, passiva: {}, guv: { 'gkv.1': 80000 } } };
  var x = XBRL.erzeugeXBRL({ name: 'Test GmbH', steuernummer: '1122334455666' }, ja).xml;
  ok(x.indexOf('<xbrli:xbrl') > -1, 'xbrli:xbrl fehlt');
  ok(x.indexOf('de-gaap-ci:bs.ass') > -1, 'Bilanzsumme-Fakt fehlt');
  ok(x.indexOf('contextRef="D"') > -1, 'Zeitraum-Kontext fehlt');
});
test('XBRL: EBilanz-Container mit Stichtag', function () {
  var eb = { art: 'EROEFFNUNGSBILANZ', stichtag: '2026-03-01', groessenklasse: 'KLEINST',
    kapital: { gezeichnet: 25000, eingezahlt: 12500, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 12500 }, passiva: {}, guv: {} } };
  var x = XBRL.erzeugeEBilanz({ name: 'Test GmbH', steuernummer: '1122334455666' }, eb).xml;
  ok(x.indexOf('<EBilanz') > -1, 'EBilanz-Container fehlt');
  ok(x.indexOf('<stichtag>20260301</stichtag>') > -1, 'Stichtag falsch formatiert');
});
test('XBRL: ist wohlgeformtes XML', function () {
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2026-12-31', gjVon: '2026-01-01',
    gjBis: '2026-12-31', groessenklasse: 'KLEIN', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 5000 }, passiva: {}, guv: { 'gkv.1': 10000 } } };
  var x = XBRL.erzeugeEBilanz({ name: 'T', steuernummer: '1234567890123' }, ja).xml;
  var fs = require('fs'), cp = require('child_process'),
      os = require('os'), p = require('path');
  try { cp.execSync('python3 --version', { stdio: 'ignore' }); }
  catch (e) { return; }   // ohne python3 nicht pruefbar -> ueberspringen
  var tmp = p.join(os.tmpdir(), 'gv-xmltest-' + Date.now() + '.xml');
  fs.writeFileSync(tmp, x);
  try {
    cp.execSync('python3 -c "import xml.dom.minidom,sys;xml.dom.minidom.parse(sys.argv[1])" ' +
      tmp, { stdio: 'ignore' });
  } catch (e) { fs.unlinkSync(tmp); throw new Error('XML nicht wohlgeformt'); }
  fs.unlinkSync(tmp);
});
test('XBRL: Einstiegsschema folgt dem GuV-Format, Kleinst-GuV meldet Format GKV', function () {
  function inst(guv, opts) {
    return XBRL.erzeugeXBRL({ steuernummer: '1234567890123' }, { art: 'JAHRESABSCHLUSS',
      stichtag: '2025-12-31', gjVon: '2025-01-01', gjBis: '2025-12-31', groessenklasse: 'KLEINST',
      guvVerfahren: guv, kapital: { gezeichnet: 25000, eingezahlt: 25000 },
      werte: { aktiva: { 'B.IV': 25000 }, passiva: {}, guv: {} } }, opts).xml;
  }
  var v3 = { taxonomy: '6.9', balances: [], legal: 'GmbH', version: '3.0.0' };
  var gkv = inst('GKV', v3), kst = inst('KLEINST', v3);
  ok(gkv.indexOf('-shell-fiscal.xsd') > 0 && gkv.indexOf('microbilg') < 0,
    'Kleinst-GmbH mit GKV nutzt das reguläre Schema (MicroBilG-Schema kennt nur ismi.*)');
  ok(kst.indexOf('-shell-fiscal-microbilg.xsd') > 0, 'Kleinst-GuV nutzt das MicroBilG-Schema');
  ok(kst.indexOf('incomeStatementFormat.incomeStatementFormat.GKV') > 0,
    'Pflichtangabe GuV-Format auch bei Kleinst-GuV (verkürztes GKV)');
  ok(inst('GKV').indexOf('microbilg') < 0, 'auch ohne Optionen (v2)');
});
test('XBRL: Kontennachweis gruppiert die Kontensalden nach HGB-Position', function () {
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31',
    buchungen: [ { soll: '1800', haben: '4400', betrag: 1000 },
                 { soll: '6310', haben: '1800', betrag: 200 } ] };
  var kn = XBRL.kontennachweis(ja);
  var bIV = kn.filter(function (g) { return g.position === 'B.IV'; })[0];
  ok(bIV, 'B.IV (Bank) als Positionsgruppe');
  eq(bIV.konten[0].nr, '1800', 'Konto 1800 unter B.IV');
  eq(bIV.konten[0].saldo, 800, 'Saldo Konto 1800 = 1000 - 200');
});
test('XBRL: Haertefall-Feld bei Direkteingabe ohne Buchungen', function () {
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31',
    werte: { aktiva: {}, passiva: {}, guv: {} } };
  var r = XBRL.erzeugeXBRL({ steuernummer: '1234567890123' }, ja);
  ok(r.xml.indexOf('transmissionNotYetPossible') >= 0, 'Haertefall-Feld gesetzt');
});
test('XBRL: Steuernummer ohne 13 Ziffern wird gemeldet', function () {
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31', werte: { aktiva: {}, passiva: {}, guv: {} } };
  ok(XBRL.erzeugeXBRL({ steuernummer: '12/345/67890' }, ja).warnungen.some(function (w) {
    return /10 Ziffern/.test(w); }), 'Länge gemeldet');
  ok(XBRL.erzeugeXBRL({}, ja).warnungen.some(function (w) { return /Platzhalter/.test(w); }), 'Platzhalter gemeldet');
});
test('XBRL: Härtefall-Feld trägt den GCD-6.9-Elementnamen (Issue #4)', function () {
  // Arelle: elementUnexpected + schemaImportMissing, weil ".reportElement" fehlte.
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31',
    werte: { aktiva: {}, passiva: {}, guv: {} } };
  var x = XBRL.erzeugeXBRL({ steuernummer: '1234567890123' }, ja).xml;
  ok(x.indexOf('<de-gcd:genInfo.report.id.reportElement.reportElements.transmissionNotYetPossible ') >= 0,
     'amtlicher Elementname');
  ok(x.indexOf('genInfo.report.id.reportElements.') < 0, 'kein Name ohne ".reportElement"');
});

/* ---- GuV vollständig in XBRL/Werteübersicht (Issue #3) ---------------- */
function guvFakt(xml, el) {
  var m = xml.match(new RegExp('<de-gaap-ci:' + el.replace(/\./g, '\\.') + ' [^>]*>([^<]*)<'));
  return m ? Number(m[1]) : null;
}
test('XBRL: Finanzergebnis wird exportiert, Positionen ergeben den Jahresfehlbetrag (Issue #3)', function () {
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31', gjVon: '2025-01-01', gjBis: '2025-12-31',
    groessenklasse: 'KLEIN', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: {}, passiva: {}, guv: { 'gkv.6': 350, 'gkv.8': 210, 'gkv.13': 474.55 } } };
  var x = XBRL.erzeugeXBRL({ steuernummer: '1234567890123' }, ja).xml;
  eq(guvFakt(x, 'is.netIncome.regular.fin.netInterest.expenses'), 474.55, '13. Zinsen und ähnliche Aufwendungen');
  eq(guvFakt(x, 'is.netIncome.regular.fin'), -474.55, 'Finanz- und Beteiligungsergebnis');
  eq(guvFakt(x, 'is.netIncome.regular.operatingTC'), -560, 'Betriebsergebnis');
  eq(guvFakt(x, 'is.netIncome.eat'), -1034.55, 'Ergebnis nach Steuern');
  eq(guvFakt(x, 'is.netIncome'), -1034.55, 'Jahresfehlbetrag');
  // Rechenregel der Taxonomie: eat = Betriebsergebnis + Finanzergebnis - Steuern
  eq(Math.round((guvFakt(x, 'is.netIncome.regular.operatingTC') + guvFakt(x, 'is.netIncome.regular.fin') -
     guvFakt(x, 'is.netIncome.tax')) * 100) / 100, guvFakt(x, 'is.netIncome.eat'), 'Summe = Ergebnis');
});
test('Taxonomie: jede GuV-Position (GKV/UKV/Kleinst, inkl. a/b) und jeder Bilanzposten hat ein Element', function () {
  ['GKV', 'UKV', 'KLEINST'].forEach(function (v) {
    Positionen.flach(Positionen.guvSchema(v)).forEach(function (p) {
      ok(Taxonomie.guvElement(p.id), v + ': ' + p.id + ' ' + p.label + ' ohne Taxonomie-Element');
    });
  });
  Positionen.flach(Positionen.AKTIVA).concat(Positionen.flach(Positionen.PASSIVA)).forEach(function (n) {
    ok(Taxonomie.bilanzElement(n.id), n.id + ' ' + n.label + ' ohne Taxonomie-Element');
  });
});
test('Taxonomie: guvFakten-Summen rechnen wie die GuV (alle Verfahren)', function () {
  var faelle = {
    GKV: { 'gkv.1': 10000, 'gkv.2': -500, 'gkv.4': 300, 'gkv.5a': 2000, 'gkv.5b': 1000, 'gkv.6a': 3000,
      'gkv.6b': 600, 'gkv.7a': 400, 'gkv.8': 900, 'gkv.9': 50, 'gkv.10': 20, 'gkv.11': 30, 'gkv.12': 10,
      'gkv.13': 474.55, 'gkv.14': 300, 'gkv.16': 40 },
    UKV: { 'ukv.1': 10000, 'ukv.2': 6000, 'ukv.4': 500, 'ukv.5': 700, 'ukv.6': 100, 'ukv.7': 200,
      'ukv.10': 30, 'ukv.12': 474.55, 'ukv.13': 300, 'ukv.15': 40 },
    KLEINST: { 'kst.1': 5000, 'kst.2': 100, 'kst.3': 1000, 'kst.4': 350, 'kst.5': 200, 'kst.6': 684.55, 'kst.7': 300 }
  };
  Object.keys(faelle).forEach(function (v) {
    var r = Berechnung.berechne({ art: 'JAHRESABSCHLUSS', guvVerfahren: v,
      werte: { aktiva: {}, passiva: {}, guv: faelle[v] } });
    var f = Taxonomie.guvFakten(r.guv.verfahren, r.guv.schema, r.guv.werte);
    var nachEl = {};
    f.forEach(function (x) { nachEl[x.el] = x.wert; });
    var ergebnisEl = v === 'KLEINST' ? 'ismi.netIncome' : 'is.netIncome';
    eq(nachEl[ergebnisEl], r.guv.jahresergebnis, v + ': Jahresergebnis');
    if (v === 'KLEINST') return;
    var betrieb = v === 'GKV' ? 'is.netIncome.regular.operatingTC' : 'is.netIncome.regular.operatingCOGS';
    eq(Math.round((nachEl[betrieb] + nachEl['is.netIncome.regular.fin'] - nachEl['is.netIncome.tax'] -
       nachEl['is.netIncome.otherTaxes']) * 100) / 100, r.guv.jahresergebnis, v + ': Teilergebnisse ergeben Jahresergebnis');
  });
});
test('Taxonomie: GKV-Rohergebnis enthält sonstige betriebl. Erträge (Calc-Linkbase 6.9)', function () {
  // de-gaap-ci-2025-04-01-calculation-incomeStatement.xml: grossTradingProfit =
  // totalOutput + otherOpRevenue - materialServices (otherOpRevenue ist Summand).
  var r = Berechnung.berechne({ art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
    werte: { aktiva: {}, passiva: {}, guv: { 'gkv.1': 10000, 'gkv.2': -500, 'gkv.4': 300, 'gkv.5a': 3000 } } });
  var n = {};
  Taxonomie.guvFakten(r.guv.verfahren, r.guv.schema, r.guv.werte).forEach(function (x) { n[x.el] = x.wert; });
  var G = 'is.netIncome.regular.operatingTC';
  eq(n[G + '.grossTradingProfit'], n[G + '.grossTradingProfit.totalOutput'] + n[G + '.otherOpRevenue'] -
    n[G + '.grossTradingProfit.materialServices'], 'Rohergebnis nach Rechenregel');
});

/* ---- XBRL-Bilanz: Rechenregeln bei Werten auf römischer Ebene ---------- */
function bilanzXbrl(aktiva, kapital) {
  return XBRL.erzeugeXBRL({ steuernummer: '1234567890123' }, { art: 'JAHRESABSCHLUSS',
    stichtag: '2025-12-31', gjVon: '2025-01-01', groessenklasse: 'KLEIN', guvVerfahren: 'GKV',
    kapital: kapital || { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: aktiva, passiva: {}, guv: {} } }).xml;
}
function bsFakt(x, el) {
  var m = x.match(new RegExp('<de-gaap-ci:' + el.replace(/\./g, '\\.') + ' [^>]*?(/>|>([^<]*)<)'));
  if (!m) return undefined;
  return m[1] === '/>' ? 'NIL' : Number(m[2]);
}
test('XBRL: Wert nur auf römischer Ebene -> Unterposten NIL statt 0 (calcInconsistency)', function () {
  var x = bilanzXbrl({ 'B.III': 10000, 'B.II': 5000 });
  eq(bsFakt(x, 'bs.ass.currAss.securities'), 10000, 'B.III');
  eq(bsFakt(x, 'bs.ass.currAss.securities.affil'), 'NIL', 'B.III.1');
  eq(bsFakt(x, 'bs.ass.currAss.securities.other'), 'NIL', 'B.III.2');
  eq(bsFakt(x, 'bs.ass.currAss.receiv.trade'), 'NIL', 'B.II.1');
  ok(!/xsi:nil="true"[^>]*decimals|decimals="[^"]*"[^>]*xsi:nil/.test(x), 'NIL ohne decimals (XBRL 4.6.3)');
});
test('XBRL: Werte auf Unterposten bleiben, leere Geschwister melden 0', function () {
  var x = bilanzXbrl({ 'B.III.2': 10000, 'B.II.1': 5000 });
  eq(bsFakt(x, 'bs.ass.currAss.securities'), 10000, '');
  eq(bsFakt(x, 'bs.ass.currAss.securities.other'), 10000, '');
  eq(bsFakt(x, 'bs.ass.currAss.securities.affil'), 0, '');
  eq(bsFakt(x, 'bs.ass.currAss.receiv.trade'), 5000, '');
});
test('XBRL: eingeforderte offene Einlagen als Summand von B.II (receiv.other.unpaidCapital)', function () {
  var kap = { gezeichnet: 25000, eingezahlt: 20000, eingefordertOffen: 5000 };
  var x = bilanzXbrl({ 'B.II.1': 5000 }, kap);
  eq(bsFakt(x, 'bs.ass.currAss.receiv'), 10000, 'B.II inkl. offener Einlagen');
  eq(bsFakt(x, 'bs.ass.currAss.receiv.trade'), 5000, '');
  eq(bsFakt(x, 'bs.ass.currAss.receiv.other.unpaidCapital'), 5000, 'eigener Summand');
  var y = bilanzXbrl({ 'B.II': 4000 }, kap);
  eq(bsFakt(y, 'bs.ass.currAss.receiv'), 9000, '');
  eq(bsFakt(y, 'bs.ass.currAss.receiv.other.unpaidCapital'), 'NIL', 'römisch erfasst -> NIL');
  eq(bsFakt(bilanzXbrl({ 'B.II.1': 5000 }), 'bs.ass.currAss.receiv.other.unpaidCapital'), undefined,
    'ohne offene Einlagen kein Fakt');
});
test('Taxonomie: alle verwendeten Elementnamen stehen in der amtlichen 6.9-XSD', function () {
  // Nur mit lokalem Taxonomie-Paket (tools/setup-taxonomie.sh) und unzip pruefbar.
  var fs = require('fs'), cp = require('child_process'), p = require('path');
  var zip = p.join(__dirname, '..', 'taxonomie', 'taxonomy-6.9.zip');
  if (!fs.existsSync(zip)) return;   // Paket nicht im Repo (53 MB) -> ueberspringen
  function xsd(muster) {
    return cp.execFileSync('unzip', ['-p', zip, muster], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  }
  var gaap = xsd('*/xbrl/de-gaap-ci-2025-04-01/de-gaap-ci-2025-04-01.xsd');
  var gcd = xsd('*/xbrl/de-gcd-2025-04-01/de-gcd-2025-04-01.xsd');
  var namen = [];
  [Taxonomie.BILANZ, Taxonomie.KAPITAL, Taxonomie.GUV].forEach(function (m) {
    Object.keys(m).forEach(function (k) { namen.push(m[k]); });
  });
  Object.keys(Taxonomie.GUV_SUMMEN).forEach(function (v) {
    Taxonomie.GUV_SUMMEN[v].forEach(function (z) { namen.push(z.el); });
  });
  namen.forEach(function (n) {
    ok(gaap.indexOf('name="' + n + '"') >= 0, 'de-gaap-ci-Element fehlt in der XSD: ' + n);
  });
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31',
    werte: { aktiva: {}, passiva: {}, guv: {} } };
  var x = XBRL.erzeugeXBRL({ name: 'T', strasse: 'S', plz: '1', ort: 'O', steuernummer: '1234567890123' }, ja).xml;
  (x.match(/<de-gcd:[^ >]+/g) || []).forEach(function (t) {
    var n = t.slice('<de-gcd:'.length);
    ok(gcd.indexOf('name="' + n + '"') >= 0, 'de-gcd-Element fehlt in der XSD: ' + n);
  });
});

/* Rechenregeln der amtlichen Calc-Linkbase (XBRL 2.1 § 5.2.5.2): Jeder gemeldete
 * Oberposten muss der gewichteten Summe seiner gemeldeten (nicht-NIL) Unterposten
 * entsprechen. Nur mit lokalem Taxonomie-Paket prüfbar (sonst null). */
var calcNetzeCache = {};
function calcNetze(datei) {
  if (calcNetzeCache[datei] !== undefined) return calcNetzeCache[datei];
  var fs = require('fs'), cp = require('child_process'), p = require('path');
  var zip = p.join(__dirname, '..', 'taxonomie', 'taxonomy-6.9.zip');
  if (!fs.existsSync(zip)) return (calcNetzeCache[datei] = null);
  var x = cp.execFileSync('unzip', ['-p', zip, '*/xbrl/de-gaap-ci-2025-04-01/' + datei],
    { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  function attr(tag, name) {
    var m = new RegExp(name.replace(':', '\\:') + '="([^"]*)"').exec(tag);
    return m ? m[1] : null;
  }
  var netze = x.split('<calculationLink').slice(1).map(function (block) {
    var loc = {}, kinder = {};
    (block.match(/<loc\b[^>]*>/g) || []).forEach(function (t) {
      loc[attr(t, 'xlink:label')] = attr(t, 'xlink:href').split('#')[1].replace('de-gaap-ci_', '');
    });
    (block.match(/<calculationArc\b[^>]*>/g) || []).forEach(function (t) {
      var von = loc[attr(t, 'xlink:from')];
      (kinder[von] = kinder[von] || []).push({ el: loc[attr(t, 'xlink:to')], w: parseFloat(attr(t, 'weight')) });
    });
    return kinder;
  });
  return (calcNetzeCache[datei] = netze);
}
function calcFehler(xml, datei) {
  var netze = calcNetze(datei || 'de-gaap-ci-2025-04-01-calculation-balanceSheet.xml');
  if (!netze) return null;
  var f = {};
  (xml.match(/<de-gaap-ci:[^\s>]+ contextRef="[ID]" unitRef="EUR" decimals="2">[^<]*</g) || []).forEach(function (t) {
    var m = /^<de-gaap-ci:([^\s>]+) [^>]*>([^<]*)</.exec(t);
    f[m[1]] = Number(m[2]);
  });
  var fehler = [];
  netze.forEach(function (kinder) {
    Object.keys(kinder).forEach(function (el) {
      if (f[el] === undefined) return;
      var s = 0, gemeldet = false;
      kinder[el].forEach(function (k) {
        if (f[k.el] === undefined) return;
        gemeldet = true; s += k.w * f[k.el];
      });
      if (gemeldet && Math.abs(Math.round(s * 100) / 100 - f[el]) >= 0.005)
        fehler.push(el + ' = ' + f[el] + ', Summe der Unterposten ' + Math.round(s * 100) / 100);
    });
  });
  return fehler;
}
test('XBRL: § 268 Abs. 3 - Fehlbetrag erfüllt die Rechenregeln der Calc-Linkbase', function () {
  // Verlust 85.000 zehrt Stammkapital 25.000 auf: EK -60.000, Aktiva 5.000, Verbindlichkeiten 65.000.
  var x = XBRL.erzeugeXBRL({ steuernummer: '1234567890123' }, { art: 'JAHRESABSCHLUSS',
    stichtag: '2025-12-31', gjVon: '2025-01-01', gjBis: '2025-12-31', groessenklasse: 'KLEIN', guvVerfahren: 'GKV',
    kapital: { gezeichnet: 25000, eingezahlt: 25000, eingefordertOffen: 0 },
    werte: { aktiva: { 'B.IV': 5000 }, passiva: { 'P.C.4': 65000 }, guv: { 'gkv.8': 85000 } } }).xml;
  eq(bsFakt(x, 'bs.ass.deficitNotCoveredByCapital'), 60000, 'aktivischer Fehlbetrag');
  eq(bsFakt(x, 'bs.eqLiab.equity.deficitNotCoveredByCapital'), 60000, 'Gegenposten im Eigenkapital');
  eq(bsFakt(x, 'bs.eqLiab.equity'), 0, 'ausgewiesenes Eigenkapital 0');
  eq(bsFakt(x, 'bs.eqLiab.equity.netIncome'), -85000, 'Jahresfehlbetrag bleibt sichtbar');
  eq(bsFakt(x, 'bs.eqLiab'), 65000, 'Passivsumme');
  eq(bsFakt(x, 'bs.ass'), 65000, 'Aktivsumme');
  var fehler = calcFehler(x);
  if (fehler) eq(fehler.join('; '), '', 'Rechenregeln (Calc-Linkbase 6.9)');
});
test('XBRL: ausstehende Einlagen - Nennbetrag subscribed.corp, subscribed = corp - unpaidCap', function () {
  // Stammkapital 25.000, 12.500 eingezahlt, 5.000 eingefordert offen, 7.500 nicht eingefordert.
  var kap = { gezeichnet: 25000, eingezahlt: 12500, eingefordertOffen: 5000 };
  var x = bilanzXbrl({ 'B.IV': 12500 }, kap);
  eq(bsFakt(x, 'bs.eqLiab.equity.subscribed.corp'), 25000, 'Nennbetrag');
  eq(bsFakt(x, 'bs.eqLiab.equity.subscribed.unpaidCap'), 7500, 'nicht eingefordert');
  eq(bsFakt(x, 'bs.eqLiab.equity.subscribed'), 17500, 'eingefordertes Kapital (Hauptspalte)');
  eq(bsFakt(x, 'bs.ass.currAss.receiv.other.unpaidCapital'), 5000, 'eingefordert, nicht eingezahlt');
  var fehler = calcFehler(x);
  if (fehler) eq(fehler.join('; '), '', 'Rechenregeln (Calc-Linkbase 6.9)');
  // voll eingezahlt: corp = subscribed, kein unpaidCap
  var y = bilanzXbrl({ 'B.IV': 25000 });
  eq(bsFakt(y, 'bs.eqLiab.equity.subscribed.corp'), 25000, '');
  eq(bsFakt(y, 'bs.eqLiab.equity.subscribed.unpaidCap'), undefined, 'kein unpaidCap ohne Ausstand');
  fehler = calcFehler(y);
  if (fehler) eq(fehler.join('; '), '', 'Rechenregeln voll eingezahlt');
});

/* ---- Steuerberechnung (vv-GmbH) -------------------------------------- */
test('Steuer: § 8b - 95 % der Dividenden steuerfrei', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, beteiligungsertraege: 100000 } };
  var g = { werte: {}, jahresergebnis: 100000 };
  var s = Steuer.berechne(ja, g);
  eq(s.kst.zvE, 5000, 'zvE = 5 % von 100.000');
  eq(s.kst.betrag, 750, 'KSt 15 % von 5.000');
});
test('Steuer: Streubesitz < 10 % - Dividende voll KSt-pflichtig', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, beteiligungsertraege: 100000,
    beteiligungUnter10: true } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 100000 });
  eq(s.kst.zvE, 100000, 'zvE voll steuerpflichtig');
});
test('Steuer: erweiterte Kürzung § 9 Nr. 1 GewStG', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, erweiterteKuerzung: true,
    immobilienertrag: 80000 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 80000 });
  eq(s.gewst.betrag, 0, 'erweiterte Kürzung -> keine Gewerbesteuer auf Immobilienertrag');
});
test('Steuer: § 8b Abs. 7 - Anteile im Handelsbestand voll steuerpflichtig', function () {
  var g = { werte: {}, jahresergebnis: 100000 };
  var ohne = Steuer.berechne({ steuer: { hebesatz: 400, beteiligungsertraege: 100000 } }, g);
  var mit = Steuer.berechne({ steuer: { hebesatz: 400, beteiligungsertraege: 100000,
    finanzunternehmen: true } }, g);
  eq(ohne.kst.zvE, 5000, '95 % steuerfrei ohne § 8b Abs. 7');
  eq(mit.kst.zvE, 100000, 'voll steuerpflichtig mit § 8b Abs. 7');
});
test('Steuer: KSt 15 % + Soli 5,5 % korrekt', function () {
  var s = Steuer.berechne({ steuer: { hebesatz: 400 } }, { werte: {}, jahresergebnis: 100000 });
  eq(s.kst.betrag, 15000, 'KSt');
  eq(s.kst.soli, 825, 'Soli');
});
test('Steuer: KSt-Satz jahresabhängig (Investitionssofortprogramm)', function () {
  eq(Steuer.kstSatz(2027), 0.15, 'Satz VZ 2027');
  eq(Steuer.kstSatz(2028), 0.14, 'Satz VZ 2028');
  eq(Steuer.kstSatz(2030), 0.12, 'Satz VZ 2030');
  eq(Steuer.kstSatz(2033), 0.10, 'Satz ab VZ 2032');
  eq(Steuer.kstSatz(0), 0.15, 'ohne VZ -> aktueller Satz');
});
test('Steuer: KSt-Betrag folgt dem VZ des Abschlusses', function () {
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2028-12-31', steuer: { hebesatz: 400 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 100000 });
  eq(s.kst.satz, 0.14, 'Satz aus VZ 2028');
  eq(s.kst.betrag, 14000, 'KSt VZ 2028');
});
test('Steuer: ausländische Quellensteuer wird auf die KSt angerechnet (§ 26 KStG)', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, auslQuellensteuer: 2000 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 100000 });
  eq(s.kst.betrag, 15000, 'KSt brutto unverändert (15 % von 100.000)');
  eq(s.kst.auslQuellensteuer, 2000, 'Quellensteuer voll angerechnet');
});
test('Steuer: Quellensteuer-Anrechnung auf den Höchstbetrag (KSt) begrenzt', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, auslQuellensteuer: 9999 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 10000 });
  eq(s.kst.betrag, 1500, 'KSt 15 % von 10.000');
  eq(s.kst.auslQuellensteuer, 1500, 'Anrechnung auf die anfallende KSt begrenzt');
});
test('Steuer: Quellensteuer-Anrechnung mindert KSt UND Soli (§ 3 Abs. 1 Nr. 1 SolzG)', function () {
  var g = { werte: {}, jahresergebnis: 100000 };
  var ohne = Steuer.berechne({ steuer: { hebesatz: 400 } }, g);
  var mit  = Steuer.berechne({ steuer: { hebesatz: 400, auslQuellensteuer: 2000 } }, g);
  eq(ohne.kst.soli, 825, 'Soli ohne Anrechnung: 5,5 % von 15.000');
  eq(mit.kst.soli, 715, 'Soli auf festgesetzte KSt: 5,5 % von (15.000 - 2.000)');
  // Bemessungsgrundlage des Soli ist die FESTGESETZTE (= um die § 26-Anrechnung
  // geminderte) KSt. Die Anrechnung von 2.000 entlastet die KSt um 2.000 UND den
  // Soli um 110 (= 2.000 × 5,5 %), zusammen also 2.110 - nicht nur 2.000.
  eq(ohne.gesamtsteuer - mit.gesamtsteuer, 2110, 'Gesamtentlastung = Anrechnung × 1,055');
});
test('Steuer: voll angerechnete Quellensteuer -> Soli 0 (keine festgesetzte KSt)', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, auslQuellensteuer: 9999 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 10000 });
  eq(s.kst.betrag, 1500, 'KSt brutto 15 % von 10.000');
  eq(s.kst.auslQuellensteuer, 1500, 'Anrechnung auf den Höchstbetrag begrenzt');
  eq(s.kst.soli, 0, 'festgesetzte KSt = 0 -> kein Soli (vorher fälschlich 82,50)');
});

/* ---- UStVA / Versteuerungsart ---------------------------------------- */
test('UStVA: Kennzahlen aus Erlös- und Vorsteuerkonten', function () {
  var bu = [
    { datum: '2026-03-10', soll: '1200', haben: '4400', betrag: 10000 },  // Erlös 19 %
    { datum: '2026-03-10', soll: '1200', haben: '3806', betrag: 1900 },   // USt 19 %
    { datum: '2026-03-12', soll: '1406', haben: '1800', betrag: 570 },    // Vorsteuer 19 %
    { datum: '2026-03-12', soll: '6300', haben: '1800', betrag: 3000 }
  ];
  var u = Ustva.berechne(bu, '2026-03-01', '2026-03-31');
  eq(u.kz81, 10000, 'Kz 81 (Umsätze 19 %)');
  eq(u.ust19, 1900, 'USt 19 %');
  eq(u.kz66, 570, 'Kz 66 (abziehbare Vorsteuer)');
  eq(u.kz83, 1330, 'Kz 83 (Zahllast) = 1900 - 570');
  eq(u.ustGebucht, 1900, 'gebuchte USt aus Konto 3806');
});
test('UStVA: Versteuerungsart - Standard ist Soll', function () {
  var u = Ustva.berechne([], null, null);
  eq(u.versteuerungsart, 'soll', 'Standard Soll');
  eq(u.hinweise.length, 0, 'keine Hinweise');
});
test('UStVA: Ist-Versteuerung warnt bei Erlös über Forderungskonto', function () {
  var bu = [{ datum: '2026-05-02', soll: '1200', haben: '4400', betrag: 5000 }];
  var ist  = Ustva.berechne(bu, null, null, { versteuerungsart: 'ist' });
  var soll = Ustva.berechne(bu, null, null, { versteuerungsart: 'soll' });
  eq(ist.versteuerungsart, 'ist', 'Art ist');
  eq(ist.hinweise.length, 1, 'Ist: Hinweis auf Forderungsbuchung');
  eq(soll.hinweise.length, 0, 'Soll: kein Hinweis');
});
test('UStVA: Ist-Versteuerung ohne Forderungsbuchung - kein Hinweis', function () {
  // Erlös direkt über Bank gebucht (Zahlungseingang) -> Ist-konform
  var bu = [{ datum: '2026-05-02', soll: '1800', haben: '4400', betrag: 5000 }];
  var u = Ustva.berechne(bu, null, null, { versteuerungsart: 'ist' });
  eq(u.hinweise.length, 0, 'kein Hinweis bei Buchung über Geldkonto');
});
test('UStVA: Zeitraumfilter grenzt Buchungen ab', function () {
  var bu = [
    { datum: '2026-01-15', soll: '1800', haben: '4400', betrag: 1000 },
    { datum: '2026-02-15', soll: '1800', haben: '4400', betrag: 2000 }
  ];
  eq(Ustva.berechne(bu, '2026-01-01', '2026-01-31').kz81, 1000, 'nur Januar-Umsatz');
  eq(Ustva.berechne(bu, null, null).kz81, 3000, 'ohne Filter beide Umsätze');
});
test('UStVA: Kleinunternehmer § 19 - keine USt, kein Vorsteuerabzug', function () {
  var bu = [{ datum: '2026-04-01', soll: '1406', haben: '1800', betrag: 570 }];
  var u = Ustva.berechne(bu, null, null, { kleinunternehmer: true });
  eq(u.kleinunternehmer, true, 'Kleinunternehmer-Flag');
  eq(u.kz66, 0, 'kein Vorsteuerabzug');
  eq(u.kz83, 0, 'keine Zahllast');
  ok(u.hinweise.length >= 1, 'Hinweis zur Kleinunternehmerregelung');
});
test('UStVA: § 13b - amtliche Kennzahlen: Kz 84 = Bemessungsgrundlage, Kz 85 = Steuer, Kz 67 = Vorsteuer', function () {
  // Rechts-Review 2026-06-10: der amtliche UStVA-Vordruck führt die BEMESSUNGS-
  // GRUNDLAGE der § 13b-Leistungsbezüge in Kz 84, die STEUER darauf in Kz 85 und
  // die abziehbare § 13b-Vorsteuer GETRENNT in Kz 67 (Kz 66 = nur allg. Vorsteuer).
  var u = Ustva.berechne([], null, null, { rc13b: { netto19: 1000 } });
  eq(u.kz84, 1000, 'Kz 84 = Bemessungsgrundlage (netto) 1.000');
  eq(u.kz85, 190, 'Kz 85 = Steuer 19 % von 1.000');
  eq(u.kz66, 0, 'Kz 66 nur allgemeine Vorsteuer (hier keine)');
  eq(u.kz67, 190, 'Kz 67 = § 13b-Steuer als Vorsteuer abziehbar');
  eq(u.kz83, 0, 'netto Null bei voller Abzugsberechtigung');
});
test('UStVA: § 13b zusätzlich zur eigenen Umsatzsteuer', function () {
  var bu = [{ datum: '2026-01-10', soll: '1800', haben: '4400', betrag: 10000 }];
  var u = Ustva.berechne(bu, null, null, { rc13b: { netto19: 2000 } });
  eq(u.ust19, 1900, 'eigene USt 19 %');
  eq(u.kz84, 2000, 'Kz 84 = Bemessungsgrundlage 2.000');
  eq(u.kz85, 380, 'Kz 85 = § 13b-Steuer 19 % von 2.000');
  eq(u.kz83, 1900, 'Zahllast = eigene USt (1900 + 380 - 0 - 380)');
});
test('UStVA: § 13b mit allgemeiner Vorsteuer — Kz 66/67 getrennt, Zahllast korrekt', function () {
  var bu = [
    { datum: '2026-01-10', soll: '1800', haben: '4400', betrag: 10000 },
    { datum: '2026-01-12', soll: '1406', haben: '1800', betrag: 570 }
  ];
  var u = Ustva.berechne(bu, null, null, { rc13b: { netto19: 1000 } });
  eq(u.kz66, 570, 'Kz 66 = nur allgemeine Vorsteuer');
  eq(u.kz67, 190, 'Kz 67 = § 13b-Vorsteuer getrennt');
  eq(u.kz83, 1330, 'Zahllast 1900 + 190 - 570 - 190');
});
test('UStVA: steuerfreie Umsätze ohne Vorsteuerabzug melden Kz 48 + Hinweis', function () {
  var u = Ustva.berechne([], null, null, { steuerfrei: { ohneVorsteuer: 12000 } });
  eq(u.kz48, 12000, 'Kz 48 (steuerfrei ohne Vorsteuerabzug)');
  ok(u.hinweise.some(function (h) { return h.indexOf('Vorsteueraufteilung') >= 0; }),
     'Hinweis auf Vorsteueraufteilung § 15 Abs. 4');
});
/* Folgepunkt aus Welle-1-Fix #B: innergem. Lieferungen (4125) und steuerfreie
 * Umsätze mit Vorsteuerabzug (4150) fließen jetzt in die UStVA. */
test('UStVA: innergem. Lieferung (Konto 4125) meldet Kz 41 + ZM-Hinweis', function () {
  var bu = [{ datum: '2026-03-10', soll: '1200', haben: '4125', betrag: 5000 }];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz41, 5000, 'Kz 41 = innergem. Lieferungen aus 4125');
  eq(u.kz43, 0, 'Kz 43 unberührt');
  ok(u.hinweise.some(function (h) { return h.indexOf('Zusammenfassenden Meldung') >= 0; }),
     'Hinweis auf ZM-Pflicht (§ 18a UStG)');
});
test('UStVA: steuerfreie Umsätze mit Vorsteuerabzug melden Kz 43 (Konto 4150 + manuell)', function () {
  var bu = [{ datum: '2026-04-01', soll: '1200', haben: '4150', betrag: 500 }];
  var u = Ustva.berechne(bu, null, null, { steuerfrei: { mitVorsteuer: 200 } });
  eq(u.kz43, 700, 'Kz 43 = gebucht (4150) + manuell');
  ok(u.kz44 === undefined, 'Kz 44 wird nicht mehr (falsch) ausgegeben');
  ok(u.hinweise.some(function (h) { return h.indexOf('doppelt in Kz 43') >= 0; }),
     'Doppelerfassungs-Hinweis (gebucht + manuell)');
});
test('UStVA: nur manuell erfasste steuerfreie Umsätze mit Vorsteuer landen in Kz 43', function () {
  var u = Ustva.berechne([], null, null, { steuerfrei: { mitVorsteuer: 3000 } });
  eq(u.kz43, 3000, 'Kz 43 (vormals fälschlich Kz 44)');
  eq(u.kz41, 0, 'kein Kz 41 ohne 4125-Buchung');
});
/* Kleinunternehmer (§ 19): § 4 Nr. 1b nicht anwendbar → keine Kz 41/43, keine
 * vorgegaukelte ZM-Pflicht; stattdessen ein klarstellender Hinweis. */
test('UStVA: Kleinunternehmer meldet keine Kz 41/43 für 4125/4150 (§ 19)', function () {
  var bu = [{ datum: '2026-03-10', soll: '1200', haben: '4125', betrag: 5000 }];
  var u = Ustva.berechne(bu, null, null, { kleinunternehmer: true });
  eq(u.kz41, 0, 'keine Kz 41 für Kleinunternehmer');
  eq(u.kz43, 0, 'keine Kz 43 für Kleinunternehmer');
  ok(!u.hinweise.some(function (h) { return h.indexOf('Zusammenfassenden Meldung') >= 0; }),
     'keine ZM-Pflicht vorgegaukelt');
  ok(u.hinweise.some(function (h) { return h.indexOf('§ 4 Nr. 1b UStG) nicht anwendbar') >= 0; }),
     'klarstellender § 19-Hinweis');
});
test('UStVA: gebuchte § 13b-Beträge (3837/1407) fließen in Kz 46/47/67', function () {
  // Auslands-SaaS, korrekt gebucht: Aufwand netto + Steuer-/Vorsteuer-Paar.
  var bu = [
    { datum: '2026-02-05', soll: '6800', haben: '1800', betrag: 1000 },
    { datum: '2026-02-05', soll: '1407', haben: '3837', betrag: 190 }
  ];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz47, 190, 'Kz 47 = gebuchte § 13b-Steuer (3837)');
  eq(u.kz46, 1000, 'Kz 46 = rückgerechnete Bemessungsgrundlage');
  eq(u.kz67, 190, 'Kz 67 = gebuchte § 13b-Vorsteuer (1407)');
  eq(u.kz83, 0, 'Zahllast nettet bei voller Abzugsberechtigung');
  eq(u.hinweise.length, 0, 'keine Hinweise bei symmetrischer Buchung');
});
test('UStVA: Drittland-Aufteilung gliedert gebuchte § 13b-Beträge nach Kz 84/85 um', function () {
  var bu = [{ datum: '2026-02-05', soll: '1407', haben: '3837', betrag: 380 }];
  var ohne = Ustva.berechne(bu, null, null);
  var mit  = Ustva.berechne(bu, null, null, { gebucht13b: { drittlandNetto: 1000 } });
  eq(ohne.kz47, 380, 'ohne Aufteilung alles in Kz 47');
  eq(mit.kz47, 190, 'Kz 47 um den Drittland-Anteil gekürzt');
  eq(mit.kz84, 1000, 'Kz 84 = Drittland-Bemessungsgrundlage');
  eq(mit.kz85, 190, 'Kz 85 = Drittland-Steuer');
  eq(mit.kz83, ohne.kz83, 'Zahllast invariant gegen die Aufteilung');
});
test('UStVA: Warnung bei gebuchtem 3837 plus manueller § 13b-Eingabe (Doppelerfassung)', function () {
  var bu = [{ datum: '2026-02-05', soll: '1407', haben: '3837', betrag: 190 }];
  var u = Ustva.berechne(bu, null, null, { rc13b: { netto19: 1000 } });
  ok(u.hinweise.some(function (h) { return h.indexOf('Doppelerfassung') >= 0; }),
     'Doppelerfassungs-Hinweis vorhanden');
});
test('UStVA: Kleinunternehmer-Umsätze stehen in Kz 48, nicht in Kz 81/86 (USt 1 A 2026, Zeile 23)', function () {
  var bu = [
    { datum: '2026-02-05', soll: '1800', haben: '4400', betrag: 1000 },
    { datum: '2026-02-06', soll: '1800', haben: '4300', betrag: 200 },
    { datum: '2026-02-07', soll: '1200', haben: '4125', betrag: 50 },
    { datum: '2026-02-08', soll: '1407', haben: '3837', betrag: 19 }
  ];
  var u = Ustva.berechne(bu, null, null, { kleinunternehmer: true });
  eq(u.kz81, 0, 'keine steuerpflichtigen Umsätze 19 %');
  eq(u.kz86, 0, 'keine steuerpflichtigen Umsätze 7 %');
  eq(u.ustBerechnet, 0, 'keine Umsatzsteuer auf § 19-Umsätze');
  eq(u.kz48, 1250, 'Kz 48 = § 19-Umsätze');
  eq(u.kz83, 19, 'nur die § 13b-Steuer');
});
test('UStVA: Kleinunternehmer schuldet die § 13b-Steuer (§ 18 Abs. 4a UStG)', function () {
  var bu = [{ datum: '2026-02-05', soll: '1407', haben: '3837', betrag: 190 }];
  var u = Ustva.berechne(bu, null, null, { kleinunternehmer: true });
  eq(u.kz47, 190, 'Kz 47 auch im Kleinunternehmer-Fall');
  eq(u.kz67, 0, 'kein Vorsteuerabzug (§ 15 Abs. 2 UStG)');
  eq(u.kz83, 190, 'Zahllast = geschuldete § 13b-Steuer');
  ok(u.hinweise.some(function (h) { return h.indexOf('18 Abs. 4a') >= 0; }),
     'Hinweis auf § 18 Abs. 4a UStG');
});
test('UStVA: abweichende 1407/3837-Salden lösen Prüf-Hinweis aus', function () {
  // Nur die Steuerseite gebucht (3837), keine Vorsteuer (1407).
  var bu = [{ datum: '2026-02-05', soll: '5400', haben: '3837', betrag: 190 }];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz67, 0, 'keine gebuchte § 13b-Vorsteuer');
  eq(u.kz83, 190, 'Zahllast = § 13b-Steuer ohne Abzug');
  ok(u.hinweise.some(function (h) { return h.indexOf('weicht') >= 0; }),
     'Abweichungs-Hinweis 1407/3837');
});
test('UStVA: Kz 45 aus 4338/4339, Kz-21-Hinweis nur für 4336', function () {
  var bu = [
    { datum: '2026-03-01', soll: '1800', haben: '4338', betrag: 5000 },
    { datum: '2026-03-02', soll: '1800', haben: '4339', betrag: 2000 },
    { datum: '2026-03-03', soll: '1800', haben: '4336', betrag: 700 }
  ];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz45, 7000, 'Kz 45 = 4338 + 4339');
  ok(u.hinweise.some(function (h) { return h.indexOf('Kz 21') >= 0; }),
     '4336 → Hinweis auf Kz 21 + Zusammenfassende Meldung');
  ok(u.hinweise.some(function (h) { return h.indexOf('OSS') >= 0; }),
     '4339 → OSS-Vorbehalts-Hinweis');
});
test('UStVA: generische § 13b-Konten 3835/1408 → Hinweis statt Automatik', function () {
  var bu = [{ datum: '2026-02-05', soll: '5400', haben: '3835', betrag: 100 }];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz47, 0, '3835 fließt nicht in Kz 47');
  ok(u.hinweise.some(function (h) { return h.indexOf('3835') >= 0; }),
     'Hinweis auf die generischen Konten');
});
test('UStVA: innergem. Erwerb (3804/1404) fließt in Kz 89/61', function () {
  // EU-Wareneinkauf: Aufwand netto + Erwerbsteuer-/Vorsteuer-Paar.
  var bu = [
    { datum: '2026-02-10', soll: '5200', haben: '3300', betrag: 1000 },
    { datum: '2026-02-10', soll: '1404', haben: '3804', betrag: 190 }
  ];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz89, 1000, 'Kz 89 = rückgerechnete Bemessungsgrundlage der Erwerbe');
  eq(u.ustErwerbGebucht, 190, 'Erwerbsteuer aus Konto 3804');
  eq(u.kz61, 190, 'Kz 61 = Erwerbs-Vorsteuer (1404)');
  eq(u.kz83, 0, 'Zahllast nettet bei voller Abzugsberechtigung');
  eq(u.hinweise.length, 0, 'keine Hinweise bei symmetrischer Buchung');
});
test('UStVA: Kleinunternehmer schuldet auch die Erwerbsteuer (§ 18 Abs. 4a UStG)', function () {
  var bu = [{ datum: '2026-02-10', soll: '1404', haben: '3804', betrag: 190 }];
  var u = Ustva.berechne(bu, null, null, { kleinunternehmer: true });
  eq(u.kz61, 0, 'keine abziehbare Erwerbs-Vorsteuer');
  eq(u.kz83, 190, 'Zahllast = geschuldete Erwerbsteuer');
  ok(u.hinweise.some(function (h) { return h.indexOf('18 Abs. 4a') >= 0; }),
     'Hinweis auf § 18 Abs. 4a UStG');
});
test('UStVA: abweichende 1404/3804-Salden lösen Prüf-Hinweis aus', function () {
  var bu = [{ datum: '2026-02-10', soll: '5200', haben: '3804', betrag: 190 }];
  var u = Ustva.berechne(bu, null, null);
  ok(u.hinweise.some(function (h) { return h.indexOf('Erwerbs-Vorsteuer') >= 0; }),
     'Abweichungs-Hinweis 1404/3804');
});
test('UStVA: generische Erwerbskonten 3802/1402 → Hinweis statt Automatik', function () {
  var bu = [{ datum: '2026-02-10', soll: '5200', haben: '3802', betrag: 100 }];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz89, 0, '3802 fließt nicht in Kz 89');
  eq(u.nichtZugeordnet.join(), '3802', '3802 als nicht zugeordnet gemeldet');
  eq(Ustva.berechne([{ datum: '2026-02-10', soll: '1800', haben: '4400', betrag: 100 }]).nichtZugeordnet.length,
     0, 'vollständig zugeordnet');
  ok(u.hinweise.some(function (h) { return h.indexOf('3802') >= 0; }),
     'Hinweis auf die generischen Erwerbskonten');
});
test('UStVA: Eröffnungsbuchungen gegen 9000 sind kein Umsatz und keine Steuer', function () {
  var u = Ustva.berechne([
    { datum: '2026-01-01', soll: '1406', haben: '9000', betrag: 19 },
    { datum: '2026-01-01', soll: '9000', haben: '3806', betrag: 38 },
    { datum: '2026-01-01', soll: '1200', haben: '9000', betrag: 119 }
  ], '2026-01-01', '2026-01-31', { versteuerungsart: 'ist' });
  eq(u.kz66, 0, 'vorgetragene Vorsteuer nicht in Kz 66');
  eq(u.ustGebucht, 0, 'vorgetragene Umsatzsteuer nicht gebucht');
  eq(u.gesperrt, false, 'vorgetragene Forderung sperrt die Ist-Versteuerung nicht');
  eq(Ustva.traegtBei('66', '1406', '9000'), false, 'kein Nachweis aus der Eröffnung');
});
test('UStVA: Kz 48 (4185), Kz 21/60, Kz 65/69 und nicht abgebildete Steuerkonten', function () {
  var ku = Ustva.berechne([{ datum: '2026-02-02', soll: '1800', haben: '4185', betrag: 500 },
    { datum: '2026-02-03', soll: '1200', haben: '4337', betrag: 50 }], null, null, { kleinunternehmer: true });
  eq(ku.kz48, 550, 'Kleinunternehmer: 4185 und 4337 in Kz 48');
  eq(ku.kz60, 0, 'Kleinunternehmer: keine Kz 60');
  var reg = Ustva.berechne([{ datum: '2026-02-02', soll: '1800', haben: '4185', betrag: 500 }]);
  eq(reg.nichtZugeordnet.join(), '4185', 'ohne § 19 keine Kennzahl für 4185');
  var z = Ustva.berechne([{ datum: '2026-03-02', soll: '1200', haben: '4336', betrag: 100 },
    { datum: '2026-03-02', soll: '1200', haben: '4337', betrag: 40 },
    { datum: '2026-03-02', soll: '1200', haben: '3852', betrag: 19 },
    { datum: '2026-03-02', soll: '1800', haben: '3832', betrag: 5 }]);
  eq(z.kz21, 100, 'Kz 21 aus 4336');
  eq(z.kz60, 40, 'Kz 60 aus 4337');
  eq(z.kz69, 19, 'Kz 69 aus 3852');
  eq(z.kz65, 5, 'Kz 65 aus 3832');
  eq(z.kz83, 24, 'Kz 65/69 in der Zahllast');
  eq(z.nichtZugeordnet.length, 0, 'alles zugeordnet');
  eq(Ustva.berechne([{ datum: '2026-03-02', soll: '1800', haben: '3834', betrag: 5 }]).nichtZugeordnet.join(),
     '3834', 'Neufahrzeug-Erwerbsteuer ohne Zuordnung gemeldet');
  var k = Ustva.berechne([{ datum: '2026-03-02', soll: '1800', haben: '3806', betrag: 19 }], null, null,
    { kleinunternehmer: true });
  ok(k.gesperrt && k.sperrgrund.indexOf('§ 14c') >= 0, 'Kleinunternehmer mit gebuchter USt gesperrt');
});
test('UStVA: Ist-Versteuerung erkennt Forderungen 1210/1221/1270, Nachweise je Buchungspaar', function () {
  ['1210', '1221', '1270'].forEach(function (nr) {
    eq(Ustva.berechne([{ datum: '2026-08-03', soll: '1800', haben: nr, betrag: 119 }], null, null,
      { versteuerungsart: 'ist' }).gesperrt, true, nr + ' sperrt bei Ist-Versteuerung');
  });
  eq(Ustva.traegtBei('93', '5430', '3300'), false, 'Einkauf ohne 3809 nicht in Kz 93');
  eq(Ustva.traegtBei('93', '5430', '3809'), true, 'Erwerbsteuer 7 % in Kz 93');
  eq(Ustva.traegtBei('84', '1407', '3837'), true, 'Kz 84 aus 3837');
});

test('UStVA: Kz 81 aus allen 19-%-Erlöskonten inkl. Skonto und Sachbezug (Steuersatz je Konto)', function () {
  var bu = [
    { datum: '2026-03-10', soll: '1200', haben: '4400', betrag: 1000 },
    { datum: '2026-03-10', soll: '1200', haben: '3806', betrag: 190 },
    { datum: '2026-03-20', soll: '4736', haben: '1200', betrag: 20 },     // Skonto 19 %
    { datum: '2026-03-20', soll: '3806', haben: '1200', betrag: 3.80 },
    { datum: '2026-03-31', soll: '6020', haben: '4947', betrag: 500 },    // Sachbezug Kfz
    { datum: '2026-03-31', soll: '6020', haben: '3806', betrag: 95 }
  ];
  var u = Ustva.berechne(bu, '2026-03-01', '2026-03-31');
  eq(u.kz81, 1480, 'Kz 81 = 1000 - 20 + 500');
  eq(u.ust19, 281.20, 'USt 19 % auf 1480');
  eq(u.kz83, 281.20, 'Kz 83 = 281,20');
  eq(u.ustGebucht, 281.20, 'gebuchte USt stimmt mit berechneter überein');
});
test('UStVA: 7-%-Pendants, Privatnutzung, Anlagenverkauf und Vermietung 19 %', function () {
  var bu = [
    { datum: '2026-03-01', soll: '1800', haben: '4310', betrag: 100 },
    { datum: '2026-03-02', soll: '4710', haben: '1800', betrag: 10 },     // Erlösschmälerung 7 %
    { datum: '2026-03-03', soll: '2100', haben: '4941', betrag: 50 },     // Sachbezug 7 %
    { datum: '2026-03-04', soll: '2100', haben: '4645', betrag: 300 },    // Kfz-Privatnutzung 19 %
    { datum: '2026-03-05', soll: '1800', haben: '4845', betrag: 2000 },   // Anlagenverkauf 19 %
    { datum: '2026-03-06', soll: '1800', haben: '4862', betrag: 700 },    // Vermietung 19 %
    { datum: '2026-03-07', soll: '1800', haben: '4569', betrag: 400 },    // Provision 19 %
    { datum: '2026-03-08', soll: '4720', haben: '1800', betrag: 100 }     // Erlösschmälerung 19 %
  ];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz86, 140, 'Kz 86 = 100 - 10 + 50');
  eq(u.kz81, 3300, 'Kz 81 = 300 + 2000 + 700 + 400 - 100');
  eq(u.hinweise.length, 0, 'keine Hinweise');
});
test('UStVA: eigenes Konto folgt dem Steuersatz seiner Vorlage, unklare Erlöskonten werden gemeldet', function () {
  var bu = [
    { datum: '2026-03-01', soll: '1800', haben: '4401', betrag: 1000 },
    { datum: '2026-03-02', soll: '1800', haben: '4200', betrag: 250 }
  ];
  var u = Ustva.berechne(bu, null, null, { eigeneKonten: [{ nr: '4401', vorlage: '4400' }] });
  eq(u.kz81, 1000, 'eigenes Konto 4401 (Vorlage 4400) in Kz 81');
  ok(u.hinweise.some(function (h) { return /ohne eindeutigen Steuersatz/.test(h) && /4200/.test(h); }),
     'Konto 4200 ohne Steuersatz wird gemeldet statt still ignoriert');
});
test('UStVA: Vorsteuer 1400 in Kz 66, Einfuhrumsatzsteuer 1433 in Kz 62, aufzuteilende Vorsteuer gemeldet', function () {
  var bu = [
    { datum: '2026-03-10', soll: '1800', haben: '4400', betrag: 10000 },
    { datum: '2026-03-11', soll: '1400', haben: '1800', betrag: 100 },
    { datum: '2026-03-11', soll: '1406', haben: '1800', betrag: 190 },
    { datum: '2026-03-12', soll: '1433', haben: '1800', betrag: 380 },
    { datum: '2026-03-13', soll: '1416', haben: '1800', betrag: 57 }
  ];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz66, 290, 'Kz 66 = 1400 + 1406');
  eq(u.kz62, 380, 'Kz 62 = Einfuhrumsatzsteuer 1433');
  eq(u.kz83, 1230, 'Kz 83 = 1900 - 290 - 380');
  ok(u.hinweise.some(function (h) { return /1416/.test(h) && /Kz 66 NICHT/.test(h); }),
     'aufzuteilende Vorsteuer 1416 wird gemeldet');
  var k = Ustva.berechne(bu, null, null, { kleinunternehmer: true });
  eq(k.kz62, 0, 'Kleinunternehmer: keine Einfuhrumsatzsteuer als Vorsteuer');
});
test('UStVA: Erwerbsteuer ohne Vorsteuerabzug (3809) erhöht die Zahllast, ohne Kz 61', function () {
  // SKR04 2026: 3809 trägt keinen Steuersatz; der Satz folgt dem Erwerbskonto
  // „ohne Vorsteuer und 19 % Umsatzsteuer“ (5435/5167) bzw. „… 7 %“ (5430/5166).
  var bu = [{ datum: '2026-02-10', soll: '5435', haben: '3809', betrag: 190 }];
  var u = Ustva.berechne(bu, null, null);
  eq(u.gesperrt, false, '19 % aus dem Gegenkonto 5435 bestimmbar');
  eq(u.ustErwerbGebucht, 190, '3809 zählt zur Erwerbsteuer');
  eq(u.kz89, 1000, 'Kz 89 aus 3809 (19 %) zurückgerechnet');
  eq(u.kz93, 0, 'nichts in Kz 93');
  eq(u.kz61, 0, 'keine Erwerbs-Vorsteuer');
  eq(u.kz83, 190, 'Zahllast = Erwerbsteuer');
  ok(!u.hinweise.some(function (h) { return /Erwerbs-Vorsteuer \(Konto 1404/.test(h); }),
     'kein 1404/3804-Abweichungshinweis für 3809');
  ok(u.hinweise.some(function (h) { return /3809/.test(h); }), 'Hinweis zu 3809');
  var k = Ustva.berechne(bu, null, null, { kleinunternehmer: true });
  eq(k.kz83, 190, 'Kleinunternehmer schuldet die Erwerbsteuer aus 3809');
});
test('UStVA: Erwerbsteuer 3809 zu 7 % gehört in Kz 93, nicht in Kz 89', function () {
  var bu = [
    { datum: '2026-02-10', soll: '5430', haben: '3809', betrag: 70 },
    { datum: '2026-02-11', soll: '5166', haben: '3809', betrag: 14 },
    { datum: '2026-02-12', soll: '5167', haben: '3809', betrag: 38 }
  ];
  var u = Ustva.berechne(bu, null, null);
  eq(u.gesperrt, false, 'Satz über die Gegenkonten bestimmbar');
  eq(u.kz93, 1200, 'Kz 93 = (70 + 14) / 7 %');
  eq(u.kz89, 200, 'Kz 89 = 38 / 19 %');
  eq(u.ustErwerb7, 84, 'Steuer zu 7 %');
  eq(u.ustErwerb19, 38, 'Steuer zu 19 %');
  eq(u.kz83, 122, 'Zahllast = gesamte Erwerbsteuer');
  // Storno in Gegenrichtung mindert denselben Satz
  var s = Ustva.berechne(bu.concat([{ datum: '2026-02-20', soll: '3809', haben: '5430', betrag: 70 }]), null, null);
  eq(s.kz93, 200, 'Storno mindert Kz 93');
});
test('UStVA: 3809 ohne bestimmbaren Steuersatz sperrt die Aufbereitung', function () {
  var bu = [{ datum: '2026-02-10', soll: '5200', haben: '3809', betrag: 190 }];
  var u = Ustva.berechne(bu, null, null);
  eq(u.gesperrt, true, 'kein 19-%-Rückschluss mehr');
  ok(/3809/.test(u.sperrgrund) && /Kz 93/.test(u.sperrgrund) && /5435/.test(u.sperrgrund),
     'Sperrgrund nennt Konto, Kennzahl und passende Gegenkonten: ' + u.sperrgrund);
  var k = Ustva.berechne(bu, null, null, { kleinunternehmer: true });
  eq(k.gesperrt, true, 'auch für Kleinunternehmer (Erwerbsteuer wird geschuldet)');
  // Soll-Versteuerung mit eindeutigem Satz bleibt offen; Ist-Sperre und 3809-Sperre zusammen
  var beide = Ustva.berechne(bu.concat([{ datum: '2026-02-10', soll: '1200', haben: '4400', betrag: 100 }]),
    null, null, { versteuerungsart: 'ist' });
  ok(/Ist-Versteuerung/.test(beide.sperrgrund) && /3809/.test(beide.sperrgrund), 'beide Gründe genannt');
});
test('UStVA: Ist-Versteuerung mit Rechnungserlösen über Forderung wird gesperrt', function () {
  var bu = [
    { datum: '2026-05-02', soll: '1200', haben: '4400', betrag: 5000 },
    { datum: '2026-05-02', soll: '1200', haben: '3806', betrag: 950 }
  ];
  var ist = Ustva.berechne(bu, '2026-05-01', '2026-05-31', { versteuerungsart: 'ist' });
  eq(ist.gesperrt, true, 'Ist + Forderungserlöse: gesperrt');
  ok(/Zahlungseingang/.test(ist.sperrgrund) && /gesperrt/.test(ist.sperrgrund), 'klare Meldung');
  var soll = Ustva.berechne(bu, '2026-05-01', '2026-05-31', { versteuerungsart: 'soll' });
  eq(soll.gesperrt, false, 'Soll: nicht gesperrt');
  var bar = Ustva.berechne([{ datum: '2026-05-02', soll: '1800', haben: '4400', betrag: 5000 }],
    null, null, { versteuerungsart: 'ist' });
  eq(bar.gesperrt, false, 'Ist mit Erlös über Bank: nicht gesperrt');
});
test('UStVA: Ist-Versteuerung sperrt Zeiträume mit Zahlungen auf früher gebuchte Forderungen', function () {
  var bu = [
    { datum: '2026-01-15', soll: '1200', haben: '4400', betrag: 100 },
    { datum: '2026-01-15', soll: '1200', haben: '3806', betrag: 19 },
    { datum: '2026-02-10', soll: '1800', haben: '1200', betrag: 119 }
  ];
  var feb = Ustva.berechne(bu, '2026-02-01', '2026-02-28', { versteuerungsart: 'ist' });
  eq(feb.gesperrt, true, 'Zahlungszeitraum gesperrt');
  ok(/ausgeglichen/.test(feb.sperrgrund) && /119,00/.test(feb.sperrgrund), 'Meldung nennt den Ausgleich');
  eq(Ustva.berechne(bu, '2026-02-01', '2026-02-28', { versteuerungsart: 'soll' }).gesperrt, false,
     'Soll: Zahlung ohne Steuerwirkung, nicht gesperrt');
  var umbuchung = Ustva.berechne([{ datum: '2026-02-10', soll: '1240', haben: '1200', betrag: 119 }],
    null, null, { versteuerungsart: 'ist' });
  eq(umbuchung.gesperrt, false, 'Umbuchung zwischen Forderungskonten sperrt nicht');
});
test('UStVA: steuerfreie Umsätze § 4 Nr. 8 ff. (4100/4105) in Kz 48, § 4 Nr. 2-7 (4150) in Kz 43', function () {
  var bu = [
    { datum: '2026-04-01', soll: '1200', haben: '4105', betrag: 1200 },
    { datum: '2026-04-02', soll: '1200', haben: '4100', betrag: 300 },
    { datum: '2026-04-03', soll: '1200', haben: '4150', betrag: 500 }
  ];
  var u = Ustva.berechne(bu, null, null);
  eq(u.kz48, 1500, 'Kz 48 = 4105 + 4100');
  eq(u.kz43, 500, 'Kz 43 = 4150');
  var r = { nummer: 'RE-2026-0020', datum: '2026-04-02', besonderheit: 'STEUERFREI_§4_OHNE_VST',
    kundeSnapshot: { name: 'Mieter GmbH' },
    positionen: [{ bezeichnung: 'Miete', menge: 1, einheit: 'C62', einzelpreis: 300, ustSatz: 0 }] };
  var b = Ausgangsrechnung.buchungenAusRechnung(r, 'TS');
  eq(b.length, 1, 'keine USt-Buchung');
  eq(b[0].haben, '4100', '§ 4 Nr. 8 ff. auf 4100');
  eq(Ustva.berechne(b, null, null).kz48, 300, 'Rechnung landet in Kz 48');
  eq(Ustva.berechne(b, null, null).kz43, 0, 'nicht in Kz 43');
  ok(/§ 4 Nr\. 8 bis 29/.test(XRechnungUBL.STEUERLOGIK['STEUERFREI_§4_OHNE_VST'].hinweis), 'Steuerhinweis');
});

/* ---- Steuer: Verlustvortrag / Hinzurechnungen / vGA ------------------ */
test('Steuer: Verlustvortrag mindert zu versteuerndes Einkommen', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, verlustvortrag: 30000 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 50000 });
  eq(s.kst.zvE, 20000, 'zvE = 50.000 - 30.000 Verlustvortrag');
  eq(s.verlustvortrag.eingesetztKst, 30000, 'voller Verlustvortrag genutzt');
  eq(s.verlustvortrag.restKst, 0, 'kein Restvortrag');
});
test('Steuer: Verlustvortrag begrenzt auf das Einkommen, Rest bleibt', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, verlustvortrag: 80000 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 50000 });
  eq(s.kst.zvE, 0, 'zvE auf 0 gemindert');
  eq(s.verlustvortrag.restKst, 30000, 'Restvortrag 80.000 - 50.000');
});
test('Steuer: Mindestbesteuerung § 10d - Standardquote 60 % über 1 Mio EUR', function () {
  var r = Steuer.verlustabzug(2000000, 5000000);
  eq(r.abzug, 1600000, 'abziehbar: 1 Mio voll + 60 % von 1 Mio');
  eq(r.rest, 3400000, 'verbleibender Vortrag');
});
test('Steuer: mindestbestQuoteKSt - 70 % VZ 2024-2027, sonst 60 %', function () {
  eq(Steuer.mindestbestQuoteKSt(2026), 0.70, 'VZ 2026');
  eq(Steuer.mindestbestQuoteKSt(2027), 0.70, 'VZ 2027');
  eq(Steuer.mindestbestQuoteKSt(2028), 0.60, 'VZ 2028 - Rückkehr zu 60 %');
  eq(Steuer.mindestbestQuoteKSt(2023), 0.60, 'VZ 2023 - vor der Anhebung');
});
test('Steuer: verlustabzug mit 70-%-Quote (KSt-Mindestbesteuerung 2024-2027)', function () {
  var r = Steuer.verlustabzug(2000000, 5000000, 0.70);
  eq(r.abzug, 1700000, 'abziehbar: 1 Mio voll + 70 % von 1 Mio');
  eq(r.rest, 3300000, 'verbleibender Vortrag');
});
test('Steuer: KSt nutzt 70 %, GewSt 60 % beim Verlustvortrag (VZ 2026)', function () {
  var ja = { art: 'JAHRESABSCHLUSS', stichtag: '2026-12-31',
    steuer: { hebesatz: 400, verlustvortrag: 5000000 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 2000000 });
  eq(s.verlustvortrag.eingesetztKst, 1700000, 'KSt: 70 % über dem Sockelbetrag (VZ 2026)');
  eq(s.verlustvortrag.eingesetztGewSt, 1600000, 'GewSt: durchgehend 60 %');
});
test('Steuer: einfache Kürzung § 9 Nr. 1 - gezahlte Grundsteuer', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, gezahlteGrundsteuer: 8000 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 100000 });
  eq(s.gewst.gewerbeertrag, 92000, 'Gewerbeertrag um die gezahlte Grundsteuer gekürzt');
});
test('Steuer: GewSt-Hinzurechnung § 8 Nr. 1 über Freibetrag', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, zinsaufwand: 250000 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 100000 });
  eq(s.hinzurechnungGewSt, 12500, '25 % von (250.000 - 200.000 Freibetrag)');
  eq(s.gewst.gewerbeertrag, 112500, 'Gewerbeertrag inkl. Hinzurechnung');
});
test('Steuer: GewSt-Hinzurechnung bleibt unter Freibetrag aus', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, zinsaufwand: 50000,
    mietenUnbeweglich: 100000 } };   // Basis 50.000 + 50 % v. 100.000 = 100.000
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 100000 });
  eq(s.hinzurechnungGewSt, 0, 'unter 200.000 EUR keine Hinzurechnung');
});
test('Steuer: verdeckte Gewinnausschüttung erhöht KSt- und GewSt-Basis', function () {
  var ja = { art: 'JAHRESABSCHLUSS', steuer: { hebesatz: 400, vga: 20000 } };
  var s = Steuer.berechne(ja, { werte: {}, jahresergebnis: 50000 });
  eq(s.kst.zvE, 70000, 'zvE = 50.000 + 20.000 vGA');
  eq(s.gewst.gewerbeertrag, 70000, 'Gewerbeertrag inkl. vGA');
  ok(s.hinweise.some(function (h) { return h.indexOf('Gewinnausschüttung') >= 0; }),
     'vGA-Hinweis vorhanden');
});

/* ---- Bankimport MT940 ------------------------------------------------ */
test('MT940: liest Umsätze mit Betrag, Richtung und Verwendungszweck', function () {
  var sta = [
    ':20:STARTUMS', ':25:10010010/1234567', ':28C:00012/001',
    ':60F:C240301EUR1000,00',
    ':61:2403150315C1500,00NTRFNONREF',
    ':86:166?00GUTSCHRIFT?20Rechnung 2024-005?32MUSTER GMBH',
    ':61:2403160316D250,50NTRFNONREF',
    ':86:177?00LASTSCHRIFT?20Stromabschlag?32STADTWERKE',
    ':62F:C240331EUR2249,50'
  ].join('\n');
  var r = Mt940.parse(sta);
  eq(r.tx.length, 2, 'zwei Umsätze');
  eq(r.tx[0].datum, '2024-03-15', 'Wertstellungsdatum');
  eq(r.tx[0].betrag, 1500, 'Betrag Gutschrift');
  eq(r.tx[0].eingang, true, 'C-Kennzeichen = Eingang');
  eq(r.tx[0].zweck, 'Rechnung 2024-005', 'Verwendungszweck aus ?20');
  eq(r.tx[0].partner, 'MUSTER GMBH', 'Partner aus ?32');
  eq(r.tx[1].eingang, false, 'D-Kennzeichen = Ausgang');
  eq(r.tx[1].betrag, 250.5, 'Betrag Lastschrift');
});
test('MT940: meldet Fehler bei fremdem Format', function () {
  ok(Mt940.parse('irgendein Text ohne Tags').fehler, 'Fehler bei Nicht-MT940-Datei');
});
test('MT940: 0,00-Umsätze werden übersprungen und gezählt statt den Auszug abzulehnen', function () {
  var r = Mt940.parse([':60F:C260301EUR10,00', ':61:2603020302C0,00NTRFNONREF', ':86:Info',
    ':61:2603030303D5,00NTRFNONREF', ':86:?20Gebühr', ':62F:C260331EUR5,00'].join('\n'));
  ok(!r.fehler, r.fehler);
  eq(r.tx.length, 1); eq(r.uebersprungen, 1); eq(r.tx[0].zweck, 'Gebühr', 'Zweck der Nullzeile nicht übernommen');
  ok(/0,00/.test(Mt940.parse(':61:2603020302C0,00NTRF').fehler), 'nur Nullzeilen -> verständlicher Fehler');
});
test('MT940: Buchungsdatum (MMDD) statt Valuta, Jahreswechsel', function () {
  eq(Mt940.parse(':61:2603050302D5,00NTRF').tx[0].datum, '2026-03-02', 'Buchung vor Valuta');
  eq(Mt940.parse(':61:2601021231D5,00NTRF').tx[0].datum, '2025-12-31', 'Valuta Januar, Buchung Dezember');
  eq(Mt940.parse(':61:2512310102C5,00NTRF').tx[0].datum, '2026-01-02', 'Valuta Dezember, Buchung Januar');
  eq(Mt940.parse(':61:260305D5,00NTRF').tx[0].datum, '2026-03-05', 'ohne Buchungsdatum: Valuta');
  ok(Mt940.parse(':61:2603051340D5,00NTRF').fehler, 'ungültiges Buchungsdatum');
});

/* ---- DATEV-Import (EXTF) --------------------------------------------- */
test('DATEV: liest EXTF-Buchungsstapel mit Soll/Haben-Richtung', function () {
  var extf = [
    '"EXTF";700;21;"Buchungsstapel";13;20260518;;"";"OpenBilanz";"";;;20260101;4;' +
      '20260101;20261231;;;1;;0;"EUR"',
    'Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;' +
      'WKZ Basis-Umsatz;Konto;Gegenkonto;BU-Schluessel;Belegdatum;Belegfeld 1;' +
      'Belegfeld 2;Skonto;Buchungstext',
    '1500,00;S;EUR;;;;1800;4400;40;1503;;;;"Erloes Maerz"',
    '250,50;H;EUR;;;;1800;6310;;1603;;;;"Miete"'
  ].join('\r\n');
  var r = Datev.parse(extf);
  eq(r.buchungen.length, 2, 'zwei Buchungen');
  eq(r.jahr, '2026', 'Jahr aus dem Kopfsatz');
  eq(r.buchungen[0].soll, '1800', 'S-Kennzeichen: Konto ist Soll');
  eq(r.buchungen[0].haben, '4400', 'Gegenkonto ist Haben');
  eq(r.buchungen[0].betrag, 1500, 'Betrag');
  eq(r.buchungen[0].datum, '2026-03-15', 'Belegdatum TTMM + Jahr');
  eq(r.buchungen[1].soll, '6310', 'H-Kennzeichen: Gegenkonto ist Soll');
  eq(r.buchungen[1].haben, '1800', 'Konto ist Haben');
});
/* DATEV-Steuerlogik: Automatikkonten und BU-Schlüssel (Review 16.12.2026, B1/B2). */
var DATEV_KOPF = '"EXTF";700;21;"Buchungsstapel";13;20260518;;"";"X";"";;;20260101;4;' +
  '20260101;20261231;;;1;;0;"EUR"';
var DATEV_SPALTEN = 'Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;' +
  'WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;' +
  'Belegfeld 2;Skonto;Buchungstext';
function datevStapel(zeilen) { return [DATEV_KOPF, DATEV_SPALTEN].concat(zeilen).join('\r\n'); }
test('DATEV-Import: Automatikkonto ohne BU teilt brutto in Netto und USt', function () {
  var r = Datev.parse(datevStapel(['1190,00;S;EUR;;;;1800;4400;;1503;;;;"Erlös"']));
  ok(!r.fehler, r.fehler);
  eq(r.buchungen.length, 2, 'Netto- und Steuerbuchung');
  eq(r.buchungen[0].soll, '1800'); eq(r.buchungen[0].haben, '4400'); eq(r.buchungen[0].betrag, 1000, 'netto');
  eq(r.buchungen[1].soll, '1800'); eq(r.buchungen[1].haben, '3806'); eq(r.buchungen[1].betrag, 190, 'USt');
  eq(r.gruppen[0], r.gruppen[1], 'gleiche Quellzeile'); eq(r.gruppen[0], 3, 'Zeilennummer');
  // 7 % und Erlösschmälerung im Soll (Steuer mindert 3801)
  var s = Datev.parse(datevStapel(['107,00;H;EUR;;;;1800;4710;;1503;;;;"Rückgabe"']));
  eq(s.buchungen[0].soll, '4710'); eq(s.buchungen[0].betrag, 100);
  eq(s.buchungen[1].soll, '3801'); eq(s.buchungen[1].haben, '1800'); eq(s.buchungen[1].betrag, 7);
  // BU 40 hebt die Automatik auf
  var t = Datev.parse(datevStapel(['1000,00;S;EUR;;;;1800;4400;40;1503;;;;"netto"']));
  eq(t.buchungen.length, 1); eq(t.buchungen[0].betrag, 1000);
});
test('DATEV-Import: BU-Schlüssel 9/3 teilen am Gegenkonto, unbekannte BU und Fremdwährung abgelehnt', function () {
  var r = Datev.parse(datevStapel(['119,00;H;EUR;;;;1800;6300;9;1603;;;;"Kauf"']));
  eq(r.buchungen.length, 2);
  eq(r.buchungen[0].soll, '6300'); eq(r.buchungen[0].haben, '1800'); eq(r.buchungen[0].betrag, 100);
  eq(r.buchungen[1].soll, '1406'); eq(r.buchungen[1].haben, '1800'); eq(r.buchungen[1].betrag, 19);
  // Konto = Aufwand, Gegenkonto = Bank: Steuer am Aufwandskonto
  var u = Datev.parse(datevStapel(['119,00;S;EUR;;;;6300;1800;9;1603;;;;"Kauf"']));
  eq(u.buchungen[0].soll, '6300'); eq(u.buchungen[1].soll, '1406'); eq(u.buchungen[1].haben, '1800');
  ok(/BU-Schlüssel 94/.test(Datev.parse(datevStapel(['10;S;EUR;;;;1800;6300;94;1603;;;;x'])).fehler), 'unbekannte BU');
  ok(/BU-Schlüssel 3 auf dem Automatikkonto/.test(Datev.parse(datevStapel(['10;S;EUR;;;;1800;4400;3;1603;;;;x'])).fehler));
  ok(/Fremdwährung/.test(Datev.parse(datevStapel(['10;S;USD;;;;1800;6300;;1603;;;;x'])).fehler), 'USD');
  ok(/Fremdwährung/.test(Datev.parse(datevStapel(['10;S;EUR;1,1;11;EUR;1800;6300;;1603;;;;x'])).fehler), 'Kurs');
  ok(/nicht unterstützt/.test(Datev.parse(datevStapel(['10;S;EUR;;;;1800;5425;;1603;;;;x'])).fehler), 'ig. Erwerb');
  ok(/nicht unterstützt/.test(Datev.parse(datevStapel(['10;S;EUR;;;;1800;4340;;1603;;;;x'])).fehler), '16 %');
});
test('DATEV-Import: Windows-1252-Datei wird dekodiert, unlesbarer Kopf abgelehnt statt BU still ignoriert', function () {
  // BU 40 auf dem Automatikkonto 4400: darf NICHT erneut in Netto + USt geteilt werden
  var text = datevStapel(['1000,00;S;EUR;;;;1800;4400;40;1503;;;;"Erlös Müller"']);
  var bytes = Uint8Array.from(text, function (c) { return c.charCodeAt(0); }); // Latin-1 = Windows-1252 hier
  var r = Datev.parse(Datev.dekodiere(bytes));
  ok(!r.fehler, r.fehler);
  eq(r.buchungen.length, 1, 'BU 40 erkannt: keine zweite Steuerbuchung');
  eq(r.buchungen[0].text, 'Erlös Müller', 'Umlaut im Buchungstext');
  // als UTF-8 gelesen (FileReader-Standard): Ersatzzeichen im Kopf -> Ablehnung
  var falsch = Datev.parse(new TextDecoder('utf-8').decode(bytes));
  ok(falsch.fehler && /Zeichenkodierung/.test(falsch.fehler), 'unlesbarer Kopf abgelehnt');
  // UTF-8-Datei (mit BOM) unverändert
  var utf8 = Datev.dekodiere(new TextEncoder().encode('\ufeff' + text));
  eq(Datev.parse(utf8).buchungen.length, 1, 'UTF-8 mit BOM');
});
test('DATEV-Import: BU-Umsatzsteuersatz muss zum Satz des Erlöskontos in der UStVA passen', function () {
  // BU 2 (7 %) auf 4000 (UStVA: 19 %) würde 19 % statt 7 % melden
  var r = Datev.parse(datevStapel(['107,00;S;EUR;;;;1800;4000;2;1503;;;;"Erlös 7 %"']));
  ok(r.fehler && /BU-Schlüssel 2/.test(r.fehler) && /4000/.test(r.fehler), 'BU 2 auf 4000 abgelehnt: ' + r.fehler);
  // BU 3 auf einem Ertragskonto ohne Satzzuordnung: Steuer fehlte in der UStVA
  ok(/BU-Schlüssel 3/.test(Datev.parse(datevStapel(['119,00;S;EUR;;;;1800;4830;3;1503;;;;x'])).fehler),
     'BU 3 auf Konto ohne Satzzuordnung abgelehnt');
  // passende Kombination: BU 3 auf 4000 -> UStVA meldet 19 % aus 100 EUR
  var ok19 = Datev.parse(datevStapel(['119,00;S;EUR;;;;1800;4000;3;1503;;;;"Erlös 19 %"']));
  ok(!ok19.fehler, ok19.fehler);
  var u = Ustva.berechne(ok19.buchungen, null, null);
  eq(u.kz81, 100, 'Kz 81'); eq(u.kz83, 19, 'Zahllast 19 %');
  // eigenes Konto folgt seiner Vorlage
  SKR04.setEigene([{ nr: '4350', name: 'Erlöse Bücher', vorlage: '4300' }]);
  try {
    var e = Datev.parse(datevStapel(['107,00;S;EUR;;;;1800;4350;2;1503;;;;x']));
    ok(!e.fehler, e.fehler);
  } finally { SKR04.setEigene([]); }
});
/* Automatikkonten nach dem amtlichen DATEV-SKR04 „Gültig für 2026“ (AM/AV), nicht nach dem Kontonamen. */
test('DATEV: Automatikkonten nach amtlicher SKR04-2026-Liste samt Kontenbereichen', function () {
  eq(JSON.stringify(Datev.automatik('4400')), '{"art":"USt","satz":19}', '4400 unverändert');
  eq(JSON.stringify(Datev.automatik('4409')), '{"art":"USt","satz":19}', 'Bereich AM 4400-09');
  eq(Datev.automatik('4450'), null, 'außerhalb des Bereichs');
  eq(JSON.stringify(Datev.automatik('4125')), '{"art":"USt","satz":0}', 'steuerfreie ig. Lieferung');
  eq(JSON.stringify(Datev.automatik('4730')), '{"art":"USt","satz":null}', 'Sammelkonto ohne Satz');
  eq(JSON.stringify(Datev.automatik('5730')), '{"art":"VSt","satz":null}', 'Sammelkonto ohne Satz');
  ['5166', '5167', '5435', '5940', '5943', '5945', '5425'].forEach(function (nr) {
    eq(Datev.automatik(nr) && Datev.automatik(nr).art, 'kombi', nr + ' Kombikonto');
  });
  // Reservierte Altkonten (R) mit Steuersatz im Namen sind 2026 keine Automatikkonten.
  ['4566', '5726', '3271'].forEach(function (nr) { eq(Datev.automatik(nr), null, nr + ' reserviert'); });
  eq(Datev.automatik('6300'), null, 'kein Automatikkonto');
});
test('DATEV-Import: Kombikonten, Sammelkonten und steuerfreie Automatikkonten', function () {
  // ig. Erwerb ohne Vorsteuer und 19 % USt: die Erwerbsteuer darf nicht still verloren gehen
  var k = Datev.parse(datevStapel(['100,00;H;EUR;;;;1800;5167;;1603;;;;"ig. Erwerb"']));
  ok(k.fehler && /5167/.test(k.fehler) && /nicht unterstützt/.test(k.fehler) && /BU-Schlüssel 40/.test(k.fehler),
     '5167 abgelehnt: ' + k.fehler);
  ['5435', '5945'].forEach(function (nr) {
    ok(/nicht unterstützt/.test(Datev.parse(datevStapel(['10,00;H;EUR;;;;1800;' + nr + ';;1603;;;;x'])).fehler), nr);
  });
  // Sammelkonto ohne Satz: nur mit BU 40
  var s = Datev.parse(datevStapel(['20,00;H;EUR;;;;1200;4730;;1603;;;;"Skonto"']));
  ok(s.fehler && /4730/.test(s.fehler) && /Steuersatz/.test(s.fehler), '4730 ohne BU abgelehnt: ' + s.fehler);
  ok(/5730/.test(Datev.parse(datevStapel(['20,00;S;EUR;;;;3300;5730;;1603;;;;x'])).fehler), '5730 ohne BU abgelehnt');
  var s40 = Datev.parse(datevStapel(['20,00;H;EUR;;;;1200;4730;40;1603;;;;"Skonto"']));
  ok(!s40.fehler, s40.fehler); eq(s40.buchungen.length, 1, '4730 mit BU 40');
  // steuerfreie Erlöse: Automatikkonto ohne Steuer -> nicht geteilt
  var f = Datev.parse(datevStapel(['1000,00;S;EUR;;;;1200;4100;;1503;;;;"Miete steuerfrei"']));
  ok(!f.fehler, f.fehler); eq(f.buchungen.length, 1, '4100 nicht geteilt'); eq(f.buchungen[0].betrag, 1000);
  eq(f.buchungen[0].haben, '4100');
  // eigenes Konto im amtlichen Bereich AM 4300-09 ist ein Automatikkonto
  SKR04.setEigene([{ nr: '4301', name: 'Erlöse Bücher', vorlage: '4300' }]);
  try {
    var e = Datev.parse(datevStapel(['107,00;S;EUR;;;;1800;4301;;1503;;;;x']));
    ok(!e.fehler, e.fehler); eq(e.buchungen.length, 2); eq(e.buchungen[1].haben, '3801'); eq(e.buchungen[1].betrag, 7);
    ok(/Automatikkonto 4301/.test(Datev.parse(datevStapel(['107,00;S;EUR;;;;1800;4301;2;1503;;;;x'])).fehler),
       'BU 2 auf Automatikkonto 4301 abgelehnt');
  } finally { SKR04.setEigene([]); }
  // 4400 bleibt wie bisher
  eq(Datev.parse(datevStapel(['1190,00;S;EUR;;;;1800;4400;;1503;;;;x'])).buchungen.length, 2, '4400 geteilt');
});
test('DATEV-Import: eigenes Konto im Automatikbereich mit Vorlage anderen Satzes wird abgelehnt', function () {
  // 4301 liegt in AM 4300-09 (DATEV: 7 %), die Vorlage 4400 meldet die UStVA mit 19 %
  var eig = [{ nr: '4301', name: 'Erlöse Sonder', vorlage: '4400', seite: 'ERTRAG', kat: 'umsatz' },
             { nr: '4101', name: 'Erlöse frei', vorlage: '4400', seite: 'ERTRAG', kat: 'umsatz' },
             { nr: '4302', name: 'Erlöse Bücher', vorlage: '4300', seite: 'ERTRAG', kat: 'umsatz' }];
  SKR04.setEigene(eig);
  try {
    var r = Datev.parse(datevStapel(['107,00;S;EUR;;;;1800;4301;;1503;;;;x']));
    ok(r.fehler && /4301/.test(r.fehler) && /Vorlage 4400/.test(r.fehler) && /19 %/.test(r.fehler),
       '4301 mit Vorlage 4400 abgelehnt: ' + r.fehler);
    // Gegenrichtung (Konto/Gegenkonto vertauscht) ebenso
    ok(/4301/.test(Datev.parse(datevStapel(['107,00;H;EUR;;;;4301;1800;;1503;;;;x'])).fehler || ''),
       '4301 als Konto abgelehnt');
    // steuerfreier Bereich 4100-04, Vorlage mit 19 %: ebenfalls Widerspruch
    ok(/4101/.test(Datev.parse(datevStapel(['100,00;S;EUR;;;;1800;4101;;1503;;;;x'])).fehler || ''),
       '4101 mit Vorlage 4400 abgelehnt');
    // gleicher Satz: weiter geteilt; die UStVA meldet dieselbe Steuer
    var g = Datev.parse(datevStapel(['107,00;S;EUR;;;;1800;4302;;1503;;;;x']));
    ok(!g.fehler, g.fehler); eq(g.buchungen.length, 2); eq(g.buchungen[1].betrag, 7);
    var u = Ustva.berechne(g.buchungen, null, null, { eigeneKonten: eig });
    eq(u.kz86, 100, 'Kz 86'); eq(u.ustBerechnet, u.ustGebucht, 'UStVA = gebuchte Steuer');
    // mit BU 40 bucht DATEV keine Steuer: zulässig
    var b40 = Datev.parse(datevStapel(['100,00;S;EUR;;;;1800;4301;40;1503;;;;x']));
    ok(!b40.fehler, b40.fehler); eq(b40.buchungen.length, 1);
  } finally { SKR04.setEigene([]); }
});
test('DATEV: Skonti auf § 13b- und steuerfreie ig. Umsätze sind steuerfreie Automatikkonten', function () {
  // 4738/4741/4742: Empfänger schuldet die Steuer; 4743: steuerfreie ig. Lieferung (UStVA Kz 41)
  ['4738', '4741', '4742', '4743'].forEach(function (nr) {
    eq(JSON.stringify(Datev.automatik(nr)), '{"art":"USt","satz":0}', nr + ' Satz 0');
    var r = Datev.parse(datevStapel(['20,00;H;EUR;;;;1200;' + nr + ';;1603;;;;"Skonto"']));
    ok(!r.fehler, nr + ': ' + r.fehler);
    eq(r.buchungen.length, 1, nr + ' nicht geteilt'); eq(r.buchungen[0].betrag, 20);
    eq(r.buchungen[0].soll, nr, nr + ' im Soll');
    var a = { gjVon: '2026-01-01', gjBis: '2026-12-31', buchungen: [
      { datum: '2026-03-16', soll: nr, haben: '1200', betrag: 20, text: 'Skonto' } ] };
    eq(Datev.splitCsv(Datev.erzeuge(a, {}).replace(/^\ufeff/, '').split('\r\n')[2])[8], '', nr + ' Export ohne BU');
  });
  // 4743 mindert in der UStVA die steuerfreien ig. Lieferungen
  var u = Ustva.berechne([{ datum: '2026-03-15', soll: '1200', haben: '4125', betrag: 1000 },
    { datum: '2026-03-16', soll: '4743', haben: '1200', betrag: 20 }], null, null);
  eq(u.kz41, 980, 'Kz 41 nach Skonto');
  // echte Sammelkonten ohne bestimmbaren Satz bleiben gesperrt
  ['4730', '4745'].forEach(function (nr) {
    eq(Datev.automatik(nr).satz, null, nr + ' ohne Satz');
    ok(/Steuersatz/.test(Datev.parse(datevStapel(['20,00;H;EUR;;;;1200;' + nr + ';;1603;;;;x'])).fehler || ''),
       nr + ' ohne BU abgelehnt');
  });
});
test('DATEV-Export: BU 40 auf allen Automatikkonten mit Steuer, nicht auf steuerfreien', function () {
  var a = { gjVon: '2026-01-01', gjBis: '2026-12-31', buchungen: [
    { datum: '2026-03-15', soll: '4730', haben: '1200', betrag: 20, text: 'Skonto' },
    { datum: '2026-03-15', soll: '3300', haben: '5730', betrag: 10, text: 'Skonto' },
    { datum: '2026-03-15', soll: '5167', haben: '3300', betrag: 100, text: 'ig. Erwerb' },
    { datum: '2026-03-15', soll: '1200', haben: '4125', betrag: 500, text: 'ig. Lieferung' },
    { datum: '2026-03-15', soll: '1200', haben: '4400', betrag: 100, text: 'Erlös' } ] };
  var zeilen = Datev.erzeuge(a, {}).replace(/^﻿/, '').split('\r\n');
  eq(Datev.splitCsv(zeilen[2])[8], '40', '4730 mit BU 40');
  eq(Datev.splitCsv(zeilen[3])[8], '40', '5730 mit BU 40');
  eq(Datev.splitCsv(zeilen[4])[8], '40', '5167 mit BU 40');
  eq(Datev.splitCsv(zeilen[5])[8], '', '4125 steuerfrei ohne BU');
  eq(Datev.splitCsv(zeilen[6])[8], '40', '4400 mit BU 40');
  var r = Datev.parse(Datev.erzeuge(a, {}));
  ok(!r.fehler, r.fehler); eq(r.buchungen.length, 5, 'Rückimport ohne zusätzliche Steuerbuchungen');
});
test('DATEV-Import: Debitoren/Kreditoren auf 1200/3300 mit Hinweis, führende Nullen ergänzt', function () {
  var r = Datev.parse(datevStapel(['1190,00;S;EUR;;;;10000;4400;40;1503;;;;"AR 1"',
    '500,00;H;EUR;;;;70001;6300;40;1603;;;;"ER 7"', '300,00;S;EUR;;;;420;1800;;1603;;;;"PC"']));
  ok(!r.fehler, r.fehler);
  eq(r.buchungen[0].soll, '1200', 'Debitor'); eq(r.buchungen[1].haben, '3300', 'Kreditor');
  eq(r.buchungen[2].soll, '0420', 'Sachkonto mit führender Null');
  eq(r.hinweise.length, 2);
  ok(/Debitor 10000/.test(r.hinweise[0]) && /Kreditor 70001/.test(r.hinweise[1]));
  ok(SKR04.kontoFinden(r.buchungen[0].soll) && SKR04.kontoFinden(r.buchungen[1].haben), 'Konten im Rahmen');
});
test('DATEV-Export: BU 40 auf Automatikkonten, Rückimport ohne Doppelsteuer', function () {
  var a = { gjVon: '2026-01-01', gjBis: '2026-12-31', buchungen: [
    { datum: '2026-03-15', soll: '1200', haben: '4400', betrag: 1000, text: 'Netto' },
    { datum: '2026-03-15', soll: '1200', haben: '3806', betrag: 190, text: 'USt' },
    { datum: '2026-03-16', soll: '6300', haben: '1800', betrag: 50, text: 'Büro' } ] };
  var zeilen = Datev.erzeuge(a, {}).replace(/^﻿/, '').split('\r\n');
  eq(Datev.splitCsv(zeilen[2])[8], '40', '4400 mit BU 40');
  eq(Datev.splitCsv(zeilen[3])[8], '', '3806 ohne BU');
  eq(Datev.splitCsv(zeilen[4])[8], '', '6300 ohne BU');
  var r = Datev.parse(Datev.erzeuge(a, {}));
  eq(r.buchungen.length, 3, 'keine zusätzliche Steuerbuchung');
  eq(r.buchungen[0].betrag, 1000);
});
test('DATEV: meldet Fehler ohne EXTF-Kopfzeile', function () {
  ok(Datev.parse('a;b;c\n1;2;3').fehler, 'Fehler ohne EXTF-Kopf');
});
test('DATEV-Export: erzeugt EXTF-Buchungsstapel mit Kopf und Buchungszeile', function () {
  var a = { bezeichnung: 'JA 2026', gjVon: '2026-01-01', gjBis: '2026-12-31',
    buchungen: [ { datum: '2026-03-15', soll: '1800', haben: '4400',
      betrag: 1190, text: 'Erlös' } ] };
  var extf = Datev.erzeuge(a, {});
  var zeilen = extf.replace(/^﻿/, '').replace(/\r\n$/, '').split('\r\n');
  eq(zeilen.length, 3, 'Kopfsatz + Spaltenzeile + 1 Buchungszeile');
  ok(zeilen[0].indexOf('"EXTF"') === 0, 'EXTF-Kopfsatz');
  ok(zeilen[2].indexOf('1190,00') >= 0, 'Betrag mit Dezimalkomma');
  ok(zeilen[2].indexOf('1503') >= 0, 'Belegdatum als TTMM');
});
test('DATEV-Export: Rückimport ergibt dieselbe Buchung (Roundtrip)', function () {
  var a = { bezeichnung: 'JA 2026', gjVon: '2026-01-01', gjBis: '2026-12-31',
    buchungen: [ { datum: '2026-03-15', soll: '1800', haben: '4400',
      betrag: 1190, text: 'Erlös' } ] };
  var r = Datev.parse(Datev.erzeuge(a, {}));
  ok(!r.fehler, 'erzeugter Stapel ist wieder einlesbar');
  eq(r.buchungen.length, 1, 'eine Buchung');
  eq(r.buchungen[0].soll, '1800', 'Soll-Konto erhalten');
  eq(r.buchungen[0].haben, '4400', 'Haben-Konto erhalten');
  eq(r.buchungen[0].betrag, 1190, 'Betrag erhalten');
  eq(r.buchungen[0].datum, '2026-03-15', 'Belegdatum erhalten');
});
test('DATEV-Export meldet fehlendes Belegdatum statt Ersatzdatum',function(){
  var problem = false;
  try { Datev.erzeuge({gjVon:'2026-01-01',gjBis:'2026-12-31',buchungen:[{betrag:500,soll:'1800',haben:'4400'}]},{}); }
  catch(e) { problem = /Buchung 1/.test(e.message); }
  ok(problem);
});

/* ---- Journal-Export CSV / JSON --------------------------------------- */
test('Journal-Export: CSV mit Kopfzeile und einer Zeile je Buchung', function () {
  var a = { buchungen: [
    { datum: '2026-03-01', soll: '1800', haben: '4400', betrag: 1190, text: 'Erlös', fest: true },
    { datum: '2026-03-05', soll: '6300', haben: '1800', betrag: 50, text: 'Büro' }
  ] };
  var zeilen = JournalExport.csv(a).replace(/^﻿/, '').replace(/\r\n$/, '').split('\r\n');
  eq(zeilen.length, 3, 'Kopfzeile + 2 Buchungen');
  eq(zeilen[0], 'Datum;Soll;Haben;Betrag;Text;Festgeschrieben', 'Kopfzeile');
  ok(zeilen[1].indexOf('1190,00') >= 0, 'Betrag mit Dezimalkomma');
  ok(zeilen[1].indexOf(';ja') >= 0 && zeilen[2].indexOf(';nein') >= 0, 'Festschreibungs-Spalte');
});
test('Journal-Export: JSON ist gültig und enthält die Buchungen', function () {
  var a = { id: 'A-1', bezeichnung: 'JA 2026', buchungen: [
    { datum: '2026-03-01', soll: '1800', haben: '4400', betrag: 100, text: 'x' }
  ] };
  var o = JSON.parse(JournalExport.json(a));
  eq(o.format, 'openbilanz-journal', 'Format-Kennung');
  eq(o.buchungen.length, 1, 'eine Buchung');
  eq(o.buchungen[0].betrag, 100, 'Betrag');
  eq(o.buchungen[0].festgeschrieben, false, 'Festschreibungs-Flag');
});
/* ---- GDPdU-Export ---------------------------------------------------- */
test('GDPdU-Export: CSV-Datenzeilen und beschreibende index.xml', function () {
  var a = { bezeichnung: 'JA 2026', gjVon: '2026-01-01', gjBis: '2026-12-31',
    buchungen: [ { datum: '2026-03-01', soll: '1800', haben: '4400',
      betrag: 1190, text: 'Erlös' } ] };
  var g = Gdpdu.erzeuge(a, { name: 'Test GmbH', ort: 'Berlin' });
  var zeilen = g.csv.replace(/\r\n$/, '').split('\r\n');
  eq(zeilen.length, 1, 'eine Datenzeile (ohne Kopf - Spalten beschreibt index.xml)');
  ok(zeilen[0].indexOf('1190,00') >= 0, 'Betrag mit Dezimalkomma');
  ok(g.indexXml.indexOf('<!DOCTYPE DataSet') >= 0, 'GDPdU-DTD referenziert');
  ok(g.indexXml.indexOf('<VariableColumn>') >= 0, 'Spaltenbeschreibung enthalten');
  ok(g.indexXml.indexOf(g.csvDateiname) >= 0, 'index.xml verweist auf die CSV-Datei');
});

test('GDPdU-Export: index.xml entspricht der Beschreibungsstandard-DTD (URL, VariableLength)', function () {
  var g = Gdpdu.erzeuge({ bezeichnung: 'JA 2026', gjVon: '2026-01-01', gjBis: '2026-12-31',
    buchungen: [{ datum: '2026-03-01', soll: '1800', haben: '4400', betrag: 1, text: 'a & b' }] }, { name: 'T & Co', ort: 'X' });
  ok(g.indexXml.indexOf('<URL>' + g.csvDateiname + '</URL>') > 0, 'URL als Text');
  ok(g.indexXml.indexOf('<File>') < 0, 'kein File-Element');
  ok(g.indexXml.indexOf('<VariableLength>') > 0 && g.indexXml.indexOf('Variable-Length') < 0, 'VariableLength');
  // Validierung mit xmllint gegen die Elementstruktur des Standards (gdpdu-01-09-2004.dtd)
  var cp = require('child_process'), fs = require('fs'), os = require('os'), p = require('path');
  try { cp.execFileSync('xmllint', ['--version'], { stdio: 'ignore' }); } catch (e) { return; }
  var dir = fs.mkdtempSync(p.join(os.tmpdir(), 'gdpdu-'));
  var pc = 'Version Name Location Comment URL Description Format From To DecimalSymbol ' +
    'DigitGroupingSymbol ColumnDelimiter RecordDelimiter TextEncapsulator Accuracy';
  fs.writeFileSync(p.join(dir, 'gdpdu-01-09-2004.dtd'), [
    '<!ELEMENT DataSet (Version, DataSupplier?, Media+)>',
    '<!ELEMENT DataSupplier (Name, Location, Comment)>',
    '<!ELEMENT Media (Name, Table*)>',
    '<!ELEMENT Table (URL, Name?, Description?, Validity?, (UTF8|ANSI|Macintosh|OEM|UTF16|UTF7)?, ' +
      '(DecimalSymbol, DigitGroupingSymbol)?, (VariableLength|FixedLength))>',
    '<!ELEMENT Validity (Range, Format?)>', '<!ELEMENT Range (From, To?)>',
    '<!ELEMENT UTF8 EMPTY>', '<!ELEMENT ANSI EMPTY>', '<!ELEMENT Macintosh EMPTY>', '<!ELEMENT OEM EMPTY>',
    '<!ELEMENT UTF16 EMPTY>', '<!ELEMENT UTF7 EMPTY>', '<!ELEMENT FixedLength ANY>',
    '<!ELEMENT VariableLength (ColumnDelimiter?, RecordDelimiter?, TextEncapsulator?, VariableColumn+)>',
    '<!ELEMENT VariableColumn (Name, Description?, (Numeric|AlphaNumeric|Date))>',
    '<!ELEMENT AlphaNumeric EMPTY>', '<!ELEMENT Numeric (Accuracy?)>', '<!ELEMENT Date (Format)>'
  ].concat(pc.split(' ').map(function (t) { return '<!ELEMENT ' + t + ' (#PCDATA)>'; })).join('\n'));
  fs.writeFileSync(p.join(dir, 'index.xml'), g.indexXml);
  try { cp.execFileSync('xmllint', ['--noout', '--valid', p.join(dir, 'index.xml')], { stdio: 'pipe' }); }
  catch (e) { throw new Error('index.xml nicht DTD-konform: ' + String(e.stderr || e.message).slice(0, 400)); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
/* ---- Prüfkette (Integrität festgeschriebener Buchungen) -------------- */
test('Prüfkette: SHA-256 stimmt mit den FIPS-180-4-Testvektoren', function () {
  eq(Pruefkette.sha256('abc'),
     'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256("abc")');
  eq(Pruefkette.sha256(''),
     'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'SHA-256("")');
});
test('Prüfkette: verkettet festgeschriebene Buchungen und prüft sie', function () {
  var bu = [
    { id: 'B-1', datum: '2026-01-10', soll: '1800', haben: '4400', betrag: 1190, text: 'a', fest: true },
    { id: 'B-2', datum: '2026-01-12', soll: '6300', haben: '1800', betrag: 50, text: 'b', fest: true },
    { id: 'B-3', datum: '2026-01-15', soll: '1800', haben: '4400', betrag: 200, text: 'c' }
  ];
  Pruefkette.fortschreiben(bu);
  ok(bu[0].hash && bu[1].hash, 'festgeschriebene Buchungen erhalten einen Hash');
  ok(!bu[2].hash, 'nicht festgeschriebene Buchung bleibt ohne Hash');
  var r = Pruefkette.pruefe(bu);
  eq(r.ok, true, 'Kette intakt');
  eq(r.anzahl, 2, 'zwei verkettete Buchungen');
});
test('Prüfkette: erkennt nachträgliche Änderung einer Buchung', function () {
  var bu = [
    { id: 'B-1', datum: '2026-01-10', soll: '1800', haben: '4400', betrag: 1190, text: 'a', fest: true },
    { id: 'B-2', datum: '2026-01-12', soll: '6300', haben: '1800', betrag: 50, text: 'b', fest: true }
  ];
  Pruefkette.fortschreiben(bu);
  bu[0].betrag = 9999;   // Manipulation nach der Festschreibung
  var r = Pruefkette.pruefe(bu);
  eq(r.ok, false, 'Manipulation erkannt');
  eq(r.bruchId, 'B-1', 'die gebrochene Buchung wird benannt');
});
test('Prüfkette: spätere Festschreibung verlängert die Kette stabil', function () {
  var bu = [
    { id: 'B-1', datum: '2026-01-10', soll: '1800', haben: '4400', betrag: 100, text: 'a', fest: true }
  ];
  Pruefkette.fortschreiben(bu);
  var h1 = bu[0].hash;
  bu.push({ id: 'B-2', datum: '2026-02-01', soll: '1800', haben: '4400', betrag: 200, text: 'b', fest: true });
  Pruefkette.fortschreiben(bu);
  eq(bu[0].hash, h1, 'bestehende Buchung behält ihren Hash');
  eq(Pruefkette.pruefe(bu).ok, true, 'die verlängerte Kette ist intakt');
});
test('Prüfkette: Storno-Markierung bricht die Kette nicht', function () {
  var bu = [
    { id: 'B-1', datum: '2026-01-10', soll: '1800', haben: '4400', betrag: 100, text: 'a', fest: true }
  ];
  Pruefkette.fortschreiben(bu);
  bu[0].storniert = true;   // zulässige Storno-Markierung, kein Inhaltswechsel
  eq(Pruefkette.pruefe(bu).ok, true, 'Storno-Flag zählt nicht zum Buchungsinhalt');
});

test('Prüfkette: Storno-Status aus der Referenz, kein zweites Storno nach Datenänderung', function () {
  function stand() {
    var bu = [
      { id: 'B-1', datum: '2026-01-10', soll: '1800', haben: '4400', betrag: 100, text: 'a', fest: true, storniert: true },
      { id: 'B-2', datum: '2026-01-11', soll: '4400', haben: '1800', betrag: 100, text: 'Storno: a', fest: true, stornoVon: 'B-1' }
    ];
    Pruefkette.fortschreiben(bu);
    return { id: 'A', mandantId: 'm', geaendertAm: '2026-01-12T00:00:00.000Z', buchungen: bu };
  }
  var alt = stand(), neu = JSON.parse(JSON.stringify(alt));
  neu.buchungen[0].storniert = false;   // manipulierte Markierung
  Pruefkette.pruefeStand(alt, neu, 'm');
  eq(neu.buchungen[0].storniert, true, 'Markierung aus stornoVon wiederhergestellt');
  ok(Pruefkette.istStorniert(neu.buchungen, 'B-1') && !Pruefkette.istStorniert(neu.buchungen, 'B-2'), 'istStorniert');
  var doppelt = JSON.parse(JSON.stringify(stand()));
  doppelt.buchungen[0].storniert = false;
  doppelt.buchungen.push({ id: 'B-3', datum: '2026-01-12', soll: '4400', haben: '1800', betrag: 100,
    text: 'Storno: a', stornoVon: 'B-1' });
  var fehler = '';
  try { Pruefkette.pruefeStand(stand(), doppelt, 'm'); } catch (e) { fehler = e.message; }
  ok(/bereits storniert/.test(fehler), 'zweites Storno abgewiesen');
  // offenes Storno gelöscht -> Original wieder offen
  var ohne = { id: 'B', mandantId: 'm', buchungen: [{ id: 'B-1', soll: '1', haben: '2', betrag: 1, storniert: true }] };
  Pruefkette.pruefeStand(null, ohne, 'm');
  eq(ohne.buchungen[0].storniert, false, 'ohne Gegenbuchung nicht storniert');
  // Altfall mit zwei vorhandenen Stornos bleibt speicherbar
  var altfall = stand();
  altfall.buchungen.push({ id: 'B-3', datum: '2026-01-12', soll: '4400', haben: '1800', betrag: 100, stornoVon: 'B-1' });
  Pruefkette.pruefeStand(altfall, JSON.parse(JSON.stringify(altfall)), 'm');
});
test('Prüfkette: Restore-Abgleich schützt Beleg-Hash und Zeitraum wie das Speichern', function () {
  function abschluss() {
    var bu = [{ id: 'B-1', datum: '2026-02-01', soll: '6310', haben: '1800', betrag: 500, text: 'Miete', fest: true }];
    Pruefkette.fortschreiben(bu);
    return { id: 'ja', stichtag: '2026-12-31', gjVon: '2026-01-01', gjBis: '2026-12-31', buchungen: bu };
  }
  var sicherung = abschluss();                       // Sicherung vor der Belegverknüpfung
  var bestand = JSON.parse(JSON.stringify(sicherung));
  bestand.buchungen[0].beleg = { name: 'miete.pdf', sha256: 'ab12' };   // Beleg nach Festschreibung angehängt
  var v = Pruefkette.importVerlust({ abschluesse: [bestand] }, { abschluesse: [sicherung] });
  ok(v.length === 1 && v[0].id === 'B-1' && v[0].grund === 'beleg', 'verlorene Belegverknüpfung erkannt');
  var falsch = JSON.parse(JSON.stringify(bestand));
  falsch.buchungen[0].beleg.sha256 = 'ff00';
  eq(Pruefkette.importVerlust({ abschluesse: [bestand] }, { abschluesse: [falsch] })[0].grund, 'beleg', 'anderer Beleg erkannt');
  var zeitraum = JSON.parse(JSON.stringify(bestand));
  zeitraum.gjBis = '2027-06-30'; zeitraum.stichtag = '2027-06-30';
  eq(Pruefkette.importVerlust({ abschluesse: [bestand] }, { abschluesse: [zeitraum] })[0].grund, 'zeitraum',
    'geänderter Zeitraum des Abschlusses erkannt');
  var kette = JSON.parse(JSON.stringify(bestand));
  kette.buchungen[0].ketteNr = 7;
  eq(Pruefkette.importVerlust({ abschluesse: [bestand] }, { abschluesse: [kette] })[0].grund, 'abweichend', 'Kettenposition');
  eq(Pruefkette.importVerlust({ abschluesse: [bestand] }, { abschluesse: [JSON.parse(JSON.stringify(bestand))] }).length, 0,
    'identische Sicherung ohne Verlust');
  /* Dieselben Fälle weist auch das Speichern ab. */
  [sicherung, falsch, zeitraum].forEach(function (n) {
    var alt = Object.assign(JSON.parse(JSON.stringify(bestand)), { mandantId: 'm', geaendertAm: 'x' });
    var neu = Object.assign(JSON.parse(JSON.stringify(n)), { mandantId: 'm', geaendertAm: 'x' });
    assertNeu.throws(function () { Pruefkette.pruefeStand(alt, neu, 'm'); }, /erhalten bleiben/);
  });
});
test('Journal: Rechnungsbuchungen B-AR-* ohne Einzelstorno, stornierte ohne Knopf', function () {
  var vm = require('vm'), fs = require('fs'), p = require('path');
  var ctx = { Pruefkette: Pruefkette, esc: function (t) { return String(t); } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(p.join(__dirname, '..', 'public', 'ui', 'buchhaltung.js'), 'utf8') +
    '\nthis.Buchhaltung = Buchhaltung;', ctx);
  var a = { buchungen: [
    { id: 'B-AR-1-0', fest: true, soll: '1200', haben: '4400', betrag: 100 },
    { id: 'B-AR-1-1', fest: true, soll: '1200', haben: '3806', betrag: 19 },
    { id: 'B-7', fest: true, soll: '6310', haben: '1800', betrag: 50 },
    { id: 'B-8', fest: true, soll: '6310', haben: '1800', betrag: 60 },
    { id: 'B-9', fest: true, soll: '1800', haben: '6310', betrag: 60, stornoVon: 'B-8' } ] };
  var akt = function (i) { return ctx.Buchhaltung.journalAktion(a, a.buchungen[i], i); };
  ok(akt(0).indexOf('data-storno') < 0 && /Stornorechnung/.test(akt(0)), 'Erlöszeile ohne Einzelstorno');
  ok(akt(1).indexOf('data-storno') < 0, 'USt-Zeile ohne Einzelstorno');
  ok(akt(2).indexOf('data-storno="B-7"') > 0, 'normale Buchung stornierbar');
  ok(/storniert/.test(akt(3)) && akt(3).indexOf('data-storno') < 0, 'storniert aus Referenz, auch ohne Markierung');
  /* Journal-Darstellung: Storno-Referenzen einmal sammeln, nicht je Zeile das
   * ganze Journal durchsuchen (sonst quadratisch bei großen Journalen). */
  var ids = ctx.Buchhaltung.stornierteIds(a.buchungen);
  ok(ids.has('B-8') && !ids.has('B-7') && ids.size === 1, 'stornierte IDs einmal gesammelt');
  var gross = { buchungen: [] }, n;
  for (n = 0; n < 20000; n++) gross.buchungen.push({ id: 'G-' + n, fest: true, soll: '6310', haben: '1800', betrag: 1 });
  gross.buchungen.push({ id: 'G-S', fest: true, soll: '1800', haben: '6310', betrag: 1, stornoVon: 'G-5' });
  var gIds = ctx.Buchhaltung.stornierteIds(gross.buchungen);
  ['some', 'forEach', 'filter', 'find'].forEach(function (f) {
    gross.buchungen[f] = function () { throw Error('Journal je Zeile durchsucht'); };
  });
  var tags = gross.buchungen.map(function (b, i) { return ctx.Buchhaltung.journalAktion(gross, b, i, gIds); });
  ok(/storniert/.test(tags[5]) && tags[6].indexOf('data-storno="G-6"') > 0, 'Zeilen nutzen die gesammelten IDs');
  var quelle = fs.readFileSync(p.join(__dirname, '..', 'public', 'ui', 'buchhaltung.js'), 'utf8');
  ok(/stornierteIds\(a\.buchungen\);[^\n]*\n\s*a\.buchungen\.forEach\(function \(b, i\) \{\s*var aktion = journalAktion\(a, b, i, storniertIds\)/.test(quelle),
    'Journal-Darstellung bildet die Menge einmal vor der Zeilenschleife');
});
/* ---- Bankimport-Kontierungsregeln ------------------------------------ */
test('Bankimport: nutzerdefinierte Kontierungsregel hat Vorrang', function () {
  var regeln = [{ muster: 'Stadtwerke', konto: '6325' }];
  eq(Importe.bankKontoVorschlag('Abschlag STADTWERKE Musterstadt', false, regeln), '6325',
     'Nutzerregel greift (Teilstring, Groß-/Kleinschreibung egal)');
  eq(Importe.bankKontoVorschlag('Miete Büro', false, regeln), '6310',
     'eingebaute Regel greift weiterhin');
  eq(Importe.bankKontoVorschlag('Unbekannter Umsatz', false, regeln), '6300',
     'Rückfall auf sonstige Aufwendungen ohne Treffer');
  eq(Importe.bankKontoVorschlag('Unbekannter Umsatz', true, []), '1200',
     'Rückfall auf Forderungen (Zahlungseingang) bei einem Eingang');
});

/* ---- E-Rechnung (XRechnung / ZUGFeRD) -------------------------------- */
/* Fixture: UBL-XRechnung 3.x (CIUS EN 16931) mit einer Position. */
var FIXTURE_UBL = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"',
  ' xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"',
  ' xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">',
  '<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>',
  '<cbc:ID>RE-2026-0815</cbc:ID>',
  '<cbc:IssueDate>2026-05-12</cbc:IssueDate>',
  '<cac:AccountingSupplierParty><cac:Party>',
  '<cac:PartyLegalEntity><cbc:RegistrationName>Mustermann Beratung GmbH</cbc:RegistrationName></cac:PartyLegalEntity>',
  '</cac:Party></cac:AccountingSupplierParty>',
  '<cac:TaxTotal><cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount></cac:TaxTotal>',
  '<cac:LegalMonetaryTotal>',
  '<cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount>',
  '<cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount>',
  '<cbc:PayableAmount currencyID="EUR">119.00</cbc:PayableAmount>',
  '</cac:LegalMonetaryTotal>',
  '<cac:InvoiceLine>',
  '<cbc:ID>1</cbc:ID>',
  '<cbc:InvoicedQuantity unitCode="HUR">2</cbc:InvoicedQuantity>',
  '<cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>',
  '<cac:Item><cbc:Name>Beratungsleistung</cbc:Name>',
  '<cac:ClassifiedTaxCategory><cbc:Percent>19.00</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item>',
  '<cac:Price><cbc:PriceAmount currencyID="EUR">50.00</cbc:PriceAmount></cac:Price>',
  '</cac:InvoiceLine>',
  '</Invoice>'].join('\n');

/* Fixture: CII Factur-X BASIC, eine Position, Verkäufer mit Umlaut. */
var FIXTURE_CII = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"',
  ' xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"',
  ' xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">',
  '<rsm:ExchangedDocumentContext>',
  '<ram:GuidelineSpecifiedDocumentContextParameter>',
  '<ram:ID>urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:basic</ram:ID>',
  '</ram:GuidelineSpecifiedDocumentContextParameter>',
  '</rsm:ExchangedDocumentContext>',
  '<rsm:ExchangedDocument>',
  '<ram:ID>2026-CII-007</ram:ID>',
  '<ram:IssueDateTime><udt:DateTimeString format="102">20260512</udt:DateTimeString></ram:IssueDateTime>',
  '</rsm:ExchangedDocument>',
  '<rsm:SupplyChainTradeTransaction>',
  '<ram:IncludedSupplyChainTradeLineItem>',
  '<ram:SpecifiedTradeProduct><ram:Name>Schraube M6 x 30</ram:Name></ram:SpecifiedTradeProduct>',
  '<ram:SpecifiedLineTradeAgreement>',
  '<ram:NetPriceProductTradePrice><ram:ChargeAmount>0.10</ram:ChargeAmount></ram:NetPriceProductTradePrice>',
  '</ram:SpecifiedLineTradeAgreement>',
  '<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="H87">100</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>',
  '<ram:SpecifiedLineTradeSettlement>',
  '<ram:ApplicableTradeTax><ram:RateApplicablePercent>19.00</ram:RateApplicablePercent></ram:ApplicableTradeTax>',
  '<ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>10.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>',
  '</ram:SpecifiedLineTradeSettlement>',
  '</ram:IncludedSupplyChainTradeLineItem>',
  '<ram:ApplicableHeaderTradeAgreement>',
  '<ram:SellerTradeParty><ram:Name>Eisenwaren Bäcker GmbH</ram:Name></ram:SellerTradeParty>',
  '</ram:ApplicableHeaderTradeAgreement>',
  '<ram:ApplicableHeaderTradeSettlement>',
  '<ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
  '<ram:TaxBasisTotalAmount>10.00</ram:TaxBasisTotalAmount>',
  '<ram:TaxTotalAmount currencyID="EUR">1.90</ram:TaxTotalAmount>',
  '<ram:GrandTotalAmount>11.90</ram:GrandTotalAmount>',
  '</ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
  '</ram:ApplicableHeaderTradeSettlement>',
  '</rsm:SupplyChainTradeTransaction>',
  '</rsm:CrossIndustryInvoice>'].join('\n');

test('E-Rechnung: UBL-XRechnung 3.x — Header, Profil, Position', function () {
  var r = Importe.parseERechnung(FIXTURE_UBL).rechnung;
  eq(r.nummer, 'RE-2026-0815', 'Rechnungsnummer');
  eq(r.datum, '2026-05-12', 'Rechnungsdatum');
  eq(r.verkaeufer, 'Mustermann Beratung GmbH', 'Verkäufer (Legal Entity)');
  eq(r.netto, 100, 'Netto');
  eq(r.ust, 19, 'USt');
  eq(r.brutto, 119, 'Brutto');
  ok(/XRechnung 3/.test(r.profil), 'Profil als XRechnung 3.x erkannt');
  eq(r.positionen.length, 1, 'eine Position');
  eq(r.positionen[0].bezeichnung, 'Beratungsleistung', 'Positions-Bezeichnung');
  eq(r.positionen[0].menge, 2, 'Menge');
  eq(r.positionen[0].einheit, 'HUR', 'Einheit (Stunden)');
  eq(r.positionen[0].einzelpreis, 50, 'Einzelpreis');
  eq(r.positionen[0].netto, 100, 'Positions-Netto');
  eq(r.positionen[0].ustSatz, 19, 'Steuersatz');
  eq(r.warnungen.length, 0, 'keine Plausi-Warnungen');
});

test('E-Rechnung: CII Factur-X BASIC — Header, Profil, Position, Umlaut', function () {
  var r = Importe.parseERechnung(FIXTURE_CII).rechnung;
  eq(r.nummer, '2026-CII-007', 'Rechnungsnummer');
  eq(r.datum, '2026-05-12', 'Rechnungsdatum');
  eq(r.verkaeufer, 'Eisenwaren Bäcker GmbH', 'Verkäufer mit Umlaut');
  eq(r.netto, 10, 'Netto');
  eq(r.ust, 1.9, 'USt');
  eq(r.brutto, 11.9, 'Brutto');
  ok(/BASIC/.test(r.profil), 'Profil als Factur-X BASIC erkannt');
  eq(r.positionen.length, 1, 'eine Position');
  eq(r.positionen[0].bezeichnung, 'Schraube M6 x 30', 'Positions-Bezeichnung');
  eq(r.positionen[0].menge, 100, 'Menge');
  eq(r.positionen[0].einheit, 'H87', 'Einheit (Stück)');
  eq(r.positionen[0].einzelpreis, 0.1, 'Einzelpreis');
  eq(r.warnungen.length, 0, 'keine Plausi-Warnungen');
});

test('E-Rechnung: Plausi schlägt an, wenn Brutto ≠ Netto + USt', function () {
  /* Brutto absichtlich falsch: 120 statt 119. */
  var xml = FIXTURE_UBL
    .replace('<cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount>',
             '<cbc:TaxInclusiveAmount currencyID="EUR">120.00</cbc:TaxInclusiveAmount>')
    .replace('<cbc:PayableAmount currencyID="EUR">119.00</cbc:PayableAmount>',
             '<cbc:PayableAmount currencyID="EUR">120.00</cbc:PayableAmount>');
  var r = Importe.parseERechnung(xml).rechnung;
  ok(r.warnungen.some(function (w) { return /Brutto/.test(w); }),
     'Brutto-Mismatch-Warnung gesetzt');
});

test('E-Rechnung: kein XML → klare Fehlermeldung', function () {
  var r = Importe.parseERechnung('Das ist kein XML');
  ok(r.fehler && /XML/.test(r.fehler), 'Fehler ausgewiesen');
});

test('E-Rechnung: XML ohne Rechnungsbeträge → Fehlermeldung', function () {
  var r = Importe.parseERechnung('<root><foo>bar</foo></root>');
  ok(r.fehler && /Rechnungsbeträge/.test(r.fehler), 'Fehler wegen fehlender Summen');
});

/* Eingangsrechnung → Buchungssätze (Review 16.12.2026, B3/B4). */
function ublMit(root, extra) {
  return FIXTURE_UBL.replace(/<Invoice /, '<' + root + ' ').replace('</Invoice>', '</' + root + '>')
    .replace('<cbc:ID>RE-2026-0815</cbc:ID>', '<cbc:ID>RE-2026-0815</cbc:ID>' + (extra || ''));
}
test('E-Rechnung: UBL-CreditNote wird als Gutschrift erkannt und umgekehrt gebucht', function () {
  var r = Importe.parseERechnung(ublMit('CreditNote', '<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>')
    .replace(/InvoiceLine/g, 'CreditNoteLine').replace(/InvoicedQuantity/g, 'CreditedQuantity')).rechnung;
  ok(r.gutschrift, 'CreditNote-Root');
  var b = Importe.eRechnungBuchungen(r, { konto: '6300' }).buchungen;
  eq(b.length, 2);
  eq(b[0].soll, '3300'); eq(b[0].haben, '6300'); eq(b[0].betrag, 100, 'Aufwand gemindert');
  eq(b[1].soll, '3300'); eq(b[1].haben, '1406'); eq(b[1].betrag, 19, 'Vorsteuer gemindert');
  ok(Importe.parseERechnung(ublMit('Invoice', '<cbc:InvoiceTypeCode>381</cbc:InvoiceTypeCode>')).rechnung.gutschrift,
    'Typcode 381 im Invoice-Root');
  var cii = Importe.parseERechnung(FIXTURE_CII.replace('<ram:ID>2026-CII-007</ram:ID>',
    '<ram:ID>2026-CII-007</ram:ID><ram:TypeCode>381</ram:TypeCode>')).rechnung;
  ok(cii.gutschrift, 'CII TypeCode 381');
  var normal = Importe.eRechnungBuchungen(Importe.parseERechnung(FIXTURE_UBL).rechnung, { konto: '6300' }).buchungen;
  eq(normal[0].soll, '6300'); eq(normal[1].soll, '1406'); eq(normal[1].haben, '3300');
});
test('E-Rechnung: Fremdwährung, ig. Erwerb und negative Beträge werden abgelehnt', function () {
  ok(/USD/.test(Importe.parseERechnung(ublMit('Invoice', '<cbc:DocumentCurrencyCode>USD</cbc:DocumentCurrencyCode>')).fehler));
  ok(!Importe.parseERechnung(ublMit('Invoice', '<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>')).fehler);
  ok(/CHF/.test(Importe.parseERechnung(FIXTURE_CII.replace('<ram:ApplicableHeaderTradeSettlement>',
    '<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>CHF</ram:InvoiceCurrencyCode>')).fehler));
  ok(/innergemeinschaftlich/.test(Importe.parseERechnung(FIXTURE_UBL.replace('<cbc:Percent>19.00</cbc:Percent>',
    '<cbc:ID>K</cbc:ID><cbc:Percent>0</cbc:Percent>')).fehler));
  ok(/Negative/.test(Importe.parseERechnung(FIXTURE_UBL.replace(/>(100|119|19)\.00</g, '>-$1.00<')).fehler));
});
test('E-Rechnung: Reverse Charge (AE) bucht 1407/3837 mit 19 %', function () {
  var xml = FIXTURE_UBL.replace('<cbc:Percent>19.00</cbc:Percent>', '<cbc:ID>AE</cbc:ID><cbc:Percent>0</cbc:Percent>')
    .replace('<cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount>', '<cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>')
    .replace(/119\.00/g, '100.00');
  var r = Importe.parseERechnung(xml).rechnung;
  ok(r.reverseCharge, 'AE erkannt');
  var e = Importe.eRechnungBuchungen(r, { konto: '6300' });
  eq(e.buchungen.length, 2);
  eq(e.buchungen[0].soll, '6300'); eq(e.buchungen[0].haben, '3300'); eq(e.buchungen[0].betrag, 100);
  eq(e.buchungen[1].soll, '1407'); eq(e.buchungen[1].haben, '3837'); eq(e.buchungen[1].betrag, 19);
  ok(/Kz 46\/47/.test(e.hinweise[0]));
  var k = Importe.eRechnungBuchungen(r, { konto: '6300', kleinunternehmer: true }).buchungen;
  eq(k[1].soll, '6300', '§ 19: § 13b-Steuer als Aufwand'); eq(k[1].haben, '3837');
  ok(/Reverse Charge/.test(Importe.parseERechnung(FIXTURE_UBL.replace('<cbc:Percent>19.00</cbc:Percent>',
    '<cbc:ID>AE</cbc:ID><cbc:Percent>0</cbc:Percent>')).fehler), 'AE mit ausgewiesener USt abgelehnt');
});
test('E-Rechnung: Kleinunternehmer bucht brutto auf Aufwand, Vorsteuer je Satz aus Aufschlüsselung', function () {
  var r = Importe.parseERechnung(FIXTURE_UBL).rechnung;
  var k = Importe.eRechnungBuchungen(r, { konto: '6300', kleinunternehmer: true });
  eq(k.buchungen.length, 1, 'keine Vorsteuer'); eq(k.buchungen[0].betrag, 119); eq(k.buchungen[0].soll, '6300');
  ok(/§ 19/.test(k.hinweise[0]));
  var gemischt = Importe.eRechnungBuchungen({ nummer: 'X', netto: 200, ust: 26, brutto: 226,
    steuern: [{ kategorie: 'S', satz: 19, basis: 100, steuer: 19 }, { kategorie: 'S', satz: 7, basis: 100, steuer: 7 }] },
    { konto: '5400' }).buchungen;
  eq(gemischt.length, 3);
  eq(gemischt[1].soll, '1406'); eq(gemischt[1].betrag, 19);
  eq(gemischt[2].soll, '1401'); eq(gemischt[2].betrag, 7);
});
test('E-Rechnung: Kleinunternehmer bucht den Rechnungsbetrag, nicht den Zahlbetrag nach Vorauszahlung', function () {
  var xml = FIXTURE_UBL.replace('<cbc:PayableAmount currencyID="EUR">119.00</cbc:PayableAmount>',
    '<cbc:PrepaidAmount currencyID="EUR">50.00</cbc:PrepaidAmount>' +
    '<cbc:PayableAmount currencyID="EUR">69.00</cbc:PayableAmount>');
  var r = Importe.parseERechnung(xml).rechnung;
  eq(r.brutto, 119, 'Bruttobetrag = TaxInclusiveAmount');
  eq(r.warnungen.length, 0, 'keine Brutto-Plausi-Warnung wegen Vorauszahlung');
  var k = Importe.eRechnungBuchungen(r, { konto: '6300', kleinunternehmer: true });
  eq(k.buchungen.length, 1); eq(k.buchungen[0].betrag, 119, '§ 19: voller Rechnungsbetrag als Aufwand');
  ok(k.hinweise.some(function (h) { return /Vorauszahlung 50,00/.test(h) && /3300/.test(h); }),
     'Hinweis auf auszugleichende Anzahlung');
  var n = Importe.eRechnungBuchungen(r, { konto: '6300' });
  ok(n.hinweise.some(function (h) { return /Zahlbetrag/.test(h); }), 'Hinweis auch mit Vorsteuerabzug');
  var cii = Importe.parseERechnung(FIXTURE_CII).rechnung;
  ok(!Importe.eRechnungBuchungen(cii, { konto: '6300' }).hinweise.some(function (h) { return /Zahlbetrag/.test(h); }),
     'ohne Vorauszahlung kein Hinweis');
});
test('E-Rechnung: ZUGFeRD-PDF (deflate-komprimierte CII-XML) wird extrahiert', function () {
  var zlib = require('zlib');
  var compressed = zlib.deflateSync(Buffer.from(FIXTURE_CII, 'utf8'));
  var pre = Buffer.from(
    '%PDF-1.7\n' +
    '1 0 obj\n' +
    '<< /Type /Filespec /F (factur-x.xml) /UF (factur-x.xml) ' +
    '/EF << /F 2 0 R /UF 2 0 R >> /AFRelationship /Source >>\n' +
    'endobj\n' +
    '2 0 obj\n' +
    '<< /Type /EmbeddedFile /Subtype /text#2Fxml /Length ' + compressed.length +
    ' /Filter /FlateDecode >>\nstream\n', 'latin1');
  var post = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
  var pdf = Buffer.concat([pre, compressed, post]);
  return Importe.parseERechnungPdf(pdf).then(function (r) {
    ok(!r.fehler, 'kein Fehler: ' + (r.fehler || ''));
    eq(r.rechnung.nummer, '2026-CII-007', 'Rechnungsnummer aus eingebetteter XML');
    eq(r.rechnung.verkaeufer, 'Eisenwaren Bäcker GmbH', 'Umlaut nach Inflate korrekt');
    ok(/BASIC/.test(r.rechnung.profil), 'Profil aus PDF-Anhang erkannt');
  });
});

test('E-Rechnung: PDF ohne EmbeddedFile → Fehlermeldung', function () {
  var pdf = Buffer.from(
    '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'latin1');
  return Importe.parseERechnungPdf(pdf).then(function (r) {
    ok(r.fehler && /EmbeddedFile|XML/.test(r.fehler), 'Fehler ohne Anhang');
  });
});

test('E-Rechnung: Bytes ohne PDF-Magic → klare Fehlermeldung', function () {
  return Importe.parseERechnungPdf(Buffer.from('Hello, world', 'latin1')).then(function (r) {
    ok(r.fehler && /PDF/.test(r.fehler), 'Fehler wegen fehlender Magic-Bytes');
  });
});

/* ZUGFeRD/Factur-X-Generator (zugferd-pdf.js) — Rundlauf-Test:
 * erzeuge() bettet die übergebene CII-XML als factur-x.xml in ein Hybrid-PDF ein,
 * parseERechnungPdf() extrahiert sie über pdfa3.js wieder und parst sie. Deckt den
 * zuvor komplett ungetesteten Generator ab (Release-Review 2026-06-14, Blocker). */
(function () {
  var ZP = null;
  try { require('pdf-lib'); ZP = require('../public/shared/zugferd-pdf.js'); }
  catch (e) { ZP = null; }
  if (!ZP) { skipDep('ZUGFeRD-PDF: Rundlauf erzeuge()→parseERechnungPdf', 'pdf-lib'); return; }
  test('ZUGFeRD-PDF: erzeuge() bettet CII-XML ein, parseERechnungPdf liest sie zurück (Rundlauf)', function () {
    var rechnung = { nummer: '2026-CII-007', datum: '2026-05-12', netto: 10, ust: 1.9, brutto: 11.9,
      positionen: [{ bezeichnung: 'Schraube M6 x 30', menge: 100, einzelpreis: 0.10 }] };
    var eigene = { name: 'Lindgrün Software GmbH', strasse: 'Karl-Heine-Straße 47',
      plz: '04229', ort: 'Leipzig', ustId: 'DE123456788' };
    return ZP.erzeuge(rechnung, eigene, FIXTURE_CII).then(function (bytes) {
      ok(bytes && bytes.length > 1000, 'Hybrid-PDF erzeugt (' + (bytes ? bytes.length : 0) + ' Bytes)');
      eq(Buffer.from(bytes.slice(0, 5)).toString('latin1'), '%PDF-', 'PDF-Magic vorhanden');
      return Importe.parseERechnungPdf(Buffer.from(bytes)).then(function (r) {
        ok(!r.fehler, 'Rücklesen ohne Fehler: ' + (r.fehler || ''));
        eq(r.rechnung.nummer, '2026-CII-007', 'Rechnungsnummer round-trip aus eingebetteter XML');
        eq(r.rechnung.verkaeufer, 'Eisenwaren Bäcker GmbH', 'Verkäufer round-trip (Umlaut erhalten)');
        eq(r.rechnung.brutto, 11.9, 'Bruttobetrag round-trip');
        ok(/BASIC/.test(r.rechnung.profil || ''), 'Factur-X-BASIC-Profil aus PDF-Anhang erkannt');
      });
    });
  });

  /* steuerHinweisText(): §-14-tauglicher Klartext statt Roh-Enum auf dem
   * SICHTBAREN Beleg (Welle-2-Audit LOW #6). Quelle = dieselbe STEUERLOGIK wie
   * die CII/UBL-XML (eine Quelle der Wahrheit), damit Beleg und eingebettete
   * Rechnung denselben Hinweis tragen. */
  test('ZUGFeRD-PDF: steuerHinweisText zieht §14-Klartext aus der STEUERLOGIK (kein Roh-Enum)', function () {
    Object.keys(XRechnungUBL.STEUERLOGIK).forEach(function (schalter) {
      var aus = ZP.steuerHinweisText(schalter);
      if (schalter === 'NORMAL') {
        eq(aus, '', 'NORMAL → kein Hinweis');
      } else {
        eq(aus, XRechnungUBL.STEUERLOGIK[schalter].hinweis, schalter + ': PDF-Hinweis = XML-Hinweis (eine Quelle)');
        ok(aus.indexOf(schalter) === -1, schalter + ': Roh-Enum-Bezeichner taucht NICHT im Klartext auf');
      }
    });
  });

  test('ZUGFeRD-PDF: steuerHinweisText — leer/NORMAL ohne Hinweis, unbekannter Schalter mit Fallback', function () {
    eq(ZP.steuerHinweisText(''), '', 'leer → kein Hinweis');
    eq(ZP.steuerHinweisText(undefined), '', 'undefined → kein Hinweis');
    eq(ZP.steuerHinweisText('NORMAL'), '', 'NORMAL → kein Hinweis');
    var fb = ZP.steuerHinweisText('UNBEKANNT_XYZ');
    ok(/UNBEKANNT_XYZ/.test(fb) && /siehe XML/.test(fb), 'unbekannt → Roh-Wert + XML-Verweis als Fallback');
  });

  test('ZUGFeRD-PDF: auch der sichtbare Positionsbetrag ist auf 8,08 EUR gerundet', async function() {
    var r = basisRechnung({positionen:[{bezeichnung:'Probe',menge:42.5,einzelpreis:0.19,ustSatz:19}]});
    Object.assign(r, XRechnungUBL.summen(r));
    eq(r.netto,8.08);
    var bytes = await ZP.erzeuge(r,EIGENE_TEST,require('../public/shared/xrechnung-cii.js').render(r,EIGENE_TEST));
    var pdf = await require('pdf-lib').PDFDocument.load(bytes);
    var streams = pdf.getPage(0).node.Contents();
    var text = '';
    for (var i=0; i<streams.size(); i++) {
      var stream = pdf.context.lookup(streams.get(i));
      text += require('zlib').inflateSync(stream.contents).toString('ascii');
    }
    var muster = Buffer.from('8,08 EUR').toString('hex').toUpperCase();
    eq(text.toUpperCase().split(muster).length-1,2,'Position und Nettosumme stimmen überein');
  });
  /* § 14 Abs. 4 Nr. 6 und 8 UStG auf dem sichtbaren Beleg: Steuersatz je
   * Position und je Satz, Leistungszeitraum; lange Rechnungen laufen auf
   * Folgeseiten weiter statt über den Seitenrand hinaus. */
  test('ZUGFeRD-PDF: Seitenumbruch, Steuersatz je Position und Satz, Leistungszeitraum', async function() {
    var pos = [];
    for (var n = 0; n < 70; n++) pos.push({ bezeichnung: 'Position ' + (n + 1), menge: 1, einheit: 'C62',
      einzelpreis: 10, ustSatz: n % 2 ? 7 : 19 });
    var r = basisRechnung({ positionen: pos, leistungsdatum: '',
      leistungszeitraumVon: '2026-04-01', leistungszeitraumBis: '2026-04-30' });
    Object.assign(r, XRechnungUBL.summen(r));
    var PDFLib = require('pdf-lib');
    var pdf = await PDFLib.PDFDocument.load(await ZP.erzeuge(r, EIGENE_TEST, XRechnungCII.render(r, EIGENE_TEST)));
    var seiten = pdf.getPageCount();
    ok(seiten >= 2, 'Folgeseite angelegt (' + seiten + ' Seiten)');
    function seitenText(i) {
      var streams = pdf.getPage(i).node.Contents(), text = '';
      for (var j = 0; j < streams.size(); j++)
        text += require('zlib').inflateSync(pdf.context.lookup(streams.get(j)).contents).toString('latin1');
      return text.toUpperCase();
    }
    function hat(text, s) { return text.indexOf(Buffer.from(s, 'latin1').toString('hex').toUpperCase()) >= 0; }
    var alle = '';
    for (var i = 0; i < seiten; i++) {
      var t = seitenText(i);
      ok(hat(t, 'Seite ' + (i + 1) + ' von ' + seiten), 'Seitenzahl auf Seite ' + (i + 1));
      ok(hat(t, 'Erzeugt mit OpenBilanz'), 'Fußzeile auf Seite ' + (i + 1));
      alle += t;
    }
    ok(hat(seitenText(0), 'Leistungszeitraum: 2026-04-01 bis 2026-04-30'), 'Leistungszeitraum im Kopf');
    ok(hat(alle, 'Position 70'), 'letzte Position gedruckt');
    ok(hat(alle, '19 %') && hat(alle, '7 %'), 'Steuersatz je Position');
    ok(hat(alle, 'USt 7 % auf 350,00 EUR:') && hat(alle, 'USt 19 % auf 350,00 EUR:'), 'Aufschlüsselung je Steuersatz');
    ok(hat(alle, '24,50 EUR') && hat(alle, '66,50 EUR'), 'Steuerbeträge je Satz');
  });
  test('ZUGFeRD-PDF: Stornorechnung mit Titel und Bezug auf das Original', async function() {
    var s = stornoAnwenden(stornoAusgang(), 'RE-2026-0002').s;
    var pdf = await require('pdf-lib').PDFDocument.load(await ZP.erzeuge(s, EIGENE_TEST, XRechnungCII.render(s, EIGENE_TEST)));
    var streams = pdf.getPage(0).node.Contents(), text = '';
    for (var j = 0; j < streams.size(); j++)
      text += require('zlib').inflateSync(pdf.context.lookup(streams.get(j)).contents).toString('latin1');
    function hat(t) { return text.toUpperCase().indexOf(Buffer.from(t, 'latin1').toString('hex').toUpperCase()) >= 0; }
    ok(hat('Stornorechnung'), 'Titel Stornorechnung');
    ok(hat('Rechnung RE-2026-0001 vom 2026-05-20'), 'Bezug auf das Original');
    eq(pdf.getTitle(), 'Stornorechnung RE-2026-0002', 'PDF-Titel');
  });
  test('ZUGFeRD-PDF: erzeuge() mit §13b zeigt KEIN Roh-Enum mehr im sichtbaren PDF-Content', function () {
    var zlib = require('zlib');
    var rechnung = { nummer: '2026-RC-009', datum: '2026-05-12', netto: 100, ust: 0, brutto: 100,
      besonderheit: 'REVERSE_CHARGE_13b',
      kundeSnapshot: { name: 'Kunde GmbH', strasse: 'Gasse 2', plz: '10115', ort: 'Berlin', land: 'DE', ustId: 'DE123456789' },
      positionen: [{ bezeichnung: 'Leistung', menge: 1, einheit: 'C62', einzelpreis: 100, ustSatz: 19 }] };
    var eigene = { name: 'Test GmbH', strasse: 'Weg 1', plz: '04229', ort: 'Leipzig', land: 'DE', ustId: 'DE123456788' };
    return ZP.erzeuge(rechnung, eigene, FIXTURE_CII).then(function (bytes) {
      var buf = Buffer.from(bytes);
      ok(buf.length > 1000, 'Hybrid-PDF erzeugt (' + buf.length + ' Bytes)');
      /* Content-Streams inflaten; reines ASCII-Suchmuster ist encoding-robust
       * (kein Oktal-Escape-/WinAnsi-Problem). Das alte Roh-Enum darf weg sein. */
      var sichtbar = '', idx = 0;
      while (true) {
        var s = buf.indexOf('stream', idx); if (s < 0) break;
        var d = s + 6; if (buf[d] === 0x0d) d++; if (buf[d] === 0x0a) d++;
        var e = buf.indexOf('endstream', d); if (e < 0) break;
        var chunk = buf.slice(d, e);
        try { sichtbar += zlib.inflateSync(chunk).toString('latin1'); }
        catch (_) { try { sichtbar += zlib.inflateRawSync(chunk).toString('latin1'); } catch (_2) {} }
        idx = e + 9;
      }
      ok(sichtbar.indexOf('Steuerlicher Hinweis: REVERSE_CHARGE_13b') === -1,
         'Roh-Enum-Hinweis nicht mehr im sichtbaren PDF-Content');
    });
  });
})();

/* ---- Ausgangsrechnung: XRechnung-UBL-Renderer ------------------------ */
var EIGENE_TEST = {
  name: 'Lindgrün Software GmbH', strasse: 'Karl-Heine-Straße 47',
  plz: '04229', ort: 'Leipzig', land: 'DE',
  ustId: 'DE298765432', hrNummer: 'HRB 38120',
  bank: { iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' }
};
function basisRechnung(over) {
  var r = { nummer: 'RE-2026-0001', datum: '2026-05-20', leistungsdatum: '2026-05-19',
    besonderheit: 'NORMAL', kundeSnapshot: { name: 'Müller & Co. KG',
      strasse: 'Hauptstraße 12', plz: '10115', ort: 'Berlin', land: 'DE',
      ustId: 'DE123456789' },
    positionen: [
      { bezeichnung: 'Beratungsleistung Mai 2026', menge: 16, einheit: 'HUR', einzelpreis: 120, ustSatz: 19 },
      { bezeichnung: 'Lizenz CI-Werkzeug',         menge: 1,  einheit: 'C62', einzelpreis: 49.99, ustSatz: 19 }
    ] };
  if (over) Object.keys(over).forEach(function (k) { r[k] = over[k]; });
  return r;
}

test('Rechnungsprüfung: identische Rundung, gültiger Zeitraum, Beträge und Steuersatz', function(){
  var r=basisRechnung({positionen:[{menge:1,einzelpreis:42.50,ustSatz:19}],netto:42.5,ust:8.08,brutto:50.58});
  var a={gjVon:'2026-01-01',gjBis:'2026-12-31'};
  Ausgangsrechnung.pruefeRechnung(r,a);
  eq(Ausgangsrechnung.buchungenAusRechnung(r,'T')[1].betrag,8.08);
  var assert=require('node:assert/strict');
  assert.throws(function(){Ausgangsrechnung.pruefeRechnung(r,{stichtag:'2025-12-31'});});
  [null,'',0,12,-7].forEach(function(v){
    r.positionen[0].ustSatz=v;
    assert.throws(function(){Ausgangsrechnung.pruefeRechnung(r,a);});
  });
  r.positionen[0].ustSatz=19;
  r.positionen[0].einzelpreis=0;
  assert.throws(function(){Ausgangsrechnung.pruefeRechnung(r,a);});
  r.fest=true;
  assert.throws(function(){Ausgangsrechnung.pruefeVergabe(a,{ausgangsrechnungen:[r]},[{id:'anderer',ausgangsrechnungen:[r]}]);},/vergeben/);
});
/* § 19 / § 14c UStG: Steuerlogik gegen die Stammdaten sperren. Der Schalter
 * reist im ausstellerSnapshot mit, damit auch pruefeVergabe (Speicherpfad)
 * einen USt-Ausweis eines Kleinunternehmers ablehnt. */
test('Rechnungsprüfung: Kleinunternehmer kann keine USt ausweisen (§ 14c UStG)', function(){
  var assert=require('node:assert/strict');
  ok(/§ 14c/.test(Ausgangsrechnung.steuerfallFehler('NORMAL', true)), 'NORMAL bei § 19 gesperrt');
  ok(Ausgangsrechnung.steuerfallFehler('KLEINUNTERNEHMER_19', false), '§ 19 ohne Stammdaten gesperrt');
  eq(Ausgangsrechnung.steuerfallFehler('KLEINUNTERNEHMER_19', true), '', '§ 19 bei Kleinunternehmer ok');
  eq(Ausgangsrechnung.steuerfallFehler('NORMAL', false), '', 'Regelfall ok');
  eq(Ausgangsrechnung.eigeneAusUnternehmen({kleinunternehmer:'ja'}).kleinunternehmer, true, 'Schalter im Snapshot');
  eq(Ausgangsrechnung.eigeneAusUnternehmen({kleinunternehmer:'nein'}).kleinunternehmer, false, 'Regelbesteuerung im Snapshot');
  var a={gjVon:'2026-01-01',gjBis:'2026-12-31'};
  var r=basisRechnung({positionen:[{menge:1,einzelpreis:100,ustSatz:19}],netto:100,ust:19,brutto:119,
    ausstellerSnapshot:{kleinunternehmer:true}});
  assert.throws(function(){Ausgangsrechnung.pruefeRechnung(r,a);},/14c/);
  r.ausstellerSnapshot={kleinunternehmer:false};
  Ausgangsrechnung.pruefeRechnung(r,a);
  delete r.ausstellerSnapshot;
  Ausgangsrechnung.pruefeRechnung(r,a);
});
test('XRechnung: elektronische Adressen von Verkäufer und Käufer',function(){
  var r=basisRechnung(), e=Object.assign({},EIGENE_TEST,{email:'a@example.org',ansprechpartner:'Kontakt Test',telefon:'030 123456'});
  r.kundeSnapshot.email='b@example.org';
  var cii=require('../public/shared/xrechnung-cii.js').render(r,e);
  var ubl=XRechnungUBL.render(r,e);
  ok(cii.includes('<ram:DefinedTradeContact><ram:PersonName>Kontakt Test</ram:PersonName>'));
  ok(cii.includes('<ram:CompleteNumber>030 123456</ram:CompleteNumber>'));
  eq((ubl.match(/<cbc:EndpointID schemeID="EM">/g)||[]).length,2);
  eq((cii.match(/<ram:URIID schemeID="EM">/g)||[]).length,2);
});
test('XRechnung-UBL: Summen aus Positionen berechnen (19 %)', function () {
  var s = XRechnungUBL.summen(basisRechnung());
  eq(s.netto, 1969.99, 'Netto');
  eq(s.ust, 374.30, 'USt');
  eq(s.brutto, 2344.29, 'Brutto');
});

test('XRechnung-UBL: Pflichtcheck — Standardfall ist OK', function () {
  var p = XRechnungUBL.pruefe(basisRechnung(), EIGENE_TEST);
  ok(p.ok, 'OK, Fehler: ' + p.fehler.join('; '));
  eq(p.fehler.length, 0, 'keine Fehler');
});

test('XRechnung-UBL: Pflichtcheck erkennt fehlende Rechnungsnummer', function () {
  var r = basisRechnung(); r.nummer = '';
  var p = XRechnungUBL.pruefe(r, EIGENE_TEST);
  ok(!p.ok, 'Pflichtcheck schlägt an');
  ok(p.fehler.some(function (f) { return /Rechnungsnummer/.test(f); }), 'Nummer-Fehler');
});

test('XRechnung-UBL: Pflichtcheck verlangt USt-ID des Kunden bei §13b', function () {
  var r = basisRechnung(); r.besonderheit = 'REVERSE_CHARGE_13b';
  r.kundeSnapshot.ustId = '';
  var p = XRechnungUBL.pruefe(r, EIGENE_TEST);
  ok(!p.ok, 'Pflichtcheck schlägt an');
  ok(p.fehler.some(function (f) { return /USt-IdNr/.test(f) && /Empfänger/.test(f); }),
     'fordert Empfänger-USt-ID');
});

/* § 14a Abs. 1/3 UStG, BR-IC-02/-12: innergemeinschaftliche Umsätze brauchen
 * die eigene USt-IdNr.; die Lieferung zusätzlich das Lieferland BT-80. */
test('XRechnung: innergemeinschaftlich — eigene USt-IdNr. Pflicht, Lieferland BT-80 ausgegeben', function () {
  var nurStNr = Object.assign({}, EIGENE_TEST, { ustId: '', stNr: '231/123/12345' });
  var kundeFR = { name: 'Dupont SARL', strasse: 'Rue 1', plz: '75001', ort: 'Paris', land: 'FR', ustId: 'FR12345678901' };
  ['INNERGEM_LIEFERUNG', 'INNERGEM_LEISTUNG'].forEach(function (bes) {
    var p = XRechnungUBL.pruefe(basisRechnung({ besonderheit: bes, kundeSnapshot: kundeFR }), nurStNr);
    ok(!p.ok && p.fehler.some(function (f) { return /Eigene USt-IdNr/.test(f); }), bes + ': eigene USt-IdNr. erzwungen');
    ok(XRechnungUBL.pruefe(basisRechnung({ besonderheit: bes, kundeSnapshot: kundeFR }), EIGENE_TEST).ok, bes + ': mit USt-IdNr. ok');
  });
  ok(XRechnungUBL.pruefe(basisRechnung({ besonderheit: 'REVERSE_CHARGE_13b' }), nurStNr).ok, '§ 13b Inland: Steuernummer genügt');
  var inland = XRechnungUBL.pruefe(basisRechnung({ besonderheit: 'INNERGEM_LIEFERUNG' }), EIGENE_TEST);
  ok(!inland.ok && inland.fehler.some(function (f) { return /BT-80/.test(f); }), 'Lieferland DE abgelehnt');
  var r = basisRechnung({ besonderheit: 'INNERGEM_LIEFERUNG', kundeSnapshot: Object.assign({}, kundeFR, { land: 'fr' }) });
  var ubl = XRechnungUBL.render(r, EIGENE_TEST);
  ok(/<\/cac:AccountingCustomerParty><cac:Delivery><cac:DeliveryLocation><cac:Address><cac:Country><cbc:IdentificationCode>FR<\/cbc:IdentificationCode>/.test(ubl),
     'UBL: Delivery mit Lieferland vor PaymentMeans');
  ok(ubl.indexOf('<cac:Delivery>') < ubl.indexOf('<cac:PaymentMeans>'), 'UBL-Reihenfolge');
  var cii = XRechnungCII.render(r, EIGENE_TEST);
  ok(/<ram:ApplicableHeaderTradeDelivery><ram:ShipToTradeParty><ram:PostalTradeAddress><ram:CountryID>FR<\/ram:CountryID><\/ram:PostalTradeAddress><\/ram:ShipToTradeParty><ram:ActualDeliverySupplyChainEvent>/.test(cii),
     'CII: ShipToTradeParty vor ActualDeliverySupplyChainEvent');
  ok(!/<cac:Delivery>/.test(XRechnungUBL.render(basisRechnung(), EIGENE_TEST)), 'Regelfall ohne Delivery-Block');
  ok(!/ShipToTradeParty/.test(XRechnungCII.render(basisRechnung(), EIGENE_TEST)), 'Regelfall ohne ShipToTradeParty');
});

test('XRechnung-UBL: Pflichtcheck verlangt eigene St-Nr ODER USt-ID', function () {
  var e = Object.assign({}, EIGENE_TEST, { ustId: '', stNr: '' });
  var p = XRechnungUBL.pruefe(basisRechnung(), e);
  ok(!p.ok, 'Pflichtcheck schlägt an');
});

test('XRechnung-UBL: Reverse-Charge erzwingt USt = 0 unabhängig von Position', function () {
  var r = basisRechnung(); r.besonderheit = 'REVERSE_CHARGE_13b';
  var s = XRechnungUBL.summen(r);
  eq(s.ust, 0, 'USt = 0');
  eq(s.brutto, s.netto, 'Brutto = Netto');
});

test('XRechnung-UBL: §19 Kleinunternehmer erzwingt USt = 0', function () {
  var r = basisRechnung(); r.besonderheit = 'KLEINUNTERNEHMER_19';
  var s = XRechnungUBL.summen(r);
  eq(s.ust, 0, 'USt = 0');
});

test('XRechnung-UBL: rendert valides UBL und Roundtrip via parseERechnung stimmt', function () {
  var xml = XRechnungUBL.render(basisRechnung(), EIGENE_TEST);
  ok(/CustomizationID>urn:cen\.eu:en16931/.test(xml), 'CustomizationID gesetzt');
  ok(/xrechnung_3\.0/.test(xml), 'XRechnung-3.0-CIUS');
  ok(/<cbc:InvoiceTypeCode>380<\/cbc:InvoiceTypeCode>/.test(xml), 'TypeCode 380');
  var rt = Importe.parseERechnung(xml).rechnung;
  eq(rt.nummer, 'RE-2026-0001', 'Nummer Roundtrip');
  eq(rt.netto, 1969.99, 'Netto Roundtrip');
  eq(rt.ust, 374.30, 'USt Roundtrip');
  eq(rt.brutto, 2344.29, 'Brutto Roundtrip');
  eq(rt.verkaeufer, 'Lindgrün Software GmbH', 'Verkäufer mit Umlaut');
  ok(/XRechnung 3/.test(rt.profil), 'Profil erkannt');
  eq(rt.positionen.length, 2, 'zwei Positionen');
  eq(rt.warnungen.length, 0, 'keine Plausi-Warnungen');
});

/* BT-24 laut XRechnung 3.0.2 (xeinkauf.de): in UBL und CII dieselbe Kennung,
 * '#compliant#' und Namensraum xeinkauf.de. Die alte xoev-de-Kennung und
 * '#conformant#' (nur für die Extension) dürfen nicht mehr erscheinen. */
test('XRechnung: Spezifikationskennung BT-24 in UBL und CII nach XRechnung 3.0.2', function () {
  var soll = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
  eq(XRechnungUBL.CUSTOMIZATION_ID, soll, 'UBL-Konstante');
  eq(XRechnungCII.GUIDELINE_ID, soll, 'CII-Konstante');
  var ubl = XRechnungUBL.render(basisRechnung(), EIGENE_TEST);
  var cii = XRechnungCII.render(basisRechnung(), EIGENE_TEST);
  ok(ubl.indexOf('<cbc:CustomizationID>' + soll + '</cbc:CustomizationID>') >= 0, 'UBL-CustomizationID');
  ok(cii.indexOf('<ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>' + soll + '</ram:ID>') >= 0, 'CII-Guideline-ID');
  [ubl, cii].forEach(function (xml) {
    ok(!/xoev-de|#conformant#/.test(xml), 'keine veraltete Kennung');
  });
});

test('XRechnung-UBL: Reverse-Charge-Hinweis als TaxExemptionReason im XML', function () {
  var r = basisRechnung(); r.besonderheit = 'REVERSE_CHARGE_13b';
  var xml = XRechnungUBL.render(r, EIGENE_TEST);
  ok(/<cbc:ID>AE<\/cbc:ID>/.test(xml), 'TaxCategoryCode AE');
  ok(/<cbc:TaxExemptionReason>[^<]*§\s*13b[^<]*<\/cbc:TaxExemptionReason>/.test(xml),
     'Hinweis auf § 13b');
});

test('XRechnung-UBL: SEPA-PaymentMeans wenn IBAN angegeben', function () {
  var xml = XRechnungUBL.render(basisRechnung(), EIGENE_TEST);
  ok(/<cbc:PaymentMeansCode>58<\/cbc:PaymentMeansCode>/.test(xml), 'SEPA-Code 58');
  ok(/DE89370400440532013000/.test(xml), 'IBAN ohne Leerzeichen im XML');
});

/* BR-DE-1: Ohne IBAN fehlten die Zahlungsanweisungen (BG-16) im XML ganz.
 * Pflichtcheck weist darauf hin, der Export in faktura.js sperrt. */
test('XRechnung: ohne IBAN Hinweis und Exportsperre (BG-16, BR-DE-1)', function () {
  var e = Object.assign({}, EIGENE_TEST, { bank: {} });
  ok(!/PaymentMeans/.test(XRechnungUBL.render(basisRechnung(), e)), 'Ausgangslage: kein BG-16 ohne IBAN');
  var p = XRechnungUBL.pruefe(basisRechnung(), e);
  ok(p.ok, 'Rechnung selbst bleibt gültig');
  ok(p.hinweise.some(function (h) { return /BR-DE-1/.test(h); }), 'Hinweis im Pflichtcheck');
  ok(XRechnungUBL.exportLuecken(basisRechnung(), e).some(function (h) { return /IBAN/.test(h); }), 'Exportsperre');
  ok(XRechnungUBL.exportLuecken(basisRechnung(), Object.assign({}, e, { bank: { iban: '   ' } })).length === 1, 'Leerzeichen zählen nicht');
  eq(XRechnungUBL.exportLuecken(basisRechnung(), EIGENE_TEST).length, 0, 'mit IBAN keine Lücke');
});

/* Seller-Steuer-IDs: USt-IdNr (BT-31, TaxScheme/ID=VAT bzw. schemeID=VA) und
 * Steuernummer (BT-32, ≠VAT bzw. FC) müssen koexistieren können. Diskriminator
 * VAT vs. nicht-VAT gemäß der offiziellen KoSIT-XRechnung-Visualisierung.
 * (Welle-2-Audit: UBL verlor die Seller-StNr ganz, beide Formate unterdrückten
 * sie bei vorhandener USt-IdNr.) */
function ublSellerBlock(xml) {
  var m = xml.match(/<cac:AccountingSupplierParty>([\s\S]*?)<\/cac:AccountingSupplierParty>/);
  return m ? m[1] : '';
}
function ciiSellerBlock(xml) {
  var m = xml.match(/<ram:SellerTradeParty>([\s\S]*?)<\/ram:SellerTradeParty>/);
  return m ? m[1] : '';
}

test('XRechnung-UBL: Seller mit NUR Steuernummer → BT-32 (FC) statt Datenverlust', function () {
  var e = Object.assign({}, EIGENE_TEST, { ustId: '', stNr: '231/123/12345' });
  var seller = ublSellerBlock(XRechnungUBL.render(basisRechnung(), e));
  ok(/<cbc:CompanyID>231\/123\/12345<\/cbc:CompanyID><cac:TaxScheme><cbc:ID>FC<\/cbc:ID>/.test(seller),
     'Steuernummer als FC-PartyTaxScheme (BT-32)');
  ok(!/<cbc:ID>VAT<\/cbc:ID>/.test(seller), 'kein VAT-PartyTaxScheme beim Seller ohne USt-IdNr');
});

test('XRechnung-UBL: Seller mit USt-IdNr UND Steuernummer gibt beide aus (BT-31 + BT-32)', function () {
  var e = Object.assign({}, EIGENE_TEST, { ustId: 'DE298765432', stNr: '231/123/12345' });
  var seller = ublSellerBlock(XRechnungUBL.render(basisRechnung(), e));
  ok(/<cbc:CompanyID>DE298765432<\/cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT<\/cbc:ID>/.test(seller),
     'USt-IdNr als VAT (BT-31)');
  ok(/<cbc:CompanyID>231\/123\/12345<\/cbc:CompanyID><cac:TaxScheme><cbc:ID>FC<\/cbc:ID>/.test(seller),
     'Steuernummer als FC (BT-32)');
});

test('XRechnung-CII: Seller mit USt-IdNr UND Steuernummer gibt beide aus (VA + FC)', function () {
  var e = Object.assign({}, EIGENE_TEST, { ustId: 'DE298765432', stNr: '231/123/12345' });
  var seller = ciiSellerBlock(XRechnungCII.render(basisRechnung(), e));
  ok(/schemeID="VA">DE298765432</.test(seller), 'USt-IdNr als VA');
  ok(/schemeID="FC">231\/123\/12345</.test(seller), 'Steuernummer als FC');
});

/* BR-CO-26: Ohne USt-IdNr. muss die Handelsregisternummer (BT-30) als
 * Verkäuferkennung im XML stehen, im CII fehlte sie ganz. */
test('XRechnung-CII: Handelsregisternummer als BT-30 (SpecifiedLegalOrganization)', function () {
  var e = Object.assign({}, EIGENE_TEST, { ustId: '', stNr: '231/123/12345', hrNummer: 'HRB 38120' });
  var seller = ciiSellerBlock(XRechnungCII.render(basisRechnung(), e));
  ok(/^<ram:Name>[^<]*<\/ram:Name><ram:SpecifiedLegalOrganization><ram:ID>HRB 38120<\/ram:ID><\/ram:SpecifiedLegalOrganization>/.test(seller),
     'BT-30 direkt nach dem Namen (XSD-Reihenfolge)');
  ok(/<cbc:CompanyID>HRB 38120<\/cbc:CompanyID>/.test(ublSellerBlock(XRechnungUBL.render(basisRechnung(), e))), 'UBL unverändert mit BT-30');
  eq(XRechnungUBL.exportLuecken(basisRechnung(), e).length, 0, 'HR-Nummer genügt für BR-CO-26');
  var buyer = XRechnungCII.render(basisRechnung({ kundeSnapshot: Object.assign({}, basisRechnung().kundeSnapshot, { hrNummer: 'HRB 1' }) }), e)
    .match(/<ram:BuyerTradeParty>[\s\S]*?<\/ram:BuyerTradeParty>/)[0];
  ok(!/SpecifiedLegalOrganization/.test(buyer), 'nur beim Verkäufer');
});

test('XRechnung: ohne USt-IdNr. und HR-Nummer Hinweis und Exportsperre (BR-CO-26)', function () {
  var e = Object.assign({}, EIGENE_TEST, { ustId: '', hrNummer: '', stNr: '231/123/12345' });
  var p = XRechnungUBL.pruefe(basisRechnung(), e);
  ok(p.ok, 'Rechnung nach § 14 UStG weiter gültig (nur StNr)');
  ok(p.hinweise.some(function (h) { return /BR-CO-26/.test(h); }), 'Hinweis im Pflichtcheck');
  ok(/BR-CO-26/.test(XRechnungUBL.exportLuecken(basisRechnung(), e)[0] || ''), 'Exportsperre');
  eq(XRechnungUBL.exportLuecken(basisRechnung(), EIGENE_TEST).length, 0, 'mit USt-IdNr. keine Lücke');
});

/* ---- Ausgangsrechnung: Nummernkreis + Buchungsautomat ---------------- */
test('Ausgangsrechnung: Nummernschema RE-{JAHR}-{NR:04} füllt mit Nullen', function () {
  eq(Ausgangsrechnung.formatNummer('RE-{JAHR}-{NR:04}', 2026, 7), 'RE-2026-0007', 'NR:04');
  eq(Ausgangsrechnung.formatNummer('{JAHR}/{NR}', 2026, 100), '2026/100', 'NR ohne Pad');
  eq(Ausgangsrechnung.formatNummer('R-{NR:06}', 2026, 42), 'R-000042', 'NR:06');
});

test('Ausgangsrechnung: vergebeNummer ist lückenlos und springt am Jahreswechsel', function () {
  var u = { rechnungsnummern: { schema: 'RE-{JAHR}-{NR:04}', naechste: 1, jahr: 0 } };
  eq(Ausgangsrechnung.vergebeNummer(u, '2026-05-20'), 'RE-2026-0001', 'erste 2026');
  eq(Ausgangsrechnung.vergebeNummer(u, '2026-06-01'), 'RE-2026-0002', 'zweite 2026');
  eq(Ausgangsrechnung.vergebeNummer(u, '2026-12-31'), 'RE-2026-0003', 'dritte 2026');
  eq(Ausgangsrechnung.vergebeNummer(u, '2027-01-02'), 'RE-2027-0001', 'eigener Kreis je Jahr');
  eq(u.rechnungsnummern.zaehler['2026'], 4, 'Zähler 2026 steht auf 4');
  eq(u.rechnungsnummern.zaehler['2027'], 2, 'Zähler 2027 steht auf 2');
});

/* H2-Regression (§ 14 Abs. 4 Nr. 4 UStG): Rückdatierung ins Vorjahr + Rücksprung
 * ins schon-begonnene Jahr darf KEINE Doppelnummer erzeugen. */
test('Ausgangsrechnung: H2 — Jahres-Rücksprung erzeugt keine Doppelnummer', function () {
  var u = {};
  var seq = ['2026-01-15', '2026-02-15', '2025-12-20', '2026-03-10', '2026-04-05'];
  var nums = seq.map(function (d) { return Ausgangsrechnung.vergebeNummer(u, d); });
  eq(nums.join(','),
     'RE-2026-0001,RE-2026-0002,RE-2025-0001,RE-2026-0003,RE-2026-0004',
     'Vorjahr-Einschub stellt nur den 2025er-Kreis weiter, 2026 läuft lückenlos fort');
  var uniq = nums.filter(function (n, i) { return nums.indexOf(n) === i; });
  eq(uniq.length, nums.length, 'alle vergebenen Nummern sind paarweise verschieden');
});

/* Self-migrating: altes Single-Zähler-Modell { jahr, naechste } übernimmt den
 * Stand in den richtigen Jahres-Kreis. */
test('Ausgangsrechnung: Migration Single-Zähler -> Pro-Jahr', function () {
  var u = { rechnungsnummern: { schema: 'RE-{JAHR}-{NR:04}', naechste: 5, jahr: 2026 } };
  eq(Ausgangsrechnung.vergebeNummer(u, '2026-05-20'), 'RE-2026-0005', 'setzt bei 5 fort (kein Reset auf 1)');
  eq(Ausgangsrechnung.vergebeNummer(u, '2025-11-01'), 'RE-2025-0001', 'Vorjahr startet eigenen Kreis');
  eq(u.rechnungsnummern.zaehler['2026'], 6, '2026-Kreis fortgeschrieben');
});

test('Ausgangsrechnung: naechsteNummer mutiert nicht (Vorschau)', function () {
  var u = { rechnungsnummern: { schema: 'RE-{JAHR}-{NR:04}', naechste: 5, jahr: 2026 } };
  eq(Ausgangsrechnung.naechsteNummer(u, '2026-05-20'), 'RE-2026-0005', 'Vorschau 5');
  eq(Ausgangsrechnung.naechsteNummer(u, '2026-05-20'), 'RE-2026-0005', 'noch immer 5 (keine Mutation)');
  eq(u.rechnungsnummern.zaehler['2026'], 5, 'Zähler unverändert');
});

/* Schema ohne {JAHR}: durchlaufende Nummerierung, kein Jahres-Reset. */
test('Ausgangsrechnung: Schema ohne {JAHR} zählt durchlaufend über Jahresgrenzen', function () {
  var u = { rechnungsnummern: { schema: 'R{NR:05}', zaehler: {} } };
  eq(Ausgangsrechnung.vergebeNummer(u, '2026-12-30'), 'R00001', 'erste');
  eq(Ausgangsrechnung.vergebeNummer(u, '2027-01-02'), 'R00002', 'kein Reset im neuen Jahr');
  eq(Ausgangsrechnung.vergebeNummer(u, '2026-06-01'), 'R00003', 'Rücksprung zählt im selben Kreis weiter');
  eq(u.rechnungsnummern.zaehler['*'], 4, 'gemeinsamer Zähler steht auf 4');
});

/* Migration rettet einen manuell gesetzten Startwert OHNE `jahr` (Altzustand des
 * UI-Zweitbefunds) auf das laufende Jahr, statt ihn zu verwerfen → kein Reset
 * auf 1, keine Doppelnummer (§ 14 Abs. 4 Nr. 4 UStG). */
test('Ausgangsrechnung: Migration rettet naechste ohne jahr aufs laufende Jahr', function () {
  var lj = String(new Date().getFullYear());
  var u = { rechnungsnummern: { schema: 'RE-{JAHR}-{NR:04}', naechste: 48 } };
  Ausgangsrechnung.defaults(u);
  eq(u.rechnungsnummern.zaehler[lj], 48, 'Startwert 48 ins laufende Jahr gerettet');
  eq(Ausgangsrechnung.vergebeNummer(u, lj + '-03-01'), 'RE-' + lj + '-0048',
     'erste Vergabe setzt bei 48 fort, kein Reset auf 1');
});

/* Migration ist idempotent: wiederholtes defaults() verändert den Zähler nicht. */
test('Ausgangsrechnung: Migration ist idempotent', function () {
  var u = { rechnungsnummern: { schema: 'RE-{JAHR}-{NR:04}', naechste: 3, jahr: 2026 } };
  Ausgangsrechnung.defaults(u);
  eq(u.rechnungsnummern.zaehler['2026'], 3, 'einmal migriert');
  Ausgangsrechnung.defaults(u);
  eq(u.rechnungsnummern.zaehler['2026'], 3, 'zweiter Aufruf ist No-Op');
});

test('Ausgangsrechnung: eigeneAusUnternehmen — rechnungsAngaben überschreibt Hauptfelder', function () {
  var u = { name: 'Haupt-GmbH', strasse: 'Haupt 1', plz: '11111', ort: 'X',
    steuernummer: '111/111/11111',
    rechnungsAngaben: { name: 'Rechnungs-Name GmbH', ustId: 'DE999999999' } };
  var e = Ausgangsrechnung.eigeneAusUnternehmen(u);
  eq(e.name, 'Rechnungs-Name GmbH', 'Override gewinnt');
  eq(e.strasse, 'Haupt 1', 'Fallback auf Hauptdaten');
  eq(e.ustId, 'DE999999999', 'USt-ID aus rechnungsAngaben');
  eq(e.stNr, '111/111/11111', 'Steuernummer-Fallback');
});

test('Ausgangsrechnung: Wirtschafts-IdNr. wird nicht als USt-IdNr. ausgegeben', function () {
  var u = { name: 'Haupt-GmbH', steuernummer: '111/111/11111', wirtschaftsidnr: 'DE123456789-00001' };
  var e = Ausgangsrechnung.eigeneAusUnternehmen(u);
  eq(e.ustId, '', 'keine USt-IdNr. aus der W-IdNr.');
  ok(!/DE123456789-00001/.test(XRechnungUBL.render(basisRechnung(), e)), 'W-IdNr. nicht im XML');
  u.rechnungsAngaben = { ustId: 'DE298765432' };
  eq(Ausgangsrechnung.eigeneAusUnternehmen(u).ustId, 'DE298765432', 'USt-IdNr. aus den Rechnungs-Angaben');
});

test('Ausgangsrechnung: defaults — kunden und rechnungsnummern werden angelegt', function () {
  var u = { name: 'X' };
  var d = Ausgangsrechnung.defaults(u);
  ok(Array.isArray(d.kunden), 'kunden[] existiert');
  ok(d.rechnungsnummern && d.rechnungsnummern.schema, 'rechnungsnummern existiert');
});

test('Ausgangsrechnung: Buchungssatz NORMAL 19% — Forderung an Erlös + USt', function () {
  var r = { nummer: 'RE-2026-0001', datum: '2026-05-20', besonderheit: 'NORMAL',
    kundeSnapshot: { name: 'Kunde KG' },
    positionen: [{ bezeichnung: 'X', menge: 1, einheit: 'C62', einzelpreis: 100, ustSatz: 19 }] };
  var bu = Ausgangsrechnung.buchungenAusRechnung(r, 'TS');
  eq(bu.length, 2, 'zwei Buchungen');
  eq(bu[0].soll, '1200', 'Forderung');
  eq(bu[0].haben, '4400', 'Erlöse 19%');
  eq(bu[0].betrag, 100, 'Netto');
  eq(bu[1].soll, '1200', 'Forderung (USt)');
  eq(bu[1].haben, '3806', 'USt 19%');
  eq(bu[1].betrag, 19, 'USt-Betrag');
});

test('Ausgangsrechnung: Buchungssatz §13b — Forderung an Erlöse §13b, kein USt-Buchungssatz', function () {
  var r = { nummer: 'RE-2026-0002', datum: '2026-05-20', besonderheit: 'REVERSE_CHARGE_13b',
    kundeSnapshot: { name: 'Kunde KG' },
    positionen: [{ bezeichnung: 'X', menge: 1, einheit: 'C62', einzelpreis: 100, ustSatz: 19 }] };
  var bu = Ausgangsrechnung.buchungenAusRechnung(r, 'TS');
  eq(bu.length, 1, 'eine Buchung, keine USt');
  eq(bu[0].soll, '1200', 'Forderung');
  eq(bu[0].haben, '4337', 'Erlöse §13b');
  eq(bu[0].betrag, 100, 'Netto = Brutto');
});

test('Ausgangsrechnung: Buchungssatz §19 Kleinunternehmer — keine USt-Trennung', function () {
  var r = { nummer: 'RE-2026-0003', datum: '2026-05-20', besonderheit: 'KLEINUNTERNEHMER_19',
    kundeSnapshot: { name: 'Kunde KG' },
    positionen: [{ bezeichnung: 'X', menge: 2, einheit: 'C62', einzelpreis: 50, ustSatz: 19 }] };
  var bu = Ausgangsrechnung.buchungenAusRechnung(r, 'TS');
  eq(bu.length, 1, 'eine Buchung');
  eq(bu[0].betrag, 100, 'Volle Summe als Erlös');
  eq(bu[0].haben, '4185', 'Erlöse-Konto');
});

test('Ausgangsrechnung: innergem. Lieferung auf 4125, sonstige steuerfreie auf 4150 (nicht §24-Konto 4180)', function () {
  // SKR04: 4125 = innergem. Lieferung § 4 Nr. 1b, 4150 = sonstige steuerfreie § 4 Nr. 2-7,
  // 4180 = Durchschnittssätze § 24 UStG (Land-/Forstwirtschaft) — für eine GmbH nie korrekt.
  var rIG = { nummer: 'RE-2026-0010', datum: '2026-05-20', besonderheit: 'INNERGEM_LIEFERUNG',
    kundeSnapshot: { name: 'EU Kunde' },
    positionen: [{ bezeichnung: 'Ware', menge: 1, einheit: 'C62', einzelpreis: 1000, ustSatz: 0 }] };
  var buIG = Ausgangsrechnung.buchungenAusRechnung(rIG, 'TS');
  eq(buIG.length, 1, 'innergem. Lieferung: eine Buchung, keine USt');
  eq(buIG[0].haben, '4125', 'innergem. Lieferung auf 4125 (§ 4 Nr. 1b)');
  ok(buIG[0].haben !== '4180', 'NICHT auf das §24-Durchschnittssatzkonto 4180');

  var rSF = { nummer: 'RE-2026-0011', datum: '2026-05-20', besonderheit: 'STEUERFREI_§4',
    kundeSnapshot: { name: 'Inland Kunde' },
    positionen: [{ bezeichnung: 'Leistung', menge: 1, einheit: 'C62', einzelpreis: 500, ustSatz: 0 }] };
  var buSF = Ausgangsrechnung.buchungenAusRechnung(rSF, 'TS');
  eq(buSF[0].haben, '4150', 'sonstige steuerfreie auf 4150 (§ 4 Nr. 2-7)');
});

test('Ausgangsrechnung: Buchungssatz Mix 19/7 — getrennte Buchungen pro Satz', function () {
  var r = { nummer: 'RE-2026-0004', datum: '2026-05-20', besonderheit: 'NORMAL',
    kundeSnapshot: { name: 'Kunde KG' },
    positionen: [
      { bezeichnung: 'A', menge: 1, einheit: 'C62', einzelpreis: 100, ustSatz: 19 },
      { bezeichnung: 'B', menge: 1, einheit: 'C62', einzelpreis: 50,  ustSatz: 7 }
    ] };
  var bu = Ausgangsrechnung.buchungenAusRechnung(r, 'TS');
  eq(bu.length, 4, 'zwei Sätze × (Erlös + USt)');
  var konten = bu.map(function (b) { return b.haben; }).sort();
  eq(konten[0], '3801', 'USt 7%');
  eq(konten[1], '3806', 'USt 19%');
  eq(konten[2], '4300', 'Erlös 7%');
  eq(konten[3], '4400', 'Erlös 19%');
});

/* ---- Ausgangsrechnung: Stornorechnung ------------------------------- */
/* Festgeschriebene Rechnung + Buchungen als Ausgangslage für die Storno-Tests. */
function stornoAusgang() {
  var r = basisRechnung({ id: 'AR-1', art: 'RECHNUNG', fest: true, status: 'VERSENDET',
    ausstellerSnapshot: JSON.parse(JSON.stringify(EIGENE_TEST)), faelligkeit: '2026-06-03' });
  Object.assign(r, XRechnungUBL.summen(r));
  delete r.agg;
  var bu = Ausgangsrechnung.buchungenAusRechnung(r, 'O');
  bu.forEach(function (b) { b.fest = true; });
  r.buchungId = bu[0].id;
  return { gjVon: '2026-01-01', gjBis: '2026-12-31', ausgangsrechnungen: [r], buchungen: bu };
}
/* Wendet eine Stornorechnung so an wie faktura.js (Nummer, Buchungen,
 * Original auf STORNIERT) und liefert den neuen Abschluss-Stand. */
function stornoAnwenden(alt, nummer) {
  var a = JSON.parse(JSON.stringify(alt));
  var orig = a.ausgangsrechnungen[0];
  var s = Ausgangsrechnung.erzeugeStorno(orig, '2026-07-01', EIGENE_TEST, 'AR-2');
  Object.assign(s, { nummer: nummer, status: 'VERSENDET', fest: true });
  var bu = Ausgangsrechnung.buchungenAusRechnung(s, 'S');
  bu.forEach(function (b) { b.fest = true; });
  s.buchungId = bu[0].id;
  a.buchungen = a.buchungen.concat(bu);
  orig.status = 'STORNIERT'; orig.stornoDurch = nummer;
  a.ausgangsrechnungen.push(s);
  return { a: a, s: s };
}

test('Stornorechnung: eigener Beleg mit Bezug, umgekehrte Buchungen, Original STORNIERT', function () {
  var assert = require('node:assert/strict');
  var alt = stornoAusgang(), orig = alt.ausgangsrechnungen[0];
  eq(Ausgangsrechnung.stornierbar(orig), '', 'festgeschriebene Rechnung ist stornierbar');
  ok(Ausgangsrechnung.stornierbar(Object.assign({}, orig, { fest: false })), 'Entwurf nicht');
  ok(Ausgangsrechnung.stornierbar(Object.assign({}, orig, { art: 'STORNO' })), 'Storno nicht erneut');
  assert.throws(function () { Ausgangsrechnung.erzeugeStorno(orig, '2026-05-01', EIGENE_TEST); }, /vor der Originalrechnung/);
  var x = stornoAnwenden(alt, 'RE-2026-0002'), s = x.s;
  eq(s.art, 'STORNO'); eq(s.stornoVon, 'RE-2026-0001'); eq(s.stornoVonDatum, '2026-05-20');
  eq(s.datum, '2026-07-01', 'eigenes Datum');
  eq(s.brutto, orig.brutto, 'Beträge wie im Original');
  eq(s.faelligkeit, '', 'keine Fälligkeit');
  assertNeu.deepEqual(s.positionen, orig.positionen);
  var su = Ausgangsrechnung.buchungenAusRechnung(s, 'S'), ou = Ausgangsrechnung.buchungenAusRechnung(orig, 'O');
  eq(su.length, ou.length, 'gleiche Anzahl Sätze');
  su.forEach(function (b, i) {
    eq(b.soll, ou[i].haben, 'Soll/Haben vertauscht'); eq(b.haben, ou[i].soll);
    eq(b.betrag, ou[i].betrag); eq(b.datum, '2026-07-01', 'Datum der Stornorechnung');
    ok(/^Stornorechnung RE-2026-0002 zu RE-2026-0001/.test(b.text), 'Buchungstext');
    ok(!b.stornoVon, 'kein Journal-Einzelstorno');
  });
  var saldo = {};
  x.a.buchungen.forEach(function (b) {
    saldo[b.soll] = (saldo[b.soll] || 0) + Math.round(100 * b.betrag);
    saldo[b.haben] = (saldo[b.haben] || 0) - Math.round(100 * b.betrag);
  });
  Object.keys(saldo).forEach(function (k) { eq(saldo[k], 0, 'Konto ' + k + ' ausgeglichen'); });
  Ausgangsrechnung.pruefeRechnung(s, alt);
  Ausgangsrechnung.pruefeVergabe(alt, x.a, []);
  /* Manipulationen lehnt der Speicherpfad ab. */
  var ohneMarke = JSON.parse(JSON.stringify(x.a));
  ohneMarke.ausgangsrechnungen[0].status = 'VERSENDET';
  assert.throws(function () { Ausgangsrechnung.pruefeVergabe(alt, ohneMarke, []); }, /storniert markiert/);
  var anders = JSON.parse(JSON.stringify(x.a));
  anders.ausgangsrechnungen[1].positionen[0].einzelpreis = 1;
  assert.throws(function () { Ausgangsrechnung.pruefeVergabe(alt, anders, []); }, /Originalrechnung entsprechen/);
  assert.throws(function () { Ausgangsrechnung.erzeugeStorno(x.a.ausgangsrechnungen[0], '2026-07-02'); }, /bereits storniert/);
  /* Zweite Stornorechnung zum selben Original (am UI vorbei) */
  var zweimal = JSON.parse(JSON.stringify(x.a));
  var s2 = Object.assign(JSON.parse(JSON.stringify(s)), { nummer: 'RE-2026-0003' });
  var bu2 = Ausgangsrechnung.buchungenAusRechnung(s2, 'S2');
  bu2.forEach(function (b) { b.fest = true; });
  s2.buchungId = bu2[0].id;
  zweimal.buchungen = zweimal.buchungen.concat(bu2);
  zweimal.ausgangsrechnungen.push(s2);
  zweimal.ausgangsrechnungen[0].stornoDurch = 'RE-2026-0003';
  assert.throws(function () { Ausgangsrechnung.pruefeVergabe(x.a, zweimal, []); }, /bereits storniert/);
});

test('Stornorechnung: früher einzeln stornierte Rechnungsbuchungen werden nicht doppelt umgekehrt', function () {
  var assert = require('node:assert/strict');
  /* Vor der Journal-Sperre war ein Einzelstorno von B-AR-Zeilen möglich,
   * ohne den Rechnungsstatus zu ändern. */
  var alt = stornoAusgang(), orig = alt.ausgangsrechnungen[0];
  eq(Ausgangsrechnung.stornierbar(orig, alt.buchungen), '', 'ohne Einzelstorno stornierbar');
  var erste = alt.buchungen[0];
  alt.buchungen.push({ id: 'B-9', datum: '2026-06-01', soll: erste.haben, haben: erste.soll,
    betrag: erste.betrag, text: 'Storno: ' + erste.text, stornoVon: erste.id, fest: true });
  ok(/einzeln storniert/.test(Ausgangsrechnung.stornierbar(orig, alt.buchungen)), 'Teil-Einzelstorno erkannt');
  assert.throws(function () { Ausgangsrechnung.erzeugeStorno(orig, '2026-07-01', EIGENE_TEST, 'AR-2', alt.buchungen); },
    /einzeln storniert/);
  /* Am UI vorbei: der Speicherpfad lehnt die zweite Umkehrung ab. */
  var x = stornoAnwenden(alt, 'RE-2026-0002');
  assert.throws(function () { Ausgangsrechnung.pruefeVergabe(alt, x.a, []); }, /einzeln storniert/);
  /* Auch das alte storniert-Kennzeichen an der Rechnungsbuchung zählt. */
  var markiert = stornoAusgang();
  markiert.buchungen[1].storniert = true;
  ok(/einzeln storniert/.test(Ausgangsrechnung.stornierbar(markiert.ausgangsrechnungen[0], markiert.buchungen)),
    'storniert-Kennzeichen erkannt');
  /* Einzelstorno einer fremden Gruppe mit ähnlichem Präfix stört nicht. */
  var fremd = stornoAusgang();
  fremd.buchungen.push({ id: 'B-8', soll: '4400', haben: '1200', betrag: 1, stornoVon: 'B-AR-O-0X' });
  eq(Ausgangsrechnung.stornierbar(fremd.ausgangsrechnungen[0], fremd.buchungen), '', 'nur die eigene Gruppe zählt');
});

test('Stornorechnung: XRechnung als CreditNote 381 mit Bezug BT-25/BT-26 in UBL und CII', function () {
  var s = stornoAnwenden(stornoAusgang(), 'RE-2026-0002').s;
  var p = XRechnungUBL.pruefe(s, EIGENE_TEST);
  ok(p.ok, 'Pflichtcheck: ' + p.fehler.join(' '));
  ok(!XRechnungUBL.pruefe(Object.assign({}, s, { stornoVon: '' }), EIGENE_TEST).ok, 'ohne Bezug Fehler');
  eq(XRechnungUBL.exportLuecken(s, Object.assign({}, EIGENE_TEST, { bank: {} })).length, 0, 'Storno braucht keine IBAN');
  var ubl = XRechnungUBL.render(s, EIGENE_TEST);
  ok(/^<\?xml[^>]*>\n<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"/.test(ubl), 'UBL-Root CreditNote');
  ok(/<\/CreditNote>$/.test(ubl), 'Root geschlossen');
  ok(/<cbc:CreditNoteTypeCode>381<\/cbc:CreditNoteTypeCode>/.test(ubl), 'Typ 381');
  ok(!/InvoiceTypeCode|<cbc:DueDate>|cac:InvoiceLine|InvoicedQuantity/.test(ubl), 'keine Invoice-Elemente');
  ok(/<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>RE-2026-0001<\/cbc:ID><cbc:IssueDate>2026-05-20<\/cbc:IssueDate><\/cac:InvoiceDocumentReference><\/cac:BillingReference><cac:AccountingSupplierParty>/.test(ubl),
     'BillingReference vor AccountingSupplierParty');
  ok(/<cac:CreditNoteLine><cbc:ID>1<\/cbc:ID><cbc:CreditedQuantity/.test(ubl), 'CreditNoteLine');
  ok(/<cac:PaymentMeans><cbc:PaymentMeansCode>97<\/cbc:PaymentMeansCode><\/cac:PaymentMeans>/.test(ubl), 'Verrechnung statt Überweisung');
  ok(/Stornorechnung zu Rechnung RE-2026-0001 vom 2026-05-20/.test(ubl), 'Hinweis im Note');
  var rt = Importe.parseERechnung(ubl).rechnung;
  eq(rt.nummer, 'RE-2026-0002', 'Roundtrip Nummer');
  eq(rt.brutto, s.brutto, 'Roundtrip Brutto');
  eq(rt.positionen.length, 2, 'Roundtrip Positionen');
  var cii = XRechnungCII.render(s, EIGENE_TEST);
  ok(/<ram:TypeCode>381<\/ram:TypeCode>/.test(cii), 'CII-Typ 381');
  ok(/xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"/.test(cii), 'qdt-Namensraum');
  ok(/<\/ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:InvoiceReferencedDocument><ram:IssuerAssignedID>RE-2026-0001<\/ram:IssuerAssignedID><ram:FormattedIssueDateTime><qdt:DateTimeString format="102">20260520<\/qdt:DateTimeString><\/ram:FormattedIssueDateTime><\/ram:InvoiceReferencedDocument><\/ram:ApplicableHeaderTradeSettlement>/.test(cii),
     'InvoiceReferencedDocument nach der Summenzeile');
  ok(/<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>97<\/ram:TypeCode><\/ram:SpecifiedTradeSettlementPaymentMeans>/.test(cii), 'CII Verrechnung');
  eq(Importe.parseERechnung(cii).rechnung.nummer, 'RE-2026-0002', 'CII-Roundtrip');
  ok(/<InvoiceTypeCode|<Invoice /.test(XRechnungUBL.render(basisRechnung(), EIGENE_TEST).replace(/cbc:/g, '')), 'Rechnung bleibt Invoice');
});

/* ---- XRechnung-CII (zweite Syntax: UN/CEFACT) ------------------------ */
test('XRechnung-CII: rendert CrossIndustryInvoice mit Guideline-ID', function () {
  var xml = XRechnungCII.render(basisRechnung(), EIGENE_TEST);
  ok(/<rsm:CrossIndustryInvoice/.test(xml), 'Root-Element');
  ok(/<ram:ID>urn:cen\.eu:en16931:2017#compliant#urn:xeinkauf\.de:kosit:xrechnung_3\.0<\/ram:ID>/.test(xml),
     'Guideline-ID auf XRechnung 3.0 (xeinkauf.de, compliant)');
  ok(/<ram:TypeCode>380<\/ram:TypeCode>/.test(xml), 'TypeCode 380');
});

test('XRechnung-CII: Roundtrip via parseERechnung ergibt identische Werte', function () {
  var xml = XRechnungCII.render(basisRechnung(), EIGENE_TEST);
  var rt = Importe.parseERechnung(xml).rechnung;
  eq(rt.nummer, 'RE-2026-0001', 'Nummer');
  eq(rt.netto, 1969.99, 'Netto');
  eq(rt.ust, 374.30, 'USt');
  eq(rt.brutto, 2344.29, 'Brutto');
  eq(rt.verkaeufer, 'Lindgrün Software GmbH', 'Verkäufer mit Umlaut');
  ok(/XRechnung 3/.test(rt.profil), 'Profil erkannt');
  eq(rt.positionen.length, 2, 'zwei Positionen');
  eq(rt.warnungen.length, 0, 'keine Plausi-Warnungen');
});

test('XRechnung-CII: Reverse-Charge — CategoryCode AE und ExemptionReason', function () {
  var r = basisRechnung(); r.besonderheit = 'REVERSE_CHARGE_13b';
  var xml = XRechnungCII.render(r, EIGENE_TEST);
  ok(/<ram:CategoryCode>AE<\/ram:CategoryCode>/.test(xml), 'CategoryCode AE');
  ok(/<ram:ExemptionReason>[^<]*§\s*13b[^<]*<\/ram:ExemptionReason>/.test(xml),
     'ExemptionReason mit §13b');
  var rt = Importe.parseERechnung(xml).rechnung;
  eq(rt.ust, 0, 'USt 0 im Roundtrip');
});

test('XRechnung-CII: SEPA-PaymentMeans + IBAN ohne Leerzeichen', function () {
  var xml = XRechnungCII.render(basisRechnung(), EIGENE_TEST);
  ok(/<ram:TypeCode>58<\/ram:TypeCode>/.test(xml), 'SEPA-PaymentMeans Code 58');
  ok(/<ram:IBANID>DE89370400440532013000<\/ram:IBANID>/.test(xml), 'IBAN inline');
});

test('XRechnung-CII: USt-IdNr. des Verkäufers als TaxRegistration schemeID=VA', function () {
  var xml = XRechnungCII.render(basisRechnung(), EIGENE_TEST);
  ok(/schemeID="VA">DE298765432</.test(xml), 'Eigene USt-ID mit schemeID');
});

test('XRechnung-CII: Datum ISO → CII-102-Format YYYYMMDD', function () {
  var xml = XRechnungCII.render(basisRechnung(), EIGENE_TEST);
  ok(/format="102">20260520</.test(xml), 'IssueDateTime im 102-Format');
  ok(/format="102">20260519</.test(xml), 'Leistungsdatum im 102-Format');
});

/* XSD-Sequenz in ram:ApplicableHeaderTradeSettlement: BillingSpecifiedPeriod
 * MUSS vor SpecifiedTradePaymentTerms stehen (sonst cvc-complex-type.2.4). */
test('XRechnung-CII: BillingSpecifiedPeriod steht vor SpecifiedTradePaymentTerms', function () {
  var r = basisRechnung({ leistungszeitraumVon: '2026-05-01', leistungszeitraumBis: '2026-05-31',
    zahlungsbedingungen: '30 Tage netto', faelligkeit: '2026-06-19' });
  var xml = XRechnungCII.render(r, EIGENE_TEST);
  var iP = xml.indexOf('BillingSpecifiedPeriod');
  var iT = xml.indexOf('SpecifiedTradePaymentTerms');
  ok(iP >= 0 && iT >= 0, 'beide Elemente vorhanden');
  ok(iP < iT, 'BillingSpecifiedPeriod (@' + iP + ') vor SpecifiedTradePaymentTerms (@' + iT + ')');
});

/* IBAN als Zahl (z. B. aus importierten/persistierten Stammdaten) darf den
 * Renderer nicht crashen. */
test('E-Rechnung: IBAN als Zahl crasht weder CII noch UBL', function () {
  var eig = JSON.parse(JSON.stringify(EIGENE_TEST));
  eig.bank.iban = 1234567890123456;
  var cii = XRechnungCII.render(basisRechnung(), eig);
  var ubl = XRechnungUBL.render(basisRechnung(), eig);
  ok(cii.indexOf('1234567890123456') >= 0, 'CII rendert die IBAN');
  ok(ubl.indexOf('1234567890123456') >= 0, 'UBL rendert die IBAN');
});

/* ---- USt-ID-Strukturprüfung ------------------------------------------ */
test('UstId: DE — ISO 7064 MOD 11-10 erkennt valide Nummer', function () {
  eq(UstId.pruefe('DE123456788').ok, true, 'konstruiertes valides Beispiel');
  eq(UstId.pruefe('DE811569869').ok, true, 'echte USt-IdNr. Telekom DE');
  eq(UstId.pruefe('DE123456789').ok, false, 'Prüfziffer falsch');
  eq(UstId.pruefe('DE12345678').ok, false, 'zu kurz');
});

test('UstId: AT — Luhn-Variante erkennt ATU13585627', function () {
  eq(UstId.pruefe('ATU13585627').ok, true, 'ATU13585627 valide');
  eq(UstId.pruefe('ATU13585621').ok, false, 'Prüfziffer falsch');
});

test('UstId: NL — Mod-11 erkennt 9-Ziffern-Form mit B + 2-stelligem Suffix', function () {
  eq(UstId.pruefe('NL100000009B01').ok, true, 'konstruiertes valides Beispiel');
  eq(UstId.pruefe('NL100000008B01').ok, false, 'Prüfziffer falsch');
  eq(UstId.pruefe('NL100000009').ok, false, 'fehlendes B-Suffix');
});

test('UstId: IT — Luhn-Algorithmus auf 11 Ziffern', function () {
  eq(UstId.pruefe('IT12345678903').ok, true, '11-stellig, Luhn-konform');
  eq(UstId.pruefe('IT12345678904').ok, false, 'Luhn-falsch');
});

test('UstId: nicht implementierte Länder bestehen Format-Check mit Hinweis', function () {
  var r = UstId.pruefe('FR12345678901');
  eq(r.ok, true, 'Format ok');
  ok(/nicht implementiert/.test(r.hinweis), 'Hinweis auf fehlende Prüfziffer');
});

test('UstId: normalisiert Leerzeichen und Großschreibung', function () {
  var r = UstId.pruefe('  de 123 456 788  ');
  eq(r.normalisiert, 'DE123456788', 'Whitespace entfernt + upcase');
  eq(r.ok, true, 'valide nach Normalisierung');
});

test('UstId: unbekannter Länderpräfix → klarer Fehler', function () {
  var r = UstId.pruefe('XYZ123');
  eq(r.ok, false, 'nicht ok');
  ok(/Unbekannter Länderpräfix/.test(r.fehler), 'klare Meldung');
});

test('UstId: leerer Eingabewert → Fehler', function () {
  eq(UstId.pruefe('').ok, false, '');
  eq(UstId.pruefe(null).ok, false, '');
});

/* Ein strukturvalides Beispiel je im Code geführtem Staat. Die Aufbauten
 * folgen der von ustid.js zitierten Quelle (EU-Kommission, „VAT identification
 * numbers"); Prüfziffer-Länder (DE/AT/NL/IT) tragen ein prüfziffer-valides
 * Beispiel, die übrigen ein format-valides. Sichert jede FORMAT-Regex gegen
 * spätere Tippfehler im Muster ab. */
var USTID_BEISPIELE = {
  AT: 'ATU13585627', BE: 'BE0123456749', BG: 'BG123456789', CY: 'CY12345678A',
  CZ: 'CZ12345678', DE: 'DE123456788', DK: 'DK12345678', EE: 'EE123456789',
  EL: 'EL123456789', ES: 'ESX1234567X', FI: 'FI12345678', FR: 'FRAB123456789',
  HR: 'HR12345678901', HU: 'HU12345678', IE: 'IE1234567A', IT: 'IT12345678903',
  LT: 'LT123456789', LU: 'LU12345678', LV: 'LV12345678901', MT: 'MT12345678',
  NL: 'NL100000009B01', PL: 'PL1234567890', PT: 'PT123456789', RO: 'RO1234567890',
  SE: 'SE123456789012', SI: 'SI12345678', SK: 'SK1234567890', XI: 'XI123456789'
};
var USTID_PRUEFZIFFER = { DE: true, AT: true, NL: true, IT: true };

test('UstId: jeder Staat im Code hat ein strukturvalides Beispiel (Abdeckung)', function () {
  UstId.LAENDER.forEach(function (land) {
    ok(USTID_BEISPIELE[land],
       'Beispiel für ' + land + ' fehlt — neues Land ohne Testabdeckung?');
  });
  Object.keys(USTID_BEISPIELE).forEach(function (land) {
    ok(UstId.LAENDER.indexOf(land) >= 0, 'Beispiel ' + land + ' ohne Code-Land');
  });
  eq(Object.keys(USTID_BEISPIELE).length, UstId.LAENDER.length,
     'Beispielzahl deckt Länderzahl');
});

test('UstId: alle Länder-Formate akzeptieren ihr kanonisches Beispiel', function () {
  Object.keys(USTID_BEISPIELE).forEach(function (land) {
    var r = UstId.pruefe(USTID_BEISPIELE[land]);
    eq(r.ok, true, land + ' (' + USTID_BEISPIELE[land] + ') sollte ok sein' +
       (r.fehler ? ' — ' + r.fehler : ''));
    eq(r.land, land, land + ': Länderkennung korrekt erkannt');
    if (USTID_PRUEFZIFFER[land]) {
      eq(r.hinweis, undefined, land + ': implementierte Prüfziffer → kein Hinweis');
    } else {
      ok(/nicht implementiert/.test(r.hinweis || ''),
         land + ': Format-only → Hinweis auf fehlende Prüfziffer');
    }
  });
});

/* ---- Fremdwährung § 256a HGB ---------------------------------------- */
test('Fx: kurzfristige Forderung folgt zwingend dem Stichtagskurs', function () {
  // 10.000 USD-Forderung, Anschaffung zu Kurs 1,10 = 11.000 EUR Buchwert,
  // Stichtagskurs 1,15 (USD stärker geworden, EUR-Forderung steigt).
  var r = Fx.stichtagsbewertung({ art: 'vermoegen', buchwertEur: 11000,
    fwBetrag: 10000, kursStichtag: 1.15, restlaufzeitMonate: 6 });
  eq(r.stichtagswertEur, 11500, 'Stichtagswert');
  eq(r.delta, 500, 'Ertrag aus Aufwertung kurzfristiger Forderung');
  eq(r.regel, 'kurzfristig', 'Regel');
});
test('Fx: kurzfristige Forderung wird auch abgewertet (Realisations- aufgehoben)', function () {
  var r = Fx.stichtagsbewertung({ art: 'vermoegen', buchwertEur: 11000,
    fwBetrag: 10000, kursStichtag: 1.05, restlaufzeitMonate: 6 });
  eq(r.stichtagswertEur, 10500, 'Stichtagswert kurzfristig zwingend');
  eq(r.delta, -500, 'Aufwand bei kurzfristiger Abwertung');
});
test('Fx: langfristige Forderung folgt Niederstwertprinzip', function () {
  // Aufwertung wird NICHT vorgenommen (Realisations-/Niederstwert)
  var auf = Fx.stichtagsbewertung({ art: 'vermoegen', buchwertEur: 11000,
    fwBetrag: 10000, kursStichtag: 1.15, restlaufzeitMonate: 36 });
  eq(auf.delta, 0, 'keine Aufwertung über Buchwert');
  eq(auf.regel, 'unveraendert', '');
  // Abwertung wird zwingend vorgenommen
  var ab = Fx.stichtagsbewertung({ art: 'vermoegen', buchwertEur: 11000,
    fwBetrag: 10000, kursStichtag: 1.05, restlaufzeitMonate: 36 });
  eq(ab.delta, -500, 'Abwertung bei Niederstwert');
  eq(ab.regel, 'langfristig-niederstwert', '');
});
test('Fx: langfristige Verbindlichkeit folgt Höchstwertprinzip', function () {
  // Schuld 10.000 USD, Buchwert 11.000, Stichtagskurs 1,15 -> Schuld steigt
  var hoch = Fx.stichtagsbewertung({ art: 'schulden', buchwertEur: 11000,
    fwBetrag: 10000, kursStichtag: 1.15, restlaufzeitMonate: 36 });
  eq(hoch.stichtagswertEur, 11500, 'Schuld zum höheren Stichtagswert');
  eq(hoch.delta, 500, 'Anstieg der Schuld');
  eq(hoch.guvWirkung, -500, 'GuV-Wirkung Aufwand bei Schulden-Aufwertung');
  // Schuld fällt -> Buchwert bleibt, kein Ertrag
  var stab = Fx.stichtagsbewertung({ art: 'schulden', buchwertEur: 11000,
    fwBetrag: 10000, kursStichtag: 1.05, restlaufzeitMonate: 36 });
  eq(stab.delta, 0, 'keine Abwertung der Schuld');
  eq(stab.regel, 'unveraendert', '');
});
test('Fx: ohne gültigen Stichtagskurs keine (Null-)Bewertung — Buchwert bleibt', function () {
  // Ein fehlender/ungültiger Kurs darf NICHT den gesamten Buchwert auf 0 abschreiben.
  ['', 0, -1, undefined, NaN].forEach(function (k) {
    var r = Fx.stichtagsbewertung({ art: 'vermoegen', buchwertEur: 11000,
      fwBetrag: 10000, kursStichtag: k, restlaufzeitMonate: 6 });
    eq(r.stichtagswertEur, 11000, 'Buchwert bleibt bei Kurs=' + k);
    eq(r.delta, 0, 'keine Buchung bei Kurs=' + k);
    eq(r.guvWirkung, 0, 'keine GuV-Wirkung bei Kurs=' + k);
    eq(r.regel, 'kurs-fehlt', 'Regel kurs-fehlt bei Kurs=' + k);
  });
});

/* ---- Command-Palette: Fuzzy-Suche ----------------------------------- */
test('Palette: fuzzy findet Subsequence', function () {
  ok(Palette.fuzzy('ust', 'umsatzsteuer') >= 0, 'ust in umsatzsteuer');
  ok(Palette.fuzzy('uts', 'umsatzsteuer') >= 0, 'uts findet u-m-saTzSteuer');
  eq(Palette.fuzzy('xyz', 'umsatzsteuer'), -1, 'xyz hat keinen Match');
  eq(Palette.fuzzy('', 'egal'), 0, 'leere Query = Score 0');
});
test('Palette: kompakter Treffer hat niedrigeren Score als verstreuter', function () {
  // "ust" lückenlos am Anfang besser als "u_t" weit auseinander
  var direkt = Palette.fuzzy('ust', 'ustva');
  var verstreut = Palette.fuzzy('ust', 'umsatzsteuer');
  ok(direkt < verstreut, 'direkt < verstreut');
});
test('Palette: suche filtert und sortiert nach Score', function () {
  var ein = [
    { label: 'Glossar' },
    { label: 'Buchhaltung' },
    { label: 'Buchungsvorlagen' },
    { label: 'Anlagenverzeichnis' }
  ];
  var r = Palette.suche(ein, 'buch');
  eq(r.length, 2, 'nur die zwei Buch-Treffer');
  ok(/Buch/.test(r[0].label), 'erster Treffer beginnt mit Buch');
});
test('Palette: leere Query liefert alphabetisch sortierte Liste', function () {
  var ein = [
    { label: 'Zentral' }, { label: 'Anlagen' }, { label: 'Mitte' }
  ];
  var r = Palette.suche(ein, '');
  eq(r[0].label, 'Anlagen', 'Anlagen zuerst');
  eq(r[2].label, 'Zentral', 'Zentral zuletzt');
});
test('Palette: Sub-Feld wird ebenfalls durchsucht, Label-Treffer bevorzugt', function () {
  var ein = [
    { label: 'Steuer', sub: 'KSt, GewSt' },
    { label: 'GoBD',   sub: 'Steuerrückstellung Hinweise' }
  ];
  var r = Palette.suche(ein, 'steuer');
  eq(r[0].label, 'Steuer', 'Label-Treffer Steuer zuerst');
});

/* ---- Buchungsvorlagen ------------------------------------------------ */
test('Vorlagen: pruefe akzeptiert vollstaendige Vorlage', function () {
  var v = { name: 'Adobe', text: 'Adobe CC', soll: '6805', haben: '1800', betrag: 71.99 };
  eq(Vorlagen.pruefe(v).ok, true, 'gueltig');
});
test('Vorlagen: pruefe verlangt Name, Soll, Haben', function () {
  ok(!Vorlagen.pruefe({ soll: '6805', haben: '1800' }).ok, 'ohne Name');
  ok(!Vorlagen.pruefe({ name: 'X', haben: '1800' }).ok, 'ohne Soll');
  ok(!Vorlagen.pruefe({ name: 'X', soll: '6805' }).ok, 'ohne Haben');
});
test('Vorlagen: gleiches Soll und Haben wird abgelehnt', function () {
  var r = Vorlagen.pruefe({ name: 'X', soll: '1800', haben: '1800' });
  eq(r.ok, false, 'soll = haben');
});
test('Vorlagen: anwenden uebertraegt Felder mit Datum', function () {
  var v = { name: 'Adobe', text: 'Adobe CC', soll: '6805', haben: '1800', betrag: 71.99 };
  var b = Vorlagen.anwenden(v, '2026-05-20');
  eq(b.datum, '2026-05-20', 'datum');
  eq(b.soll, '6805', 'soll');
  eq(b.haben, '1800', 'haben');
  eq(b.text, 'Adobe CC', 'text');
  eq(b.betrag, 71.99, 'betrag');
});
test('Vorlagen: sortiert alphabetisch nach Name', function () {
  var l = [{ name: 'Zebra' }, { name: 'Adobe' }, { name: 'Microsoft' }];
  var s = Vorlagen.sortiert(l);
  eq(s[0].name, 'Adobe', 'A zuerst');
  eq(s[2].name, 'Zebra', 'Z zuletzt');
});
test('Vorlagen: naechsteFaelligkeit folgt dem Takt', function () {
  var v = { name: 'X', soll: '6805', haben: '1800',
    wiederkehrend: { takt: 'monatlich', letzteAusfuehrung: '2026-04-15' } };
  eq(Vorlagen.naechsteFaelligkeit(v), '2026-05-15', 'monatlich');
  v.wiederkehrend.takt = 'quartalsweise';
  eq(Vorlagen.naechsteFaelligkeit(v), '2026-07-15', 'quartalsweise');
  v.wiederkehrend.takt = 'jaehrlich';
  eq(Vorlagen.naechsteFaelligkeit(v), '2027-04-15', 'jährlich');
});
test('Vorlagen: istFaellig vergleicht naechsten Termin mit heute', function () {
  var v = { name: 'X', soll: '6805', haben: '1800',
    wiederkehrend: { takt: 'monatlich', letzteAusfuehrung: '2026-04-15' } };
  ok(!Vorlagen.istFaellig(v, '2026-05-01'), 'vor Termin: nicht fällig');
  ok(Vorlagen.istFaellig(v, '2026-05-15'), 'am Termin: fällig');
  ok(Vorlagen.istFaellig(v, '2026-06-30'), 'nach Termin: fällig');
});
test('Vorlagen: ohne wiederkehrend-Flag nicht fällig', function () {
  ok(!Vorlagen.istFaellig({ name: 'X' }, '2026-05-20'), 'keine Wiederholung');
});
test('Vorlagen: ohne letzteAusfuehrung sofort fällig (Erstaufruf)', function () {
  var v = { name: 'X', wiederkehrend: { takt: 'monatlich' } };
  ok(Vorlagen.istFaellig(v, '2026-05-20'), 'erstmalige Fälligkeit');
});
test('Vorlagen: faellige filtert nur den fälligen Teil', function () {
  var liste = [
    { name: 'A', wiederkehrend: { takt: 'monatlich', letzteAusfuehrung: '2026-04-01' } },
    { name: 'B', wiederkehrend: { takt: 'monatlich', letzteAusfuehrung: '2026-05-10' } },
    { name: 'C' }
  ];
  var r = Vorlagen.faellige(liste, '2026-05-15');
  eq(r.length, 1, 'nur A fällig');
  eq(r[0].vorlage.name, 'A', '');
});
test('Vorlagen: markiereAusgefuehrt setzt letzteAusfuehrung', function () {
  var v = { name: 'X', wiederkehrend: { takt: 'monatlich' } };
  Vorlagen.markiereAusgefuehrt(v, '2026-05-20');
  eq(v.wiederkehrend.letzteAusfuehrung, '2026-05-20', '');
});

/* ---- Belegnummern: Lueckenanalyse Nummernkreis (§ 14 UStG) ---------- */
test('Belegnummern: parse zerlegt Reihe und laufende Nummer', function () {
  var p = Belegnummern.parse('RE-2026-0042');
  eq(p.reihe, 'RE-2026-', 'reihe');
  eq(p.nummer, 42, 'nummer');
  eq(p.breite, 4, 'breite');
  eq(p.suffix, '', 'suffix');
});
test('Belegnummern: parse nimmt die LETZTE Ziffernfolge als Nummer', function () {
  var p = Belegnummern.parse('2026-1');
  eq(p.reihe, '2026-', 'Jahr bleibt in der Reihe');
  eq(p.nummer, 1, 'nummer');
});
test('Belegnummern: parse ohne Ziffer liefert null', function () {
  eq(Belegnummern.parse('ABC'), null, 'keine Ziffer');
  eq(Belegnummern.parse(''), null, 'leer');
  eq(Belegnummern.parse(null), null, 'null');
});
test('Belegnummern: lueckenlose Reihe ist ok', function () {
  var r = Belegnummern.analysiere(['RE-2026-0001', 'RE-2026-0002', 'RE-2026-0003']);
  ok(r.ok, 'ok');
  eq(r.luecken.length, 0, 'keine Luecken');
  eq(r.reihen.length, 1, 'eine Reihe');
  ok(r.reihen[0].vollstaendig, 'vollstaendig');
  eq(r.reihen[0].von, 1, 'von');
  eq(r.reihen[0].bis, 3, 'bis');
});
test('Belegnummern: erkennt eine fehlende Nummer', function () {
  var r = Belegnummern.analysiere(['RE-2026-0001', 'RE-2026-0002', 'RE-2026-0004']);
  ok(!r.ok, 'nicht ok');
  eq(r.luecken.length, 1, 'eine Luecke');
  eq(r.luecken[0], 'RE-2026-0003', 'fehlt formatiert mit fuehrender Null');
  eq(r.reihen[0].lueckenAnzahl, 1, 'lueckenAnzahl');
});
test('Belegnummern: Jahreswechsel ergibt zwei eigenstaendige Reihen', function () {
  var r = Belegnummern.analysiere([
    'RE-2025-0001', 'RE-2025-0002',
    'RE-2026-0001', 'RE-2026-0002'
  ]);
  eq(r.reihen.length, 2, 'zwei Reihen');
  ok(r.ok, 'beide lueckenlos => ok');
});
test('Belegnummern: Dublette wird gemeldet', function () {
  var r = Belegnummern.analysiere(['RE-2026-0001', 'RE-2026-0002', 'RE-2026-0002']);
  eq(r.dubletten.length, 1, 'eine Dublette');
  eq(r.dubletten[0], 'RE-2026-0002', '');
  ok(!r.ok, 'Dublette => nicht ok');
});
test('Belegnummern: nicht parsbare Nummern landen in unparsbar', function () {
  var r = Belegnummern.analysiere(['RE-2026-0001', 'ENTWURF', '']);
  eq(r.unparsbar.length, 1, 'nur ENTWURF unparsbar (leer ignoriert)');
  eq(r.unparsbar[0], 'ENTWURF', '');
});
test('Belegnummern: einzelne Nummer hat keine Luecke', function () {
  var r = Belegnummern.analysiere(['RE-2026-0005']);
  ok(r.ok, 'ok');
  eq(r.reihen[0].von, 5, 'von == bis');
  eq(r.reihen[0].bis, 5, '');
});
test('Belegnummern: riesige Luecke wird gekuerzt, Anzahl bleibt exakt', function () {
  var r = Belegnummern.analysiere(['A-1', 'A-5000']);
  eq(r.reihen[0].lueckenAnzahl, 4998, 'exakte Lueckenzahl 2..4999');
  ok(r.reihen[0].gekuerzt, 'gekuerzt-Flag gesetzt');
  ok(r.reihen[0].luecken.length <= Belegnummern.MAX_LUECKEN, 'Liste gedeckelt');
});

/* ---- Sicherheit: Pfad-Traversal-Schutz in store.sicher() ----------- */
test('store.sicher: reine Punkt-Segmente (.., ., ...) werden auf STANDARD entschärft', function () {
  eq(Store.sicher('..'), Store.STANDARD, 'mandant=.. darf nicht aus dem Verzeichnis ausbrechen');
  eq(Store.sicher('.'), Store.STANDARD, '. (aktuelles Verzeichnis) entschärft');
  eq(Store.sicher('...'), Store.STANDARD, '... entschärft');
  eq(Store.sicher(''), Store.STANDARD, 'leer -> STANDARD');
  eq(Store.sicher(null), Store.STANDARD, 'null -> STANDARD');
});
test('store.sicher: Slashes/Sonderzeichen werden zu _, legitime Punkte bleiben', function () {
  ok(Store.sicher('m/x').indexOf('/') < 0, 'kein Slash im Ergebnis');
  ok(Store.sicher('../etc') !== '..', 'Traversal-Versuch ist kein reines ..');
  ok(Store.sicher('../etc').indexOf('/') < 0, 'kein Slash im Traversal-Versuch');
  eq(Store.sicher('v2.0'), 'v2.0', 'Punkt innerhalb eines Namens bleibt erhalten');
  eq(Store.sicher('A-123'), 'A-123', 'normale ID unverändert');
});

/* ---- Mandanten-Migration (Welle 7, Schritt a) ---------------------- */
var MM_JETZT = { jetzt: '2026-06-05T00:00:00.000Z' };
test('MandantenMigration: v1 -> v2 ordnet alles Mandant standard zu', function () {
  var alt = {
    unternehmen: { name: 'Lindgruen GmbH', ort: 'Leipzig' },
    abschluesse: [{ id: 'A1', stichtag: '2024-12-31' }, { id: 'A2', stichtag: '2023-12-31' }]
  };
  var v2 = MandantenMigration.migriere(alt, MM_JETZT);
  eq(v2.version, 2, 'version 2');
  eq(v2.mandanten.length, 1, 'ein Mandant');
  eq(v2.mandanten[0].id, 'standard', 'id standard');
  eq(v2.mandanten[0].name, 'Lindgruen GmbH', 'Name aus Unternehmen');
  eq(v2.mandanten[0].angelegtAm, '2026-06-05T00:00:00.000Z', 'jetzt injiziert');
  eq(v2.unternehmen.length, 1, 'ein Unternehmen');
  eq(v2.unternehmen[0].mandantId, 'standard', 'Unternehmen mandantId');
  eq(v2.unternehmen[0].ort, 'Leipzig', 'Unternehmensdaten erhalten');
  eq(v2.abschluesse.length, 2, 'beide Abschluesse erhalten');
  ok(v2.abschluesse.every(function (a) { return a.mandantId === 'standard'; }), 'alle mandantId');
});
test('MandantenMigration: verlustfrei (id-Menge identisch)', function () {
  var alt = { unternehmen: { name: 'X' },
    abschluesse: [{ id: 'A1' }, { id: 'A2' }, { id: 'A3' }] };
  var v2 = MandantenMigration.migriere(alt, MM_JETZT);
  var ids = v2.abschluesse.map(function (a) { return a.id; }).sort().join(',');
  eq(ids, 'A1,A2,A3', 'keine Abschluss-id verloren oder dazuerfunden');
});
test('MandantenMigration: idempotent (zweimal == einmal)', function () {
  var alt = { unternehmen: { name: 'X' }, abschluesse: [{ id: 'A1', stichtag: '2024-12-31' }] };
  var einmal = MandantenMigration.migriere(alt, MM_JETZT);
  var zweimal = MandantenMigration.migriere(einmal, MM_JETZT);
  eq(JSON.stringify(zweimal), JSON.stringify(einmal), 'zweite Migration aendert nichts');
  eq(zweimal.mandanten.length, 1, 'Mandant nicht verdoppelt');
});
test('MandantenMigration: bereits migrierter Stand bleibt unveraendert', function () {
  var v2 = { version: 2, mandanten: [{ id: 'standard', name: 'A', angelegtAm: 't' }],
    unternehmen: [{ mandantId: 'standard', name: 'A' }],
    abschluesse: [{ id: 'A1', mandantId: 'standard' }] };
  ok(MandantenMigration.istMigriert(v2), 'als migriert erkannt');
  var r = MandantenMigration.migriere(v2, MM_JETZT);
  eq(r.mandanten.length, 1, 'nicht verdoppelt');
  eq(r.abschluesse[0].mandantId, 'standard', 'mandantId erhalten');
});
test('MandantenMigration: fresh install (keine Daten) ohne Phantom-Mandant', function () {
  var leer = MandantenMigration.migriere({ unternehmen: null, abschluesse: [] }, MM_JETZT);
  eq(leer.mandanten.length, 0, 'kein Phantom-Mandant');
  eq(leer.abschluesse.length, 0, '');
  var nullArg = MandantenMigration.migriere(null, MM_JETZT);
  eq(nullArg.mandanten.length, 0, 'null-Eingabe robust');
});
test('MandantenMigration: Abschluesse ohne Unternehmen -> Name Fallback Standard', function () {
  var v2 = MandantenMigration.migriere({ unternehmen: null, abschluesse: [{ id: 'A1' }] }, MM_JETZT);
  eq(v2.mandanten.length, 1, 'Mandant fuer verwaiste Abschluesse');
  eq(v2.mandanten[0].name, 'Standard', 'Fallback-Name');
  eq(v2.unternehmen.length, 0, 'kein Unternehmen');
  eq(v2.abschluesse[0].mandantId, 'standard', 'Abschluss zugeordnet');
});
test('MandantenMigration: vorhandene fremde mandantId wird NICHT ueberschrieben', function () {
  var teil = { unternehmen: null, abschluesse: [{ id: 'A1', mandantId: 'kunde-b' }] };
  var r = MandantenMigration.migriere(teil, MM_JETZT);
  eq(r.abschluesse[0].mandantId, 'kunde-b', 'fremde mandantId bleibt (kein Clobber auf standard)');
  ok(r.mandanten.some(function (m) { return m.id === 'kunde-b'; }),
     'Mandant fuer fremde id angelegt (nicht verwaist)');
});
test('MandantenMigration: EDGE1 - abgebrochener Lauf wird vervollstaendigt', function () {
  // Crash mittendrin: A1 hat schon mandantId, A2 noch nicht, mandanten[] fehlt.
  var partiell = { abschluesse: [{ id: 'A1', mandantId: 'standard' }, { id: 'A2' }] };
  var r = MandantenMigration.migriere(partiell, MM_JETZT);
  eq(r.abschluesse.length, 2, 'beide Abschluesse erhalten (kein Verlust)');
  ok(r.abschluesse.every(function (a) { return a.mandantId === 'standard'; }),
     'A2 wird nachgezogen statt verwaist');
  eq(r.mandanten.length, 1, 'Mandant standard angelegt');
  ok(MandantenMigration.istMigriert(r), 'Ergebnis ist vollstaendig migriert');
});
test('MandantenMigration: partiell migriert gilt NICHT als istMigriert', function () {
  ok(!MandantenMigration.istMigriert({
    mandanten: [{ id: 'standard' }],
    abschluesse: [{ id: 'A1', mandantId: 'standard' }, { id: 'A2' }]
  }), 'ein Satz ohne mandantId => nicht vollstaendig');
});
test('MandantenMigration: tiefe Kopie - Original bleibt unangetastet', function () {
  var alt = { unternehmen: { name: 'X' }, abschluesse: [{ id: 'A1' }] };
  MandantenMigration.migriere(alt, MM_JETZT);
  ok(!('mandantId' in alt.abschluesse[0]), 'Original-Abschluss nicht mutiert');
  ok(!('mandantId' in alt.unternehmen), 'Original-Unternehmen nicht mutiert');
});

/* ---- Server-Dateilayout-Migration (Welle 7, Schritt a/3) ----------- */
var StoreMig = require('../lib/mandanten-store-migration.js');
(function () {
  var sfs = require('fs'), sos = require('os'), spath = require('path');
  var SMIG = { ts: '2026-06-06T00-00-00', jetzt: '2026-06-06T00:00:00.000Z' };
  function tmpBase() { return sfs.mkdtempSync(spath.join(sos.tmpdir(), 'obz-mig-')); }
  function altLayout(base, withUnt, ids) {
    if (withUnt) sfs.writeFileSync(spath.join(base, 'unternehmen.json'),
      JSON.stringify({ name: 'Lindgruen GmbH', ort: 'Leipzig' }));
    var ad = spath.join(base, 'abschluesse'); sfs.mkdirSync(ad, { recursive: true });
    (ids || []).forEach(function (id) {
      sfs.writeFileSync(spath.join(ad, id + '.json'),
        JSON.stringify({ id: id, stichtag: '2024-12-31' }));
    });
  }
  function weg(b) { sfs.rmSync(b, { recursive: true, force: true }); }

  test('StoreMig: altes Layout wird erkannt', function () {
    var b = tmpBase(); altLayout(b, true, ['A1']);
    ok(StoreMig.istAltesLayout(b), 'erkannt');
    weg(b);
  });
  test('StoreMig: migriert verlustfrei, Pre-Backup, Originale bleiben', function () {
    var b = tmpBase(); altLayout(b, true, ['A1', 'A2']);
    var r = StoreMig.migriereDateiLayout(b, SMIG);
    ok(r.migriert, 'migriert');
    eq(r.anzahlAbschluesse, 2, 'beide Abschluesse');
    ok(sfs.existsSync(spath.join(b, 'mandanten', 'standard', 'unternehmen.json')), 'unternehmen im Ziel');
    ok(sfs.existsSync(spath.join(b, 'mandanten', 'standard', 'abschluesse', 'A1.json')), 'A1 im Ziel');
    ok(sfs.existsSync(spath.join(b, 'mandanten', 'standard', 'abschluesse', 'A2.json')), 'A2 im Ziel');
    var idx = JSON.parse(sfs.readFileSync(spath.join(b, 'mandanten.json'), 'utf8'));
    eq(idx.length, 1, 'ein Mandant'); eq(idx[0].id, 'standard', 'id'); eq(idx[0].name, 'Lindgruen GmbH', 'Name');
    ok(sfs.existsSync(spath.join(r.backupDir, 'abschluesse', 'A1.json')), 'Pre-Backup A1');
    ok(sfs.existsSync(spath.join(r.backupDir, 'unternehmen.json')), 'Pre-Backup unternehmen');
    ok(sfs.existsSync(spath.join(b, 'unternehmen.json')), 'Original unternehmen bleibt');
    ok(sfs.existsSync(spath.join(b, 'abschluesse', 'A1.json')), 'Original A1 bleibt');
    weg(b);
  });
  test('StoreMig: Zielinhalt == Quellinhalt (verlustfrei)', function () {
    var b = tmpBase(); altLayout(b, true, ['A1']);
    StoreMig.migriereDateiLayout(b, SMIG);
    var quelle = sfs.readFileSync(spath.join(b, 'abschluesse', 'A1.json'), 'utf8');
    var ziel = sfs.readFileSync(spath.join(b, 'mandanten', 'standard', 'abschluesse', 'A1.json'), 'utf8');
    eq(ziel, quelle, 'Abschluss-Inhalt identisch kopiert');
    weg(b);
  });
  test('StoreMig: idempotent (zweiter Lauf no-op)', function () {
    var b = tmpBase(); altLayout(b, true, ['A1']);
    StoreMig.migriereDateiLayout(b, SMIG);
    var r2 = StoreMig.migriereDateiLayout(b, SMIG);
    ok(!r2.migriert, 'kein zweiter Lauf'); eq(r2.grund, 'bereits-migriert', '');
    weg(b);
  });
  test('StoreMig: keine Altdaten -> kein Lauf', function () {
    var b = tmpBase();
    var r = StoreMig.migriereDateiLayout(b, SMIG);
    ok(!r.migriert, ''); eq(r.grund, 'keine-altdaten', '');
    weg(b);
  });
})();

/* ---- Autocomplete: Konto-Vorschlaege aus Journal -------------------- */
test('Autocomplete: lernt das passende Konto aus drei früheren Buchungen', function () {
  var j = [
    { text: 'Adobe CC',     soll: '6805', haben: '1800' },
    { text: 'Adobe Lizenz', soll: '6805', haben: '1800' },
    { text: 'Adobe Photo',  soll: '6805', haben: '1800' }
  ];
  var v = Autocomplete.vorschlaege('Adobe Cloud', j);
  ok(v.length >= 1, 'mindestens ein Vorschlag');
  eq(v[0].konto, '6805', 'Top-Vorschlag 6805');
});
test('Autocomplete: häufigstes Konto zuerst, alternatives danach', function () {
  var j = [
    { text: 'Telekom DSL', soll: '6805', haben: '1800' },
    { text: 'Telekom DSL', soll: '6805', haben: '1800' },
    { text: 'Telekom Mobilfunk', soll: '6300', haben: '1800' }
  ];
  var v = Autocomplete.vorschlaege('Telekom', j);
  eq(v[0].konto, '6805', '2x 6805 zuerst');
  eq(v[1].konto, '6300', '1x 6300 danach');
});
test('Autocomplete: leerer Text liefert keine Vorschläge', function () {
  var j = [{ text: 'Adobe', soll: '6805', haben: '1800' }];
  eq(Autocomplete.vorschlaege('', j).length, 0, '');
  eq(Autocomplete.vorschlaege('  ', j).length, 0, '');
});
test('Autocomplete: ohne passendes Token kein Vorschlag', function () {
  var j = [{ text: 'Adobe', soll: '6805', haben: '1800' }];
  eq(Autocomplete.vorschlaege('Lufthansa', j).length, 0, '');
});
test('Autocomplete: stornierte Buchungen werden ignoriert', function () {
  var j = [
    { text: 'Adobe', soll: '6805', haben: '1800', storniert: true },
    { text: 'Adobe', soll: '6300', haben: '1800' }
  ];
  var v = Autocomplete.vorschlaege('Adobe', j);
  eq(v.length, 1, 'nur die nicht-stornierte zählt');
  eq(v[0].konto, '6300', '');
});
test('Autocomplete: Haben-Feld separat abfragbar', function () {
  var j = [{ text: 'Lufthansa', soll: '6650', haben: '1800' }];
  var s = Autocomplete.vorschlaege('Lufthansa', j, { feld: 'soll' });
  var h = Autocomplete.vorschlaege('Lufthansa', j, { feld: 'haben' });
  eq(s[0].konto, '6650', '');
  eq(h[0].konto, '1800', '');
});

/* ---- Buchungs-Plausi (vor Aufnahme ins Journal) --------------------- */
test('BuchungsPruefung: gültige Buchung passiert ohne Fehler', function () {
  var r = BuchungsPruefung.pruefe(
    { datum: '2026-03-15', betrag: 100, soll: '6815', haben: '1800' },
    { beginn: '2026-01-01', stichtag: '2026-12-31' });
  eq(r.ok, true, '');
  eq(r.fehler.length, 0, '');
});
test('BuchungsPruefung: Soll = Haben wird abgelehnt', function () {
  var r = BuchungsPruefung.pruefe(
    { datum: '2026-03-15', betrag: 100, soll: '1800', haben: '1800' });
  eq(r.ok, false, '');
});
test('BuchungsPruefung: Aufwand auf Aufwand gibt Warnung', function () {
  var r = BuchungsPruefung.pruefe(
    { datum: '2026-03-15', betrag: 100, soll: '6815', haben: '6300' });
  eq(r.ok, true, 'keine harten Fehler');
  ok(r.warnungen.some(function (w) { return /Aufwand/.test(w); }), '');
});
test('BuchungsPruefung: Datum nach Stichtag warnt', function () {
  var r = BuchungsPruefung.pruefe(
    { datum: '2027-01-10', betrag: 100, soll: '6815', haben: '1800' },
    { beginn: '2026-01-01', stichtag: '2026-12-31' });
  ok(r.warnungen.some(function (w) { return /nach dem Bilanzstichtag/.test(w); }), '');
});
test('BuchungsPruefung: EBK 9000 ohne Erlaubnis warnt', function () {
  var r = BuchungsPruefung.pruefe(
    { datum: '2026-03-15', betrag: 100, soll: '1800', haben: '9000' });
  ok(r.warnungen.some(function (w) { return /9000/.test(w); }), '');
  var r2 = BuchungsPruefung.pruefe(
    { datum: '2026-03-15', betrag: 100, soll: '1800', haben: '9000' },
    { erlaubeEbk: true });
  ok(!r2.warnungen.some(function (w) { return /9000/.test(w); }), 'mit Erlaubnis kein Hinweis');
});

/* ---- Offene Buchung bearbeiten (GitHub #1) ---------------------------- */
test('BuchungsPruefung.bearbeite: Umkontieren einer offenen Buchung, Rest bleibt', function () {
  var alt = { id: 'B-CAMT-1-0', datum: '2026-03-15', betrag: 119, text: 'Telekom',
    soll: '6300', haben: '1800', beleg: { name: 'r.pdf', sha256: 'ab' } };
  var unklar = BuchungsPruefung.bearbeite(alt, { soll: '6805', betrag: '119.004' });
  eq(unklar.ok, false, 'mehrdeutige Eingabe nicht automatisch runden');
  eq(alt.betrag, 119, 'vorhandener Betrag bleibt unverändert');
  var r = BuchungsPruefung.bearbeite(alt, { soll: '6805', betrag: '119,00', text: 'Telekom',
    datum: '2026-03-15', haben: '1800' }, { beginn: '2026-01-01', stichtag: '2026-12-31' });
  eq(r.ok, true, 'ok');
  eq(r.buchung.soll, '6805', 'neues Soll');
  eq(r.buchung.betrag, 119, 'centgenaue Eingabe');
  eq(r.buchung.id, 'B-CAMT-1-0', 'id bleibt');
  eq(r.buchung.beleg.sha256, 'ab', 'Beleg bleibt');
  eq(r.aenderungen.length, 1, 'nur das Soll-Konto zählt als Änderung');
  eq(r.aenderungen[0].feld, 'soll', '');
  eq(r.aenderungen[0].alt, '6300', '');
  eq(alt.soll, '6300', 'Original unverändert');
});
test('BuchungsPruefung.bearbeite: festgeschriebene Buchung wird abgewiesen', function () {
  var r = BuchungsPruefung.bearbeite(
    { id: 'B-1', datum: '2026-03-15', betrag: 100, soll: '6815', haben: '1800', fest: true },
    { betrag: 200 });
  eq(r.ok, false, '');
  ok(/festgeschrieben/.test(r.fehler[0]), r.fehler[0]);
});
test('BuchungsPruefung.bearbeite: ungültige Änderung läuft durch die Plausi', function () {
  var alt = { id: 'B-1', datum: '2026-03-15', betrag: 100, soll: '6815', haben: '1800' };
  eq(BuchungsPruefung.bearbeite(alt, { haben: '6815' }).ok, false, 'Soll = Haben');
  eq(BuchungsPruefung.bearbeite(alt, { betrag: 0 }).ok, false, 'Betrag 0');
  var w = BuchungsPruefung.bearbeite(alt, { datum: '2025-12-30' },
    { beginn: '2026-01-01', stichtag: '2026-12-31' });
  eq(w.ok, true, 'Datum vor GJ ist nur ein Hinweis');
  ok(w.warnungen.some(function (x) { return /Geschaeftsjahresbeginn/.test(x); }), '');
});
test('BuchungsPruefung.bearbeite: Stornobuchung nur Datum/Text änderbar', function () {
  var st = { id: 'B-2', datum: '2027-02-01', betrag: 100, soll: '1800', haben: '6815',
    text: 'Storno: X', stornoVon: 'B-1' };
  var r = BuchungsPruefung.bearbeite(st, { datum: '2026-12-31', text: 'Storno: X (Fehlbuchung)' });
  eq(r.ok, true, 'Datum/Text erlaubt');
  eq(r.aenderungen.length, 2, '');
  var r2 = BuchungsPruefung.bearbeite(st, { betrag: 90, soll: '1810' });
  eq(r2.ok, false, 'Betrag/Konto gesperrt');
  eq(r2.fehler.length, 1, 'eine Meldung, nicht je Feld');
});
test('BuchungsPruefung.bearbeite: Eröffnungsbuchung darf 9000 behalten', function () {
  var r = BuchungsPruefung.bearbeite(
    { id: 'B-EB-1-0', datum: '2026-01-01', betrag: 500, soll: '1800', haben: '9000',
      eroeffnung: true }, { betrag: 550 });
  eq(r.ok, true, '');
  ok(!r.warnungen.some(function (w) { return /9000/.test(w); }), 'kein EBK-Hinweis');
  eq(r.buchung.eroeffnung, true, '');
  var st = BuchungsPruefung.bearbeite(
    { id: 'B-S', datum: '2026-01-02', betrag: 500, soll: '9000', haben: '1800', stornoVon: 'B-EB-1-0' },
    { text: 'Storno: Eröffnung Bank' });
  ok(!st.warnungen.some(function (w) { return /9000/.test(w); }), 'Storno einer EB: kein EBK-Hinweis');
});

/* ---- Fristen-Dashboard ----------------------------------------------- */
test('Fristen: UStVA-Abgabe je Zeitraum, mit Dauerfristverlängerung und § 108 Abs. 3 AO', function () {
  var q1 = Fristen.ustvaFrist('2026-03-31');
  eq(q1.frist, '2026-04-10', '§ 18 Abs. 1 UStG: 10. Tag nach Ablauf des Quartals');
  eq(q1.verschoben, false, 'Freitag bleibt');
  var q1d = Fristen.ustvaFrist('2026-03-31', { dauerfrist: true });
  eq(q1d.frist, '2026-05-11', '§ 46 UStDV: einen Monat später, Sonntag → Montag');
  eq(q1d.verschoben, true, 'verschoben');
  ok(/§ 46 UStDV/.test(q1d.paragraph) && /§ 108 Abs. 3 AO/.test(q1d.paragraph), q1d.paragraph);
  eq(Fristen.ustvaFrist('2026-12-31').frist, '2027-01-11', 'Dezember: 10.01.2027 ist Sonntag');
  eq(Fristen.ustvaFrist('2026-12-31', { dauerfrist: true }).frist, '2027-02-10', 'Dezember mit DFV');
  eq(Fristen.ustvaFrist('2026-05-31').frist, '2026-06-10', 'Monat Mai');
  eq(Fristen.ustvaFrist('kein Datum'), null, 'ungültiges Datum');
});
test('Fristen: JA-Aufstellung 6 Monate nach Stichtag', function () {
  var u = {}, abs = [{ id: 'A', art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31',
    bezeichnung: 'Jahresabschluss 2025' }];
  var r = Fristen.naechsteFristen(u, abs, '2026-05-20');
  var auf = r.find(function (x) { return x.art === 'aufstellung'; });
  ok(auf, 'Aufstellungs-Frist gelistet');
  eq(auf.frist, '2026-06-30', 'frist');
  ok(auf.restTage > 0 && auf.restTage <= 45, 'Frist noch knapp da');
  // 41 Tage Rest -> ampel = gruen (Schwelle ist 30)
  eq(auf.ampel, 'gruen', '41 Tage > 30 -> gruen');
  // Direkt am Vortag des 30-Tage-Limits sollte aber gelb sein:
  var r2 = Fristen.naechsteFristen(u, abs, '2026-06-01');
  var auf2 = r2.find(function (x) { return x.art === 'aufstellung'; });
  eq(auf2.ampel, 'gelb', 'innerhalb 30 Tage = gelb');
});
test('Fristen: Aufstellung bei Stichtag am Monatsletzten endet am Monatsletzten', function () {
  function auf(stichtag, klasse) {
    return Fristen.naechsteFristen({}, [{ id: 'A', art: 'JAHRESABSCHLUSS', stichtag: stichtag,
      groessenklasse: klasse }], '2026-01-01').find(function (x) { return x.art === 'aufstellung'; }).frist;
  }
  eq(auf('2026-06-30'), '2026-12-31', '30.06. + 6 Monate = 31.12.');
  eq(auf('2026-09-30', 'MITTEL'), '2026-12-31', '30.09. + 3 Monate = 31.12.');
  eq(auf('2027-02-28'), '2027-08-31', '28.02. + 6 Monate = 31.08.');
  eq(auf('2026-12-31'), '2027-06-30', '31.12. + 6 Monate = 30.06.');
  eq(auf('2026-06-15'), '2026-12-15', 'kein Monatsende: gleicher Tag');
});
test('Fristen: Offenlegung 12 Monate, verstrichen = rot', function () {
  var u = {}, abs = [{ id: 'A', art: 'JAHRESABSCHLUSS', stichtag: '2024-12-31',
    bezeichnung: 'Jahresabschluss 2024' }];
  var r = Fristen.naechsteFristen(u, abs, '2026-05-20');
  var off = r.find(function (x) { return x.art === 'offenlegung'; });
  eq(off.frist, '2025-12-31', 'frist');
  eq(off.ampel, 'rot', 'Frist verstrichen');
});
test('Fristen: Aufbewahrung ab Jahresende der Aufstellung und Feststellung', function () {
  var u = {}, abs = [{ id: 'A', art: 'JAHRESABSCHLUSS', stichtag: '2024-12-31' }];
  var r = Fristen.naechsteFristen(u, abs, '2026-05-20');
  var auf = r.find(function (x) { return x.art === 'aufbewahrung'; });
  ok(auf, 'Aufbewahrung gelistet');
  eq(auf.frist, '2035-12-31', 'Folgejahr geschätzt');
  ok(/Schätzung/.test(auf.titel));
  abs[0].aufgestelltAm='2025-03-15';
  abs[0].festgestelltAm='2026-01-19';
  eq(Fristen.naechsteFristen(u,abs,'2026-05-20').find(function(x){return x.art==='aufbewahrung';}).frist,'2036-12-31');
  eq(auf.ampel, 'gruen', 'noch weit hin');
});
test('Fristen: Buchungsbelege 8 Jahre nach Stichtag (BEG IV)', function () {
  var u = {}, abs = [{ id: 'A', art: 'JAHRESABSCHLUSS', stichtag: '2024-12-31' }];
  var r = Fristen.naechsteFristen(u, abs, '2026-05-20');
  var bel = r.find(function (x) { return x.art === 'aufbewahrung-belege'; });
  ok(bel, 'Buchungsbeleg-Frist gelistet');
  eq(bel.frist, '2032-12-31', '8 Jahre nach Stichtag');
  var abschl = r.find(function (x) { return x.art === 'aufbewahrung'; });
  eq(abschl.frist, '2035-12-31', 'Abschluss-Aufbewahrung bleibt 10 Jahre');
});
test('Fristen: Eröffnungsbilanz hat nur Aufbewahrung', function () {
  var u = {}, abs = [{ id: 'A', art: 'EROEFFNUNGSBILANZ', stichtag: '2020-01-01' }];
  var r = Fristen.naechsteFristen(u, abs, '2026-05-20');
  ok(r.some(function (x) { return x.art === 'aufbewahrung'; }), 'Aufbewahrung da');
  ok(!r.some(function (x) { return x.art === 'aufstellung'; }), 'keine Aufstellung');
  ok(!r.some(function (x) { return x.art === 'offenlegung'; }), 'keine Offenlegung');
});
test('Fristen: UStVA wird gelistet, Kleinunternehmer skip', function () {
  var r = Fristen.naechsteFristen({}, [], '2026-05-20');
  ok(r.some(function (x) { return x.art === 'ustva'; }), 'UStVA gelistet');
  var rk = Fristen.naechsteFristen({ kleinunternehmer: true }, [], '2026-05-20');
  ok(!rk.some(function (x) { return x.art === 'ustva'; }), 'Kleinunternehmer: keine UStVA');
});
test('Fristen: UStVA-Termin am Wochenende/Feiertag verschiebt sich auf den nächsten Werktag (§ 108 Abs. 3 AO)', function () {
  function ust(heute) { return Fristen.naechsteFristen({}, [], heute).find(function (x) { return x.art === 'ustva'; }); }
  var okt = ust('2026-10-01');                       // 10.10.2026 = Samstag
  eq(okt.frist, '2026-10-12', 'Samstag -> Montag');
  ok(/108 Abs\. 3 AO/.test(okt.paragraph), 'Verschiebung begründet');
  var so = ust('2026-10-11');                        // Sonntag nach dem 10.: Termin 12.10. noch offen
  eq(so.frist, '2026-10-12', 'verschobener Termin bleibt der nächste');
  ok(/September/.test(so.titel), 'deckt weiterhin den Vormonat ab');
  eq(ust('2020-04-01').frist, '2020-04-14', 'Karfreitag 10.04.2020 + Ostermontag -> Dienstag');
  var normal = ust('2026-05-20');                    // 10.06.2026 = Mittwoch
  eq(normal.frist, '2026-06-10', 'Werktag bleibt');
  ok(!/108/.test(normal.paragraph), 'ohne Verschiebung kein Zusatz');
});
test('Fristen: Kleinunternehmer mit § 13b-Buchung im Meldezeitraum bekommt UStVA-Frist', function () {
  var ab = [{ stichtag: '2026-12-31', art: 'JAHRESABSCHLUSS', buchungen: [
    { datum: '2026-04-15', soll: '1407', haben: '3837', betrag: 190 }
  ] }];
  // 2026-05-05: naechste UStVA (10.05.) deckt den April ab -> § 13b im Zeitraum.
  var r = Fristen.naechsteFristen({ kleinunternehmer: true }, ab, '2026-05-05');
  ok(r.some(function (x) { return x.art === 'ustva' && /18 Abs\. 4a/.test(x.paragraph); }),
     'UStVA-Frist mit § 18 Abs. 4a UStG gelistet');
  // 2026-07-05: naechste UStVA deckt den Juni ab -> keine § 13b-Buchung -> skip.
  var r2 = Fristen.naechsteFristen({ kleinunternehmer: true }, ab, '2026-07-05');
  ok(!r2.some(function (x) { return x.art === 'ustva'; }),
     'ohne § 13b im Meldezeitraum weiterhin keine UStVA-Frist');
  // Erwerbsteuer (3804) zaehlt ebenfalls (§ 1 Abs. 1 Nr. 5 UStG).
  var abE = [{ stichtag: '2026-12-31', art: 'JAHRESABSCHLUSS', buchungen: [
    { datum: '2026-04-20', soll: '1404', haben: '3804', betrag: 95 }
  ] }];
  var r3 = Fristen.naechsteFristen({ kleinunternehmer: true }, abE, '2026-05-05');
  ok(r3.some(function (x) { return x.art === 'ustva'; }),
     'Erwerbsteuer-Buchung im Meldezeitraum listet die UStVA-Frist');
});
test('Fristen: Kleinunternehmer mit Erwerbsteuer ohne Vorsteuerabzug (3809) bekommt UStVA-Frist', function () {
  var ab = [{ stichtag: '2026-12-31', art: 'JAHRESABSCHLUSS', buchungen: [
    { datum: '2026-04-20', soll: '5200', haben: '3809', betrag: 95 }
  ] }];
  eq(Journal.kurzinfo(ab[0]).ustSonderMonate.join(), '2026-04', '3809 markiert den Meldemonat');
  var r = Fristen.naechsteFristen({ kleinunternehmer: true }, ab, '2026-05-05');
  ok(r.some(function (x) { return x.art === 'ustva' && /18 Abs\. 4a/.test(x.paragraph); }),
     'UStVA-Frist trotz Kleinunternehmerregelung');
});
test('Fristen: Sortierung rot > gelb > gruen', function () {
  var u = {};
  var abs = [
    { id: 'A', art: 'JAHRESABSCHLUSS', stichtag: '2024-12-31' }, // off=rot
    { id: 'B', art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31' }  // off=gruen, aufstellung=gelb
  ];
  var r = Fristen.naechsteFristen(u, abs, '2026-05-20');
  eq(r[0].ampel, 'rot', 'erstes rot');
  // letzter Eintrag muss grün sein
  eq(r[r.length - 1].ampel, 'gruen', 'letzter gruen');
});

/* ---- Steuerberater-Paket (Store-Only-ZIP) --------------------------- */
test('StbPaket: CRC32 von "Hello" stimmt mit dem Referenzwert überein', function () {
  var bytes = Buffer.from('Hello', 'utf8');
  var arr = new Uint8Array(bytes.length);
  for (var i = 0; i < bytes.length; i++) arr[i] = bytes[i];
  eq(StbPaket.crc32(arr), 0xF7D18982, 'CRC32 Hello = 0xF7D18982');
});
test('StbPaket: ZIP hat Local-Header, Central-Directory und End-Of-Central-Directory', function () {
  var zip = StbPaket.baueZip([{ name: 'hello.txt', content: 'Hello' }]);
  ok(zip.length > 60, 'ZIP nicht leer');
  // Local file header signature PK\x03\x04
  eq(zip[0], 0x50, ''); eq(zip[1], 0x4B, ''); eq(zip[2], 0x03, ''); eq(zip[3], 0x04, '');
  // End of central directory signature am Ende: zip[total-22..total-19] = PK\x05\x06
  var off = zip.length - 22;
  eq(zip[off], 0x50, ''); eq(zip[off + 1], 0x4B, '');
  eq(zip[off + 2], 0x05, ''); eq(zip[off + 3], 0x06, '');
});
test('StbPaket: mehrere Dateien werden korrekt aneinandergereiht', function () {
  var zip = StbPaket.baueZip([
    { name: 'a.txt', content: 'A' },
    { name: 'b.txt', content: 'BBB' },
    { name: 'c.json', content: '{"x":1}' }
  ]);
  ok(zip.length > 150, 'ZIP enthält drei Dateien');
  // EOCD hat 3 Entries
  var off = zip.length - 22;
  var dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  eq(dv.getUint16(off + 8, true), 3, 'three entries on disk');
  eq(dv.getUint16(off + 10, true), 3, 'three entries total');
});
test('StbPaket: leere Liste liefert leeres Uint8Array', function () {
  var zip = StbPaket.baueZip([]);
  eq(zip.length, 0, '');
});

/* ---- Belege (SHA-256-Hash) ------------------------------------------- */
test('Belege: sha256HexSync liefert RFC-Referenzwerte', function () {
  // SHA-256 von "abc" = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
  eq(Belege.sha256HexSync('abc'),
     'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', '');
  // SHA-256 von "" = e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
  eq(Belege.sha256HexSync(''),
     'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', '');
});
test('Belege: sha256Hex (Promise) gleiches Ergebnis', function () {
  return Belege.sha256Hex('abc').then(function (h) {
    eq(h, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', '');
  });
});
test('Belege: formatiereBeleg gibt kompakte Anzeige', function () {
  var s = Belege.formatiereBeleg({ name: 'rechnung.pdf', sha256: '0123456789abcdef0123',
    groesseBytes: 2048 });
  ok(/rechnung\.pdf/.test(s), 'Name');
  ok(/2 KB/.test(s), 'Größe');
  ok(/sha256 012345678/.test(s), 'Hash-Auszug');
});

/* ---- Closing-Checkliste --------------------------------------------- */
test('Closing: ohne Buchungen sind alle offen', function () {
  var a = { art: 'JAHRESABSCHLUSS', buchungen: [], anlagen: [] };
  var l = Closing.pruefeJaReadiness(a);
  ok(l.length >= 5, '>= 5 Pruefpunkte');
  ok(l.find(function (x) { return /Anfangsbestände/.test(x.titel); }).status === 'offen', '');
});
test('Closing: Anfangsbestände erkannt sobald 9000 bebucht', function () {
  var a = { art: 'JAHRESABSCHLUSS', buchungen: [
    { id: '1', soll: '1800', haben: '9000', betrag: 100 }
  ], anlagen: [] };
  var l = Closing.pruefeJaReadiness(a);
  eq(l.find(function (x) { return /Anfangsbestände/.test(x.titel); }).status, 'ok', '');
});
test('Closing: AfA-Hinweis wenn Anlagen vorhanden aber kein AfA-Konto bebucht', function () {
  var a = { art: 'JAHRESABSCHLUSS', buchungen: [], anlagen: [{ name: 'PC' }] };
  var l = Closing.pruefeJaReadiness(a);
  eq(l.find(function (x) { return /AfA/.test(x.titel); }).status, 'offen', '');
});
test('Closing: Steuerrückstellung erkannt', function () {
  var a = { art: 'JAHRESABSCHLUSS', buchungen: [
    { id: '1', soll: '7600', haben: '3040', betrag: 5000 }
  ], anlagen: [] };
  var l = Closing.pruefeJaReadiness(a);
  eq(l.find(function (x) { return /Steuerrückstellungen/.test(x.titel); }).status, 'ok', '');
});
test('Closing: Festschreibung erkennt offene Buchungen', function () {
  var a = { art: 'JAHRESABSCHLUSS', buchungen: [
    { id: '1', soll: '6815', haben: '1800', betrag: 100, fest: true },
    { id: '2', soll: '6815', haben: '1800', betrag: 200 }
  ], anlagen: [] };
  var l = Closing.pruefeJaReadiness(a);
  var p = l.find(function (x) { return /festgeschrieben/.test(x.titel); });
  eq(p.status, 'offen', '');
  ok(/1 von 2/.test(p.detail), '');
});

/* ---- Closing-Checkliste UStVA (§ 18 UStG) --------------------------- */
function findP(liste, re) { return liste.find(function (x) { return re.test(x.titel); }); }
test('UStVA-Readiness: sauberer Monat ist ok', function () {
  var b = [
    { datum: '2026-03-10', soll: '1200', haben: '4400', betrag: 1000, fest: true },
    { datum: '2026-03-10', soll: '1200', haben: '3806', betrag: 190,  fest: true }
  ];
  var u = Ustva.berechne(b, '2026-03-01', '2026-03-31', {});
  var l = Closing.pruefeUstvaReadiness(b, '2026-03-01', '2026-03-31', u);
  eq(findP(l, /festgeschrieben/).status, 'ok', 'alle fest');
  eq(findP(l, /Gebuchte USt/).status, 'ok', 'USt passt');
  eq(findP(l, /Vorsteuer/).status, 'ok', 'Vorsteuer plausibel');
});
test('UStVA-Readiness: USt-Buchung passt nicht zu den Erlösen', function () {
  var b = [
    { datum: '2026-03-10', soll: '1200', haben: '4400', betrag: 1000, fest: true },
    { datum: '2026-03-10', soll: '1200', haben: '3806', betrag: 100,  fest: true } // statt 190
  ];
  var u = Ustva.berechne(b, '2026-03-01', '2026-03-31', {});
  var l = Closing.pruefeUstvaReadiness(b, '2026-03-01', '2026-03-31', u);
  eq(findP(l, /Gebuchte USt/).status, 'offen', 'Differenz erkannt');
});
test('UStVA-Readiness: offene Buchung im Zeitraum wird gemeldet', function () {
  var b = [
    { datum: '2026-03-10', soll: '1200', haben: '4400', betrag: 1000, fest: true },
    { datum: '2026-03-10', soll: '1200', haben: '3806', betrag: 190,  fest: false }
  ];
  var u = Ustva.berechne(b, '2026-03-01', '2026-03-31', {});
  var l = Closing.pruefeUstvaReadiness(b, '2026-03-01', '2026-03-31', u);
  eq(findP(l, /festgeschrieben/).status, 'offen', '1 offen');
  ok(/1 von 2/.test(findP(l, /festgeschrieben/).detail), 'Zählung');
});
test('UStVA-Readiness: Vorsteuerüberhang ergibt Erstattung', function () {
  var b = [
    { datum: '2026-03-10', soll: '1200', haben: '4400', betrag: 1000, fest: true },
    { datum: '2026-03-10', soll: '1200', haben: '3806', betrag: 190,  fest: true },
    { datum: '2026-03-12', soll: '1406', haben: '1600', betrag: 300,  fest: true }
  ];
  var u = Ustva.berechne(b, '2026-03-01', '2026-03-31', {});
  var l = Closing.pruefeUstvaReadiness(b, '2026-03-01', '2026-03-31', u);
  ok(!!findP(l, /Erstattung/), 'Erstattung-Eintrag vorhanden');
});
test('UStVA-Readiness: Kleinunternehmer überspringt die Prüfungen', function () {
  var b = [{ datum: '2026-03-10', soll: '1200', haben: '4400', betrag: 1000, fest: true }];
  var u = Ustva.berechne(b, '2026-03-01', '2026-03-31', { kleinunternehmer: true });
  var l = Closing.pruefeUstvaReadiness(b, '2026-03-01', '2026-03-31', u);
  eq(l.length, 1, 'nur ein Info-Eintrag');
  eq(l[0].status, 'info', '');
  ok(/Kleinunternehmer/.test(l[0].titel), '');
});
test('UStVA-Readiness: Kleinunternehmer mit § 13b-Steuer → insoweit Pflicht (§ 18 Abs. 4a)', function () {
  var b = [{ datum: '2026-03-05', soll: '1407', haben: '3837', betrag: 190, fest: true }];
  var u = Ustva.berechne(b, '2026-03-01', '2026-03-31', { kleinunternehmer: true });
  var l = Closing.pruefeUstvaReadiness(b, '2026-03-01', '2026-03-31', u);
  ok(l.some(function (x) { return x.paragraph === '§ 18 Abs. 4a UStG' && x.status === 'offen'; }),
     '§ 18 Abs. 4a als offener Punkt');
  ok(!!findP(l, /festgeschrieben/), 'Festschreibungs-Check (GoBD) läuft weiter');
  ok(!findP(l, /Gebuchte USt/), 'Regelbesteuerungs-Abstimmung entfällt');
});

/* ---- HealthCheck Startseite ----------------------------------------- */
test('HealthCheck: leere Stammdaten geben Achtung', function () {
  var l = HealthCheck.pruefe({}, []);
  eq(l[0].titel, 'Stammdaten', '');
  eq(l[0].status, 'achtung', '');
});
test('HealthCheck: vollständige Stammdaten = ok', function () {
  var u = { name: 'Demo', steuernummer: '1', gruendungsdatum: '2024-01-01', stammkapital: 25000 };
  var l = HealthCheck.pruefe(u, []);
  eq(l[0].status, 'ok', '');
});
test('HealthCheck: alter Backup-Stand wird gemeldet (Website-Modus)', function () {
  var l = HealthCheck.pruefe({ name: 'X', steuernummer: '1', gruendungsdatum: '2024-01-01', stammkapital: 25000 }, [],
    { modus: 'website', letzteSicherung: '2025-01-01', heute: '2026-05-20' });
  var b = l.find(function (x) { return /Backup/.test(x.titel); });
  ok(b, '');
  eq(b.status, 'achtung', 'altes Backup');
});
test('HealthCheck: Selbst-Hosting-Modus zeigt keinen Backup-Eintrag', function () {
  var l = HealthCheck.pruefe({ name: 'X', steuernummer: '1', gruendungsdatum: '2024-01-01', stammkapital: 25000 }, []);
  ok(!l.find(function (x) { return /Backup/.test(x.titel); }), 'kein Backup-Eintrag im Selbst-Hosting');
});

/* ---- Importprotokoll: nachvollziehbarer Eintrag je Import ------------- */
test('Importprotokoll: eintrag aus CAMT-Ergebnis zählt Einträge und Bereich', function () {
  var parsed = { tx: [
    { datum: '2026-03-05', betrag: 100, eingang: true },
    { datum: '2026-01-12', betrag: 50, eingang: false },
    { datum: '2026-02-28', betrag: 30, eingang: true }
  ] };
  var e = ImportProtokoll.eintrag('CAMT.053', parsed, { zeit: '2026-06-07T10:00:00Z' });
  eq(e.format, 'CAMT.053', 'Format');
  eq(e.zeit, '2026-06-07T10:00:00Z', 'Zeit injiziert');
  eq(e.anzahlErkannt, 3, 'Anzahl erkannt');
  eq(e.anzahlUebernommen, 3, 'Default uebernommen = erkannt');
  eq(e.anzahlUebersprungen, 0, 'Default uebersprungen 0');
  eq(e.datumsbereich.von, '2026-01-12', 'frühestes Datum');
  eq(e.datumsbereich.bis, '2026-03-05', 'spätestes Datum');
});
test('Importprotokoll: eintrag aus DATEV-Ergebnis (buchungen) normalisiert', function () {
  var parsed = { buchungen: [
    { datum: '2025-12-31', betrag: 10, soll: '1200', haben: '4400' },
    { datum: '2025-06-01', betrag: 20, soll: '1200', haben: '4400' }
  ], jahr: '2025' };
  var e = ImportProtokoll.eintrag('DATEV', parsed, { zeit: 'z', uebernommen: 2, uebersprungen: 0 });
  eq(e.anzahlErkannt, 2, 'aus buchungen gezählt');
  eq(e.datumsbereich.von, '2025-06-01', 'von');
  eq(e.datumsbereich.bis, '2025-12-31', 'bis');
});
test('Importprotokoll: übersprungene Duplikate werden festgehalten', function () {
  var parsed = { tx: [{ datum: '2026-01-01', betrag: 1 }, { datum: '2026-01-02', betrag: 2 }] };
  var e = ImportProtokoll.eintrag('MT940', parsed, { zeit: 'z', uebernommen: 1, uebersprungen: 1 });
  eq(e.anzahlErkannt, 2, 'erkannt');
  eq(e.anzahlUebernommen, 1, 'übernommen');
  eq(e.anzahlUebersprungen, 1, 'übersprungen');
});
test('Importprotokoll: leere/ungültige Datumsangaben werden im Bereich ignoriert', function () {
  var parsed = { buchungen: [
    { datum: '', betrag: 1 },
    { datum: '2026-04-10', betrag: 2 },
    { datum: 'kaputt', betrag: 3 }
  ] };
  var e = ImportProtokoll.eintrag('DATEV', parsed, { zeit: 'z' });
  eq(e.anzahlErkannt, 3, 'alle gezählt');
  eq(e.datumsbereich.von, '2026-04-10', 'nur gültiges Datum');
  eq(e.datumsbereich.bis, '2026-04-10', 'nur gültiges Datum');
});
test('Importprotokoll: ohne gültiges Datum ist der Bereich null', function () {
  var e = ImportProtokoll.eintrag('MT940', { tx: [{ datum: '' }, {}] }, { zeit: 'z' });
  eq(e.anzahlErkannt, 2, 'gezählt');
  eq(e.datumsbereich, null, 'kein Bereich');
});
test('Importprotokoll: leeres/fehlerhaftes Ergebnis liefert Nulleintrag', function () {
  var e1 = ImportProtokoll.eintrag('CAMT.053', { fehler: 'kaputt' }, { zeit: 'z' });
  eq(e1.anzahlErkannt, 0, 'Fehlerergebnis = 0 erkannt');
  eq(e1.datumsbereich, null, 'kein Bereich');
  var e2 = ImportProtokoll.eintrag('CAMT.053', null, { zeit: 'z' });
  eq(e2.anzahlErkannt, 0, 'null-Ergebnis = 0 erkannt');
});
test('Importprotokoll: dateiname und dateiHash werden nur bei Angabe gesetzt', function () {
  var ohne = ImportProtokoll.eintrag('MT940', { tx: [] }, { zeit: 'z' });
  ok(!('dateiname' in ohne), 'kein dateiname ohne Angabe');
  ok(!('dateiHash' in ohne), 'kein dateiHash ohne Angabe');
  var mit = ImportProtokoll.eintrag('MT940', { tx: [] },
    { zeit: 'z', dateiname: 'kontoauszug.sta', dateiHash: 'abc123' });
  eq(mit.dateiname, 'kontoauszug.sta', 'dateiname gesetzt');
  eq(mit.dateiHash, 'abc123', 'dateiHash gesetzt');
});
test('Importprotokoll: anhaengen stellt jüngsten voran und mutiert nicht', function () {
  var alt = [{ format: 'DATEV', zeit: '2026-01-01T00:00:00Z' }];
  var e = ImportProtokoll.eintrag('CAMT.053', { tx: [{ datum: '2026-02-01' }] }, { zeit: '2026-02-02T00:00:00Z' });
  var neu = ImportProtokoll.anhaengen(alt, e);
  eq(neu.length, 2, 'beide drin');
  eq(neu[0].format, 'CAMT.053', 'jüngster vorne');
  eq(alt.length, 1, 'Original unverändert (immutabel)');
});
test('Importprotokoll: anhaengen begrenzt die Länge', function () {
  var arr = [];
  for (var i = 0; i < 5; i++) {
    arr = ImportProtokoll.anhaengen(arr, { format: 'X', zeit: String(i) }, 3);
  }
  eq(arr.length, 3, 'auf maxLen begrenzt');
  eq(arr[0].zeit, '4', 'jüngster zuerst');
  eq(arr[2].zeit, '2', 'ältester gefallen');
});
test('Importprotokoll: istWiederholung erkennt bekannten Datei-Hash', function () {
  var log = [{ format: 'CAMT.053', dateiHash: 'deadbeef' }, { format: 'MT940' }];
  ok(ImportProtokoll.istWiederholung(log, 'deadbeef'), 'bekannter Hash');
  ok(!ImportProtokoll.istWiederholung(log, 'cafe'), 'unbekannter Hash');
  ok(!ImportProtokoll.istWiederholung(log, ''), 'leerer Hash = false');
  ok(!ImportProtokoll.istWiederholung(null, 'x'), 'kein Protokoll = false');
});

/* ---- lib/store.js mandantenfaehig (Welle 7, Server) ------------------- */
(function () {
  var sfs = require('fs'), sos = require('os'), spath = require('path');
  function frischesData() {
    var d = spath.join(sos.tmpdir(), 'obz-store-' + process.pid + '-' + (storeTmpN++));
    sfs.mkdirSync(d, { recursive: true });
    Store.setDataDir(d);
    return d;
  }
  var storeTmpN = 0;

  test('Store: speichert/laedt Unternehmen + Abschluss unter standard (Default-Mandant)', function () {
    var d = frischesData();
    Store.init();
    Store.speichereUnternehmen({ name: 'Muster GmbH', rechtsform: 'GmbH' });
    Store.speichereAbschluss({ id: 'A-1', stichtag: '2024-12-31', art: 'JAHRESABSCHLUSS' });
    var u = Store.ladeUnternehmen();
    eq(u && u.name, 'Muster GmbH', 'Unternehmen geladen');
    var liste = Store.listeAbschluesse();
    eq(liste.length, 1, 'ein Abschluss');
    eq(liste[0].id, 'A-1', 'Abschluss-id');
    ok(sfs.existsSync(spath.join(d, 'mandanten', 'standard', 'unternehmen.json')),
      'Datei liegt unter mandanten/standard/');
    var mand = JSON.parse(sfs.readFileSync(spath.join(d, 'mandanten.json'), 'utf8'));
    ok(mand.some(function (m) { return m.id === 'standard'; }), 'standard im Index');
    eq(mand.filter(function (m) { return m.id === 'standard'; })[0].name, 'Muster GmbH',
      'Mandantenname aus Unternehmen');
  });

  test('Store: Mandanten sind isoliert (standard vs. firma2)', function () {
    frischesData();
    Store.init();
    Store.speichereAbschluss({ id: 'A-S', stichtag: '2024-12-31' });               // standard
    Store.speichereAbschluss({ id: 'A-2', stichtag: '2024-12-31' }, 'firma2');      // anderer Mandant
    eq(Store.listeAbschluesse().length, 1, 'standard hat 1');
    eq(Store.listeAbschluesse('firma2').length, 1, 'firma2 hat 1');
    eq(Store.ladeAbschluss('A-2', 'firma2').id, 'A-2', 'firma2-Abschluss ladbar');
    eq(Store.ladeAbschluss('A-2'), null, 'firma2-Abschluss NICHT unter standard sichtbar');
    eq(Store.ladeAbschluss('A-S', 'firma2'), null, 'standard-Abschluss NICHT unter firma2');
  });

  test('Store: init migriert altes einfirmiges Layout nach mandanten/standard/', function () {
    var d = frischesData();
    /* Altes Layout direkt anlegen (vor mandantenfaehigem Store). */
    sfs.writeFileSync(spath.join(d, 'unternehmen.json'),
      JSON.stringify({ name: 'Alt GmbH' }), 'utf8');
    sfs.mkdirSync(spath.join(d, 'abschluesse'), { recursive: true });
    sfs.writeFileSync(spath.join(d, 'abschluesse', 'A-alt.json'),
      JSON.stringify({ id: 'A-alt', stichtag: '2023-12-31' }), 'utf8');
    Store.init();   // soll automatisch migrieren
    eq(Store.ladeUnternehmen() && Store.ladeUnternehmen().name, 'Alt GmbH',
      'altes Unternehmen unter standard auffindbar');
    var liste = Store.listeAbschluesse();
    eq(liste.length, 1, 'alter Abschluss migriert');
    eq(liste[0].id, 'A-alt', 'alte id erhalten');
    ok(sfs.readdirSync(d).some(function (f) { return /^\.backup-pre-mandanten-/.test(f); }),
      'Pre-Backup angelegt');
    ok(sfs.existsSync(spath.join(d, 'unternehmen.json')),
      'Originaldatei bleibt (kopiert, nicht verschoben)');
  });

  test('Store: mandantAnlegen legt Eintrag + Ordner an, Duplikat wird abgelehnt', function () {
    frischesData();
    Store.init();
    var r1 = Store.mandantAnlegen('Zweite GmbH', 'zweite');
    eq(r1.ok, true, 'erster Anlauf ok');
    eq(r1.id, 'zweite', 'id gesetzt');
    ok(Store.listeMandanten().some(function (m) { return m.id === 'zweite'; }), 'im Index');
    var r2 = Store.mandantAnlegen('Zweite GmbH', 'zweite');
    eq(r2.ok, false, 'Duplikat abgelehnt');
    eq(r2.grund, 'existiert', 'Grund Duplikat');
  });

  test('Store: Mandanten-IDs eindeutig ohne Groß-/Kleinschreibung (gemeinsamer Ordner auf macOS)', function () {
    frischesData();
    Store.init();
    eq(Store.mandantAnlegen('Firma GmbH', 'Firma').ok, true, 'erster Mandant');
    var r = Store.mandantAnlegen('firma GmbH', 'firma');
    eq(r.ok, false, 'Variante in anderer Schreibweise abgelehnt');
    eq(r.id, 'Firma', 'Verweis auf den bestehenden Mandanten');
    Store.speichereUnternehmen({ name: 'Firma GmbH' }, 'Firma');
    var fehler = '';
    try { Store.ladeUnternehmen('FIRMA'); } catch (e) { fehler = e.message; }
    ok(/Groß-\/Kleinschreibung/.test(fehler), 'Zugriff über andere Schreibweise gesperrt (kein Quergriff)');
    fehler = '';
    try { Store.speichereAbschluss({ id: 'A-x' }, 'fIRMA'); } catch (e) { fehler = e.message; }
    ok(/kollidiert/.test(fehler), 'kein Anlegen über Speichern');
    eq(Store.listeMandanten().length, 1, 'Index unverändert');
    eq(Store.ladeUnternehmen('Firma').name, 'Firma GmbH', 'exakte ID funktioniert');
  });

  test('Store: ladeAbschluss Feld-Quergriff-Sperre (W4) + mandantId am Satz', function () {
    var d = frischesData();
    Store.init();
    var gesp = Store.speichereAbschluss({ id: 'A-OK', stichtag: '2024-12-31' }, 'firma2');
    eq(gesp.mandantId, 'firma2', 'mandantId wird am Satz geführt (W4)');
    var ok = Store.ladeAbschluss('A-OK', 'firma2');
    eq(ok && ok.id, 'A-OK', 'eigener Satz lädt');
    /* Datei mit FREMDEM mandantId-Feld direkt in firma2/ ablegen (über die API
     * nicht erzeugbar) -> Feld-Sperre muss greifen, nicht nur die Verzeichnistrennung. */
    sfs.writeFileSync(spath.join(d, 'mandanten', 'firma2', 'abschluesse', 'A-BAD.json'),
      JSON.stringify({ id: 'A-BAD', mandantId: 'andere', stichtag: '2024-12-31' }), 'utf8');
    eq(Store.ladeAbschluss('A-BAD', 'firma2'), null, 'fremdes mandantId-Feld -> null');
  });
})();

/* ---- IDB-Migration v1->v2 (fake-indexeddb, W3-bis) -------------------- */
/* Deckt den einzigen sonst ungetesteten Laufzeit-Pfad ab: store-idb.js
 * onupgradeneeded (migriereV1zuV2). Graceful-Skip ohne fake-indexeddb -> der
 * Standardlauf `node tests/run.js` bleibt zero-install grün. */
(function () {
  var fakeOk = false;
  try { require('fake-indexeddb/auto'); fakeOk = true; } catch (e) { fakeOk = false; }
  if (!fakeOk) {
    skipDep('IDB-Migration v1->v2', 'fake-indexeddb');
    return;
  }
  var StoreIDB = require('../public/shared/store-idb.js');
  var DBNAME = 'openbilanz';

  function del() {
    return new Promise(function (res) {
      var r = indexedDB.deleteDatabase(DBNAME);
      r.onsuccess = r.onerror = r.onblocked = function () { res(); };
    });
  }
  /* Roh eine v1-DB im Schema von store-idb v1 aufbauen + befuellen. */
  function baueV1(daten) {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DBNAME, 1);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        db.createObjectStore('unternehmen', { keyPath: '_id' });
        var ab = db.createObjectStore('abschluesse', { keyPath: 'id' });
        ab.createIndex('stichtag', 'stichtag', { unique: false });
        db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = function () {
        var db = req.result;
        var t = db.transaction(['unternehmen', 'abschluesse', 'meta'], 'readwrite');
        if (daten.unternehmen) {
          var u = JSON.parse(JSON.stringify(daten.unternehmen)); u._id = 'singleton';
          t.objectStore('unternehmen').put(u);
        }
        (daten.abschluesse || []).forEach(function (a) { t.objectStore('abschluesse').put(a); });
        /* Optional: v1-meta-Einträge vorbelegen (z. B. eine bestehende backup-Zeile),
         * um zu prüfen, dass die Migration meta rein ADDITIV behandelt. */
        (daten.meta || []).forEach(function (m) { t.objectStore('meta').put(m); });
        t.oncomplete = function () { db.close(); resolve(); };
        t.onerror = function () { reject(t.error); };
      };
      req.onerror = function () { reject(req.error); };
    });
  }
  function frischeIDB(daten) {
    StoreIDB._resetCache();
    return del().then(function () { return baueV1(daten); })
      .then(function () { StoreIDB._resetCache(); });   /* nächstes offen() -> v2-Upgrade */
  }

  test('IDB v1->v2: befüllte Alt-DB wird verlustfrei nach Mandant standard migriert', function () {
    return frischeIDB({
      unternehmen: { name: 'Muster GmbH', rechtsform: 'GmbH' },
      abschluesse: [
        { id: 'A-1', stichtag: '2024-12-31', art: 'JAHRESABSCHLUSS', buchungen: [{ x: 1 }] },
        { id: 'A-2', stichtag: '2023-12-31', art: 'EROEFFNUNGSBILANZ' }
      ]
    }).then(function () {
      return Promise.all([
        StoreIDB.listeMandanten(),
        StoreIDB.ladeUnternehmen('standard'),
        StoreIDB.listeAbschluesse('standard'),
        StoreIDB.getMeta('mandantenMigrationHinweis')
      ]);
    }).then(function (r) {
      var mand = r[0], unt = r[1], absl = r[2], flag = r[3];
      eq(mand.length, 1, 'genau ein Mandant');
      eq(mand[0].id, 'standard', 'Mandant-id standard');
      eq(mand[0].name, 'Muster GmbH', 'Mandantenname aus Unternehmen');
      eq(unt && unt.name, 'Muster GmbH', 'Unternehmen unter standard');
      eq(absl.length, 2, 'beide Abschlüsse erhalten (verlustfrei)');
      var ids = absl.map(function (a) { return a.id; }).sort().join(',');
      eq(ids, 'A-1,A-2', 'beide ids erhalten');
      ok(absl.every(function (a) { return a.mandantId === 'standard'; }), 'mandantId gesetzt');
      var a1 = absl.filter(function (a) { return a.id === 'A-1'; })[0];
      ok(a1.buchungen && a1.buchungen.length === 1, 'Nutzdaten (buchungen) erhalten');
      ok(flag, 'W3: Backup-Hinweis-Flag gesetzt');
    });
  });

  test('IDB v1->v2: leere Alt-DB erzeugt KEINEN Phantom-Mandanten', function () {
    return frischeIDB({}).then(function () {
      return Promise.all([StoreIDB.listeMandanten(), StoreIDB.getMeta('mandantenMigrationHinweis')]);
    }).then(function (r) {
      eq(r[0].length, 0, 'kein Mandant bei leerer Alt-DB');
      ok(!r[1], 'kein Backup-Hinweis ohne Daten');
    });
  });

  test('IDB v1->v2: Mandanten-Isolation nach Migration (Quergriff null)', function () {
    return frischeIDB({
      unternehmen: { name: 'Iso GmbH' },
      abschluesse: [{ id: 'A-iso', stichtag: '2024-12-31' }]
    }).then(function () {
      return StoreIDB.speichereAbschluss({ id: 'A-f2', stichtag: '2024-12-31' }, 'firma2');
    }).then(function () {
      return Promise.all([
        StoreIDB.listeAbschluesse('standard'),
        StoreIDB.listeAbschluesse('firma2'),
        StoreIDB.ladeAbschluss('A-f2', 'standard')   /* Quergriff */
      ]);
    }).then(function (r) {
      eq(r[0].length, 1, 'standard sieht nur eigenen');
      eq(r[1].length, 1, 'firma2 sieht nur eigenen');
      eq(r[2], null, 'Quergriff auf fremden Abschluss -> null');
    });
  });

  /* G1: v1-Nutzer mit Abschlüssen, aber NIE Stammdaten gespeichert. Realer
   * Zustand. Alle Abschlüsse müssen verlustfrei nach 'standard' (Name-Fallback
   * 'Standard') wandern; Mandant + Backup-Hinweis werden angelegt. */
  test('IDB v1->v2: Abschlüsse OHNE Unternehmen -> standard, verlustfrei, Name Standard', function () {
    return frischeIDB({
      abschluesse: [
        { id: 'A-x', stichtag: '2024-12-31', art: 'JAHRESABSCHLUSS', buchungen: [{ k: 1 }, { k: 2 }] },
        { id: 'A-y', stichtag: '2022-12-31', art: 'EROEFFNUNGSBILANZ' }
      ]
    }).then(function () {
      return Promise.all([
        StoreIDB.listeMandanten(),
        StoreIDB.ladeUnternehmen('standard'),
        StoreIDB.listeAbschluesse('standard'),
        StoreIDB.getMeta('mandantenMigrationHinweis')
      ]);
    }).then(function (r) {
      var mand = r[0], unt = r[1], absl = r[2], flag = r[3];
      eq(mand.length, 1, 'genau ein Mandant trotz fehlendem Unternehmen');
      eq(mand[0].id, 'standard', 'Mandant-id standard');
      eq(mand[0].name, 'Standard', 'Name-Fallback Standard (kein Unternehmen)');
      eq(unt, null, 'kein Unternehmen vorhanden (nicht erfunden)');
      eq(absl.length, 2, 'beide Abschlüsse erhalten (verlustfrei)');
      eq(absl.map(function (a) { return a.id; }).sort().join(','), 'A-x,A-y', 'beide ids erhalten');
      ok(absl.every(function (a) { return a.mandantId === 'standard'; }), 'mandantId gesetzt');
      var ax = absl.filter(function (a) { return a.id === 'A-x'; })[0];
      ok(ax.buchungen && ax.buchungen.length === 2, 'Nutzdaten (buchungen) erhalten');
      ok(flag, 'Backup-Hinweis-Flag gesetzt (echte Daten waren vorhanden)');
    });
  });

  /* G2: Mandantenname-Fallback-Kette name || firma || 'Standard'. firma-Fallback
   * + (zweiter Lauf) weder name noch firma -> 'Standard'. */
  test('IDB v1->v2: Mandantenname-Fallback (firma, dann Standard)', function () {
    return frischeIDB({
      unternehmen: { firma: 'Firma AG', rechtsform: 'AG' },
      abschluesse: [{ id: 'A-f', stichtag: '2024-12-31' }]
    }).then(function () {
      return StoreIDB.listeMandanten();
    }).then(function (mand) {
      eq(mand.length, 1, 'ein Mandant (firma-Fall)');
      eq(mand[0].name, 'Firma AG', 'Mandantenname aus firma (name fehlt)');
      return frischeIDB({
        unternehmen: { rechtsform: 'GmbH' },   /* weder name noch firma */
        abschluesse: [{ id: 'A-n', stichtag: '2024-12-31' }]
      });
    }).then(function () {
      return Promise.all([StoreIDB.listeMandanten(), StoreIDB.ladeUnternehmen('standard')]);
    }).then(function (r) {
      eq(r[0][0].name, 'Standard', 'Name-Fallback Standard (weder name noch firma)');
      ok(r[1] && r[1].rechtsform === 'GmbH', 'Unternehmensfelder dennoch erhalten');
    });
  });

  /* G3: Migration ist auf 'meta' rein ADDITIV — eine bestehende v1-backup-Zeile
   * (ungesicherte-Änderungen-Zähler / Export-Zeitpunkt) darf NICHT überschrieben
   * werden, während der Backup-Hinweis zusätzlich gesetzt wird. */
  test('IDB v1->v2: bestehende meta-backup-Zeile überlebt Migration unverändert', function () {
    return frischeIDB({
      unternehmen: { name: 'Meta GmbH' },
      abschluesse: [{ id: 'A-m', stichtag: '2024-12-31' }],
      meta: [{ key: 'backup', value: { exportiertAm: '2024-03-01T00:00:00.000Z', aenderungen: 7 } }]
    }).then(function () {
      return Promise.all([StoreIDB.backupStatus(), StoreIDB.getMeta('mandantenMigrationHinweis')]);
    }).then(function (r) {
      var bk = r[0], flag = r[1];
      eq(bk.exportiertAm, '2024-03-01T00:00:00.000Z', 'Export-Zeitpunkt unverändert');
      eq(bk.aenderungen, 7, 'Änderungszähler unverändert (nicht geclobbert)');
      ok(flag, 'Backup-Hinweis zusätzlich gesetzt (additiv)');
    });
  });

  /* G4: IDB-Versions-Idempotenz (≠ Pure-Transform-Idempotenz). Nach der Migration
   * ist die DB v2 -> erneutes Öffnen darf migriereV1zuV2 NICHT noch einmal
   * auslösen (Flag-Zeitstempel stabil, kein Doppel-Mandant, Daten stabil). */
  test('IDB v1->v2: Re-Open nach Migration läuft Migration NICHT erneut', function () {
    var ersteZeit;
    return frischeIDB({
      unternehmen: { name: 'Idem GmbH' },
      abschluesse: [{ id: 'A-i1', stichtag: '2024-12-31' }, { id: 'A-i2', stichtag: '2023-12-31' }]
    }).then(function () {
      return StoreIDB.getMeta('mandantenMigrationHinweis');
    }).then(function (flag) {
      ersteZeit = flag && flag.zeit;
      ok(ersteZeit, 'Migration lief einmal (Flag mit Zeit)');
      StoreIDB._resetCache();                 /* erzwingt frisches offen() auf v2-DB */
      return StoreIDB.init();                  /* würde bei Re-Migration neu stempeln */
    }).then(function () {
      return Promise.all([
        StoreIDB.listeMandanten(),
        StoreIDB.listeAbschluesse('standard'),
        StoreIDB.getMeta('mandantenMigrationHinweis')
      ]);
    }).then(function (r) {
      eq(r[0].length, 1, 'weiterhin genau ein Mandant (keine Re-Migration)');
      eq(r[1].length, 2, 'beide Abschlüsse stabil');
      eq(r[2] && r[2].zeit, ersteZeit, 'Flag-Zeitstempel unverändert (Migration nicht erneut gelaufen)');
    });
  });

  /* G5: v1-Nutzer mit Stammdaten, aber NIE einem Abschluss — häufiger realer
   * Zustand. Hier setzt hatDaten allein der u-Zweig (Cursor bleibt leer); der
   * else-if(hatDaten)-Pfad (store-idb.js:62) muss dennoch Mandant + Flag anlegen. */
  test('IDB v1->v2: Unternehmen OHNE Abschlüsse -> Mandant aus Unternehmen, leere Abschlussliste', function () {
    return frischeIDB({
      unternehmen: { name: 'Solo GmbH', rechtsform: 'GmbH' }
      /* keine abschluesse */
    }).then(function () {
      return Promise.all([
        StoreIDB.listeMandanten(),
        StoreIDB.ladeUnternehmen('standard'),
        StoreIDB.listeAbschluesse('standard'),
        StoreIDB.getMeta('mandantenMigrationHinweis')
      ]);
    }).then(function (r) {
      var mand = r[0], unt = r[1], absl = r[2], flag = r[3];
      eq(mand.length, 1, 'genau ein Mandant trotz fehlender Abschlüsse');
      eq(mand[0].name, 'Solo GmbH', 'Mandantenname aus Unternehmen');
      ok(unt && unt.name === 'Solo GmbH', 'Unternehmen unter standard erhalten');
      eq(absl.length, 0, 'leere Abschlussliste (nichts erfunden)');
      ok(flag, 'Backup-Hinweis-Flag gesetzt (Stammdaten = echte Daten)');
    });
  });

  /* G6: Regressions-Pin (Refute-Befund 2026-06-26). Ein Abschluss mit BEREITS
   * gesetzter, fremder mandantId konnte in einer v1-DB nur via crafted Import
   * (v1-schreibeSnapshot schrieb Abschlüsse verbatim) landen. Die Migration
   * ERHÄLT ihn (Guard if(!mandantId), store-idb.js:60) — sie droppt ihn NICHT.
   * Dokumentiert zugleich das Ist-Verhalten: der Fremd-Satz ist weiterhin über
   * seine mandantId auffindbar, bleibt aber ohne mandanten-Index-Eintrag (Waise,
   * via Backup-Restore voll wiederherstellbar). Pin gegen versehentliches Löschen
   * bei künftigen Migrations-Refactors. */
  test('IDB v1->v2: Abschluss mit fremder mandantId wird ERHALTEN (nicht gedroppt)', function () {
    return frischeIDB({
      unternehmen: { name: 'Haupt GmbH' },
      abschluesse: [
        { id: 'A-std', stichtag: '2024-12-31' },                       /* normal -> standard */
        { id: 'A-fremd', stichtag: '2024-12-31', mandantId: 'fremd', buchungen: [{ z: 9 }] }
      ]
    }).then(function () {
      return Promise.all([
        StoreIDB.listeMandanten(),
        StoreIDB.listeAbschluesse('standard'),
        StoreIDB.listeAbschluesse('fremd'),
        StoreIDB.leseSnapshot()
      ]);
    }).then(function (r) {
      var mand = r[0], stdA = r[1], fremdA = r[2], snap = r[3];
      eq(stdA.length, 1, 'standard hat nur den eigenen Abschluss');
      eq(fremdA.length, 1, 'Fremd-Abschluss bleibt über seine mandantId auffindbar (nicht verloren)');
      eq(fremdA[0].id, 'A-fremd', 'korrekte id');
      ok(fremdA[0].buchungen && fremdA[0].buchungen.length === 1, 'Nutzdaten des Fremd-Satzes erhalten');
      /* Ist-Verhalten: Fremd-Mandant bleibt verwaist (kein Index-Eintrag) ... */
      eq(mand.length, 1, 'nur standard im Mandanten-Index (Fremd-Mandant verwaist)');
      eq(mand[0].id, 'standard', 'der eine Mandant ist standard');
      /* ... aber der Voll-Snapshot enthält JEDEN Abschluss -> Backup-Restore stellt ihn wieder her. */
      eq(snap.abschluesse.length, 2, 'Voll-Backup enthält beide Abschlüsse (verlustfrei sicherbar)');
    });
  });
  test('IDB: Zurücksetzen leert nur den gewählten Mandanten und behält den Index', async function () {
    await frischeIDB({unternehmen:{name:'Firma 1'},abschluesse:[{id:'alt'}]});
    await StoreIDB.speichereUnternehmen({name:'Firma 2'},'zwei');
    await StoreIDB.speichereAbschluss({id:'neu'},'zwei');
    await StoreIDB.leereMandant('standard');
    eq((await StoreIDB.listeMandanten()).length,2);
    eq(await StoreIDB.ladeUnternehmen('standard'),null);
    eq((await StoreIDB.listeAbschluesse('standard')).length,0);
    eq((await StoreIDB.ladeUnternehmen('zwei')).name,'Firma 2');
    eq((await StoreIDB.listeAbschluesse('zwei'))[0].id,'neu');
    ok((await StoreIDB.backupStatus()).aenderungen > 0);
  });

  test('IDB: verschlüsseltes Vollbackup behält Mandantennamen und leere Mandanten', async function () {
    await frischeIDB({unternehmen:{name:'Firma 1'},abschluesse:[{id:'a'}]});
    await StoreIDB.speichereMandant({id:'zwei',name:'Zweite Firma'});
    var snap = await StoreIDB.leseSnapshot();
    var bytes = await OBZ.packen(snap,'Test');
    await StoreIDB.schreibeSnapshot(await OBZ.entpacken(bytes, function () {return 'Test';}));
    assertNeu.deepEqual(await StoreIDB.leseSnapshot(),snap);
    var nurIndex = {mandanten:snap.mandanten,unternehmen:[],abschluesse:[]};
    await StoreIDB.schreibeSnapshot(nurIndex);
    assertNeu.deepEqual(await StoreIDB.listeMandanten(),snap.mandanten);
  });

  test('IDB: Nummernkreis und Abschluss wechseln gemeinsam, veraltete Bearbeitung wird abgewiesen', async function(){
    await frischeIDB({unternehmen:{name:'Beispiel'},abschluesse:[{id:'alt',stichtag:'2026-12-31',buchungen:[]}]});
    var u=await StoreIDB.ladeUnternehmen('standard'),a=await StoreIDB.ladeAbschluss('alt','standard');
    var r = basisRechnung({fest:true, buchungId:'B-AR-Test-0'});
    var s = XRechnungUBL.summen(r);
    Object.assign(r,{netto:s.netto,brutto:s.brutto,ust:s.ust});
    a.ausgangsrechnungen = [r];
    a.buchungen = Ausgangsrechnung.buchungenAusRechnung(r,'Test');
    a.buchungen.forEach(function (b){b.fest=true;});
    Pruefkette.fortschreiben(a.buchungen);
    await assertNeu.rejects(StoreIDB.loescheUnternehmen('standard'));
    var pair=await StoreIDB.speichereRechnung(u,a,'standard');
    await assertNeu.rejects(StoreIDB.speichereRechnung(u,pair.abschluss,'standard'));
    await assertNeu.rejects(StoreIDB.speichereRechnung(pair.unternehmen,a,'standard'));
    assertNeu.deepEqual(await StoreIDB.ladeAbschluss('alt','standard'),pair.abschluss);
    assertNeu.deepEqual(await StoreIDB.ladeUnternehmen('standard'),pair.unternehmen);
  });
  /* Stornorechnung durch den echten Speicherpfad: pruefeVergabe und die
   * Prüfkette (festgeschriebene Rechnung bleibt unverändert, nur Status). */
  test('IDB: Stornorechnung wird mit Original-Status STORNIERT gespeichert', async function(){
    var aus = stornoAusgang();
    await frischeIDB({unternehmen:{name:'Beispiel'},abschluesse:[{id:'alt',gjVon:'2026-01-01',gjBis:'2026-12-31',stichtag:'2026-12-31',buchungen:[]}]});
    var u=await StoreIDB.ladeUnternehmen('standard'),a=await StoreIDB.ladeAbschluss('alt','standard');
    a.ausgangsrechnungen = aus.ausgangsrechnungen; a.buchungen = aus.buchungen;
    Pruefkette.fortschreiben(a.buchungen);
    var pair=await StoreIDB.speichereRechnung(u,a,'standard');
    var x = stornoAnwenden(pair.abschluss, 'RE-2026-0002');
    Pruefkette.fortschreiben(x.a.buchungen);
    var gespeichert = await StoreIDB.speichereRechnung(pair.unternehmen, x.a, 'standard');
    var geladen = await StoreIDB.ladeAbschluss('alt','standard');
    eq(geladen.ausgangsrechnungen[0].status, 'STORNIERT', 'Original storniert');
    eq(geladen.ausgangsrechnungen[1].art, 'STORNO', 'Stornorechnung gespeichert');
    eq(geladen.buchungen.length, 4, 'Original- und Gegenbuchungen');
    var verfaelscht = JSON.parse(JSON.stringify(geladen));
    verfaelscht.ausgangsrechnungen[0].brutto = 1;
    await assertNeu.rejects(StoreIDB.speichereRechnung(gespeichert.unternehmen, verfaelscht, 'standard'));
  });
  test('IDB: ungültige Sicherung und doppelte IDs lassen den Bestand unverändert', async function () {
    await frischeIDB({unternehmen:{name:'Unverändert'},abschluesse:[{id:'original'}]});
    var vorher = await StoreIDB.leseSnapshot();
    for (var defekt of [{}, {unternehmen:null,abschluesse:[{id:'b'},{}]},
      {unternehmen:[],abschluesse:[{id:'a'},{id:'a',mandantId:'b'}]},
      {unternehmen:[{mandantId:'a'},{mandantId:'a'}],abschluesse:[]}]) {
      await assertNeu.rejects(StoreIDB.schreibeSnapshot(defekt));
      assertNeu.deepEqual(await StoreIDB.leseSnapshot(),vorher);
    }
    await assertNeu.rejects(OBZ.entpacken(Buffer.from('{"format":"obz","snapshot":{}}')));
  });
  test('IDB: Restore ohne festgeschriebene Buchungen des Bestands nur nach Bestätigung, protokolliert', async function () {
    await frischeIDB({ unternehmen: { name: 'GoBD GmbH' }, abschluesse: [{ id: 'ja', stichtag: '2026-12-31', buchungen: [] }] });
    var alt = await StoreIDB.leseSnapshot();          // älteres Backup ohne die Buchung
    var a = await StoreIDB.ladeAbschluss('ja', 'standard');
    a.buchungen = [{ id: 'B-1', datum: '2026-02-01', soll: '6310', haben: '1800', betrag: 500, text: 'Miete', fest: true }];
    Pruefkette.fortschreiben(a.buchungen);
    await StoreIDB.speichereAbschluss(a, 'standard');
    var fehler = null;
    try { await StoreIDB.schreibeSnapshot(alt); } catch (e) { fehler = e; }
    ok(fehler && fehler.code === 'FESTSCHREIBUNG_VERLUST', 'Restore ohne Bestätigung abgewiesen');
    eq(fehler.verlust.length, 1, 'eine verlorene Buchung');
    eq(fehler.verlust[0].id, 'B-1', ''); eq(fehler.verlust[0].grund, 'fehlt', '');
    eq((await StoreIDB.ladeAbschluss('ja', 'standard')).buchungen.length, 1, 'Bestand unverändert');
    // Backup mit derselben Buchung: kein Verlust, keine Rückfrage
    var aktuell = await StoreIDB.leseSnapshot();
    await StoreIDB.schreibeSnapshot(aktuell);
    // Ausdrücklich bestätigt: Import und Protokoll
    await StoreIDB.schreibeSnapshot(alt, { verlustBestaetigt: true });
    eq((await StoreIDB.ladeAbschluss('ja', 'standard')).buchungen.length, 0, 'älterer Stand eingespielt');
    var log = await StoreIDB.getMeta('restoreProtokoll');
    eq(log.length, 2, 'beide Restores protokolliert');
    eq(log[0].verloreneFestbuchungen, 0, ''); eq(log[1].verloreneFestbuchungen, 1, '');
    ok(log[1].bestaetigt && log[1].betroffen[0].id === 'B-1', 'Bestätigung und betroffene Buchung vermerkt');
  });
})();

/* ---- Unterschriften-PDF (AcroForm via pdf-lib, optional) -------------- */
(function () {
  var PL = null;
  try { PL = require('pdf-lib'); } catch (e) { PL = null; }
  if (!PL) {
    skipDep('Unterschriften-PDF', 'pdf-lib');
    return;
  }
  test('Unterschriften-PDF: erzeugt gültiges PDF mit ausfüllbaren Feldern', function () {
    return UnterschriftPdf.erzeuge(
      { name: 'Muster GmbH', geschaeftsfuehrerText: 'Anna Admin, Bob Boss' },
      { art: 'EROEFFNUNGSBILANZ', stichtag: '2024-01-01' }
    ).then(function (bytes) {
      ok(bytes && bytes.length > 800, 'PDF-Bytes erzeugt');
      return PL.PDFDocument.load(bytes);
    }).then(function (doc) {
      var namen = doc.getForm().getFields().map(function (f) { return f.getName(); });
      ok(namen.indexOf('ort') >= 0, 'Feld ort vorhanden');
      ok(namen.indexOf('datum') >= 0, 'Feld datum vorhanden');
      ok(namen.indexOf('unterschrift_1') >= 0, 'Unterschriftsfeld GF 1');
      ok(namen.indexOf('unterschrift_2') >= 0, 'Unterschriftsfeld GF 2 (zweiter GF)');
    });
  });
  test('Unterschriften-PDF: gfNamen + titelFuer', function () {
    eq(UnterschriftPdf.gfNamen({ geschaeftsfuehrerText: 'A, B' }).length, 2, 'zwei GF');
    eq(UnterschriftPdf.gfNamen({}).length, 1, 'Fallback: ein (leeres) Feld');
    eq(UnterschriftPdf.titelFuer({ art: 'EROEFFNUNGSBILANZ', stichtag: '2024-01-01' }),
      'Eröffnungsbilanz zum 2024-01-01', 'Titel EB');
  });
})();

/* ---- Fristen: Übermittlungs-Hinweise (wohin/wie) --------------------- */
(function () {
  test('Fristen: uebermittlungFuer je Pflicht-Art (verifizierte Wege)', function () {
    var off = Fristen.uebermittlungFuer('offenlegung');
    ok(off && /Unternehmensregister/.test(off.text), 'Offenlegung -> Unternehmensregister');
    eq(off.link, 'https://www.unternehmensregister.de', 'Offenlegung-Link');
    ok(/nicht mehr beim Bundesanzeiger/.test(off.text), '§325-Stand: nicht Bundesanzeiger');
    var ust = Fristen.uebermittlungFuer('ustva');
    ok(ust && /ELSTER/.test(ust.text) && ust.link === 'https://www.elster.de', 'UStVA -> ELSTER');
    ok(/aufbewahren/.test(Fristen.uebermittlungFuer('aufbewahrung').text), 'Aufbewahrung: keine Abgabe');
    eq(Fristen.uebermittlungFuer('gibtsnicht'), null, 'unbekannte Art -> null');
  });
  test('Fristen: naechsteFristen hängt uebermittlung je Eintrag an', function () {
    var fr = Fristen.naechsteFristen({}, [{ id: 'x', art: 'JAHRESABSCHLUSS',
      stichtag: '2024-12-31', bezeichnung: 'JA 2024' }]);
    var off = fr.filter(function (f) { return f.art === 'offenlegung'; })[0];
    ok(off && off.uebermittlung && /Unternehmensregister/.test(off.uebermittlung.text),
      'Offenlegungs-Frist trägt Übermittlungs-Hinweis');
    var ust = fr.filter(function (f) { return f.art === 'ustva'; })[0];
    ok(ust && ust.uebermittlung && ust.uebermittlung.link === 'https://www.elster.de',
      'UStVA-Frist trägt ELSTER-Link');
  });
})();

/* ---- Vollständiges Bilanz-PDF (bilanz-pdf.js, T-0153) ----------------- */
(function () {
  var BilanzPdf = require('../public/shared/bilanz-pdf.js');
  // mock r: passiver §272-Pfad (Stammkapital 25000, davon 12500 nicht eingefordert)
  var rPassiv = { bilanz: {
    aktiva: { 'B': 12500, 'B.IV': 12500 }, passiva: { 'P.A': 12500 },
    kapital: { gezeichnet: 25000, eingezahlt: 12500, nichtEingefordert: 12500, eingefordertesKapital: 12500, eingefordertOffen: 0 },
    summeAktiva: 12500, summePassiva: 12500
  }, guv: { werte: {} } };

  test('Bilanz-PDF Extraktor: Summen konsistent + §272-Passivpfad', function () {
    var za = BilanzPdf.bilanzZeilen('aktiva', rPassiv);
    var zp = BilanzPdf.bilanzZeilen('passiva', rPassiv);
    eq(za[za.length - 1].betrag, 12500, 'Summe Aktiva == r.bilanz.summeAktiva');
    eq(zp[zp.length - 1].betrag, 12500, 'Summe Passiva == r.bilanz.summePassiva');
    var labels = zp.map(function (z) { return z.label; });
    ok(labels.indexOf('Nicht eingeforderte ausstehende Einlagen') >= 0, '§272: Absetzung sichtbar');
    ok(labels.indexOf('Eingefordertes Kapital') >= 0, '§272: eingefordertes Kapital');
    var davon = zp.filter(function (z) { return z.label === 'Nicht eingeforderte ausstehende Einlagen'; })[0];
    ok(davon && davon.betrag < 0, '§272: Absetzung negativ');
    ok(labels.indexOf('davon eingezahlt') >= 0, '§272: davon eingezahlt sichtbar');
    var eingez = zp.filter(function (z) { return z.label === 'davon eingezahlt'; })[0];
    eq(eingez.betrag, 12500, 'davon eingezahlt = 12.500 im Ausweis');
    eq(zp[zp.length - 1].betragText, '12.500,00 EUR', 'deutsche Geldformatierung');
  });

  test('Bilanz-PDF Extraktor: §272-Aktivpfad (eingefordertes offenes Kapital)', function () {
    var rAkt = { bilanz: {
      aktiva: { 'B': 25000, 'B.II': 12500, 'B.IV': 12500 }, passiva: { 'P.A': 25000 },
      kapital: { gezeichnet: 25000, nichtEingefordert: 0, eingefordertesKapital: 25000, eingefordertOffen: 12500 },
      summeAktiva: 25000, summePassiva: 25000
    }, guv: { werte: {} } };
    var labels = BilanzPdf.bilanzZeilen('aktiva', rAkt).map(function (z) { return z.label; });
    ok(labels.indexOf('davon eingefordertes, noch nicht eingezahltes Kapital') >= 0, '§272 aktiv: davon-Zeile');
  });

  test('Bilanz-PDF Extraktor: anhangAbsaetze + guvZeilen', function () {
    var k = BilanzPdf.anhangAbsaetze({ groessenklasse: 'KLEINST', anhang: {} });
    ok(/Angaben unter der Bilanz/.test(k.titel), 'Kleinst: Angaben unter der Bilanz');
    eq(BilanzPdf.anhangAbsaetze({ groessenklasse: 'KLEIN', anhang: { arbeitnehmer: 5 } }).titel,
      'Anhang', 'nicht-Kleinst: Anhang');
    var g = BilanzPdf.guvZeilen({ guvVerfahren: 'GKV' }, { guv: { werte: { 'gkv.1': 1000 } } });
    ok(g.length > 0 && g.some(function (x) { return x.ebene === 'summe'; }), 'GuV: Summen markiert');
  });

  test('Bilanz-PDF: gfNamen verträgt String UND Array (echte Persistenzform)', function () {
    eq(BilanzPdf.gfNamen({ geschaeftsfuehrerText: 'Anna, Bob' }).length, 2, 'String-Form: 2 GF');
    eq(BilanzPdf.gfNamen({ geschaeftsfuehrer: ['Anna', 'Bob'] }).length, 2, 'Array-Form: 2 GF');
    eq(BilanzPdf.gfNamen({}).length, 1, 'Fallback: ein (leeres) Unterschriftsfeld');
    eq(BilanzPdf.geld(-12500), '-12.500,00', 'Geldformat negativ deutsch');
  });

  var PL2 = null;
  try { PL2 = require('pdf-lib'); } catch (e) { PL2 = null; }
  if (!PL2) {
    skipDep('Bilanz-PDF (AcroForm)', 'pdf-lib');
    return;
  }
  test('Bilanz-PDF: gültiges PDF mit Bilanz-Inhalt + ausfüllbaren Feldern', function () {
    return BilanzPdf.erzeuge(
      { name: 'Muster GmbH', plz: '12345', ort: 'Musterstadt', hrNummer: 'HRB 1',
        geschaeftsfuehrerText: 'Anna Admin, Bob Boss' },
      { art: 'EROEFFNUNGSBILANZ', stichtag: '2024-01-01', groessenklasse: 'KLEINST', anhang: {} },
      rPassiv
    ).then(function (bytes) {
      ok(bytes && bytes.length > 2000, 'PDF-Bytes (mit Bilanz) erzeugt');
      return PL2.PDFDocument.load(bytes);
    }).then(function (doc) {
      var namen = doc.getForm().getFields().map(function (f) { return f.getName(); });
      ok(namen.indexOf('ort') >= 0, 'Feld ort');
      ok(namen.indexOf('datum') >= 0, 'Feld datum');
      ok(namen.indexOf('unterschrift_1') >= 0, 'Unterschrift GF1');
      ok(namen.indexOf('unterschrift_2') >= 0, 'Unterschrift GF2');
      ok(doc.getPageCount() >= 1, 'mind. 1 Seite');
    });
  });
})();

/* ---- Review-Nachtests (Code-Review 2026-06) ---------------------------- */
test('Closing: Storno-GEGENBUCHUNG zählt ebenfalls nicht (Paar hebt sich auf)', function () {
  var bu = [{ soll: '1800', haben: '4400', betrag: 100 },
            { id: 'b2', soll: '6300', haben: '1800', betrag: 30, storniert: true },
            { soll: '1800', haben: '6300', betrag: 30, stornoVon: 'b2' }];
  ok(!Closing.hatKonto(bu, '6300'), 'Storno-Paar 6300 zählt komplett nicht');
  eq(Closing.summeKonto(bu, '1800').saldo, 100, 'Saldo 1800 ohne beide Storno-Seiten');
});

test('Closing.pruefeUstvaReadiness: Storno-Paar im Zeitraum wird nicht gezählt', function () {
  var pair = [
    { id: 'o', datum: '2025-02-10', soll: '4400', haben: '3806', betrag: 100, storniert: true },
    { datum: '2025-02-10', soll: '3806', haben: '4400', betrag: 100, stornoVon: 'o' }
  ];
  var l = Closing.pruefeUstvaReadiness(pair, '2025-02-01', '2025-02-28', {});
  var fest = l.filter(function (x) { return /festgeschrieben/.test(x.titel); })[0];
  // Beide Storno-Seiten ausgeschlossen -> kein zählbarer Posten im Zeitraum.
  // Mit dem alten Bug leakte die Gegenbuchung (stornoVon) -> status wäre 'offen'.
  eq(fest.status, 'info', 'nur Storno-Paar -> keine zählbaren Buchungen im Zeitraum');
  // Gegenprobe: eine echte (nicht stornierte) Buchung im Zeitraum wird gezählt.
  var mit = Closing.pruefeUstvaReadiness(
    pair.concat([{ datum: '2025-02-15', soll: '1800', haben: '4400', betrag: 50, fest: true }]),
    '2025-02-01', '2025-02-28', {});
  var fest2 = mit.filter(function (x) { return /festgeschrieben/.test(x.titel); })[0];
  eq(fest2.status, 'ok', 'die echte festgeschriebene Buchung zählt, das Storno-Paar nicht');
});

test('Validate.parseArelle: trennt [code]-Fehler von info-Zeilen', function () {
  var aus = [
    '[info] loaded taxonomy package german-gaap',
    '[xbrl.5.2.1] Element foo ist ungueltig',
    'eine Zeile ohne eckige Klammern wird ignoriert',
    '[ERROR] Pflichtfeld fehlt',
    '[info] validated instance'
  ].join('\n');
  var r = Validate.parseArelle(aus);
  eq(r.fehler.length, 2, 'zwei [code]-Fehlerzeilen');
  eq(r.fehler[0].code, 'xbrl.5.2.1', 'erster Fehlercode erkannt');
  ok(r.hinweise.indexOf('loaded taxonomy package german-gaap') >= 0, 'info-Zeile als Hinweis');
  eq(Validate.parseArelle('').fehler.length, 0, 'leere Ausgabe -> keine Fehler (ok=true)');
});

test('baumSummen: explizit auf 0 erfasste Kinder überstimmen den Elternwert', function () {
  var baum = [{ id: 'X', kinder: [{ id: 'X.1' }, { id: 'X.2' }] }];
  var alt = Berechnung.baumSummen(baum, { 'X': 100 });
  eq(alt['X'], 100, 'ohne Kindwerte gilt der Eltern-Direktwert');
  var neu = Berechnung.baumSummen(baum, { 'X': 100, 'X.1': 0, 'X.2': 0 });
  eq(neu['X'], 0, 'explizite Null-Kinder ergeben 0 statt Elternwert');
  var teils = Berechnung.baumSummen(baum, { 'X': 100, 'X.1': 40 });
  eq(teils['X'], 40, 'ein belegtes Kind reicht für die Kindersumme');
});

test('rechneGuv: explizit auf 0 erfasste a/b-Kinder überstimmen den Elternwert', function () {
  function gv(guv) {
    return Berechnung.rechneGuv({ art: 'JAHRESABSCHLUSS', guvVerfahren: 'GKV',
      werte: { guv: guv } }).werte;
  }
  eq(gv({ 'gkv.5': 100 })['gkv.5'], 100, 'ohne Kindwerte gilt der Eltern-Direktwert');
  eq(gv({ 'gkv.5': 100, 'gkv.5a': 0, 'gkv.5b': 0 })['gkv.5'], 0,
     'explizite Null-Kinder ergeben 0 statt Elternwert (wie Bilanz/baumSummen)');
  eq(gv({ 'gkv.5': 100, 'gkv.5a': 40 })['gkv.5'], 40,
     'ein belegtes Kind reicht für die Kindersumme');
});

test('num: deutsches Tausenderformat (Punkt=Tausender, Komma=Dezimal)', function () {
  eq(Berechnung.num('1.234,56'), 1234.56, 'Tausenderpunkt + Komma');
  eq(Berechnung.num('12.345.678,90'), 12345678.9, 'mehrere Tausenderpunkte');
  eq(Berechnung.num('1234,56'), 1234.56, 'Komma als Dezimaltrenner');
  // Ohne Komma: reine 3er-Gruppierung sind Tausender (deutsche Eingabe), NICHT
  // Dezimalpunkt. Behebt "2.500.000"->2.5 und "12.500"->12.5 (Finding #6). Die
  // Mehrdeutigkeit "1.234" wird bewusst als 1234 aufgeloest: ein Cent-genauer
  // EUR-Betrag mit drei Nachkommastellen existiert im Rechnungswesen nicht, und
  // kein interner Pfad speist JS-Dezimalstrings in num() (Zahlen werden oben per
  // typeof-Guard unveraendert durchgereicht).
  eq(Berechnung.num('2.500.000'), 2500000, 'Millionen ohne Komma');
  eq(Berechnung.num('12.500'), 12500, 'eine Tausendergruppe');
  eq(Berechnung.num('1.000'), 1000, 'glatte Tausend');
  eq(Berechnung.num('1.234'), 1234, 'drei Nachkommastellen ohne Komma = Tausender');
  eq(Berechnung.num('-1.500'), -1500, 'negativ');
  eq(Berechnung.num('1500'), 1500, 'ohne Trenner');
  eq(Berechnung.num('1.5'), 1.5, 'ein Dezimalpunkt, 1 Nachkommastelle bleibt Dezimal');
  eq(Berechnung.num('1.23'), 1.23, 'zwei Nachkommastellen bleibt Dezimal');
  eq(Berechnung.num('1.2345'), 1.2345, 'vier Nachkommastellen bleibt Dezimal');
  eq(Berechnung.num(1.234), 1.234, 'gespeicherte JS-Zahl bleibt unveraendert');
  eq(Berechnung.num(''), 0, 'leer');
  eq(Berechnung.num(null), 0, 'null');
  // Dieselbe kalibrierte Logik in der Steuer-Kopie n() (via exportiertes cent):
  eq(Steuer.cent('12.500'), 12500, 'steuer.js n(): Tausender konsistent');
  eq(Steuer.cent('1.234,56'), 1234.56, 'steuer.js n(): Tausender + Komma');
});

test('Steuer: getrennter Gewerbeverlust (§ 10a GewStG) wird angesetzt', function () {
  var basis = { art: 'JAHRESABSCHLUSS', stichtag: '2026-12-31', werte: {},
    steuer: { hebesatz: 400, verlustvortrag: 50000 } };
  var guv = { werte: {}, jahresergebnis: 100000 };
  var a = Steuer.berechne(basis, guv);
  eq(a.verlustvortrag.eingesetztKst, 50000, 'KSt-Topf voll eingesetzt');
  eq(a.verlustvortrag.eingesetztGewSt, 50000, 'ohne eigenes Feld: GewSt wie KSt (Näherung)');
  var basis2 = JSON.parse(JSON.stringify(basis));
  basis2.steuer.verlustvortragGewSt = 10000;
  var b = Steuer.berechne(basis2, guv);
  eq(b.verlustvortrag.eingesetztGewSt, 10000, 'eigener GewSt-Topf wird angesetzt');
  eq(b.verlustvortrag.eingesetztKst, 50000, 'KSt-Topf bleibt unverändert');
  ok(b.gewst.betrag > a.gewst.betrag, 'kleinerer GewSt-Topf -> mehr Gewerbesteuer');
});
test('Steuer: Gewerbeverlust ausdrücklich 0 bleibt 0, leer übernimmt den KSt-Vortrag', function () {
  var guv = { werte: {}, jahresergebnis: 100000 };
  function mit(gew) {
    var st = { hebesatz: 400, verlustvortrag: 50000 };
    if (gew !== undefined) st.verlustvortragGewSt = gew;
    return Steuer.berechne({ art: 'JAHRESABSCHLUSS', stichtag: '2026-12-31', werte: {}, steuer: st }, guv);
  }
  var null0 = mit(0);
  eq(null0.verlustvortrag.eingesetztGewSt, 0, 'explizit 0: kein Gewerbeverlust');
  eq(null0.verlustvortrag.eingesetztKst, 50000, 'KSt-Vortrag unberührt');
  ok(null0.hinweise.some(function (h) { return /ausdrücklich mit 0/.test(h); }), 'Hinweis bei expliziter 0');
  [undefined, null, ''].forEach(function (leer) {
    var r = mit(leer);
    eq(r.verlustvortrag.eingesetztGewSt, 50000, 'leer (' + leer + '): Näherung KSt-Vortrag');
    ok(r.hinweise.some(function (h) { return /Feld leer/.test(h); }), 'Näherungs-Hinweis');
  });
  ok(null0.gewst.betrag > mit(null).gewst.betrag, 'explizite 0 -> höhere Gewerbesteuer');
});

test('MT940: zweistelliges Jahr > 50 wird als 19xx gelesen (Fenster-Verfahren)', function () {
  eq(Mt940.isoDatum('991231'), '1999-12-31', 'historischer Auszug 1999');
  eq(Mt940.isoDatum('260110'), '2026-01-10', 'aktuelles Datum 2026');
});

/* ---- Konten-Suche (Buchungshilfe/Glossar, T-0156) ----------------------- */
test('SKR04Glossar.suche: Glossar-Logik mit und ohne Suchbegriff, Deckelung', function () {
  var G = require('../public/shared/skr04-glossar.js');
  var konten = [
    { nr: '1800', name: 'Bank (Guthaben bei Kreditinstituten)' },   // hat Erklärung
    { nr: '4400', name: 'Erlöse 19 % USt' },
    { nr: '6310', name: 'Miete (unbewegliche Wirtschaftsgüter)' },
    { nr: '9999', name: 'Fantasiekonto ohne Erklärung' }
  ];
  // ohne Suchbegriff: nur Konten MIT eigener Erklärung
  var leer = G.suche(konten, '', 80);
  ok(leer.treffer.every(function (k) { return G.hatErklaerung(k.nr); }),
    'ohne q nur Konten mit Erklärung');
  ok(leer.treffer.some(function (k) { return k.nr === '1800'; }), '1800 ist dabei');
  ok(!leer.treffer.some(function (k) { return k.nr === '9999'; }), '9999 nicht dabei');
  // mit Suchbegriff: Nr, Name UND Erklärtext werden durchsucht
  eq(G.suche(konten, '9999', 80).treffer.length, 1, 'Treffer über die Nummer');
  eq(G.suche(konten, 'miete', 80).treffer[0].nr, '6310', 'Treffer über den Namen');
  ok(G.suche(konten, 'Kontoauszug', 80).treffer.some(function (k) { return k.nr === '1800'; }),
    'Treffer über den Erklärtext (1800 erwähnt den Kontoauszug)');
  // Deckelung: max greift, gesamt bleibt ehrlich
  var res = G.suche(konten, 'e', 2);
  eq(res.treffer.length, 2, 'max deckelt die Treffer');
  ok(res.gesamt >= res.treffer.length, 'gesamt >= angezeigte Treffer');
});

/* ---- Übersicht, Datenspeicherung und Journal ---- */
var Journal = require('../public/shared/journal.js');
var assertNeu = require('node:assert/strict');

test('Journal: kombinierte Suche behält Originalindizes und Originaldaten', function () {
  var b = [
    { datum: '2026-03-01', text: 'Miete', betrag: 1500, soll: '6310', haben: '1800', fest: true },
    { datum: '2026-04-02', text: 'Miete Büro', betrag: 1500, soll: '6310', haben: '1800', beleg: {name:'Beleg.pdf'} },
    { datum: '2026-04-04', text: 'Miete', betrag: 1500, soll: '6310', haben: '1800' }
  ];
  var vorher = JSON.stringify(b);
  assertNeu.deepEqual(Journal.filter(b, {suche:'BÜRO 1800 beleg.pdf 1.500,00', monat:'2026-04', status:'offen'}), [1]);
  assertNeu.deepEqual(Journal.filter(b, {suche:'1500,00', status:'fest'}), [0]);
  assertNeu.deepEqual(Journal.filter(b, {status:'ohneBeleg', monat:'2026-04'}), [2]);
  assertNeu.deepEqual(Journal.filter(b, {monat:'2026-05'}), []);
  eq(JSON.stringify(b), vorher);
});

test('Journal: Stornoansicht enthält beide Seiten, auch offene Gegenbuchungen', function () {
  var b = [{id:'a',fest:true,storniert:true}, {id:'b'}, {id:'c',stornoVon:'a'}];
  assertNeu.deepEqual(Journal.filter(b,{status:'storno'}),[0,2]);
  assertNeu.deepEqual(Journal.filter(b,{status:'offen'}),[1,2]);
  assertNeu.deepEqual(Journal.filter(b,{}),[0,1,2]);
});

test('Kurzinfo: zählt offene Sätze und liefert Meldezeiträume ohne Buchungsdetails', function () {
  var a = {id:'x',buchungen:[
    {datum:'2026-09-10',soll:'3837',text:'Privat',beleg:{name:'vertraulich.pdf'}},
    {datum:'2026-09-12',haben:'3804',fest:true},
    {datum:'2026-04-06',soll:'3835'},
    {datum:'2026-11-07',soll:'1800'}
  ]};
  var k = Journal.kurzinfo(a);
  eq(k.offen,3); eq(k.anzahl,4); eq(k.letzteBuchung,'2026-11-07');
  assertNeu.deepEqual(k.ustSonderMonate,['2026-04','2026-09']);
  ok(!/Privat|vertraulich|buchungen/.test(JSON.stringify(k)));
  var u = {kleinunternehmer:'ja'};
  assertNeu.deepEqual(Fristen.naechsteFristen(u,[a],'2026-10-04'),Fristen.naechsteFristen(u,[k],'2026-10-04'));
  eq(Fristen.naechsteFristen(u,[k],'2026-10-04')[0].art,'ustva');
  eq(Fristen.naechsteFristen(u,[k],'2026-12-04').length,0);
});

test('Fristen: Stammdaten ja/nein und alte boolesche Werte', function () {
  ['nein',false,undefined].forEach(function (k) {
    eq(Fristen.naechsteFristen({kleinunternehmer:k},[],'2026-10-01')[0].art,'ustva');
  });
  ['ja',true].forEach(function (k) {
    eq(Fristen.naechsteFristen({kleinunternehmer:k},[],'2026-10-01').length,0);
  });
});

test('Fristen: am Fälligkeitstag auch um 23:59 noch nicht überfällig', function () {
  var f = Fristen.naechsteFristen({},[],new Date(2026,3,10,23,59))[0];
  eq(f.restTage,0); eq(f.ampel,'gelb');
  eq(Fristen.naechsteFristen({},[],new Date(2026,2,28,21))[0].restTage,13);
});

test('Datenstand: Buchungsdatum wird als lokaler Kalendertag gelesen', function () {
  var p = HealthCheck.pruefe({},[],{letzteBuchung:'2026-10-21',heute:new Date(2026,9,21,23)});
  eq(p[2].detail,'Heute gebucht.');
  eq(HealthCheck.pruefe({},[],{letzteBuchung:'2026-10-22',heute:'2026-10-21'})[2].status,'achtung');
});

test('Währungsrechner: Tausenderbetrag und Dezimal-Kurs bleiben unterschieden', function () {
  var o = Fx.eingabe('1.000,00','0.925','900');
  eq(o.fwBetrag,1000); eq(o.kursStichtag,0.925);
  eq(Fx.stichtagsbewertung(o).stichtagswertEur,925);
  eq(Fx.eingabe('1.000','0,925','900.50').buchwertEur,900.5);
  ['0','', '-2','0,9abc','Infinity','1.2.3','1,0.9'].forEach(function (k) {
    eq(Fx.eingabe('100',k,'100'),null);
  });
  eq(Fx.eingabe('12,345','1','100'),null);
});

test('Serveradapter: HTTP-Fehler, Nicht-JSON und Prüflisten unterscheiden', async function () {
  var adapter = require('../public/shared/store-adapter.js').FetchAdapter();
  var original = global.fetch;
  try {
    global.fetch = async function () { return new Response('{"fehler":"voll"}',{status:507}); };
    await assertNeu.rejects(adapter.speichereAbschluss({}), /voll/);
    await assertNeu.rejects(adapter.erzeugeXBRL({}, {id:'x'}), /507/);
    global.fetch = async function () { return new Response('kein JSON'); };
    await assertNeu.rejects(adapter.ladeState(), /Serverantwort/);
    global.fetch = async function () { return new Response('{"fehler":["Hinweis"],"ok":false}'); };
    assertNeu.deepEqual((await adapter.validiere({}, {id:'x'})).fehler,['Hinweis']);
    global.fetch = async function () { return new Response('{}',{status:404}); };
    eq(await adapter.ladeAbschluss('fehlt'),null);
    await assertNeu.rejects(adapter.speichereUnternehmen({}), /404/);
  } finally { global.fetch = original; }
});

test('Offline-Start: alle lokalen Skripte und Styles sind in der Shell enthalten', function () {
  var fs = require('node:fs'), path = require('node:path');
  var ordner = path.join(__dirname,'..','public');
  var html = fs.readFileSync(path.join(ordner,'index.html'),'utf8');
  var sw = fs.readFileSync(path.join(ordner,'sw.js'),'utf8');
  var shell = sw.slice(sw.indexOf('var SHELL'),sw.indexOf('];'));
  var refs = Array.from(html.matchAll(/(?:src|href)="([^"]+\.(?:js|css|png|webmanifest))"/g), function (m) { return m[1]; });
  refs.concat(['assets/stadt.svg']).forEach(function (datei) {
    ok(shell.includes("'./" + datei + "'"),datei + ' fehlt im Cache');
  });
  for (var m of shell.matchAll(/'\.\/([^']+)'/g)) ok(fs.existsSync(path.join(ordner,m[1])),m[1] + ' fehlt');
});

/* Die gemeinsame Fachlogik hat genau eine Quelle: v3/packages/fachlogik/.
 * public/shared/ enthält davon nur erzeugte Kopien (tools/sync-fachlogik.js). */
test('Fachlogik: Kopien in public/shared entsprechen der Quelle und stehen in .gitignore', function () {
  var fs = require('node:fs'), path = require('node:path'), S = FachlogikSync;
  if (!fs.existsSync(S.QUELLE)) return;   // Paket ohne OpenBilanz 3: nur die Kopien liegen vor
  S.sync({check: true});
  var ignoriert = fs.readFileSync(path.join(__dirname,'..','.gitignore'),'utf8').split(/\r?\n/);
  S.MODULE.forEach(function (name) {
    var quelle = fs.readFileSync(path.join(S.QUELLE,name),'utf8');
    ok(fs.readFileSync(path.join(S.ZIEL,name),'utf8') === S.kopfzeile(name,quelle) + quelle, name + ' weicht von der Quelle ab');
    ok(ignoriert.includes('public/shared/' + name), 'public/shared/' + name + ' fehlt in .gitignore');
    /* Jedes per require geladene Nachbarmodul muss OpenBilanz 2 in public/shared finden. */
    for (var m of quelle.matchAll(/require\(\s*'\.\/([^']+)'\s*\)/g)) {
      ok(fs.existsSync(path.join(S.ZIEL, m[1].replace(/(\.js)?$/, '.js'))), name + ' lädt ' + m[1] + ', das in public/shared fehlt');
    }
  });
});

test('Fachlogik: von Hand geänderte Kopien werden erkannt und nicht überschrieben', function () {
  var fs = require('node:fs'), path = require('node:path'), S = FachlogikSync;
  if (!fs.existsSync(S.QUELLE)) return;
  var ziel = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'openbilanz-fachlogik-'));
  try {
    assertNeu.throws(function () { S.sync({ziel: ziel, check: true}); }, /fehlt/);
    eq(S.sync({ziel: ziel}).geschrieben.length, S.MODULE.length);
    eq(S.sync({ziel: ziel, check: true}).aktuell.length, S.MODULE.length);
    var datei = path.join(ziel, 'mt940.js'), erzeugt = fs.readFileSync(datei, 'utf8');
    fs.writeFileSync(datei, erzeugt + '// von Hand\n');
    assertNeu.throws(function () { S.sync({ziel: ziel}); }, /Von Hand geändert: public\/shared\/\{mt940\.js\}/);
    eq(fs.readFileSync(datei, 'utf8'), erzeugt + '// von Hand\n');
    fs.writeFileSync(datei, erzeugt.slice(erzeugt.indexOf('\n') + 1) + '// ohne Kopfzeile\n');
    assertNeu.throws(function () { S.sync({ziel: ziel, check: true}); }, /Von Hand geändert/);
    assertNeu.deepEqual(S.sync({ziel: ziel, force: true}).geschrieben, ['mt940.js']);
    eq(fs.readFileSync(datei, 'utf8'), erzeugt);
    /* Ohne Quelle (Paket nur mit OpenBilanz 2) bleiben vollständige Kopien gültig. */
    ok(S.sync({ziel: ziel, quelle: path.join(ziel, 'fehlt')}).ohneQuelle);
    fs.unlinkSync(datei);
    assertNeu.throws(function () { S.sync({ziel: ziel, quelle: path.join(ziel, 'fehlt')}); }, /mt940\.js/);
  } finally { fs.rmSync(ziel, {recursive: true, force: true}); }
});

test('Arelle: Prozessabbruch und leere Ausgabe ergeben kein positives Urteil', function () {
  var lauf = require('../lib/validate.js').bewerteLauf;
  eq(lauf('',0).ok,null);
  eq(lauf('[info] loaded',null,'SIGTERM').ok,null);
  eq(lauf('Traceback',1).ok,null);
  eq(lauf('[error] Fehler',1).ok,false);
  eq(lauf('[info] validated in 5s',0).ok,true);
});

test('Monatsübersicht über den Jahreswechsel mit Lücke und Buchung außerhalb des Zeitraums', function () {
  var a = {gjVon:'2025-11-30', gjBis:'2026-01-31', buchungen:[
    {datum:'2025-11-30', fest:true}, {datum:'2025-11-30'}, {datum:'2026-02-01'}
  ]};
  assertNeu.deepEqual(Journal.verlauf(Journal.kurzinfo(a)), [
    {monat:'2025-11',fest:1,offen:1,anzahl:2}, {monat:'2025-12',fest:0,offen:0,anzahl:0},
    {monat:'2026-01',fest:0,offen:0,anzahl:0}, {monat:'2026-02',fest:0,offen:1,anzahl:1}
  ]);
  eq(Journal.verlauf({stichtag:'2025-12-31'}).length,12);
  eq(Journal.verlauf({gjVon:'1000-01-01', gjBis:'9999-12-31'}).length,0);
});

test('Sortieren mit Filter behält die ursprünglichen Indizes und die Buchungsfolge', function () {
  var b = Object.freeze([{datum:'2026-02-05',betrag:2},{datum:'2026-02-04',betrag:25},
    {datum:'2026-02-06',betrag:8,fest:true},{datum:'2026-02-05',betrag:25}]);
  assertNeu.deepEqual(Journal.filter(b,{sortierung:'betrag',status:'offen'}),[1,3,0]);
  assertNeu.deepEqual(Journal.filter(b,{sortierung:'datum'}),[2,0,3,1]);
  assertNeu.deepEqual(Journal.filter(b,{}),[0,1,2,3]);
});

/* ---- Lauf ------------------------------------------------------------- */
/* Sequenziell laufen lassen, async-Tests (Promise-Rückgabewert) werden
 * abgewartet, ohne dass synchrone Tests darauf umgeschrieben werden müssen. */
console.log('OpenBilanz - Test-Suite\n');
test('Später festgeschriebene Altbuchung erweitert die bestehende Kette',function(){
  var reihen=[{id:'a',betrag:2},{id:'r',fest:true,betrag:6}];
  Pruefkette.fortschreiben(reihen);
  var alt=JSON.parse(JSON.stringify({id:'s',buchungen:reihen}));
  reihen[0].fest=true;
  Pruefkette.fortschreiben(reihen);
  Pruefkette.pruefeStand(alt,{id:'s',buchungen:reihen},'standard');
  ok(Pruefkette.pruefe(reihen).ok);
});
test('Speichergrenze schützt gesperrte Daten und meldet veraltete Stände', function () {
  var a={id:'a',mandantId:'m',geaendertAm:'2026-03-01T10:00:00Z',buchungen:[{id:'b',betrag:5,fest:true}]};
  ok(!Pruefkette.pruefe(a.buchungen).ok);
  Pruefkette.fortschreiben(a.buchungen);
  var kopie=JSON.parse(JSON.stringify(a));
  var defekt=JSON.parse(JSON.stringify(a)),abbruch=false;
  defekt.buchungen[0].betrag=7;
  try{Pruefkette.pruefeImport({abschluesse:[a,defekt]});}catch(e){abbruch=true;}
  ok(abbruch);
  Pruefkette.pruefeStand(a,kopie,'m');
  var fails=0;
  [function(){Pruefkette.pruefeStand(kopie,a,'m');},
   function(){Pruefkette.pruefeStand(a,null,'m');},
   function(){Pruefkette.pruefeStand(a,a,'fremd');},
   function(){Pruefkette.pruefeStand(a,Object.assign({},a,{buchungen:[]}),'m');}
  ].forEach(function(f){try{f();}catch(e){fails++;}});
  ok(fails===4);
});
test('DATEV prüft Kalenderdatum und abweichenden Geschäftsjahresbeginn',function(){
  var csv=['EXTF;700;21;Buchungsstapel;13;20260101;;;;;;;20250701;4','Umsatz;Konto;Gegenkonto;Belegdatum;Soll/Haben-Kennzeichen','1;1800;4000;0101;S'].join('\n');
  ok(Datev.parse(csv).buchungen[0].datum==='2026-01-01');
  ['2;1800;4000;3102;S','2;1800;4000;0102;','2.50;1800;4000;0102;S','2x;1800;4000;0102;H'].forEach(function(row){ok(Datev.parse(csv+'\n'+row).fehler);});
});
test('Bankdateien werden nur als vollständige Stapel übernommen',function(){
  ok(Importe.parseCamt(CAMT_FIXTURE.replace('CRDT','FEHLT')).fehler);
  ok(Importe.parseIbkrFlex('<Flex><Trade tradeDate="20240101" netCash="15"/><Trade netCash="falsch"/></Flex>').fehler);
  ok(require('../public/shared/mt940.js').parse(':61:260101C1,00NTRF\n:61:260102Y1,00NTRF').fehler);
});
test('Website-Server ohne Node prüft alle generierten Fachlogik-Module (tests/serve_website_test.py)', function () {
  var cp = require('child_process'), p = require('path');
  try { cp.execFileSync('python3', ['--version'], { stdio: 'ignore' }); } catch (e) { return; }
  try {
    cp.execFileSync('python3', ['-I', '-B', p.join(__dirname, 'serve_website_test.py')], { stdio: 'pipe' });
  } catch (e) { throw new Error(String(e.stderr || e.message).slice(-1500)); }
});
test('Sonstige Rückstellungen sind keine Steuerrückstellungen',function(){
  ['3074','3075','3076','3077'].forEach(function(nr){eq(SKR04.kontoFinden(nr).pos,'P.B.3',nr);});
});
(function run() {
  var idx = 0;
  function step() {
    if (idx >= tests.length) {
      console.log('\n' + pass + ' bestanden, ' + fail + ' fehlgeschlagen.');
      process.exit(fail ? 1 : 0);
    }
    var t = tests[idx++];
    var r;
    try { r = t.fn(); }
    catch (e) {
      fail++; console.log('  FAIL  ' + t.name + '\n        -> ' + e.message);
      return step();
    }
    if (r && typeof r.then === 'function') {
      r.then(function () { pass++; console.log('  OK    ' + t.name); step(); },
             function (e) { fail++; console.log('  FAIL  ' + t.name +
               '\n        -> ' + (e && e.message || e)); step(); });
    } else {
      pass++; console.log('  OK    ' + t.name); step();
    }
  }
  step();
})();
