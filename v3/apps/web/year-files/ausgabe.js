/* OpenBilanz · Ausgabe */
var Ausgabe = (function () {
'use strict';

/* ===========================================================================
 * AKTUALITÄT DER WERTE
 * Bilanz-/GuV-Werte entstehen per „Salden übernehmen" und veralten mit jeder
 * späteren Buchung. Exporte prüfen das vorher; ohne Buchungen (Direkteingabe)
 * greift nichts.
 * ========================================================================= */
function veraltetBox(a) {
  var abg = Abschluss.werteAbgleich(a);
  if (abg.aktuell) return '';
  var n = abg.abweichungen.length;
  return '<div class="box box-warn no-print" role="alert"><b>Werte nicht aktuell</b>' +
    'Die Bilanz- und GuV-Werte stimmen nicht mit den Kontensalden der Buchungen überein (' +
    n + (n === 1 ? ' Abweichung' : ' Abweichungen') + ', z. B. ' +
    esc(Abschluss.abweichungText(abg.abweichungen[0])) + '). Vor dem Export müssen die ' +
    'Salden übernommen werden.<div class="btn-reihe" style="margin-top:8px">' +
    '<button class="btn btn-pri" data-werte-uebernehmen>Salden jetzt übernehmen</button></div></div>';
}
function uebernehmenUndSpeichern(a, weiter) {
  var w = Buchhaltung.uebernehmeSalden(a);
  speichereStill(function () {
    hinweisToast('Kontensalden in Bilanz und GuV übernommen.');
    Buchhaltung.uebernahmeHinweise(w);
    setView(S.view);
    if (weiter) weiter();
  });
}
function bindeVeraltet(m, a) {
  m.querySelectorAll('[data-werte-uebernehmen]').forEach(function (el) {
    el.onclick = function () { uebernehmenUndSpeichern(a); };
  });
}
/* Führt einen Export nur mit aktuellen Werten aus; sonst Angebot „jetzt übernehmen". */
function mitAktuellenWerten(a, weiter) {
  var abg = Abschluss.werteAbgleich(a);
  if (abg.aktuell) { weiter(); return; }
  var liste = abg.abweichungen.slice(0, 5).map(Abschluss.abweichungText).join('\n') +
    (abg.abweichungen.length > 5 ? '\n…' : '');
  if (!confirm('Die Bilanz- und GuV-Werte stimmen nicht mit den Buchungen überein:\n\n' + liste +
    '\n\nJetzt die Kontensalden übernehmen und anschließend exportieren?\n' +
    '(Abbrechen: kein Export)')) return;
  uebernehmenUndSpeichern(a, weiter);
}

/* ===========================================================================
 * DRUCKANSICHT
 * ========================================================================= */
function renderDruck(m) {
  var a = S.aktiv, u = S.unternehmen || {};
  if (!a) { setView('start'); return; }
  var r = Berechnung.berechne(a);
  var istJA = a.art === 'JAHRESABSCHLUSS';
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>' +
    veraltetBox(a) +
    '<div class="btn-reihe no-print" style="margin-bottom:6px">' +
    '<button class="btn btn-pri" id="btnVollPdf">Vollständiges PDF (ausfüllbar)</button>' +
    '<button class="btn" id="btnDrucken">Drucken (Browser)</button>' +
    (istJA ? '<button class="btn" id="btnStbPaket">Steuerberater-Paket als ZIP</button>' : '') +
    '</div>' +
    '<div class="no-print" style="margin-bottom:14px;font-size:12px;color:#666;line-height:1.5">' +
    'Das <b>vollständige PDF</b> enthält die komplette ' + (istJA ? 'Bilanz, GuV und Anhang' : 'Bilanz') +
    ' und ausfüllbare Felder für Ort, Datum und Unterschrift — <b>ohne gestempeltes Datum</b>, ' +
    'also rückwirkend zum Stichtag ausfüllbar. Beim „Drucken (Browser)" blendet der Browser oben ' +
    'Datum/URL ein (im Druckdialog unter „Kopf- und Fußzeilen" abschaltbar).</div>';
  html += '<div class="dok" id="dok">' + dokInhalt(a, u, r, null) + '</div>';
  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };
  bindeVeraltet(m, a);
  m.querySelector('#btnDrucken').onclick = function () {
    mitAktuellenWerten(a, function () { window.print(); });
  };
  var btnPdf = m.querySelector('#btnVollPdf');
  if (btnPdf) btnPdf.onclick = function () { mitAktuellenWerten(a, vollPdf); };
  function vollPdf() {
    if (typeof BilanzPdf === 'undefined') { alert('PDF-Modul nicht verfügbar.'); return; }
    var r = Berechnung.berechne(a);
    btnPdf.disabled = true;
    BilanzPdf.erzeuge(u, a, r).then(function (bytes) {
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var url = URL.createObjectURL(blob);
      var aEl = document.createElement('a');
      aEl.href = url;
      aEl.download = (istJA ? 'jahresabschluss_' : 'eroeffnungsbilanz_') + (a.id || 'openbilanz') + '.pdf';
      document.body.appendChild(aEl); aEl.click(); aEl.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      btnPdf.disabled = false;
    }).catch(function (e) {
      btnPdf.disabled = false;
      alert('PDF konnte nicht erzeugt werden: ' + (e && e.message || e));
    });
  }
  var btnPaket = m.querySelector('#btnStbPaket');
  if (btnPaket) btnPaket.onclick = function () {
    mitAktuellenWerten(a, function () { erzeugeSteuerberaterPaket(a, u, Berechnung.berechne(a)); });
  };

  if (a.vorjahrId) {
    Store.ladeAbschluss(a.vorjahrId).then(function (vja) {
      if (vja && !vja.fehler) {
        var rv = Berechnung.berechne(vja);
        document.getElementById('dok').innerHTML = dokInhalt(a, u, r, rv);
      }
    });
  }
}

/* Steuerberater-Paket: Bilanz/GuV/Anhang als HTML, Saldenliste/Journal als
 * CSV/JSON, DATEV-EXTF-Buchungsstapel und ein Manifest in einer ZIP. */
function erzeugeSteuerberaterPaket(a, u, r) {
  var basis = (a.bezeichnung || 'Abschluss').replace(/[^\w]+/g, '_');
  // Bilanz/GuV/Anhang als eigenständiges HTML (mit unseren Druck-Styles ge-inlined ginge auch,
  // aber das HTML-Snippet kann jeder Browser direkt öffnen).
  var dokHtml = '<!doctype html><html lang="de"><head><meta charset="utf-8">' +
    '<title>' + esc(u.name || '') + ' — ' + esc(a.bezeichnung || '') + '</title>' +
    '<style>body{font-family:Georgia,serif;max-width:800px;margin:30px auto;color:#222}' +
    'h1{font-size:18px;margin:14px 0 4px}h2{font-size:14px;margin:18px 0 6px;border-bottom:1px solid #ccc;padding-bottom:2px}' +
    'table{border-collapse:collapse;width:100%}td,th{padding:3px 6px;border-bottom:1px dotted #ddd;vertical-align:top}' +
    '.rechts{text-align:right}.mono{font-family:"Courier New",monospace}' +
    '.dok-bilanz{display:grid;grid-template-columns:1fr 1fr;gap:24px}' +
    '.dok-sub{color:#666;font-size:12px;margin-top:2px}.dok-fussnote{font-size:11px;color:#555;margin-top:6px}' +
    '</style></head><body>' + dokInhalt(a, u, r, null) + '</body></html>';

  // Saldenliste als CSV
  var saldenCsv = 'Konto;Bezeichnung;Soll;Haben;Saldo\r\n';
  var s = Buchhaltung.kontenSalden(a);
  Object.keys(s).sort().forEach(function (nr) {
    var k = SKR04.kontoFinden(nr) || { name: '' };
    var saldo = s[nr].soll - s[nr].haben;
    saldenCsv += nr + ';"' + (k.name || '').replace(/"/g, '""') + '";' +
      saldo2(s[nr].soll) + ';' + saldo2(s[nr].haben) + ';' + saldo2(saldo) + '\r\n';
  });
  function saldo2(n) {
    return (Math.round((+n || 0) * 100) / 100).toFixed(2).replace('.', ',');
  }

  // Manifest
  var manifest = {
    erzeugt: new Date().toISOString(),
    openbilanz: { version: (typeof Version !== 'undefined' && Version.signatur && Version.signatur()) || 'unbekannt' },
    mandant: {
      name: u.name || '',
      steuernummer: u.steuernummer || '',
      hrNummer: u.hrNummer || ''
    },
    abschluss: {
      id: a.id,
      art: a.art,
      bezeichnung: a.bezeichnung,
      stichtag: a.stichtag,
      gjVon: a.gjVon,
      gjBis: a.gjBis,
      guvVerfahren: a.guvVerfahren,
      groessenklasse: a.groessenklasse
    },
    dateien: ['bilanz.html', 'saldenliste.csv', 'journal.csv', 'journal.json', 'datev-extf.csv']
  };

  var dateien = [
    { name: 'bilanz.html', content: dokHtml },
    { name: 'saldenliste.csv', content: saldenCsv },
    { name: 'manifest.json', content: JSON.stringify(manifest, null, 2) }
  ];
  if (a.buchungen && a.buchungen.length) {
    dateien.push({ name: 'journal.csv', content: JournalExport.csv(a, receiptOptions()) });
    dateien.push({ name: 'journal.json', content: JournalExport.json(a, receiptOptions()) });
    try { dateien.push({ name: 'datev-extf.csv', content: datevExport(a, {}) }); } catch(e) { fehlerToast(e); return; }
  }

  var zip = StbPaket.baueZip(dateien);
  ladeDatei(zip, 'Steuerberater-Paket_' + basis + '.zip', 'application/zip');
  hinweisToast('Steuerberater-Paket erstellt (' + dateien.length + ' Dateien).');
}

function dokInhalt(a, u, r, rv) {
  var istEB = a.art === 'EROEFFNUNGSBILANZ';
  var titel = istEB ? 'Eröffnungsbilanz' : 'Jahresabschluss';
  var h = '';
  h += '<h1>' + esc(u.name || 'Unternehmen') + '</h1>';
  h += '<div class="dok-sub">' + esc((u.plz || '') + ' ' + (u.ort || '')) +
       (u.hrNummer ? ' &middot; ' + esc(u.hrNummer) : '') + '</div>';
  h += '<h1 style="margin-top:14px">' + titel + '</h1>';
  h += '<div class="dok-sub">zum ' + datumDe(a.stichtag) +
       (istEB ? '' : ' &middot; Geschäftsjahr ' + datumDe(a.gjVon) + ' bis ' + datumDe(a.gjBis)) +
       '<br>' + klasseName(a.groessenklasse) + '</div>';

  /* Bilanz in Kontoform */
  h += '<h2>Bilanz</h2><div class="dok-bilanz">';
  h += '<div class="col">' + dokSeite('aktiva', r, rv) + '</div>';
  h += '<div class="col">' + dokSeite('passiva', r, rv) + '</div>';
  h += '</div>';

  /* § 272 Abs. 1 S. 3 HGB: das eingeforderte, noch nicht eingezahlte Kapital
     wird zusaetzlich als Fussnote zur Bilanz bezeichnet */
  if (r.bilanz.kapital.eingefordertOffen > 0) {
    h += '<p class="dok-fussnote">In den Forderungen und sonstigen ' +
      'Vermögensgegenständen sind ' + geld(r.bilanz.kapital.eingefordertOffen) +
      ' EUR eingefordertes, noch nicht eingezahltes Kapital enthalten ' +
      '(§ 272 Abs. 1 Satz 3 HGB).</p>';
  }

  /* GuV */
  if (!istEB) {
    h += '<h2>Gewinn- und Verlustrechnung</h2>' + dokGuv(a, r, rv);
  }

  /* Anhang / Angaben unter der Bilanz */
  h += dokAnhang(a);

  /* Fuss */
  h += '<div class="dok-fuss">Aufgestellt nach den Vorschriften des HGB. ' +
       'Erstellt mit OpenBilanz.</div>';
  h += '<div class="dok-unterschrift"><div class="us">Ort, Datum</div>' +
       '<div class="us">Geschäftsführung' +
       ((u.geschaeftsfuehrer && u.geschaeftsfuehrer.length)
         ? '<br>' + esc(u.geschaeftsfuehrer.join(', ')) : '') + '</div></div>';
  return h;
}
/* § 265 Abs. 8 HGB: ein Posten ohne Betrag braucht nicht aufgefuehrt zu werden -
   es sei denn, im Vorjahr stand unter diesem Posten ein Betrag. */
function dzSichtbar(w, v) {
  return Math.abs(Number(w) || 0) >= 0.005 || Math.abs(Number(v) || 0) >= 0.005;
}
function dokSeite(seite, r, rv) {
  var baum = seite === 'aktiva' ? Positionen.AKTIVA : Positionen.PASSIVA;
  var werte = seite === 'aktiva' ? r.bilanz.aktiva : r.bilanz.passiva;
  var werteV = rv ? (seite === 'aktiva' ? rv.bilanz.aktiva : rv.bilanz.passiva) : null;
  var kap = r.bilanz.kapital, kapV = rv ? rv.bilanz.kapital : null;
  var h = '<div class="dok-zeile lvl-B" style="border:none"><span class="dz-lbl">' +
    (seite === 'aktiva' ? 'AKTIVA' : 'PASSIVA') + '</span>' +
    (rv ? '<span class="dz-wert" style="font-size:10px">Vorjahr</span>' : '') + '</div>';
  baum.forEach(function (b) {
    var grpSichtbar = dzSichtbar(werte[b.id], werteV ? werteV[b.id] : 0);
    // Eigenkapital stets ausweisen, solange ein gezeichnetes Kapital besteht
    if (b.id === 'P.A' && kap.gezeichnet > 0) grpSichtbar = true;
    if (!grpSichtbar) return;
    h += dokZeile(b, werte, werteV, 'B');
    if (b.kinder) {
      b.kinder.forEach(function (k) {
        // § 272 Abs. 1 S. 3 HGB: gezeichnetes Kapital mit offener Absetzung
        // der nicht eingeforderten ausstehenden Einlagen
        if (seite === 'passiva' && k.id === 'P.A.I' && kap.nichtEingefordert > 0) {
          h += dokZeileWert(k.nr, k.label, kap.gezeichnet,
                kapV ? kapV.gezeichnet : null, 'R');
          h += dokDavonZeile('Nicht eingeforderte ausstehende Einlagen',
                -kap.nichtEingefordert, kapV ? -kapV.nichtEingefordert : null);
          h += dokDavonZeile('Eingefordertes Kapital', kap.eingefordertesKapital,
                kapV ? kapV.eingefordertesKapital : null);
          return;
        }
        if (!dzSichtbar(werte[k.id], werteV ? werteV[k.id] : 0)) return;
        h += dokZeile(k, werte, werteV, k.typ === 'R' ? 'R' : 'N');
        // § 272 Abs. 1 S. 3 HGB: eingefordertes, noch nicht eingezahltes
        // Kapital gesondert unter den Forderungen ausweisen
        if (seite === 'aktiva' && k.id === 'B.II' && kap.eingefordertOffen > 0) {
          h += dokDavonZeile('davon eingefordertes, noch nicht eingezahltes Kapital',
                kap.eingefordertOffen, kapV ? kapV.eingefordertOffen : null);
        }
      });
    }
  });
  var sW = seite === 'aktiva' ? r.bilanz.summeAktiva : r.bilanz.summePassiva;
  var sV = rv ? (seite === 'aktiva' ? rv.bilanz.summeAktiva : rv.bilanz.summePassiva) : null;
  h += '<div class="dok-zeile summe"><span class="dz-lbl">' +
    (seite === 'aktiva' ? 'Summe Aktiva' : 'Summe Passiva') + '</span>' +
    '<span class="dz-wert">' + geld(sW) + (rv ? '  |  ' + geld(sV) : '') + ' EUR</span></div>';
  return h;
}
function dokZeile(node, werte, werteV, lvl) {
  var v = werteV ? (werteV[node.id] || 0) : null;
  return dokZeileWert(node.nr, node.label, werte[node.id] || 0, v, lvl);
}
function dokZeileWert(nr, label, w, v, lvl) {
  return '<div class="dok-zeile lvl-' + lvl + '"><span class="dz-lbl">' +
    (nr ? esc(nr) + ' ' : '') + esc(label) + '</span><span class="dz-wert">' +
    geld(w) + (v != null ? '  |  ' + geld(v) : '') + '</span></div>';
}
function dokDavonZeile(label, w, v) {
  return '<div class="dok-zeile dz-davon"><span class="dz-lbl">' + esc(label) +
    '</span><span class="dz-wert">' + geld(w) +
    (v != null ? '  |  ' + geld(v) : '') + '</span></div>';
}
function dokGuv(a, r, rv) {
  var schema = Positionen.guvSchema(a.guvVerfahren);
  var h = '';
  schema.forEach(function (p) {
    var w = r.guv.werte[p.id] || 0;
    var v = rv ? (rv.guv.werte[p.id] || 0) : null;
    var summe = p.art === 'Z' || p.art === 'S';
    h += '<div class="dok-zeile' + (summe ? ' summe' : '') + '">' +
      '<span class="dz-lbl">' + p.nr + ' ' + esc(p.label) + '</span>' +
      '<span class="dz-wert">' + (p.art === 'A' ? '−' : '') + geld(w) +
      (rv ? '  |  ' + geld(v) : '') + ' EUR</span></div>';
  });
  return h;
}
function dokAnhang(a) {
  var an = a.anhang || {};
  var kleinst = a.groessenklasse === 'KLEINST';
  var h = '';
  if (kleinst) {
    h += '<h2>Angaben unter der Bilanz (§ 264 Abs. 1 Satz 5 HGB)</h2>';
    h += '<p><b>Haftungsverhältnisse:</b> ' + esc(an.haftungsverhaeltnisse || '–') + '</p>';
    h += '<p><b>Vorschüsse und Kredite an Organmitglieder:</b> ' +
         esc(an.organkredite || '–') + '</p>';
  } else {
    h += '<h2>Anhang</h2>';
    if (an.methoden) h += '<p><b>Bilanzierungs- und Bewertungsmethoden:</b> ' +
      esc(an.methoden) + '</p>';
    h += '<p><b>Durchschnittliche Zahl der Arbeitnehmer:</b> ' +
      esc(an.arbeitnehmer || 0) + '</p>';
    if (an.restlaufzeit5) h += '<p><b>Verbindlichkeiten mit Restlaufzeit über 5 Jahre:</b> ' +
      esc(an.restlaufzeit5) + ' EUR</p>';
    h += '<p><b>Haftungsverhältnisse:</b> ' + esc(an.haftungsverhaeltnisse || '–') + '</p>';
    h += '<p><b>Vorschüsse und Kredite an Organmitglieder:</b> ' +
      esc(an.organkredite || '–') + '</p>';
    if (an.ergebnisverwendung) h += '<p><b>Vorschlag zur Ergebnisverwendung:</b> ' +
      esc(an.ergebnisverwendung) + '</p>';
  }
  if (an.sonstiges) h += '<p><b>Sonstige Angaben:</b> ' + esc(an.sonstiges) + '</p>';
  return h;
}

/* ===========================================================================
 * OFFENLEGUNG  -  Jahresabschluss beim Unternehmensregister (§ 325 HGB)
 * ========================================================================= */
/* Offenlegungs-Dokument: Umfang nach Größenklasse. Kleinst-/kleine GmbH legen
 * die GuV nicht offen (§ 326 HGB). */
function offenlegungDok(a, u, r) {
  var klasse = a.groessenklasse || 'KLEIN';
  var mitGuv = klasse === 'MITTEL' || klasse === 'GROSS';
  var h = '<h1>' + esc(u.name || 'Unternehmen') + '</h1>';
  h += '<div class="dok-sub">' + esc((u.plz || '') + ' ' + (u.ort || '')) +
    (u.hrNummer ? ' &middot; ' + esc(u.hrNummer) : '') + '</div>';
  h += '<h1 style="margin-top:14px">Jahresabschluss zur Offenlegung</h1>';
  h += '<div class="dok-sub">zum ' + datumDe(a.stichtag) +
    ' &middot; Geschäftsjahr ' + datumDe(a.gjVon) + ' bis ' + datumDe(a.gjBis) +
    '<br>' + klasseName(klasse) + '</div>';
  h += '<h2>Bilanz</h2><div class="dok-bilanz">' +
    '<div class="col">' + dokSeite('aktiva', r, null) + '</div>' +
    '<div class="col">' + dokSeite('passiva', r, null) + '</div></div>';
  if (r.bilanz.kapital.eingefordertOffen > 0) {
    h += '<p class="dok-fussnote">In den Forderungen und sonstigen ' +
      'Vermögensgegenständen sind ' + geld(r.bilanz.kapital.eingefordertOffen) +
      ' EUR eingefordertes, noch nicht eingezahltes Kapital enthalten ' +
      '(§ 272 Abs. 1 Satz 3 HGB).</p>';
  }
  if (mitGuv) h += '<h2>Gewinn- und Verlustrechnung</h2>' + dokGuv(a, r, null);
  h += dokAnhang(a);
  h += '<div class="dok-fuss">Offenlegung nach § 325 HGB. Erstellt mit OpenBilanz.</div>';
  return h;
}
function renderOffenlegung(m) {
  var a = S.aktiv, u = S.unternehmen || {};
  if (!a) { setView('start'); return; }
  if (a.art !== 'JAHRESABSCHLUSS') { setView('editor'); return; }
  var r = Berechnung.berechne(a);
  var klasse = a.groessenklasse || 'KLEIN';
  var frist = '';
  if (a.stichtag) {
    var d = new Date(a.stichtag);
    if (!isNaN(d.getTime())) { d.setFullYear(d.getFullYear() + 1); frist = d.toISOString().slice(0, 10); }
  }
  var umfang = klasse === 'KLEINST'
    ? 'nur die Bilanz (Hinterlegung statt Offenlegung möglich, § 326 Abs. 2 HGB)'
    : klasse === 'KLEIN'
    ? 'Bilanz und Anhang — die Gewinn- und Verlustrechnung ist nicht offenzulegen (§ 326 Abs. 1 HGB)'
    : 'Bilanz, Gewinn- und Verlustrechnung, Anhang und Lagebericht';

  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>' + veraltetBox(a);
  html += '<div class="kopf no-print"><h1>Offenlegung</h1>' +
    '<p>Jahresabschluss beim Unternehmensregister einreichen (§ 325 HGB).</p></div>';
  html += '<div class="box box-warn no-print"><b>Offenlegungspflicht</b>Jede GmbH ' +
    'reicht ihren Jahresabschluss binnen zwölf Monaten nach dem Bilanzstichtag beim ' +
    'Unternehmensregister (unternehmensregister.de) ein' +
    (frist ? ' — für diesen Abschluss bis spätestens <b>' + datumDe(frist) + '</b>' : '') +
    '. Bei Versäumnis droht ein Ordnungsgeld ab 2.500 EUR (§ 335 HGB). Einzureichen ' +
    'ist für diese Gesellschaft (' + klasseName(klasse) + '): ' + umfang + '.</div>';
  html += '<div class="box box-info no-print">Die Einreichung erfolgt über das ' +
    'Unternehmensregister als <b>PDF</b> (Dokument unten → „Drucken / als PDF ' +
    'speichern") oder maschinenlesbar als <b>XBRL</b>. Der Offenlegungs-Datensatz ' +
    'kann vom Steuer-E-Bilanz-Format abweichen — das aktuell geforderte Einreichungs' +
    'format vor der Übermittlung prüfen.</div>';
  html += '<div class="btn-reihe no-print">' +
    '<button class="btn btn-pri" id="ofDruck">Drucken / als PDF speichern</button>' +
    '<button class="btn" id="ofXbrl">XBRL herunterladen</button></div>';
  html += '<div class="dok" id="ofDok">' + offenlegungDok(a, u, r) + '</div>';
  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };
  bindeVeraltet(m, a);
  m.querySelector('#ofDruck').onclick = function () {
    mitAktuellenWerten(a, function () { window.print(); });
  };
  m.querySelector('#ofXbrl').onclick = function () {
    mitAktuellenWerten(a, function () {
      Store.erzeugeXBRL(u, a, 'instanz').then(function (res) {
        ladeDatei(res.xml, res.dateiname || ('offenlegung_' + a.id + '.xml'),
          'application/xml; charset=utf-8');
      }).catch(fehlerToast);
    });
  };
}

/* ===========================================================================
 * E-BILANZ
 * ========================================================================= */
function renderEbilanz(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  var r = Berechnung.berechne(a);
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>' + veraltetBox(a);
  html += '<div class="kopf"><h1>E-Bilanz</h1>' +
    '<p>Bilanz und GuV elektronisch ans Finanzamt &ndash; Pflicht für jede GmbH ' +
    '(§ 5b EStG), auch für die Eröffnungsbilanz.</p></div>';

  /* 1. Datei erzeugen */
  html += '<div class="karte"><h2>1. E-Bilanz-Datei erzeugen ' +
    '<span class="reg">&middot; Kerntaxonomie ' + Taxonomie.VERSION +
    ', Stand ' + Taxonomie.STAND + '</span></h2>' +
    '<div class="karte-hint">Der <b>EBilanz-Container</b> ist die Übermittlungsform; ' +
    'die reine <b>XBRL-Instanz</b> dient zum Validieren.</div><div class="btn-reihe">' +
    '<button class="btn btn-pri" id="dlEbilanz">EBilanz-Container herunterladen</button>' +
    '<button class="btn" id="dlInstanz">XBRL-Instanz herunterladen</button>' +
    '</div>' + (steuernummerZiffern() ? '' :
      '<div class="box box-warn"><b>Keine Steuernummer</b>Ohne Steuernummer in den ' +
      'Stammdaten wird der EBilanz-Container nicht erzeugt. Die XBRL-Instanz zum ' +
      'Validieren enthält einen Platzhalter.</div>') +
    '<div id="dlWarnungen"></div></div>';

  /* 2. Validieren */
  var valTitel = Store.modus === 'website' ? '2. E-Bilanz prüfen'
                                           : '2. Gegen die amtliche Taxonomie prüfen';
  var valHint = Store.modus === 'website'
    ? 'Schnelle Konsistenz- und Pflichtangaben-Prüfung im Browser.'
    : 'Validierung mit Arelle gegen die Taxonomie ' + Taxonomie.VERSION +
      ' &ndash; findet Fehler vor der Übermittlung.';
  html += '<div class="karte"><div class="karte-kopf"><div>' +
    '<h2>' + valTitel + '</h2>' +
    '<div class="karte-hint">' + valHint + '</div></div>' +
    '<button class="btn btn-pri" id="valBtn">Jetzt prüfen</button></div>';
  if (Store.arelle) {
    html += '<div class="karte-hint" style="margin-top:11px">Arelle prüft lokal im Browser ' +
      'gegen die amtliche Taxonomie. Der erste Lauf lädt größere Dateien von dieser Installation.</div>' +
      '<button class="btn" id="valArelleBtn" style="margin-top:6px">' +
      'Vollständige Taxonomie-Prüfung (Arelle)</button>';
  } else {
    html += '<p class="karte-hint">Das optionale Arelle-Paket für die vollständige Taxonomieprüfung ist in dieser Installation nicht enthalten.</p>';
  }
  html += '<div id="valErgebnis"></div></div>';

  /* 3. Übermittlung */
  html += '<div class="karte"><h2>3. Übermittlung ans Finanzamt</h2>' +
    '<div class="box box-warn"><b>Mein ELSTER kann keine E-Bilanz</b>' +
    'Es gibt dort kein E-Bilanz-Formular und keinen XBRL-Upload. Die Übermittlung ' +
    'läuft technisch über ERiC (ELSTER Rich Client).</div>' +
    '<table class="frist-tab"><tbody>' +
    fr('1. ERiC beziehen', 'Als Entwickler bei ELSTER registrieren (kostenlos, ' +
       'elster.de/Entwickler) und ERiC herunterladen.') +
    fr('2. Hersteller-ID + Zertifikat', 'Hersteller-ID beantragen, ELSTER-Organisations' +
       'zertifikat der GmbH erstellen.') +
    fr('3. Übermitteln', 'Den EBilanz-Container über eine ERiC-fähige Software senden ' +
       '&ndash; z. B. das Open-Source-Projekt taxel (github.com/quambene/taxel).') +
    fr('Alternative', 'Eine E-Bilanz-Software oder das Steuerbüro nur für den Versand ' +
       'nutzen &ndash; die Daten sind hier bereits fertig erzeugt.') +
    '</tbody></table></div>';

  /* Werteübersicht */
  html += '<div class="karte"><h2>Werteübersicht (HGB-Position &rarr; Taxonomie)</h2>' +
    '<div class="karte-hint">Alle Beträge mit dem zugehörigen Taxonomie-Element.</div>' +
    '<table class="werte-tab"><thead><tr><th>HGB-Position</th>' +
    '<th>Taxonomie-Element (de-gaap-ci)</th><th class="rechts">Betrag EUR</th></tr></thead><tbody>';
  var flachA = Positionen.flach(Positionen.AKTIVA);
  var flachP = Positionen.flach(Positionen.PASSIVA);
  flachA.concat(flachP).forEach(function (n) {
    var el = Taxonomie.bilanzElement(n.id);
    if (!el) return;
    var seite = n.id.charAt(0) === 'P' ? r.bilanz.passiva : r.bilanz.aktiva;
    html += werteZeile(n.nr + ' ' + n.label, el, seite[n.id] || 0);
  });
  if (a.art === 'JAHRESABSCHLUSS') {
    Taxonomie.guvFakten(r.guv.verfahren, r.guv.schema, r.guv.werte).forEach(function (f) {
      html += werteZeile(f.summe ? '= ' + f.label : (f.kind ? '\u00a0\u00a0' : '') + f.nr + ' ' + f.label,
        f.el, f.wert);
    });
  }
  html += '</tbody></table></div>';

  /* Kontennachweis (unverdichtete Kontensalden, § 5b EStG / JStG 2024) */
  var kn = (typeof Xbrl !== 'undefined' && Xbrl.kontennachweis) ? Xbrl.kontennachweis(a) : [];
  html += '<div class="karte"><h2>Kontennachweis</h2>' +
    '<div class="karte-hint">Unverdichtete Kontensalden je HGB-Position aus der ' +
    'Buchhaltung. Für Wirtschaftsjahre ab 2025 sind sie zur E-Bilanz mitzugeben ' +
    '(§ 5b EStG i. d. F. JStG 2024); diese Datei führt sie als Aufstellung mit.</div>';
  if (!kn.length) {
    html += '<div class="karte-hint">Keine Buchungen erfasst — ohne kontengenaue ' +
      'Buchführung liegt kein Kontennachweis vor. In der E-Bilanz wird stattdessen ' +
      'das Härtefall-Feld gesetzt.</div>';
  } else {
    html += '<table class="liste"><thead><tr><th>Position</th><th>Konto</th>' +
      '<th>Bezeichnung</th><th class="rechts">Saldo</th></tr></thead><tbody>';
    kn.forEach(function (g) {
      g.konten.forEach(function (k, i) {
        html += '<tr><td class="mono">' + (i === 0 ? esc(g.position) : '') + '</td>' +
          '<td class="mono">' + esc(k.nr) + '</td><td>' + esc(k.name) + '</td>' +
          '<td class="rechts mono">' + geld(k.saldo) + '</td></tr>';
      });
    });
    html += '</tbody></table>';
  }
  html += '</div>';

  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };
  bindeVeraltet(m, a);
  function herunterladen(form) {
    mitAktuellenWerten(a, function () {
      if (form === 'ebilanz' && !steuernummerZiffern()) {
        alert('Keine Steuernummer hinterlegt. Bitte in den Stammdaten die 13-stellige ' +
          'Steuernummer eintragen - ohne sie wird der EBilanz-Container nicht erzeugt.');
        return;
      }
      Store.erzeugeXBRL(S.unternehmen, a, form).then(function (r) {
        var box = document.getElementById('dlWarnungen');
        if (box) box.innerHTML = (r.warnungen || []).map(function (w) {
          return '<div class="meldung m-warnung">' + esc(w) + '</div>';
        }).join('');
        ladeDatei(r.xml, r.dateiname, 'application/xml; charset=utf-8');
      }).catch(fehlerToast);
    });
  }
  m.querySelector('#dlEbilanz').onclick = function () { herunterladen('ebilanz'); };
  m.querySelector('#dlInstanz').onclick = function () { herunterladen('instanz'); };
  m.querySelector('#valBtn').onclick = function () {
    var box = document.getElementById('valErgebnis');
    box.innerHTML = '<div class="meldung m-info">Prüfung läuft &hellip;</div>';
    Store.validiere(S.unternehmen, a).then(function (e) {
      box.innerHTML = ebilanzValErgebnis(e);
    }).catch(function () {
      box.innerHTML = '<div class="meldung m-fehler">Prüfung nicht möglich.</div>';
    });
  };
  var valArelle = m.querySelector('#valArelleBtn');
  if (valArelle) valArelle.onclick = function () {
    var box = document.getElementById('valErgebnis');
    box.innerHTML = '<div class="meldung m-info">Arelle-Prüfung wird vorbereitet &hellip;</div>';
    Store.erzeugeXBRL(S.unternehmen, a, 'instanz').then(function (r) {
      return BrowserValidate.pruefeTaxonomie(r.xml, function (status) {
        box.innerHTML = '<div class="meldung m-info">' + esc(status) + '</div>';
      });
    }).then(function (log) {
      box.innerHTML = arelleErgebnis(log);
    }).catch(function (e) {
      box.innerHTML = '<div class="meldung m-fehler">Arelle-Prüfung fehlgeschlagen: ' +
        esc((e && e.message) || String(e)) + '</div>';
    });
  };
}
function steuernummerZiffern() {
  return String((S.unternehmen && S.unternehmen.steuernummer) || '').replace(/[^0-9]/g, '');
}
function ebilanzValErgebnis(e) {
  var h = '';
  var amtlich = e.methode !== 'js-konsistenz';
  if (e.ok === true) {
    h += '<div class="status-ampel ampel-gut">✓ ' + (amtlich
      ? 'Gültig &ndash; keine Beanstandungen gegen die amtliche Taxonomie.'
      : 'Keine Beanstandungen in der Konsistenzprüfung.') + '</div>';
  } else if (e.ok === false) {
    h += '<div class="status-ampel ampel-fehler">✕ ' + e.fehler.length +
      ' Beanstandung(en):</div>';
    e.fehler.forEach(function (f) {
      h += '<div class="meldung m-fehler"><b>[' + esc(f.code) + ']</b> ' + esc(f.text) + '</div>';
    });
  } else {
    h += '<div class="meldung m-warnung">Prüfung nicht durchgeführt. ' +
      (e.arelleVerfuegbar ? '' : 'Arelle ist nicht installiert (pip install arelle-release). ') +
      (e.taxonomiePaket ? '' : 'Taxonomie-Paket fehlt &ndash; siehe tools/setup-taxonomie.sh. ') +
      '</div>';
  }
  (e.hinweise || []).forEach(function (hw) {
    h += '<div class="meldung m-info">' + esc(hw) + '</div>';
  });
  (e.warnungen || []).forEach(function (w) {
    h += '<div class="meldung m-warnung">' + esc(w) + '</div>';
  });
  return h;
}
/* Wertet das Arelle-Protokoll aus und zeigt ein klares Urteil + Rohprotokoll. */
function arelleErgebnis(log) {
  var fehler = 0, warnung = 0, bestaetigt = false;
  String(log || '').split(/\r?\n/).forEach(function (z) {
    var m = z.match(/^\[(\w+)\]/);
    if (!m) return;
    var lvl = m[1].toUpperCase();
    if (lvl === 'ERROR' || lvl === 'CRITICAL') fehler++;
    else if (lvl === 'WARNING') warnung++;
    else if (lvl === 'INFO' && /\bvalidated\b/i.test(z)) bestaetigt = true;
  });
  var h = '<div class="karte"><h2>Arelle-Ergebnis (amtliche Taxonomie)</h2>';
  if (!fehler && !bestaetigt) {
    h += '<div class="meldung m-warnung">Keine abgeschlossene Validierung im Protokoll. Bitte erneut prüfen.</div>';
  } else if (fehler === 0) {
    h += '<div class="status-ampel ampel-gut">✓ Strukturell gültig &ndash; keine ' +
      'formalen Beanstandungen' +
      (warnung ? ' (' + warnung + ' Hinweis' + (warnung === 1 ? '' : 'e') + ')' : '') +
      ' gegen die amtliche Taxonomie.</div>';
  } else {
    h += '<div class="status-ampel ampel-fehler">✕ ' + fehler + ' formale Beanstandung(en)' +
      (warnung ? ', ' + warnung + ' Hinweis(e)' : '') + ' gegen die Taxonomie.</div>';
  }
  h += '<div class="karte-hint" style="margin-top:8px">Arelle prüft den <b>formalen ' +
    'Aufbau</b> (XBRL-Struktur, Taxonomie-Konformität) &ndash; nicht die inhaltliche ' +
    'Plausibilität wie Bilanzgleichung oder Pflichtangaben. Dafür ist „Jetzt prüfen".</div>' +
    '<div class="karte-hint" style="margin-top:8px">Vollständiges Arelle-Protokoll:</div>' +
    '<pre class="arelle-log">' + esc(log || '(keine Ausgabe)') + '</pre></div>';
  return h;
}
function werteZeile(label, el, wert) {
  return '<tr><td>' + esc(label) + '</td><td class="el">' + esc(el) +
    '</td><td class="rechts mono">' + geld(wert) + '</td></tr>';
}

return { druck: renderDruck, offenlegung: renderOffenlegung, ebilanz: renderEbilanz };
})();
