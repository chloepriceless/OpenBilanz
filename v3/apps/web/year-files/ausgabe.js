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
  var abg = Abschluss.werteAbgleich(a, S.unternehmen?.eigeneKonten);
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
  var abg = Abschluss.werteAbgleich(a, S.unternehmen?.eigeneKonten);
  if (abg.aktuell) { weiter(); return; }
  if (a.status === 'FESTGESTELLT') return alert('Die Salden weichen vom festgestellten Abschluss ab. Bitte vor dem Export prüfen.');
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
function vorjahreswerte(a) {
  if (!a.vorjahrId || a.art !== 'JAHRESABSCHLUSS') return null;
  const v = Store.vorjahr(a.vorjahrId);
  if (!v || v.art !== 'JAHRESABSCHLUSS' ||
      Date.parse(a.gjVon) - Date.parse(v.stichtag) !== 86400000) return null;
  return Berechnung.berechne(v);
}
function hinweiseAbschluss(a, u, rv) {
  const hints = [];
  if (a.art === 'JAHRESABSCHLUSS' && !rv)
    hints.push('Keine Vorjahreswerte. Falls ein Vorjahr besteht, den unmittelbar vorausgehenden Jahresabschluss verknüpfen (§ 265 Abs. 2 HGB).');
  if (rv && rv.guv.verfahren !== (a.guvVerfahren || 'GKV'))
    hints.push('Abweichendes GuV-Verfahren. Vergleichswerte für die GuV ergänzen und fehlende Vergleichbarkeit im Anhang erläutern (§ 265 Abs. 2 HGB).');
  if (!u.ort || !u.registergericht || !u.hrNummer)
    hints.push('Sitz, Registergericht und Handelsregisternummer prüfen und ergänzen (§ 264 Abs. 1a HGB).');
  return hints.map(t => '<div class="meldung m-warnung no-print">'+esc(t)+'</div>').join('');
}
function renderDruck(m) {
  var a = S.aktiv, u = S.unternehmen || {};
  if (!a) { setView('start'); return; }
  var r = Berechnung.berechne(a);
  var istJA = a.art === 'JAHRESABSCHLUSS';
  const rv = vorjahreswerte(a);
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>' +
    veraltetBox(a) + hinweiseAbschluss(a, u, rv) +
    '<div class="btn-reihe no-print" style="margin-bottom:6px">' +
    '<button class="btn btn-pri" id="btnVollPdf">PDF-Entwurf (ausfüllbar)</button>' +
    '<button class="btn" id="btnDrucken">Drucken (Browser)</button>' +
    (istJA ? '<button class="btn" id="btnStbPaket">Steuerberater-Paket als ZIP</button>' : '') +
    '</div>' +
    '<div class="no-print" style="margin-bottom:14px;font-size:12px;color:#666;line-height:1.5">' +
    'Der <b>PDF-Entwurf</b> enthält ' + (istJA ? 'Bilanz, GuV und Anhang' : 'Bilanz') +
    ' und ausfüllbare Felder für Ort, Datum und Unterschrift — <b>ohne gestempeltes Datum</b>, ' +
    'bitte das tatsächliche Datum eintragen. Beim „Drucken (Browser)" blendet der Browser oben ' +
    'Datum/URL ein (im Druckdialog unter „Kopf- und Fußzeilen" abschaltbar).</div>';
  html += '<div class="dok" id="dok">' + dokInhalt(a, u, r, rv) + '</div>';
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
    BilanzPdf.erzeuge(u, { ...a, entwurf:true }, { ...r, vorjahr:rv }).then(function (bytes) {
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
    mitAktuellenWerten(a, function () { erzeugeSteuerberaterPaket(a, u, Berechnung.berechne(a), rv); });
  };


}

/* Steuerberater-Paket: Bilanz/GuV/Anhang als HTML, Saldenliste/Journal als
 * CSV/JSON, DATEV-EXTF-Buchungsstapel und ein Manifest in einer ZIP. */
function erzeugeSteuerberaterPaket(a, u, r, rv) {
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
    '</style></head><body>' + dokInhalt(a, u, r, rv) + '</body></html>';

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
       (u.registergericht ? ' &middot; ' + esc(u.registergericht) : '') +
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
        if (seite === 'passiva' && k.id === 'P.A.I' && (kap.nichtEingefordert > 0 || kapV?.nichtEingefordert > 0)) {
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
        if (seite === 'aktiva' && k.id === 'B.II' && (kap.eingefordertOffen > 0 || kapV?.eingefordertOffen > 0)) {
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
  if (rv && rv.guv.verfahren !== r.guv.verfahren) rv = null;
  var schema = Positionen.guvSchema(a.guvVerfahren);
  var h = '';
  schema.forEach(function (p) {
    var w = r.guv.werte[p.id] || 0;
    var v = rv ? (rv.guv.werte[p.id] || 0) : null;
    var summe = p.art === 'Z' || p.art === 'S';
    h += '<div class="dok-zeile' + (summe ? ' summe' : '') + '">' +
      '<span class="dz-lbl">' + p.nr + ' ' + esc(p.label) + '</span>' +
      '<span class="dz-wert">' + geld(p.art === 'A' ? -w : w) +
      (rv ? '  |  ' + geld(p.art === 'A' ? -v : v) : '') + ' EUR</span></div>';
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
function offenlegungDok(a, u, r, rv) {
  var klasse = a.groessenklasse || 'KLEIN';
  var mitGuv = klasse === 'MITTEL' || klasse === 'GROSS';
  var h = '<h1>' + esc(u.name || 'Unternehmen') + '</h1>';
  h += '<div class="dok-sub">' + esc((u.plz || '') + ' ' + (u.ort || '')) +
    (u.registergericht ? ' &middot; ' + esc(u.registergericht) : '') +
       (u.hrNummer ? ' &middot; ' + esc(u.hrNummer) : '') + '</div>';
  h += '<h1 style="margin-top:14px">Jahresabschluss zur Offenlegung</h1>';
  h += '<div class="dok-sub">zum ' + datumDe(a.stichtag) +
    ' &middot; Geschäftsjahr ' + datumDe(a.gjVon) + ' bis ' + datumDe(a.gjBis) +
    '<br>' + klasseName(klasse) + '</div>';
  h += '<h2>Bilanz</h2><div class="dok-bilanz">' +
    '<div class="col">' + dokSeite('aktiva', r, rv) + '</div>' +
    '<div class="col">' + dokSeite('passiva', r, rv) + '</div></div>';
  if (r.bilanz.kapital.eingefordertOffen > 0) {
    h += '<p class="dok-fussnote">In den Forderungen und sonstigen ' +
      'Vermögensgegenständen sind ' + geld(r.bilanz.kapital.eingefordertOffen) +
      ' EUR eingefordertes, noch nicht eingezahltes Kapital enthalten ' +
      '(§ 272 Abs. 1 Satz 3 HGB).</p>';
  }
  if (mitGuv) h += '<h2>Gewinn- und Verlustrechnung</h2>' + dokGuv(a, r, rv);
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
  const rv = vorjahreswerte(a);
  var frist = Fristen.naechsteFristen(u,[a]).find(f=>f.art==='offenlegung')?.frist;
  var umfang = klasse === 'KLEINST'
    ? 'nur die Bilanz (Hinterlegung statt Offenlegung möglich, § 326 Abs. 2 HGB)'
    : klasse === 'KLEIN'
    ? 'Bilanz und Anhang — die Gewinn- und Verlustrechnung ist nicht offenzulegen (§ 326 Abs. 1 HGB)'
    : 'insbesondere Bilanz, Gewinn- und Verlustrechnung, Anhang, Lagebericht und Bestätigungsvermerk oder Versagungsvermerk. Der Entwurf enthält keinen Lagebericht und keinen Prüfungsvermerk';

  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>' + veraltetBox(a);
  html += '<div class="kopf no-print"><h1>Offenlegung</h1>' +
    '<p>Jahresabschluss beim Unternehmensregister einreichen (§ 325 HGB).</p></div>';
  html += '<div class="box box-warn no-print"><b>Offenlegungspflicht</b>Jede GmbH ' +
    'reicht ihren Jahresabschluss grundsätzlich binnen zwölf Monaten nach dem Bilanzstichtag beim ' +
    'Unternehmensregister (unternehmensregister.de) ein' +
    (frist ? ' — für diesen Abschluss bis spätestens <b>' + datumDe(frist) + '</b>' : '') +
    '. Für kapitalmarktorientierte Gesellschaften gilt grundsätzlich eine Frist von höchstens vier Monaten (§ 325 Abs. 4 HGB). ' +
    'Bei Versäumnis droht ein Ordnungsgeldverfahren (§ 335 HGB). Einzureichen ' +
    'ist für diese Gesellschaft (' + klasseName(klasse) + '): ' + umfang + '.</div>';
  html += '<div class="box box-info no-print">Vor der Einreichung Umfang und Dateiformat beim Unternehmensregister prüfen. ' +
    'Bei Hinterlegung die Voraussetzungen nach § 326 Abs. 2 HGB mitteilen. ' +
    'Die Steuer-XBRL-Datei enthält vertrauliche Steuer- und Kontendaten. Sie ist für die Offenlegung ungeeignet.</div>';
  html += '<div class="btn-reihe no-print">' +
    '<button class="btn btn-pri" id="ofDruck">Drucken / als PDF speichern</button>' +
    '<button class="btn" id="ofXbrl">Steuer-XBRL zur internen Prüfung</button></div>';
  html += hinweiseAbschluss(a, u, rv);
  html += '<div class="dok" id="ofDok">' + offenlegungDok(a, u, r, rv) + '</div>';
  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };
  bindeVeraltet(m, a);
  m.querySelector('#ofDruck').onclick = function () {
    mitAktuellenWerten(a, function () { window.print(); });
  };
  m.querySelector('#ofXbrl').onclick = function () {
    if (!confirm('Steuer-XBRL mit vertraulichen Daten zur internen Prüfung herunterladen? Diese Datei nicht veröffentlichen.')) return;
    mitAktuellenWerten(a, function () {
      Store.erzeugeXBRL(u, a, 'instanz', editionsByClosing.get(a)).then(function (res) {
        ladeDatei(res.xml, res.dateiname || ('steuer-entwurf_' + a.id + '.xml'),
          'application/xml; charset=utf-8');
      }).catch(fehlerToast);
    });
  };
}

/* ===========================================================================
 * E-BILANZ
 * ========================================================================= */
const editionsByClosing = new WeakMap()
function renderEbilanz(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  var r = Berechnung.berechne(a);
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>' + veraltetBox(a);
  html += '<div class="kopf"><h1>E-Bilanz</h1>' +
    '<p>Bilanz und GuV elektronisch ans Finanzamt ' +
    '(§ 5b EStG), auch für die Eröffnungsbilanz.</p></div>';

  const editions = Store.editions(String(a.art==='EROEFFNUNGSBILANZ' ? a.stichtag : a.gjVon || ''))
  const edition = editions.includes(editionsByClosing.get(a)) ? editionsByClosing.get(a) : editions[0]
  const taxonomy = edition && Taxonomie.forVersion(edition)
  let report
  try { report = Store.statement(S.unternehmen || {}, a, edition) } catch { /* Report malformed imports below. */ }
  const opening = a.art === 'EROEFFNUNGSBILANZ'
  const controls = report ? Store.fiscalFields.map(field => {
    const key = field.key
    if (!opening && (key === 'openingEnd' || key === 'office')) return ''
    if (opening && ['previous','correction','distribution','contribution','changes'].includes(key)) return ''
    if (key === 'accounts' && a.erfassungsmodus === 'BUCHHALTUNG' && !a.ebilanz?.accounts) return ''
    const v = String(a.ebilanz?.[key] ?? report.tax.form[key])
    const attr = ' id="eb-' + key + '" data-eb="' + key + '"'
    const input = field.choices ? '<select' + attr + '>' +
      Object.entries(field.choices).map(([code,text])=>'<option value="' + code + '"' +
        (v === code ? ' selected' : '') + '>' + esc(text) + '</option>').join('') + '</select>' :
      field.example ? '<textarea' + attr + ' placeholder="' + esc(field.example) + '">' + esc(v) + '</textarea>' :
        '<input' + (key === 'openingEnd' ? ' type="date"' : '') + attr + ' value="' + esc(v) + '">'
    return '<label>' + esc(field.label) + input + '</label>'
  }).join('') : ''
  /* 1. Datei erzeugen */
  html += '<div class="karte"><h2>1. E-Bilanz-Datei erzeugen ' +
    '</h2>' + (taxonomy ? '<label>Kerntaxonomie <select id="ebTaxonomie">' +
      editions.map(t=>'<option'+(t===edition?' selected':'')+'>'+t+'</option>').join('') +
      '</select></label> · Stand ' + taxonomy.STAND :
      '<div class="meldung m-fehler">Keine unterstützte Taxonomie für diesen Zeitraum. Unterstützt sind Geschäftsjahresbeginne 2025 bis 2027.</div>') +
    (report ? '<details><summary>Steuerliche Angaben zum Einzelabschluss</summary>' +
      '<p>Vor Ergebnisverwendung. Beträge in Euro ohne Tausendertrennzeichen. Nur laufende Wertänderungen ohne Vorjahreseffekte.</p>' +
      '<fieldset' + (a.status === 'FESTGESTELLT' ? ' disabled' : '') + '>' + controls +
      '<button class="btn" id="ebSave">Angaben speichern und prüfen</button></fieldset></details>' +
      (!opening && !report.xmlErrors.length ? '<p>Steuerliches Jahresergebnis im Entwurf · ' + geld(report.tax.profit) +
        ' · ' + (report.assets.length === 1 ? '1 Spalte' : report.assets.length + ' Spalten') +
        ' im Anlagenspiegel</p>' : '') +
      report.xmlErrors.map(w=>'<div class="meldung m-fehler">'+esc(w)+'</div>').join('') : '') +
    '<p>Entwurf zur fachlichen Prüfung. Keine ERiC-Prüfung oder Übermittlung. ' +
    'Die reine XBRL-Instanz dient zur lokalen Validierung.</p>' +
    (report ? report.warnings.map(w=>'<div class="meldung m-warnung">'+esc(w)+'</div>').join('') :
      '<div class="meldung m-fehler">Abschlussdaten, Beträge und Gliederung prüfen.</div>') +
    '<div class="btn-reihe">' +
    '<button class="btn btn-pri" id="dlEbilanz">EBilanz-Container herunterladen</button>' +
    '<button class="btn" id="dlInstanz">XBRL-Instanz herunterladen</button>' +
    '</div>' + (report?.allowsPlaceholder ?
      '<div class="box box-warn">Die lokale XBRL-Prüfdatei enthält einen Platzhalter für die fehlende Steuernummer.</div>' : '') +
    '<div id="dlWarnungen"></div></div>';

  /* 2. Validieren */
  var valTitel = Store.modus === 'website' ? '2. E-Bilanz prüfen'
                                           : '2. Gegen die amtliche Taxonomie prüfen';
  var valHint = Store.modus === 'website'
    ? 'Schnelle Konsistenz- und Pflichtangaben-Prüfung im Browser.'
    : 'Validierung mit Arelle gegen die Taxonomie ' + edition +
      ' &ndash; findet Fehler vor der Übermittlung.';
  html += '<div class="karte"><div class="karte-kopf"><div>' +
    '<h2>' + valTitel + '</h2>' +
    '<div class="karte-hint">' + valHint + '</div></div>' +
    '<button class="btn btn-pri" id="valBtn">Jetzt prüfen</button></div>';
  if (edition && (edition==='6.10' ? Store.arelle610 : Store.arelle)) {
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
    '<div class="box box-warn"><b>Vor der Übermittlung ergänzen</b>' +
    'Der HGB-Entwurf allein reicht für die Abgabe nicht aus. Steuerliche Überleitung, Anlagenspiegel, ' +
    'Kontennachweise und weitere Pflichtangaben mit dem Steuerbüro oder in geeigneter Software prüfen und ergänzen. ' +
    'Dort den Datensatz mit ERiC prüfen und übermitteln. OpenBilanz versendet keine Daten.</div></div>';

  /* Werteübersicht */
  html += '<div class="karte"><h2>Werteübersicht (HGB-Position &rarr; Taxonomie)</h2>' +
    '<div class="karte-hint">Alle Beträge mit dem zugehörigen Taxonomie-Element.</div>' +
    '<table class="werte-tab"><thead><tr><th>HGB-Position</th>' +
    '<th>Taxonomie-Element (de-gaap-ci)</th><th class="rechts">Betrag EUR</th></tr></thead><tbody>';
  var flachA = Positionen.flach(Positionen.AKTIVA);
  var flachP = Positionen.flach(Positionen.PASSIVA);
  flachA.concat(flachP).forEach(function (n) {
    var el = (taxonomy || Taxonomie).bilanzElement(n.id);
    if (!el) return;
    var seite = n.id.charAt(0) === 'P' ? r.bilanz.passiva : r.bilanz.aktiva;
    html += werteZeile(n.nr + ' ' + n.label, el, seite[n.id] || 0);
  });
  if (a.art === 'JAHRESABSCHLUSS') {
    (taxonomy || Taxonomie).guvFakten(r.guv.verfahren, r.guv.schema, r.guv.werte).forEach(function (f) {
      html += werteZeile(f.summe ? '= ' + f.label : (f.kind ? '\u00a0\u00a0' : '') + f.nr + ' ' + f.label,
        f.el, f.wert);
    });
  }
  html += '</tbody></table></div>';

  /* Kontennachweis (unverdichtete Kontensalden, § 5b EStG / JStG 2024) */
  var kn = report?.balances || [];
  html += '<div class="karte"><h2>Kontennachweis</h2>' +
    '<p>Ab Wirtschaftsjahresbeginn 2025 gehören unverdichtete Kontensalden zur E-Bilanz (§ 5b EStG). ' +
    'OpenBilanz erzeugt keine automatische Härtefallerklärung.</p>';
  if (kn.length) {
    html += '<table class="liste"><thead><tr><th>Taxonomieposition</th><th>Konto</th>' +
      '<th>Bezeichnung</th><th class="rechts">Saldo (Soll minus Haben)</th></tr></thead><tbody>';
    kn.forEach(function (k) {
      html += '<tr><td class="mono">'+esc(k.target)+'</td><td>'+esc(k.nr)+'</td><td>'+esc(k.name)+
        '</td><td class="rechts mono">'+geld(k.amount)+'</td></tr>';
    });
    html += '</tbody></table>';
  } else html += '<p>Keine Kontennachweise im Entwurf. Vor einer Einreichung prüfen.</p>';
  html += '</div>';

  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };
  bindeVeraltet(m, a);
  const select = m.querySelector('#ebTaxonomie')
  const save = m.querySelector('#ebSave')
  if (save && a.status !== 'FESTGESTELLT') {
    const inputs = [...m.querySelectorAll('[data-eb]')]
    for (const input of inputs) input.oninput = () => {
      for (const el of m.querySelectorAll('#dlEbilanz,#dlInstanz,#valBtn,#valArelleBtn,#ebTaxonomie')) el.disabled = true
      m.querySelector('#valErgebnis').textContent = 'Geänderte Angaben zuerst speichern.'
    }
    save.onclick = async () => {
      const ebilanz = Object.fromEntries(inputs.map(el => [el.dataset.eb, el.value.trim()]))
      const candidate = { ...a, ebilanz }
      save.parentElement.disabled = true
      try {
        const updated = await Store.speichereAbschluss(candidate)
        if (S.aktiv !== a || !save.isConnected || updated.mandantId !== Store.getMandant()) return
        S.aktiv = updated
        editionsByClosing.set(updated, edition)
        renderEbilanz(m)
        hinweisToast('E-Bilanz-Angaben gespeichert.')
      } catch (e) { save.parentElement.disabled = false; fehlerToast(e) }
    }
  }
  if (select) select.onchange=()=>{ editionsByClosing.set(a,select.value); renderEbilanz(m) }
  // The download also offers to refresh stale balances with confirmation.
  // Store.erzeugeXBRL rebuilds and checks the updated statement before export.
  const canRefresh = a.status !== 'FESTGESTELLT' && !!m.querySelector('[data-werte-uebernehmen]')
  m.querySelector('#dlEbilanz').disabled = !edition || !report?.validRecipient ||
    (!canRefresh && report.xmlErrors.length > 0)
  m.querySelector('#dlInstanz').disabled = !edition || !(report?.canValidate ||
    (canRefresh && (report?.validRecipient || report?.allowsPlaceholder)))
  m.querySelector('#valBtn').disabled = !edition || !report
  function herunterladen(form) {
    mitAktuellenWerten(a, function () {
      Store.erzeugeXBRL(S.unternehmen, a, form, edition).then(function (r) {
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
    Store.validiere(S.unternehmen, a, edition).then(function (e) {
      box.innerHTML = ebilanzValErgebnis(e);
    }).catch(function () {
      box.innerHTML = '<div class="meldung m-fehler">Prüfung nicht möglich.</div>';
    });
  };
  var valArelle = m.querySelector('#valArelleBtn');
  if (valArelle) valArelle.disabled = !report;
  if (valArelle) valArelle.onclick = function () {
    var box = document.getElementById('valErgebnis');
    box.innerHTML = '<div class="meldung m-info">Arelle-Prüfung wird vorbereitet &hellip;</div>';
    Store.erzeugeXBRL(S.unternehmen, a, 'instanz', edition).then(function (r) {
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
function ebilanzValErgebnis(e) {
  var h = '';
  var amtlich = e.methode !== 'js-konsistenz';
  if (e.ok === true) {
    h += '<div class="status-ampel ampel-gut">✓ ' + (amtlich
      ? 'Strukturprüfung ohne Beanstandung.'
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
    'Vollständigkeit. „Jetzt prüfen“ ergänzt lokale Plausibilitätskontrollen. Eine ERiC-Prüfung steht aus.</div>' +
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
