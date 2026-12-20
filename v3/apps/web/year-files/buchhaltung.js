/* OpenBilanz · Buchhaltung */
var Buchhaltung = (function () {
'use strict';

var BuEditId, bereich;
var journalFilter = {};
function journalWerkzeuge(buchungen) {
  var monate = Array.from(new Set(buchungen.map(function (b) { return String(b.datum || '').slice(0,7); })));
  return '<div class="filter"><input type="search" aria-label="Journal durchsuchen" id="journalSuche" placeholder="Text, Konto, Betrag oder Beleg">' +
    '<select aria-label="Buchungsstatus" id="journalStatus"><option value="">Alle Buchungen</option>' +
    '<option value="offen">Offen</option><option value="fest">Festgeschrieben</option>' +
    '<option value="storno">Stornos und Originale</option><option value="ohneBeleg">Ohne Beleg</option></select>' +
    '<select aria-label="Buchungsmonat" id="journalMonat"><option value="">Alle Monate</option>' +
    monate.filter(Boolean).sort().reverse().map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m.split('-').reverse().join('.')) + '</option>';
    }).join('') + '</select>' +
    '<select aria-label="Sortierung" id="journalSort"><option value="">Eingabereihenfolge</option>' +
    '<option value="datum">Neueste zuerst</option><option value="betrag">Höchste Beträge</option></select>' +
    '<button class="btn" id="filterReset">Zurücksetzen</button></div>' +
    '<div class="karte-hint" id="treffer" role="status"></div>';
}
function bindeJournal(m, buchungen) {
  var suche = m.querySelector('#journalSuche');
  if (!suche) return;
  var status = m.querySelector('#journalStatus'), monat = m.querySelector('#journalMonat');
  var sortierung = m.querySelector('#journalSort'), tbody = m.querySelector('#journal tbody');
  var zeilen = tbody.querySelectorAll('tr'), vorher;

  function anwenden() {
    journalFilter = { suche: suche.value, status: status.value, monat: monat.value, sortierung: sortierung.value };
    var ids = new Set(Journal.filter(buchungen, {suche:suche.value, status:status.value, monat:monat.value}));
    if (vorher !== sortierung.value) {
      var fragment = document.createDocumentFragment();
      Journal.filter(buchungen, {sortierung:sortierung.value}).forEach(function (i) {
        fragment.appendChild(zeilen[i]);
      });
      tbody.appendChild(fragment);
      vorher = sortierung.value;
    }
    zeilen.forEach(function (tr, i) { tr.hidden = !ids.has(i) && !tr.classList.contains('bu-edit'); });
    m.querySelector('#treffer').textContent = (ids.size ? ids.size + ' von ' + buchungen.length + ' Buchungen' : 'Keine Treffer') +
      (ids.size !== buchungen.length ? ' · Festschreiben, Salden und Exporte betreffen weiterhin das gesamte Journal.' : '');
  }
  suche.value = journalFilter.suche || '';
  monat.value = journalFilter.monat || '';
  if (monat.selectedIndex < 0) monat.value = '';
  status.value = journalFilter.status || '';
  sortierung.value = journalFilter.sortierung || '';
  sortierung.oninput = suche.oninput = status.oninput = monat.oninput = anwenden;
  m.querySelector('#filterReset').onclick = function () {
    suche.value = status.value = monat.value = sortierung.value = '';
    anwenden();
    suche.focus();
  };
  anwenden();
}

/* === Aufklappbares, durchsuchbares Konto-Dropdown über den vollen SKR04 =====
 * Ein natives <select> (aufklappbar + Typeahead) statt eines reinen Suchfelds.
 * LAZY befüllt: initial nur die vorausgewählte Option, die volle Liste (~1024
 * Konten) wird erst beim Öffnen injiziert — so entsteht kein DOM-Bloat, wenn
 * viele Felder gleichzeitig gerendert werden (z.B. eine Zeile je Bankumsatz). */
function leseBetrag(id) {
  var feld = document.getElementById(id);
  try { return Berechnung.eingabeBetrag(feld.value); }
  catch (e) { alert(e.message); feld.focus(); return null; }
}
function inYear(a,datum){
  const end=a.gjBis || a.stichtag;
  return BookingUtils.validDate(datum) && datum >= (a.gjVon || end.slice(0,4)+'-01-01') && datum<=end;
}
function importZeilen(a,rows){
  var warnungen=new Set();
  for(var i=0;i<rows.length;i++){
    var b=rows[i], ende=a.gjBis||a.stichtag;
    var pr=BuchungsPruefung.pruefe(b,{beginn:a.gjVon,stichtag:ende,erlaubeEbk:false});
    if(!pr.ok || !inYear(a,b.datum) ||
      !SKR04.kontoFinden(b.soll)||!SKR04.kontoFinden(b.haben)){
      alert('Zeile '+(i+1)+' prüfen. '+(pr.fehler.join(' · ')||'Geschäftsjahr oder Konto ungültig.'));return false;
    }
    pr.warnungen.forEach(function(w){warnungen.add(w);});
  }
  if(warnungen.size&&!confirm(Array.from(warnungen).join('\n')+'\nTrotzdem übernehmen?'))return false;
  a.buchungen.push.apply(a.buchungen,rows);
  return true;
}
function istKleinunternehmer() {
  var k = S.unternehmen && S.unternehmen.kleinunternehmer;
  return k === 'ja' || k === true;
}
/* Warnbox, wenn dieselbe Datei laut Importprotokoll schon übernommen wurde. */
function wiederholungsBox(a, parsed) {
  if (!parsed.dateiHash || !ImportProtokoll.istWiederholung(a.importLog, parsed.dateiHash)) return '';
  return '<div class="box box-warn" style="margin-top:10px"><b>Diese Datei wurde bereits importiert.</b> ' +
    'Bereits übernommene Zeilen sind abgewählt und markiert. Eine zweite Übernahme erzeugt doppelte Buchungen.</div>';
}
function hinweisListe(titel, liste) {
  if (!liste || !liste.length) return '';
  return '<div class="box box-info" style="margin-top:10px"><b>' + esc(titel) + '</b>' +
    '<ul style="margin:6px 0 0 18px">' + liste.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') +
    '</ul></div>';
}
function kontoOptionenHtml() {
  return SKR04.alleKonten().map(function (k) {
    return '<option value="' + esc(k.nr) + '">' + esc(k.nr) + ' &ndash; ' + esc(k.name) + '</option>';
  }).join('');
}
function waehleKonto(el,nr) {
  if (!el || !nr) return;
  if (el.dataset.kfilled !== '1') {
    el.innerHTML = '<option value="">— Konto wählen —</option>' + kontoOptionenHtml();
    el.dataset.kfilled='1';
  }
  el.value=nr;
}
function kontoDropdown(attrs, vorNr) {
  var opt;
  if (vorNr) {
    var k = SKR04.kontoFinden(vorNr);
    opt = '<option value="' + esc(vorNr) + '" selected>' +
      esc(vorNr + ' – ' + (k ? k.name : '?')) + '</option>';
  } else {
    opt = '<option value="">— Konto wählen —</option>';
  }
  return '<select data-konto-dd="1" ' + (attrs || '') + '>' + opt + '</select>';
}
var kontoDdGebunden = false;   // Einmal-Bindung der delegierten Dropdown-Handler
function bindeKontoDropdowns() {
  if (kontoDdGebunden) return;
  kontoDdGebunden = true;
  var fuelle = function (el) {
    if (!el || el.tagName !== 'SELECT' || el.getAttribute('data-konto-dd') !== '1' ||
        el.dataset.kfilled === '1') return;
    var cur = el.value;                     // vorausgewähltes Konto erhalten
    var leer = cur ? '' : '<option value="">— Konto wählen —</option>';
    // Konto außerhalb des Kontenrahmens (z. B. DATEV-Debitor 10000 aus dem Import)
    // als eigene Option behalten - sonst leert el.value = cur die Auswahl.
    if (cur && !SKR04.kontoFinden(cur)) {
      leer = '<option value="' + esc(cur) + '">' + esc(cur) +
        ' – nicht im Kontenrahmen</option>';
    }
    el.innerHTML = leer + kontoOptionenHtml();
    el.value = cur || '';                   // leeres Feld bleibt auf "— Konto wählen —"
    el.dataset.kfilled = '1';
  };
  // mousedown feuert vor dem Öffnen des nativen Dropdowns; focusin fängt Tastatur-Fokus.
  document.addEventListener('mousedown', function (e) {
    if (e.target && e.target.tagName === 'SELECT') fuelle(e.target);
  }, true);
  document.addEventListener('focusin', function (e) { fuelle(e.target); });
}

/* parseERechnung (XRechnung / ZUGFeRD): siehe Importe.parseERechnung in
 * shared/importe.js. */
/* Zeigt die geparste E-Rechnung und bietet die Übernahme als Buchung an. */
function eRechnungVorschau(m, a, parsed) {
  var box = m.querySelector('#erVorschau');
  if (!box) return;
  if (parsed.fehler) {
    box.innerHTML = '<div class="box box-warn" style="margin-top:10px">' +
      esc(parsed.fehler) + '</div>';
    return;
  }
  var r = parsed.rechnung;
  // Duplikatserkennung: dieselbe XML-/PDF-Datei darf nicht zweimal eingelesen werden
  var dup = parsed.dateiHash && (a.buchungen || []).filter(function (b) {
    return b.eRechnungHash === parsed.dateiHash;
  });
  var dupBox = '';
  if (dup && dup.length) {
    dupBox = '<div class="box box-warn" style="margin-top:10px">' +
      '<b>Diese E-Rechnung wurde bereits eingelesen.</b> ' +
      'Erste Erfassung am ' + esc(datumDe((dup[0].datum || '').slice(0, 10))) +
      ' (Buchungs-ID ' + esc(dup[0].id || '') + '). Eine zweite Übernahme würde ' +
      'doppelte Aufwand- und Vorsteuer-Buchungen erzeugen — bitte stattdessen die ' +
      'vorhandene Buchung prüfen.</div>';
  }
  // Aufwandskonto: durchsuchbarer Datalist-Input (Default 6300) statt <select>.
  var profilZeile = r.profil
    ? '<tr><td>Profil</td><td>' + esc(r.profil) + '</td></tr>' : '';
  var warnBox = '';
  if (r.warnungen && r.warnungen.length) {
    warnBox = '<div class="box box-warn" style="margin-top:10px"><b>Plausibilität:</b>' +
      '<ul style="margin:6px 0 0 18px">' +
      r.warnungen.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') +
      '</ul></div>';
  }
  var posBlock = '';
  if (r.positionen && r.positionen.length) {
    posBlock = '<details style="margin-top:10px"><summary>' + r.positionen.length +
      ' Position(en)</summary>' +
      '<table class="liste"><thead><tr><th>Bezeichnung</th>' +
      '<th class="rechts">Menge</th><th>Einheit</th>' +
      '<th class="rechts">Einzelpreis</th><th class="rechts">Netto</th>' +
      '<th class="rechts">USt %</th></tr></thead><tbody>' +
      r.positionen.map(function (p) {
        return '<tr><td>' + esc(p.bezeichnung || '—') + '</td>' +
          '<td class="rechts mono">' + (p.menge || 0) + '</td>' +
          '<td class="mono">' + esc(p.einheit || '') + '</td>' +
          '<td class="rechts mono">' + geld(p.einzelpreis) + '</td>' +
          '<td class="rechts mono">' + geld(p.netto) + '</td>' +
          '<td class="rechts mono">' + (p.ustSatz || 0) + '</td></tr>';
      }).join('') + '</tbody></table></details>';
  }
  var klein = istKleinunternehmer();
  var vorab = Importe.eRechnungBuchungen(r, { konto: '6300', kleinunternehmer: klein });
  if (vorab.fehler) {
    box.innerHTML = dupBox + '<div class="box box-warn" style="margin-top:10px">' + esc(vorab.fehler) + '</div>';
    return;
  }
  box.innerHTML = dupBox + hinweisListe(r.gutschrift ? 'Gutschrift' : 'Hinweise', vorab.hinweise) +
    '<table class="liste" style="margin-top:10px"><tbody>' +
    '<tr><td>Belegart</td><td>' + (r.gutschrift ? 'Gutschrift / Rechnungskorrektur' : 'Rechnung') + '</td></tr>' +
    '<tr><td>Rechnungsnummer</td><td class="mono">' + esc(r.nummer || '—') + '</td></tr>' +
    '<tr><td>Rechnungsdatum</td><td class="mono">' + datumDe(r.datum) + '</td></tr>' +
    '<tr><td>Rechnungssteller</td><td>' + esc(r.verkaeufer || '—') + '</td></tr>' +
    profilZeile +
    '<tr><td>Nettobetrag</td><td class="rechts mono">' + geld(r.netto) + '</td></tr>' +
    '<tr><td>Umsatzsteuer</td><td class="rechts mono">' + geld(r.ust) + '</td></tr>' +
    '<tr><td>Bruttobetrag</td><td class="rechts mono">' + geld(r.brutto) + '</td></tr>' +
    '</tbody></table>' + warnBox + posBlock +
    '<div class="gitter g2" style="margin-top:10px">' +
    (r.reverseCharge ?
      feldWrap('Leistungsdatum', 'bei einem Leistungszeitraum dessen Ende', '<input type="date" id="erLeistung" required>') +
      '<label><input type="checkbox" id="erEuDienst"> EU-Dienstleistung (§ 13b Abs. 1 UStG), 19 %, ohne Anzahlung' +
      (klein ? ', ohne Vorsteuerabzug' : ', voller Vorsteuerabzug') + '. Andere Fälle manuell buchen.</label>' :
      r.gutschrift ?
      feldWrap('Datum der Entgeltänderung', 'Berichtigungszeitpunkt nach § 17 UStG prüfen', '<input type="date" id="erBerichtigung" required>') :
      !klein && r.ust ?
      feldWrap('Leistungsdatum', 'bei einem Leistungszeitraum dessen Ende', '<input type="date" id="erLeistung" required>') +
      feldWrap('Rechnung erhalten am', 'Erstmaliger Zugang der ordnungsgemäßen Rechnung (§ 15 UStG)', '<input type="date" id="erEingang" required>') : '') +
    feldWrap('Aufwandskonto', (klein ? 'Konto für den Bruttobetrag (§ 19 UStG, kein Vorsteuerabzug)'
      : 'Konto für den Nettobetrag') + ' (aufklappen oder tippen)',
      kontoDropdown('id="erKonto"', '6300')) +
    '<div style="display:flex;align-items:flex-end"><button class="btn btn-pri" ' +
    'id="erUebernehmen">' + (r.gutschrift ? 'Als Gutschrift buchen' : 'Als Eingangsrechnung buchen') +
    '</button></div></div>';
  box.querySelector('#erUebernehmen').onclick = function () {
    var vorgemerkt=[];
    if (dup && dup.length) {
      if (!confirm('Diese E-Rechnung ist bereits als Buchung erfasst. Trotzdem ' +
        'erneut übernehmen? (Erzeugt doppelte Buchungen.)')) return;
    }
    var konto = box.querySelector('#erKonto').value, stamp = Date.now();
    var hash = parsed.dateiHash || null;
    /* Buchungssätze aus Importe.eRechnungBuchungen: Gutschrift umgekehrt,
     * § 19 ohne Vorsteuer, Reverse Charge auf 1407/3837. */
    var satz = Importe.eingangsZeilen(r, { konto: konto, kleinunternehmer: klein,
      berichtigung: box.querySelector('#erBerichtigung')?.value,
      euDienst: box.querySelector('#erEuDienst')?.checked, leistung: box.querySelector('#erLeistung')?.value, zugang: box.querySelector('#erEingang')?.value });
    if (satz.buchungen?.some(b => !inYear(a, b.datum)))
      return alert('Die Buchungen betreffen unterschiedliche oder andere Geschäftsjahre. Aufwand und Vorsteuer getrennt prüfen und manuell buchen.');
    if (satz.fehler) { alert(satz.fehler); return; }
    satz.buchungen.forEach(function (b, i) {
      vorgemerkt.push({ ...b, id: 'B-ER-' + stamp + '-' + i, betrag: Berechnung.cent(b.betrag), eRechnungHash: hash });
    });
    var n = vorgemerkt.length;
    if(!importZeilen(a,vorgemerkt))return;
    a.importLog = [ImportProtokoll.eintrag('E-Rechnung', vorgemerkt,
      { dateiHash: hash, dateiname: parsed.dateiname }), ...(a.importLog || [])];
    speichereStill(function () {
      hinweisToast(n + ' Buchung(en) übernommen. Bitte die Originaldatei aufbewahren.');
      renderBuchhaltung(m);
    });
  };
}

/* parseCamt (CAMT.053), parseIbkrFlex (Interactive Brokers), bankKontoVorschlag
 * und isoDat: siehe shared/importe.js (Modul Importe). */
/* Rendert die Vorschau-Tabelle des Bankimports und bindet die Übernahme. */
function camtVorschau(m, a, parsed, quelle, boxId) {
  quelle = quelle || 'IMP';
  var box = m.querySelector(boxId || '#camtVorschau');
  if (!box) return;
  if (parsed.fehler) {
    box.innerHTML = '<div class="box box-warn" style="margin-top:10px">' +
      esc(parsed.fehler) + '</div>';
    return;
  }
  var tx = parsed.tx, klein = istKleinunternehmer();
  // Dublettenschutz: Zeilen-Fingerabdruck gegen bereits importierte Buchungen
  var doppelt = ImportProtokoll.dubletten('bank', tx, a.buchungen);
  var anzahlDoppelt = doppelt.filter(Boolean).length;
  var bankOpt = SKR04.alleKonten().filter(function (k) { return /^18/.test(k.nr); })
    .map(function (k) {
      return '<option value="' + esc(k.nr) + '">' + esc(k.nr) + ' &ndash; ' + esc(k.name) + '</option>';
    }).join('');
  var satzOpt = '<option value="0">ohne</option><option value="19">19 %</option><option value="7">7 %</option>';
  var h = wiederholungsBox(a, parsed) +
    (anzahlDoppelt ? '<div class="box box-warn" style="margin-top:10px">' + anzahlDoppelt +
      ' mögliche Dubletten abgewählt. Bei Zeichenfehlern im früheren Import auch Betrag, Datum und Originalauszug prüfen.</div>' : '') +
    '<div class="karte-hint" style="margin-top:10px">' + tx.length +
    ' Umsatz/-sätze gelesen' + (parsed.uebersprungen ? ', ' + parsed.uebersprungen +
      ' Umsatz/-sätze über 0,00 € übersprungen' : '') + '. Ziel-Bankkonto wählen, Gegenkonto je Zeile prüfen, ' +
    'dann übernehmen. Unbekannte Eingänge gleichen die Forderung (1200) aus; wer einen Erlös oder Aufwand ' +
    'direkt bucht, wählt den USt-Satz, damit brutto in Netto und Steuer geteilt wird. Auf Forderungs-, ' +
    'Verbindlichkeits-, Geld- und Steuerkonten ist kein USt-Satz wählbar.</div>' +
    feldWrap('Ziel-Bankkonto', 'der Auszug wird auf dieses Konto gebucht',
      '<select id="impBankkonto">' + bankOpt + '</select>') +
    '<table class="liste"><thead><tr><th></th><th>Datum</th><th>Partner</th>' +
    '<th>Verwendungszweck</th><th class="rechts">Betrag</th><th>Gegenkonto</th>' +
    (klein ? '' : '<th>USt</th>') + '<th></th></tr></thead><tbody>';
  tx.forEach(function (t, i) {
    var vor = t.kontoHint || Importe.bankKontoVorschlag(t.zweck + ' ' + t.partner, t.eingang,
      (S.unternehmen && S.unternehmen.kontierungsregeln) || []);
    h += '<tr><td><input type="checkbox" class="camtChk" data-i="' + i + '"' + (doppelt[i] ? '' : ' checked') +
      (doppelt[i] ? ' title="möglicherweise bereits importiert"' : '') + '></td>' +
      '<td class="mono">' + datumDe(t.datum) + '</td>' +
      '<td>' + esc(t.partner || '') + (doppelt[i] ? ' <span class="bu-tag">möglicherweise bereits importiert</span>' : '') + '</td>' +
      '<td>' + esc(String(t.zweck || '').slice(0, 70)) + '</td>' +
      '<td class="rechts mono">' + (t.eingang ? '+' : '−') + geld(t.betrag) + '</td>' +
      '<td>' + kontoDropdown('class="camtKonto" data-i="' + i + '" style="width:170px"', vor) + '</td>' +
      (klein ? '' : '<td><select class="camtSatz" data-i="' + i + '" aria-label="USt-Satz">' + satzOpt +
        '</select></td>') +
      '<td><span class="btn btn-sm camtDel" data-i="' + i +
      '" title="Diese Buchung entfernen (wird nicht übernommen)">&times;</span></td></tr>';
  });
  h += '</tbody></table><div class="btn-reihe"><button class="btn btn-pri" ' +
    'id="camtUebernehmen">Ausgewählte Buchungen übernehmen</button></div>';
  box.innerHTML = h;
  /* USt-Satz nur anbieten, wo er zum Gegenkonto passt (Importe.bankSteuerFehler):
   * kein Split auf Forderungen, Verbindlichkeiten, Geld- oder Steuerkonten. */
  var satzSperre = function (i) {
    var sel = box.querySelector('.camtSatz[data-i="' + i + '"]');
    var kSel = box.querySelector('.camtKonto[data-i="' + i + '"]');
    if (!sel || !kSel) return;
    var t = tx[i], frei = false, grund = '';
    Array.prototype.forEach.call(sel.options, function (o) {
      var f = o.value !== '0' ? Importe.bankSteuerFehler(kSel.value, t.eingang, o.value) : '';
      o.disabled = !!f;
      if (o.value !== '0' && !f) frei = true;
      if (f && !grund) grund = f;
    });
    if (sel.options[sel.selectedIndex] && sel.options[sel.selectedIndex].disabled) sel.value = '0';
    sel.disabled = !frei;
    sel.title = frei ? '' : grund;
  };
  tx.forEach(function (t, i) { satzSperre(i); });
  box.querySelectorAll('.camtKonto').forEach(function (kSel) {
    kSel.addEventListener('change', function () { satzSperre(parseInt(kSel.dataset.i, 10)); });
  });
  // Einzelne Importzeile vor dem Übernehmen entfernen (z.B. Doppelbuchung rausnehmen).
  box.querySelectorAll('.camtDel').forEach(function (btn) {
    btn.onclick = function () {
      var row = btn.closest('tr');
      if (row && row.parentNode) row.parentNode.removeChild(row);
    };
  });
  box.querySelector('#camtUebernehmen').onclick = function () {
    var vorgemerkt=[];
    var n = 0, stamp = Date.now(), doppeltGewaehlt = 0;
    var bankKonto = (box.querySelector('#impBankkonto') || {}).value || '1800';
    try {
      box.querySelectorAll('.camtChk').forEach(function (chk) {
        if (!chk.checked) return;
        var i = parseInt(chk.dataset.i, 10), t = tx[i];
        var konto = box.querySelector('.camtKonto[data-i="' + i + '"]').value;
        var satzEl = box.querySelector('.camtSatz[data-i="' + i + '"]');
        var fp = ImportProtokoll.bankFingerabdruck(t);
        if (doppelt[i]) doppeltGewaehlt++;
        Importe.bankBuchungen(t, { bankKonto: bankKonto, konto: konto, kleinunternehmer: klein,
          satz: satzEl ? satzEl.value : 0 }).forEach(function (b, j) {
          vorgemerkt.push({ id: 'B-' + quelle + '-' + stamp + '-' + i + (j ? '-' + j : ''), datum: t.datum,
            betrag: Berechnung.cent(b.betrag), text: b.text, soll: b.soll, haben: b.haben, importFp: fp });
        });
        n++;
      });
    } catch (e) { alert(e.message); return; }
    if (!n) { alert('Keine Zeile ausgewählt.'); return; }
    if (doppeltGewaehlt && !confirm(doppeltGewaehlt + ' ausgewählte Umsatz/-sätze könnten bereits im Journal stehen. ' +
      'Trotzdem erneut buchen?')) return;
    if (parsed.dateiHash && ImportProtokoll.istWiederholung(a.importLog, parsed.dateiHash) &&
      !confirm('Diese Datei wurde bereits importiert. Trotzdem übernehmen?')) return;
    if(!importZeilen(a,vorgemerkt))return;
    var fmtLabel = quelle === 'CAMT' ? 'CAMT.053'
      : quelle === 'IBKR' ? 'Broker (IBKR Flex)' : quelle;
    a.importLog = [ImportProtokoll.eintrag(fmtLabel, tx, { uebernommen: n,
        uebersprungen: (tx.length - n) + (parsed.uebersprungen || 0),
        dateiHash: parsed.dateiHash, dateiname: parsed.dateiname }), ...(a.importLog || [])];
    speichereStill(function () {
      hinweisToast(n + ' Umsatz/-sätze (' + vorgemerkt.length + ' Buchung(en)) aus dem Import übernommen.');
      renderBuchhaltung(m);
    });
  };
}
/* Vorschau-Tabelle für den DATEV-Import (vollständige Soll/Haben-Buchungen).
 * Eine DATEV-Zeile kann durch die Steuerautomatik zu zwei Buchungen werden
 * (Netto + Steuer); sie werden nur gemeinsam übernommen (gruppe). */
function datevVorschau(m, a, parsed, boxId) {
  var box = m.querySelector(boxId);
  if (!box) return;
  if (parsed.fehler) {
    box.innerHTML = '<div class="box box-warn" style="margin-top:10px">' +
      esc(parsed.fehler) + '</div>';
    return;
  }
  var bu = parsed.buchungen;
  var gruppe = parsed.gruppen || bu.map(function (b, i) { return i; });
  var doppelt = ImportProtokoll.dubletten('datev', bu, a.buchungen);
  var gruppeDoppelt = {};
  bu.forEach(function (b, i) { if (doppelt[i]) gruppeDoppelt[gruppe[i]] = true; });
  var anzahlDoppelt = Object.keys(gruppeDoppelt).length;
  var ausgabe = receiptOptions();
  var exportHinweise = Array.from(new Set(bu.map(b => Datev.belegHinweis(b, ausgabe)).filter(Boolean)));
  var h = wiederholungsBox(a, parsed) +
    (anzahlDoppelt ? '<div class="box box-warn" style="margin-top:10px">' + anzahlDoppelt +
      ' DATEV-Zeile(n) stimmen bei Datum, Betrag und Konten mit Journalbuchungen überein und sind vorsorglich abgewählt.</div>' : '') +
    hinweisListe('Personenkonten abgebildet', parsed.hinweise) +
    hinweisListe('Vor der Übernahme prüfen', exportHinweise) +
    '<div class="karte-hint" style="margin-top:10px">' + bu.length +
    ' Buchung(en) gelesen' + (parsed.jahr ? ' (Wirtschaftsjahr ' + esc(parsed.jahr) + ')' : '') +
    '. Steuer von Automatikkonten und BU-Schlüsseln ist als eigene Buchung (↳) ausgewiesen. ' +
    'Zeichensatz ' + esc(parsed.encoding) + '. ' +
    (receiptOptions().receiptNumber ? 'Die Vorauswahl berücksichtigt vorhandene Belegnummern. ' : '') +
    (receiptOptions().receiptPosition ? 'Textanfänge wie „1. “ werden als Belegposition gelesen und ebenfalls verglichen. ' : '') +
    'Vor der Übernahme prüfen.</div>' +
    '<table class="liste"><thead><tr><th></th><th>Datum</th><th>Soll</th>' +
    '<th>Haben</th><th class="rechts">Betrag</th><th>Text</th>' + receiptHeader() + '</tr></thead><tbody>';
  bu.forEach(function (b, i) {
    var erste = i === 0 || gruppe[i - 1] !== gruppe[i];
    h += '<tr><td>' + (erste ? '<input type="checkbox" class="dtvImpChk" data-g="' + esc(gruppe[i]) + '"' +
        (gruppeDoppelt[gruppe[i]] ? ' title="bereits im Journal"' : ' checked') + '>' : '↳') + '</td>' +
      '<td class="mono">' + datumDe(b.datum) + '</td>' +
      '<td class="mono">' + esc(b.soll) + '</td>' +
      '<td class="mono">' + esc(b.haben) + '</td>' +
      '<td class="rechts mono">' + geld(b.betrag) + '</td>' +
      '<td>' + esc(String(b.text || '').slice(0, 60)) +
      (doppelt[i] ? ' <span class="bu-tag">bereits im Journal</span>' : '') + '</td>' + receiptCell(b) + '</tr>';
  });
  h += '</tbody></table><div class="btn-reihe"><button class="btn btn-pri" ' +
    'id="dtvImpUebernehmen">Ausgewählte Buchungen übernehmen</button></div>';
  box.innerHTML = h;
  box.querySelector('#dtvImpUebernehmen').onclick = function () {
    var vorgemerkt=[], gewaehlt = {}, zeilen = 0, doppeltGewaehlt = 0;
    var stamp = Date.now();
    box.querySelectorAll('.dtvImpChk').forEach(function (chk) {
      if (!chk.checked) return;
      gewaehlt[chk.dataset.g] = true; zeilen++;
      if (gruppeDoppelt[chk.dataset.g]) doppeltGewaehlt++;
    });
    bu.forEach(function (b, i) {
      if (!gewaehlt[String(gruppe[i])]) return;
      vorgemerkt.push({
        ...ReceiptFields.project({belegnummer:b.belegnummer,belegposition:b.belegposition}, receiptOptions()),
        id: 'B-DATEV-' + stamp + '-' + vorgemerkt.length, datum: b.datum,
        betrag: Berechnung.cent(b.betrag), text: String(b.text || '').slice(0, 90),
        soll: b.soll, haben: b.haben
      });
    });
    var n = vorgemerkt.length;
    if (!n) { alert('Keine Zeile ausgewählt.'); return; }
    if (doppeltGewaehlt && !confirm(doppeltGewaehlt + ' ausgewählte DATEV-Zeile(n) stehen bereits im Journal. ' +
      'Trotzdem erneut buchen?')) return;
    if (parsed.dateiHash && ImportProtokoll.istWiederholung(a.importLog, parsed.dateiHash) &&
      !confirm('Diese Datei wurde bereits importiert. Trotzdem übernehmen?')) return;
    if(!importZeilen(a,vorgemerkt))return;
    a.importLog = [ImportProtokoll.eintrag('DATEV', bu, { uebernommen: n, uebersprungen: bu.length - n,
        dateiHash: parsed.dateiHash, dateiname: parsed.dateiname }), ...(a.importLog || [])];
    speichereStill(function () {
      hinweisToast(n + ' Buchung(en) aus dem DATEV-Import übernommen.');
      renderBuchhaltung(m);
    });
  };
}
function renderBuchhaltung(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  if (a.art === 'EROEFFNUNGSBILANZ') { setView('editor'); return; }  // EB wird direkt erfasst
  if (!a.buchungen) a.buchungen = [];
  if (!a.protokoll) a.protokoll = [];
  if (!a.importLog) a.importLog = [];
  a.buchungen.forEach(function (b, i) { if (!b.id) b.id = 'B-leg-' + i; });
  var storniertIds = stornierteIds(a.buchungen);
  var html = '<div class="kopf karte-kopf"><div><div class="auftakt">SKR04 · ' +
    esc(a.bezeichnung) + '</div><h1>Buchhaltung</h1></div>' +
    '<button class="btn" data-z="editor">' + symbol('abschluss') + 'Zur Bilanz</button></div>' +
    Bereiche.leiste({ buchen: 'Buchen & Journal', umbuchen: 'Umbuchen', salden: 'Salden',
      import: 'Import', export: 'Export', konten: appFeatureEnabled('booking-templates') ? 'Konten & Vorlagen' : 'Konten' }) +
    '<section data-panel="buchen">' +
    '<details class="box box-info"><summary>Wie werden Salden und Belege verarbeitet?</summary>' +
    '<p>Mit „Salden übernehmen“ überträgst du die Kontensalden in Bilanz und GuV. Bei Belegen speichert OpenBilanz nur den SHA-256-Hash und Metadaten. Bewahre die Originaldatei selbst auf.</p></details>';

  // Faellige wiederkehrende Vorlagen (unaufdringliche Hinweisbox)
  var templatesEnabled = appFeatureEnabled('booking-templates');
  var faelligeListe = templatesEnabled ? Vorlagen.faellige(
    (S.unternehmen && S.unternehmen.eigeneVorlagen) || [],
    a.stichtag || undefined
  ) : [];
  if (faelligeListe.length) {
    html += '<div class="box box-warn"><b>Wiederkehrende Buchungen fällig</b>' +
      faelligeListe.length + ' Vorlage(n) sind seit dem letzten Anwenden wieder fällig. ' +
      'Übernahme legt einen Entwurf ins Formular — Festschreibung wie immer manuell.' +
      '<ul style="margin-top:8px">';
    faelligeListe.forEach(function (f, i) {
      html += '<li>' + esc(f.vorlage.name) + ' · ' + esc(f.vorlage.soll) + ' an ' +
        esc(f.vorlage.haben) +
        (f.vorlage.betrag ? ' · ' + journalGeld(f.vorlage.betrag) : '') +
        ' &nbsp;<span class="btn btn-sm" data-faellig="' + i + '">übernehmen</span></li>';
    });
    html += '</ul></div>';
  }

  /* Erfassungsformular */
  SKR04.setEigene(S.unternehmen?.eigeneKonten, S.unternehmen?.kontenNamen);
  bindeKontoDropdowns();   // delegierter Lazy-Befüll-Handler für aufklappbare Konto-Dropdowns
  var vorlagen = templatesEnabled ? Vorlagen.sortiert(S.unternehmen?.eigeneVorlagen || []) : [];
  var vorlageOpts = vorlagen.length
    ? '<select id="buVorlage"><option value="">— Vorlage anwenden —</option>' +
      vorlagen.map(function (v, i) {
        return '<option value="' + i + '">' + esc(v.name) + '</option>';
      }).join('') + '</select>'
    : '';
  html += '<div class="karte"><h2>Buchung erfassen</h2>' +
    '<div class="karte-hint">Tastatur: <b>Enter</b> springt zum nächsten Feld, ' +
    '<b>Shift+Enter</b> bucht sofort, <b>Esc</b> leert Betrag und Text.</div>' +
    '<div class="gitter g3">' +
    feldWrap('Datum', '', '<input type="date" id="buDatum" value="' +
      esc(a.stichtag || '') + '">') +
    feldWrap('Betrag (EUR)', '', '<input class="zahl" type="text" inputmode="decimal" id="buBetrag">') +
    feldWrap('Buchungstext', '', '<input id="buText">') +
    feldWrap('Soll-Konto', 'aufklappen oder Nr./Name tippen',
      kontoDropdown('id="buSoll"', '')) +
    feldWrap('Haben-Konto', 'aufklappen oder Nr./Name tippen',
      kontoDropdown('id="buHaben"', '')) +
    (vorlageOpts ? feldWrap('Vorlage', vorlagen.length + ' vorhanden', vorlageOpts) : '') +
    feldWrap('Beleg', 'optional, nur Hash & Name werden gespeichert',
      '<input type="file" id="buBeleg">') +
    receiptInputs('bu', {}) +
    '<div style="display:flex;align-items:flex-end"><button class="btn btn-pri" id="buAdd">' +
    'Buchung hinzufügen</button></div>' +
    '</div>' +
    '<div id="buAutoHint" class="karte-hint" style="margin-top:8px;display:none"></div>' +
    '</div>';

  if (appFeatureEnabled('booking-search')) html += '<div class="karte"><h2>Buchung suchen und in Buchungsmaske kopieren</h2><div class="karte-hint">Alle Geschäftsjahre dieses Mandanten. Mehrere Textfragmente mit Leerzeichen trennen. Die neuesten '+AppConfig.maxResults+' Treffer, aufsteigend sortiert.</div><input id="bookingSearch" placeholder="Buchungstextfragmente …" autocomplete="off"><div id="bookingSearchHits"></div></div>';
  html += '</section><section data-panel="umbuchen">';
  /* Geführte Umbuchung zwischen eigenen Geldkonten (ohne Soll/Haben-Begriffe) */
  html += '<div class="karte"><h2>Geld umbuchen (zwischen eigenen Konten)</h2>' +
    '<div class="karte-hint">Übertrag zwischen eigenen Bank-/Kassenkonten: nur ' +
    '<b>von</b> und <b>nach</b> wählen — Soll/Haben wird automatisch korrekt gebucht ' +
    '(Aktiv an Aktiv). &bdquo;Über Geldtransit&ldquo; bucht in zwei Schritten über Konto ' +
    '1460 — sinnvoll, wenn die Überweisung getrennt auf beiden Kontoauszügen erscheint.</div>' +
    '<div class="gitter g3">' +
    feldWrap('Von Konto', 'Quelle (Geld geht ab)', kontoDropdown('id="umbVon"', '')) +
    feldWrap('Nach Konto', 'Ziel (Geld kommt an)', kontoDropdown('id="umbNach"', '')) +
    feldWrap('Betrag (EUR)', '', '<input class="zahl" type="text" inputmode="decimal" id="umbBetrag">') +
    feldWrap('Datum', '', '<input type="date" id="umbDatum" value="' + esc(a.stichtag || '') + '">') +
    feldWrap('Buchungstext', 'optional', '<input id="umbText" placeholder="Umbuchung">') +
    feldWrap('Über Geldtransit', 'Konto 1460, zwei Schritte',
      '<label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="umbTransit"> ' +
      'über 1460 buchen</label>') +
    '<div style="display:flex;align-items:flex-end"><button class="btn btn-pri" id="umbAdd">' +
    'Umbuchen</button></div>' +
    '</div></div>';

  /* Anfangsbestände / Eröffnungsbuchungen */
  html += eroeffnungsBox(a);

  html += '</section><section data-panel="buchen">';
  /* Journal */
  var offeneBu = a.buchungen.filter(function (b) { return !b.fest; }).length;
  var festMoeglich = a.buchungen.filter(function (b) { return !b.fest && Store.canSeal(a.id,b.id); }).length;
  html += '<div class="karte" id="journal"><div class="karte-kopf"><div><h2>Buchungsjournal</h2>' +
    '<div class="karte-hint">' + a.buchungen.length + (a.buchungen.length === 1 ? ' Buchung' : ' Buchungen') +
    (a.buchungen.length ? (offeneBu ? ', davon ' + offeneBu + ' nicht festgeschrieben'
                                    : ' &middot; alle festgeschrieben') : '') +
    '</div></div><div class="btn-reihe">' +
    (offeneBu > festMoeglich ? '<span class="karte-hint">' + (offeneBu-festMoeglich) + ' über den V3-Monatsabschluss festschreiben</span>' : '') +
    (festMoeglich ? '<button class="btn" id="buFest">' + (offeneBu===festMoeglich ? 'Alle ' + offeneBu + ' offenen' : festMoeglich + ' offene') + ' festschreiben</button>' : '') +
    (appFeatureEnabled('bulk-delete-bookings') && a.status !== 'FESTGESTELLT' && a.buchungen.some(b=>canDelete(a,b) && !storniertIds.has(b.id))
      ? '<button class="btn btn-gefahr" id="buDeleteAll">Alle löschbaren Buchungen löschen</button>' : '') +
    '<button class="btn" id="buUebernehmen">Salden in Bilanz/GuV übernehmen</button>' +
    '</div></div>';
  if (!a.buchungen.length) {
    html += '<div class="karte-hint">Noch keine Buchungen erfasst.</div>';
  } else {
    html += journalWerkzeuge(a.buchungen);
    html += '<div class="tabelle"><table class="liste"><thead><tr><th>Datum</th><th>Text</th><th>Soll</th>' +
      '<th>Haben</th><th class="rechts">Betrag</th>' + receiptHeader() + '<th>Beleg</th><th></th></tr></thead><tbody>';
    a.buchungen.forEach(function (b, i) {
      var aktion = journalAktion(a, b, i, storniertIds);
      var belegZelle = b.beleg
        ? '<span class="bu-tag" title="' + esc(b.beleg.sha256 || '') + '">📎 ' +
          esc(b.beleg.name || '—') + '</span>'
        : '<span class="bu-tag" style="opacity:0.5">—</span>';
      if (!b.fest && b.id === BuEditId) {
        // Inline-Bearbeitung; bei einer Stornobuchung spiegeln Konten und Betrag
        // das Original und bleiben gesperrt.
        var sperre = b.stornoVon ? ' disabled title="Stornobuchung: nur Datum und Text änderbar"' : '';
        html += '<tr class="bu-edit"><td><input type="date" aria-label="Datum" id="bueDatum" value="' +
          esc(b.datum || '') + '"></td>' +
          '<td><input aria-label="Buchungstext" id="bueText" value="' + esc(b.text || '') + '"></td>' +
          '<td>' + kontoDropdown('aria-label="Soll" id="bueSoll"' + sperre, b.soll) + '</td>' +
          '<td>' + kontoDropdown('aria-label="Haben" id="bueHaben"' + sperre, b.haben) + '</td>' +
          '<td class="rechts"><input class="zahl" type="text" inputmode="decimal" aria-label="Betrag" id="bueBetrag" ' +
          'value="' + esc(eingabeWert(Berechnung.buchungsbetrag(b.betrag))) + '"' + sperre + '></td>' +
          (receiptOptions().receiptNumber ? '<td>' + (b.stornoVon ? esc(ReceiptFields.value(b,receiptOptions())) : receiptInputs('bue', b)) + '</td>' : '') +
          '<td>' + belegZelle + '</td>' +
          '<td class="rechts"><button class="btn btn-sm btn-pri" id="bueOk">speichern</button> ' +
          '<button class="btn btn-sm" id="bueAbbruch">abbrechen</button></td></tr>';
        return;
      }
      html += '<tr><td class="mono">' + (b.fest ? '<span class="fest-marke">Fest</span> ' : '') + esc(datumDe(b.datum)) + '</td>' +
        '<td>' + esc(b.text || '') + '</td>' +
        '<td class="mono">' + esc(b.soll) + '</td><td class="mono">' + esc(b.haben) + '</td>' +
        '<td class="rechts mono">' + journalGeld(b.betrag) + '</td>' +
        receiptCell(b) + '<td>' + belegZelle + '</td>' +
        '<td class="rechts">' + aktion + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }
  html += '</div>';

  html += '</section><section data-panel="salden">';
  /* Saldenliste */
  html += '<div class="karte" id="salden"><h2>Summen- und Saldenliste</h2>' +
    saldenliste(a) + '</div>';

  /* Änderungsprotokoll (GoBD) */
  if (a.protokoll.length) {
    html += '<div class="karte"><h2>Änderungsprotokoll</h2><table class="liste"><tbody>';
    a.protokoll.slice().reverse().forEach(function (p) {
      html += '<tr><td class="mono">' + datumDe((p.zeit || '').slice(0, 10)) +
        '</td><td>' + esc(p.text) + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }

  html += '</section><section data-panel="buchen">';
  /* Prüfkette / Integrität */
  if (a.buchungen.some(function (b) { return b.fest; })) {
    html += '<div class="karte"><h2>Prüfkette (Integrität)</h2>' +
      '<div class="karte-hint">Festgeschriebene Buchungen werden per SHA-256 ' +
      'lückenlos verkettet — jede Buchung sichert den Hash ihrer Vorgängerin. ' +
      'Eine nachträgliche Änderung bricht die Kette und wird hier erkennbar ' +
      '(§ 146 Abs. 4 AO). Für echte Beweiskraft den Ketten-Hash extern sichern ' +
      '(z. B. Git-Push, Ausdruck).</div>' +
      '<div class="btn-reihe"><button class="btn" id="buPruef">Integrität prüfen' +
      '</button></div><div id="pruefErgebnis"></div></div>';
  }

  html += '</section><section data-panel="export">';
  if (!a.buchungen.length) html += '<div class="karte">Erfasse zuerst eine Buchung. Danach kannst du das Journal, DATEV- oder GDPdU-Dateien exportieren.</div>';
  /* DATEV-Export */
  if (a.buchungen.length) {
    html += '<div class="karte"><h2>DATEV-Export</h2>' +
      '<div class="karte-hint">Exportiert das Buchungsjournal als DATEV-Buchungs' +
      'stapel (Format EXTF) — für die Übergabe an den Steuerberater.</div>' +
      '<div class="gitter g3">' +
      feldWrap('Beraternummer', 'optional', '<input id="dtvBerater" inputmode="numeric">') +
      feldWrap('Mandantennummer', 'optional', '<input id="dtvMandant" inputmode="numeric">') +
      '<div style="display:flex;align-items:flex-end"><button class="btn btn-pri" ' +
      'id="dtvExport">DATEV-Buchungsstapel herunterladen</button></div></div>' +
      '<div class="karte-hint" style="margin-top:8px">Vor der Übergabe mit dem ' +
      'DATEV-Import des Steuerberaters gegenprüfen.</div></div>';
  }

  html += '</section><section data-panel="import">';
  /* DATEV-Import */
  html += '<div class="karte"><h2>DATEV-Import</h2>' +
    '<div class="karte-hint">DATEV-Buchungsstapel im EXTF-Format einlesen — das ' +
    'Gegenstück zum Export. Soll/Haben-Richtung, Konten, Belegdatum und ' +
    'Buchungstext werden übernommen; jede Zeile vor dem Import prüfen.</div>' +
    feldWrap('Zeichensatz', '', '<select id="datevEncoding">' + [['windows-1252','Windows-1252 (ANSI)'],['utf-8','UTF-8'],['iso-8859-1','ISO-8859-1 (Browser: Windows-1252)'],['utf-16le','UTF-16 LE'],['utf-16be','UTF-16 BE'],['auto','Automatisch (UTF-8 / ANSI / BOM)']].map(function(e){return '<option value="'+e[0]+'"'+(e[0]===AppConfig.datevEncoding?' selected':'')+'>'+esc(e[1])+'</option>';}).join('')+'</select>') +
    '<input type="file" id="datevImpDatei" accept=".csv,text/csv,text/plain">' +
    '<div id="datevImpVorschau"></div></div>';

  html += '</section><section data-panel="export">';
  /* Buchungen-Export (CSV / JSON) */
  if (a.buchungen.length) {
    html += '<div class="karte"><h2>Buchungen-Export</h2>' +
      '<div class="karte-hint">Das Buchungsjournal maschinenlesbar — CSV für die ' +
      'Tabellenkalkulation, JSON für eigene Skripte und Pipelines. OBZ sichert alle ' +
      'Jahresakten. Für den gesamten Arbeitsbereich die V3-Sicherung verwenden.</div><div class="btn-reihe">' +
      '<button class="btn" id="journalCsv">Journal als CSV</button>' +
      '<button class="btn" id="journalJson">Journal als JSON</button>' +
      (appFeatureEnabled('journal-print') ? '<button class="btn" id="journalPrint">Journal als PDF</button>' : '') +
      (appFeatureEnabled('accounts-print') ? '<button class="btn" id="accountsPrint">Sachkonten als PDF</button>' : '') + '</div></div>';
  }

  /* GDPdU-Export (Betriebsprüfung) */
  if (a.buchungen.length) {
    html += '<div class="karte"><h2>GDPdU-Export (Betriebsprüfung)</h2>' +
      '<div class="karte-hint">Journal des gewählten Abschlusses mit allen gespeicherten Belegnummern und Positionen, einschließlich ausgeblendeter Angaben. ' +
      'Die CSV und die beschreibende index.xml zusammen ablegen. Originale, Änderungsverlauf und weitere Unterlagen gesondert bereithalten. ' +
      'Für das verbundene Journal gibt es unter „Kanzlei“ das umfassendere Prüfungspaket.</div><div class="btn-reihe">' +
      '<button class="btn btn-pri" id="gdpduExport">GDPdU-Dateien herunterladen' +
      '</button></div></div>';
  }

  html += '</section><section data-panel="konten">';
  /* Nutzerdefinierte Konten — zusätzliche Sachkonten zum SKR04-Auszug */
  var eigeneK = (S.unternehmen && S.unternehmen.eigeneKonten) || [];
  var vorlageOpt = SKR04.alleKonten().filter(function (k) { return !k.eigen && k.seite !== 'EBK'; })
    .map(function (k) {
      return '<option value="' + esc(k.nr) + '">' + esc(k.nr) + ' &ndash; ' + esc(k.name) + '</option>';
    }).join('');
  html += '<div class="karte"><h2>Kontenverwaltung</h2><h2>Eigene Konten</h2>' +
    '<div class="karte-hint">Fehlt ein Konto im SKR04-Auszug? Hier eigene Konten ' +
    'anlegen. Über ein <b>Vorlage-Konto</b> erbt das neue Konto dessen Bilanz-/GuV-' +
    'Zuordnung &ndash; es erscheint danach in allen Konto-Auswahllisten.</div>';
  if (eigeneK.length) {
    html += '<table class="liste"><thead><tr><th>Konto</th><th>Bezeichnung</th>' +
      '<th>verhält sich wie</th><th></th></tr></thead><tbody>';
    eigeneK.forEach(function (k, i) {
      var vk = SKR04.kontoFinden(k.vorlage);
      html += '<tr><td class="mono">' + esc(k.nr) + '</td><td>' + esc(k.name) + '</td>' +
        '<td class="mono">' + esc(k.vorlage || '?') +
        (vk ? ' <span style="font-family:inherit">&ndash; ' + esc(vk.name) + '</span>' : '') +
        (SKR04.standardKonto(k.nr) ? ' · Nummer im SKR04 belegt. Eigene Zuordnung hat Vorrang.' : '') +
        '</td><td class="rechts"><button class="btn btn-sm" data-ekedit="' + i + '">bearbeiten</button> <span class="btn btn-sm btn-gefahr" data-ekdel="' + i +
        '">löschen</span></td></tr>';
    });
    html += '</tbody></table>';
  } else {
    html += '<div class="karte-hint">Noch keine eigenen Konten angelegt.</div>';
  }
  html += '<div class="gitter g3" style="margin-top:10px">' +
    feldWrap('Kontonummer', 'z. B. 6644', '<input id="ekNr">') +
    feldWrap('Bezeichnung', 'z. B. Bewirtungskosten', '<input id="ekName">') +
    feldWrap('Verhält sich wie', 'Vorlage-Konto',
      '<select id="ekVorlage">' + vorlageOpt + '</select>') +
    '</div><div class="btn-reihe"><button class="btn" id="ekAdd">Konto anlegen' +
    '</button></div>' +
    '<hr class="account-section-divider"><h2>Alternative Kontenbezeichnungen</h2><div class="karte-hint">Mandantenbezogen, unabhängig vom Standardkontenrahmen.</div>' +
    '<div class="gitter g3">' + feldWrap('Konto','',kontoDropdown('id="aliasNr"','')) + feldWrap('Alternative Bezeichnung','Leer = Standardname','<input id="aliasName">') + '<div style="display:flex;align-items:flex-end"><button class="btn" id="aliasSave">Bezeichnung speichern</button></div></div>' +
    '<table class="liste"><tbody>' + Object.keys((S.unternehmen && S.unternehmen.kontenNamen)||{}).map(function(nr){return '<tr><td>'+esc(nr)+'</td><td>'+esc(S.unternehmen.kontenNamen[nr])+'</td><td>'+(SKR04.kontoFinden(nr)?'':'Nicht im aktuellen Kontenrahmen – Bezeichnung erhalten')+'</td><td><button class="btn btn-sm" data-aliasdel="'+esc(nr)+'">zurücksetzen</button></td></tr>';}).join('') + '</tbody></table></div>';

  /* Nutzerpflegbare Kontierungsregeln für den Bankimport */
  var regeln = (S.unternehmen && S.unternehmen.kontierungsregeln) || [];
  var regelKontoOpt = SKR04.alleKonten().filter(function (k) { return k.seite !== 'EBK'; })
    .map(function (k) {
      return '<option value="' + esc(k.nr) + '">' + esc(k.nr) + ' &ndash; ' + esc(k.name) + '</option>';
    }).join('');
  html += '<div class="karte"><h2>Kontierungsregeln</h2>' +
    '<div class="karte-hint">Eigene Regeln für die Kontovorschläge des Bankimports: ' +
    'enthält Verwendungszweck oder Partner einen Suchbegriff, wird das zugeordnete ' +
    'Gegenkonto vorgeschlagen. Eigene Regeln haben Vorrang vor den eingebauten.</div>';
  if (regeln.length) {
    html += '<table class="liste"><thead><tr><th>Suchbegriff</th><th>Gegenkonto</th>' +
      '<th></th></tr></thead><tbody>';
    regeln.forEach(function (r, i) {
      var rk = SKR04.kontoFinden(r.konto);
      html += '<tr><td>' + esc(r.muster) + '</td>' +
        '<td class="mono">' + esc(r.konto) + (rk ? ' &ndash; ' + esc(rk.name) : '') + '</td>' +
        '<td class="rechts"><span class="btn btn-sm btn-gefahr" data-regeldel="' + i +
        '">löschen</span></td></tr>';
    });
    html += '</tbody></table>';
  } else {
    html += '<div class="karte-hint">Noch keine eigenen Regeln — es greifen die ' +
      'eingebauten Vorschläge.</div>';
  }
  html += '<div class="gitter g2" style="margin-top:10px">' +
    feldWrap('Suchbegriff', 'z. B. ein Lieferantenname', '<input id="regelMuster">') +
    feldWrap('Gegenkonto', '', '<select id="regelKonto">' + regelKontoOpt + '</select>') +
    '</div><div class="btn-reihe"><button class="btn" id="regelAdd">Regel hinzufügen' +
    '</button></div></div>';

  if (templatesEnabled) {
  /* Buchungsvorlagen (haeufige Geschaeftsvorfaelle) */
  var vorlKontoOpt = SKR04.alleKonten().filter(function (k) { return k.seite !== 'EBK'; })
    .map(function (k) {
      return '<option value="' + esc(k.nr) + '">' + esc(k.nr) + ' &ndash; ' + esc(k.name) + '</option>';
    }).join('');
  html += '<div class="karte"><h2>Buchungsvorlagen</h2>' +
    '<div class="karte-hint">Häufige Geschäftsvorfälle als Vorlage speichern — bei der ' +
    'Buchungserfassung über das Vorlage-Dropdown übernommen. Felder, die nicht in der ' +
    'Vorlage gesetzt sind, bleiben für die manuelle Eingabe frei.</div>';
  if (vorlagen.length) {
    html += '<table class="liste"><thead><tr><th>Name</th><th>Text</th>' +
      '<th>Soll</th><th>Haben</th><th class="rechts">Betrag</th>' +
      '<th>Wiederkehrend</th><th></th></tr></thead><tbody>';
    vorlagen.forEach(function (v, i) {
      var w = v.wiederkehrend && v.wiederkehrend.takt;
      var wText = w ? esc(w) +
        (v.wiederkehrend.letzteAusfuehrung
          ? ' · nächste: ' + esc(Vorlagen.naechsteFaelligkeit(v) || '–')
          : ' · neu')
        : '—';
      html += '<tr><td>' + esc(v.name) + '</td><td>' + esc(v.text || '') + '</td>' +
        '<td class="mono">' + esc(v.soll) + '</td>' +
        '<td class="mono">' + esc(v.haben) + '</td>' +
        '<td class="rechts mono">' + (v.betrag ? journalGeld(v.betrag) : '—') + '</td>' +
        '<td>' + wText + '</td>' +
        '<td class="rechts"><span class="btn btn-sm btn-gefahr" data-vorldel="' + i +
        '">löschen</span></td></tr>';
    });
    html += '</tbody></table>';
  } else {
    html += '<div class="karte-hint">Noch keine Vorlagen angelegt.</div>';
  }
  html += '<div class="gitter g3" style="margin-top:10px">' +
    feldWrap('Name', 'z. B. Adobe Creative Cloud', '<input id="vorlName">') +
    feldWrap('Buchungstext', 'optional', '<input id="vorlText">') +
    feldWrap('Default-Betrag', 'optional', '<input class="zahl" id="vorlBetrag" inputmode="decimal">') +
    feldWrap('Soll-Konto', '', '<select id="vorlSoll">' + vorlKontoOpt + '</select>') +
    feldWrap('Haben-Konto', '', '<select id="vorlHaben">' + vorlKontoOpt + '</select>') +
    feldWrap('Wiederkehrend', 'optional', '<select id="vorlTakt">' +
      '<option value="">— nein —</option>' +
      '<option value="monatlich">monatlich</option>' +
      '<option value="quartalsweise">quartalsweise</option>' +
      '<option value="jaehrlich">jährlich</option></select>') +
    '<div style="display:flex;align-items:flex-end"><button class="btn" id="vorlAdd">' +
    'Vorlage speichern</button></div>' +
    '</div></div>';

  }
  html += '</section><section data-panel="import">';
  /* Bankimport CAMT.053 */
  html += '<div class="karte"><h2>Bankimport (CAMT.053)</h2>' +
    '<div class="karte-hint">Kontoauszug im Format CAMT.053 (ISO 20022) einlesen und ' +
    'halbautomatisch verbuchen. Das Ziel-Bankkonto wählst du in der Vorschau; der ' +
    'Verwendungszweck liefert je Zeile einen Kontovorschlag.</div>' +
    '<input type="file" id="camtDatei" accept=".xml,text/xml,application/xml">' +
    '<div id="camtVorschau"></div></div>';

  /* Bankimport MT940 */
  html += '<div class="karte"><h2>Bankimport (MT940)</h2>' +
    '<div class="karte-hint">Kontoauszug im klassischen SWIFT-Format MT940 ' +
    'einlesen — viele Banken bieten es alternativ zu CAMT.053. Verbuchung wie ' +
    'beim CAMT-Import: Ziel-Bankkonto in der Vorschau wählbar, je Zeile ein ' +
    'Kontovorschlag.</div>' +
    '<input type="file" id="mt940Datei" accept=".sta,.940,.txt,text/plain">' +
    '<div id="mt940Vorschau"></div></div>';

  /* Broker-Import (Interactive Brokers Flex) */
  html += '<div class="karte"><h2>Broker-Import (Interactive Brokers)</h2>' +
    '<div class="karte-hint">Flex-Query-Bericht (XML) von Interactive Brokers ' +
    'einlesen — Trades, Dividenden und Zinsen werden je Zeile als Buchung gegen ' +
    'das in der Vorschau gewählte Verrechnungs-/Bankkonto gebucht (Wertpapiere → ' +
    '1510).</div>' +
    '<input type="file" id="ibkrDatei" accept=".xml,text/xml,application/xml">' +
    '<div id="ibkrVorschau"></div></div>';

  /* E-Rechnung (XRechnung / ZUGFeRD) */
  html += '<div class="karte"><h2>E-Rechnung (XRechnung / ZUGFeRD)</h2>' +
    '<div class="karte-hint">Eingehende E-Rechnung als XML oder als ZUGFeRD-/' +
    'Factur-X-PDF einlesen. Profil, Beträge und Positionen werden ausgelesen, ' +
    'Plausi (Brutto = Netto + USt, Summe Positionen = Netto, Pflichtfelder) ' +
    'geprüft, und die Eingangsrechnung wird gegen Verbindlichkeiten (3300) ' +
    'gebucht. Gespeichert werden die Buchungsdaten und der Prüfwert. Das Original bitte separat aufbewahren. ' +
    'Im verbundenen Journal kannst du dieselbe Datei unter „Belege“ hinzufügen. Der Prüfungsexport ordnet sie über den Prüfwert zu.</div>' +
    '<input type="file" id="erDatei" ' +
    'accept=".xml,.pdf,text/xml,application/xml,application/pdf">' +
    '<div id="erVorschau"></div></div>';

  /* Importprotokoll: nachvollziehbare Übersicht der Datei-Importe (GoBD). */
  if (a.importLog && a.importLog.length) {
    html += '<div class="karte"><h2>Importprotokoll</h2>' +
      '<div class="karte-hint">Welche Datei-Importe wurden wann in diesen Abschluss ' +
      'übernommen (jüngste zuerst) — für die Nachvollziehbarkeit nach GoBD.</div>' +
      '<table class="liste"><thead><tr><th>Zeitpunkt</th><th>Format</th>' +
      '<th class="rechts">Übernommen</th><th class="rechts">Erkannt</th>' +
      '<th>Datumsbereich</th></tr></thead><tbody>';
    a.importLog.forEach(function (e) {
      var br = e.datumsbereich
        ? datumDe(e.datumsbereich.von) + ' &ndash; ' + datumDe(e.datumsbereich.bis) : '—';
      html += '<tr><td class="mono">' + esc(zeitstempelDe(e.zeit)) + '</td>' +
        '<td>' + esc(e.format) + '</td>' +
        '<td class="rechts mono">' + esc(String(e.anzahlUebernommen)) + '</td>' +
        '<td class="rechts mono">' + esc(String(e.anzahlErkannt)) + '</td>' +
        '<td class="mono">' + br + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }

  m.innerHTML = html + '</section>';
  if (a.status === 'FESTGESTELLT') {
    m.querySelectorAll('input[type=file],#buAdd,#umbAdd,#buFest,#buUebernehmen,#ebUebernehmen').forEach(el => { el.disabled = true; });
  }
  Bereiche.binden(m, bereich, function (id) { bereich = id; });
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };
  bindeJournal(m, a.buchungen);
  var buVorl = m.querySelector('#buVorlage'), aktiveVorlage = null;
  function waehleVorlage(v) {
    aktiveVorlage = v && v.wiederkehrend ? v : null;
    if (buVorl) buVorl.value = aktiveVorlage ? String(vorlagen.indexOf(v)) : '';
  }
  bindBookingSearch(m,a,waehleKonto,waehleVorlage);
  for (const kind of ['journal','accounts']) {
    const btn = m.querySelector('#'+kind+'Print');
    if (btn) btn.onclick = () => showBookingReportDialog(a,kind,kontoDropdown);
  }
  barrierefrei();

  // Tastatur-Workflow in der Buchungs-Maske:
  //   Enter         -> zum nächsten Feld der Eingabe-Kette
  //   Shift+Enter   -> Buchung sofort hinzufügen (überspringt die Kette)
  //   Esc          -> Formularfelder leeren (Datum bleibt)
  (function () {
    var kette = ['buDatum', 'buBetrag', 'buText', 'buSoll', 'buHaben','buBelegNr','buBelegPos'].filter(function(id){return !!document.getElementById(id);});
    kette.forEach(function (id, idx) {
      var el = document.getElementById(id);
      if (!el) return;
      el.onkeydown = function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (e.shiftKey) { document.getElementById('buAdd').click(); return; }
          var n = kette[idx + 1];
          if (n) {
            var nx = document.getElementById(n);
            if (nx) { try { nx.focus(); if (nx.select) nx.select(); } catch (ex) {} }
          } else {
            document.getElementById('buAdd').click();
          }
        } else if (e.key === 'Escape') {
          // Esc im Formular leert die Eingaben (Datum bleibt erhalten)
          waehleVorlage(null);
          ['buBetrag', 'buText','buBelegNr','buBelegPos','buBeleg'].forEach(function (k) {
            var x = document.getElementById(k); if (x) x.value = '';
          });
          var fokus = document.getElementById('buBetrag');
          if (fokus) fokus.focus();
        }
      };
    });
  })();

  // Autocomplete: Vorschläge aus dem eigenen Journal beim Tippen des Buchungstexts.
  var buText = m.querySelector('#buText');
  var buHint = m.querySelector('#buAutoHint');
  function renderAutoHint() {
    if (!buText || !buHint) return;
    var t = buText.value;
    var sV = Autocomplete.vorschlaege(t, a.buchungen, { feld: 'soll', k: 3 });
    var hV = Autocomplete.vorschlaege(t, a.buchungen, { feld: 'haben', k: 3 });
    if (!sV.length && !hV.length) { buHint.style.display = 'none'; buHint.innerHTML = ''; return; }
    function chip(v, feld) {
      var k = SKR04.kontoFinden(v.konto);
      return '<span class="btn btn-sm" data-acfeld="' + feld + '" data-ackonto="' + esc(v.konto) +
        '">' + esc(v.konto) + (k ? ' &middot; ' + esc(k.name) : '') +
        ' &middot; ' + v.score + '&times;</span> ';
    }
    var h = '<b>Aus dem Journal:</b> ';
    if (sV.length) h += 'Soll → ' + sV.map(function (v) { return chip(v, 'buSoll'); }).join('');
    if (hV.length) h += ' &nbsp; Haben → ' + hV.map(function (v) { return chip(v, 'buHaben'); }).join('');
    buHint.innerHTML = h;
    buHint.style.display = '';
    buHint.querySelectorAll('[data-ackonto]').forEach(function (el) {
      el.onclick = function () {
        var sel = document.getElementById(el.dataset.acfeld);
        waehleKonto(sel, el.dataset.ackonto);
      };
    });
  }
  if (buText) buText.oninput = renderAutoHint;

  m.querySelector('#buAdd').onclick = function () {
    var betrag = leseBetrag('buBetrag');
    if (betrag === null) return;
    var b = {
      id: 'B-' + Date.now(),
      datum: document.getElementById('buDatum').value,
      betrag: betrag,
      text: document.getElementById('buText').value,
      soll: document.getElementById('buSoll').value,
      haben: document.getElementById('buHaben').value
    };
    if (!readReceipt(m, 'bu', b)) return;
    var vorlage = aktiveVorlage;
    var weiter = function () {
      if (a !== S.aktiv || S.view !== 'buchhaltung' || mandantLaedt || speicherungLaeuft) {
        hinweisToast('Die Ansicht hat sich geändert. Bitte prüfe die Buchung und versuche es erneut.');
        return;
      }
      if (!inYear(a,b.datum)) return alert('Buchungsdatum außerhalb des Geschäftsjahres.');
      var pr = BuchungsPruefung.pruefe(b, {
        beginn: a.gjVon, stichtag: a.stichtag, erlaubeEbk: false
      });
      if (!pr.ok) { alert('Buchung nicht plausibel:\n• ' + pr.fehler.join('\n• ')); return; }
      if (pr.warnungen.length) {
        if (!confirm('Hinweise zur Buchung:\n• ' + pr.warnungen.join('\n• ') +
          '\n\nTrotzdem buchen?')) return;
      }
      a.buchungen.push(b);
      if (vorlage && vorlage.wiederkehrend) {
        var index = S.unternehmen.eigeneVorlagen.indexOf(vorlage);
        if (!offeneVorlagen.has(a)) offeneVorlagen.set(a, new Map());
        offeneVorlagen.get(a).set(b.id, { index: index, name: vorlage.name });
      }
      a.letztesErfassungsdatum = b.datum;
      speichereStill(function () { renderBuchhaltung(m); });
    };
    var belegInput = document.getElementById('buBeleg');
    var belegFile = belegInput && belegInput.files && belegInput.files[0];
    if (!belegFile) { weiter(); return; }
    var rd = new FileReader();
    rd.onload = function () {
      var bytes = new Uint8Array(rd.result);
      Belege.sha256Hex(bytes).then(function (hash) {
        b.beleg = {
          name: belegFile.name,
          sha256: hash,
          groesseBytes: belegFile.size,
          eingelesenAm: new Date().toISOString()
        };
        weiter();
      }).catch(function (e) {
        alert('Beleg-Hash konnte nicht berechnet werden: ' + e.message);
      });
    };
    rd.onerror = function () { alert('Belegdatei konnte nicht gelesen werden.'); };
    rd.readAsArrayBuffer(belegFile);
  };

  /* Geführte Umbuchung: erzeugt aus von/nach/Betrag die korrekte(n) Buchung(en) */
  var umbAddBtn = m.querySelector('#umbAdd');
  if (umbAddBtn) umbAddBtn.onclick = function () {
    var r = Umbuchung.buchungen({
      von: document.getElementById('umbVon').value,
      nach: document.getElementById('umbNach').value,
      betrag: document.getElementById('umbBetrag').value,
      datum: document.getElementById('umbDatum').value,
      text: document.getElementById('umbText').value,
      ueberTransit: document.getElementById('umbTransit').checked,
      stamp: Date.now()
    });
    if (!r.ok) { alert('Umbuchung nicht möglich:\n• ' + r.fehler.join('\n• ')); return; }
    // Jede erzeugte Buchung zusätzlich gegen die normale Buchungsprüfung laufen lassen.
    var hinweise = [];
    for (var i = 0; i < r.buchungen.length; i++) {
      if (!inYear(a,r.buchungen[i].datum)) return alert('Buchungsdatum außerhalb des Geschäftsjahres.');
      var pr = BuchungsPruefung.pruefe(r.buchungen[i], {
        beginn: a.gjVon, stichtag: a.stichtag, erlaubeEbk: false
      });
      if (!pr.ok) { alert('Umbuchung nicht plausibel:\n• ' + pr.fehler.join('\n• ')); return; }
      pr.warnungen.forEach(function (w) { if (hinweise.indexOf(w) < 0) hinweise.push(w); });
    }
    if (hinweise.length && !confirm('Hinweise zur Umbuchung:\n• ' + hinweise.join('\n• ') +
      '\n\nTrotzdem buchen?')) return;
    a.buchungen.push.apply(a.buchungen, r.buchungen);
    speichereStill(function () {
      hinweisToast(r.buchungen.length === 2
        ? 'Umbuchung über Geldtransit gebucht (2 Sätze).' : 'Umbuchung gebucht.');
      renderBuchhaltung(m);
    });
  };
  function removeRows(targets, bulk) {
    if (a !== S.aktiv || speicherungLaeuft || Store.saving() || a.status === 'FESTGESTELLT') return;
    const result = BookingUtils.deleteBookings(a.buchungen, targets.filter(b => canDelete(a,b)));
    if (!result.removed.length) return;
    const b = result.removed[0];
    const label = bulk ? result.removed.length + ' offene Buchungen' :
      'Offene Buchung „' + (b.text || b.id) + '“ über ' + journalGeld(b.betrag) + ' € (' + b.soll + ' an ' + b.haben + ')';
    if (!confirm(label + ' löschen?')) return;
    a.buchungen = result.bookings;
    a.protokoll.push({ zeit:new Date().toISOString(), text:label + ' gelöscht' });
    if (result.removed.some(r=>r.id===BuEditId)) BuEditId = null;
    speichereStill(() => renderBuchhaltung(m));
  }
  m.querySelectorAll('[data-del]').forEach(el => {
    el.onclick = () => removeRows([a.buchungen[Number(el.dataset.del)]], false);
  });
  const bulk = m.querySelector('#buDeleteAll');
  if (bulk) bulk.onclick = () => removeRows(a.buchungen, true);
  /* Offene Buchung bearbeiten (GitHub #1): Konten, Betrag, Text, Datum direkt im
   * Journal ändern statt löschen und neu erfassen. Festgeschriebene bleiben gesperrt. */
  m.querySelectorAll('[data-bu-edit]').forEach(function (el) {
    el.onclick = function () { BuEditId = el.dataset.buEdit; renderBuchhaltung(m); };
  });
  var bueOk = m.querySelector('#bueOk');
  if (bueOk) {
    var bueAbbruch = function () { BuEditId = null; renderBuchhaltung(m); };
    bueOk.onclick = function () {
      var idx = -1;
      a.buchungen.forEach(function (b, i) { if (b.id === BuEditId) idx = i; });
      if (idx < 0) { bueAbbruch(); return; }
      var alt = a.buchungen[idx];
      var felder = {
        datum: document.getElementById('bueDatum').value,
        text: document.getElementById('bueText').value
      };
      if (alt.stornoVon) {
        const original = a.buchungen.find(b => b.id === alt.stornoVon);
        if (!original || felder.datum < original.datum) return alert('Stornodatum und Originalbuchung prüfen.');
      }
      if (!alt.stornoVon) {
        if (!readReceipt(m, 'bue', felder)) return;
        felder.soll = document.getElementById('bueSoll').value;
        felder.haben = document.getElementById('bueHaben').value;
        felder.betrag = document.getElementById('bueBetrag').value;
      }
      if (!inYear(a,felder.datum)) return alert('Buchungsdatum außerhalb des Geschäftsjahres.');
      var r = BuchungsPruefung.bearbeite(alt, felder,
        { beginn: a.gjVon, stichtag: a.stichtag });
      if (!r.ok) { alert('Änderung nicht möglich:\n• ' + r.fehler.join('\n• ')); return; }
      if (!r.aenderungen.length) { bueAbbruch(); return; }
      if (r.warnungen.length) {
        if (!confirm('Hinweise zur Buchung:\n• ' + r.warnungen.join('\n• ') +
          '\n\nTrotzdem speichern?')) return;
      }
      a.buchungen[idx] = r.buchung;
      var feldName = { belegnummer:'Belegnummer', belegposition:'Belegposition', datum: 'Datum', betrag: 'Betrag', text: 'Text', soll: 'Soll', haben: 'Haben' };
      a.protokoll.push({ zeit: new Date().toISOString(),
        text: 'Buchung „' + (alt.text || alt.id) + '" geändert: ' +
          r.aenderungen.map(function (x) {
            var w = function (v) {
              if (x.feld === 'betrag') return journalGeld(v);
              if (x.feld === 'datum') return datumDe(v);
              if (x.feld === 'text') return '„' + (v || '') + '"';
              return v || '–';
            };
            return feldName[x.feld] + ' ' + w(x.alt) + ' → ' + w(x.neu);
          }).join(', ') });
      BuEditId = null;
      speichereStill(function () {
        hinweisToast('Buchung geändert.');
        renderBuchhaltung(m);
      });
    };
    m.querySelector('#bueAbbruch').onclick = bueAbbruch;
    ['bueDatum', 'bueText', 'bueSoll', 'bueHaben', 'bueBetrag'].forEach(function (id) {
      var x = document.getElementById(id);
      if (!x) return;
      x.onkeydown = function (e) {
        if (e.key === 'Enter') { e.preventDefault(); bueOk.click(); }
        else if (e.key === 'Escape') { e.preventDefault(); bueAbbruch(); }
      };
    });
    var bueFokus = document.getElementById('bueText');
    if (bueFokus) { try { bueFokus.focus(); } catch (ex) {} }
  }
  var regelAdd = m.querySelector('#regelAdd');
  if (regelAdd) regelAdd.onclick = function () {
    var muster = document.getElementById('regelMuster').value.trim();
    if (!muster) { alert('Bitte einen Suchbegriff eingeben.'); return; }
    if (!S.unternehmen) { alert('Bitte zuerst die Unternehmensdaten anlegen.'); return; }
    S.unternehmen.kontierungsregeln = S.unternehmen.kontierungsregeln || [];
    S.unternehmen.kontierungsregeln.push({ muster: muster,
      konto: document.getElementById('regelKonto').value });
    Store.speichereUnternehmen(S.unternehmen).then(function (g) {
      if (g && !g.fehler) S.unternehmen = g;
      hinweisToast('Kontierungsregel hinzugefügt.');
      renderBuchhaltung(m);
    });
  };
  bindAccounts(m, a, () => renderBuchhaltung(m));
  m.querySelectorAll('[data-regeldel]').forEach(function (el) {
    el.onclick = function () {
      if (!S.unternehmen || !S.unternehmen.kontierungsregeln) return;
      S.unternehmen.kontierungsregeln.splice(parseInt(el.dataset.regeldel, 10), 1);
      Store.speichereUnternehmen(S.unternehmen).then(function (g) {
        if (g && !g.fehler) S.unternehmen = g;
        renderBuchhaltung(m);
      });
    };
  });
  // Hilfsfunktion: Vorlage als Buchungsentwurf ins Formular schreiben
  function uebernehmeVorlage(v) {
    if (!v) return;
    var datumF = document.getElementById('buDatum');
    var datum = (datumF && datumF.value) || a.stichtag || '';
    var b;
    try { b = Vorlagen.anwenden(v, datum); }
    catch {
      waehleVorlage(aktiveVorlage);
      return alert('Bitte den Betrag in der Buchungsvorlage prüfen.');
    }
    var belege = ['buBelegNr', 'buBelegPos', 'buBeleg'];
    var gefuellt = belege.concat(['buBetrag', 'buText', 'buSoll', 'buHaben'])
      .some(id => document.getElementById(id)?.value);
    if (gefuellt && !confirm('Die bisherige Eingabe durch die Vorlage ersetzen? Belegangaben und Dateiauswahl werden geleert.')) {
      waehleVorlage(aktiveVorlage);
      return;
    }
    belege.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('buText').value = b.text || '';
    waehleKonto(document.getElementById('buSoll'), b.soll);
    waehleKonto(document.getElementById('buHaben'), b.haben);
    document.getElementById('buBetrag').value = eingabeWert(b.betrag);
    if (b.datum && datumF) datumF.value = b.datum;
    // Auswahl bis zum Speichern sichtbar und abwählbar lassen.
    waehleVorlage(v);
    m.querySelector('[data-bereich=buchen]').click();
    document.getElementById('buBetrag').focus();
  }

  // Vorlage auf das Erfassungsformular anwenden (Dropdown im Formular)
  if (buVorl) buVorl.onchange = function () {
    var i = parseInt(buVorl.value, 10);
    if (!isFinite(i)) return waehleVorlage(null);
    uebernehmeVorlage(vorlagen[i]);
  };
  // "Übernehmen"-Knopf in der Fälligkeits-Hinweisbox
  m.querySelectorAll('[data-faellig]').forEach(function (el) {
    el.onclick = function () {
      var idx = parseInt(el.dataset.faellig, 10);
      if (!isFinite(idx) || !faelligeListe[idx]) return;
      uebernehmeVorlage(faelligeListe[idx].vorlage);
    };
  });
  var vorlAdd = m.querySelector('#vorlAdd');
  if (vorlAdd) vorlAdd.onclick = function () {
    var v = {
      name: document.getElementById('vorlName').value.trim(),
      text: document.getElementById('vorlText').value.trim(),
      betrag: document.getElementById('vorlBetrag').value.trim(),
      soll: document.getElementById('vorlSoll').value,
      haben: document.getElementById('vorlHaben').value
    };
    if (v.betrag) {
      v.betrag = leseBetrag('vorlBetrag');
      if (v.betrag === null) return;
    }
    var takt = document.getElementById('vorlTakt').value;
    if (takt) v.wiederkehrend = { takt: takt };
    var p = Vorlagen.pruefe(v);
    if (!p.ok) { alert('Vorlage ungültig:\n• ' + p.fehler.join('\n• ')); return; }
    if (!S.unternehmen) { alert('Bitte zuerst die Unternehmensdaten anlegen.'); return; }
    S.unternehmen.eigeneVorlagen = S.unternehmen.eigeneVorlagen || [];
    S.unternehmen.eigeneVorlagen.push(v);
    Store.speichereUnternehmen(S.unternehmen).then(function (g) {
      if (g && !g.fehler) S.unternehmen = g;
      hinweisToast('Vorlage „' + v.name + '" gespeichert.');
      renderBuchhaltung(m);
    });
  };
  m.querySelectorAll('[data-vorldel]').forEach(function (el) {
    el.onclick = function () {
      if (!S.unternehmen || !S.unternehmen.eigeneVorlagen) return;
      var sortL = Vorlagen.sortiert(S.unternehmen.eigeneVorlagen);
      var ziel = sortL[parseInt(el.dataset.vorldel, 10)];
      if (!ziel) return;
      if (!confirm('Vorlage „' + (ziel.name || '') + '" löschen?')) return;
      S.unternehmen.eigeneVorlagen = S.unternehmen.eigeneVorlagen
        .filter(function (x) { return x !== ziel; });
      Store.speichereUnternehmen(S.unternehmen).then(function (g) {
        if (g && !g.fehler) S.unternehmen = g;
        renderBuchhaltung(m);
      });
    };
  });
  var buFest = m.querySelector('#buFest');
  if (buFest) buFest.onclick = function () {
    var ausgabe = receiptOptions();
    var konflikt = a.buchungen.find(b => !b.fest && Store.canSeal(a.id,b.id) && Datev.belegHinweis(b, ausgabe));
    var warnung = konflikt ? Datev.belegHinweis(konflikt, ausgabe) + '\n' : '';
    if (!confirm(warnung + festMoeglich + ' offene Buchung(en) festschreiben? ' +
      'Danach sind sie unveränderlich — Korrekturen nur noch per Stornobuchung.')) return;
    var n = 0;
    a.buchungen.forEach(function (b) {
      if (!b.fest && Store.canSeal(a.id,b.id)) { b.fest = true; b.festAm = new Date().toISOString(); n++; }
    });
    var kopf = Pruefkette.fortschreiben(a.buchungen);
    a.protokoll.push({ zeit: new Date().toISOString(),
      text: n + ' Buchung(en) festgeschrieben — Prüfketten-Hash ' +
        (kopf ? kopf.slice(0, 16) + '…' : '—') });
    speichereStill(function () { renderBuchhaltung(m); });
  };
  var buPruef = m.querySelector('#buPruef');
  if (buPruef) buPruef.onclick = function () {
    var r = Pruefkette.pruefe(a.buchungen);
    var box = m.querySelector('#pruefErgebnis');
    if (!box) return;
    if (r.ok) {
      box.innerHTML = '<div class="box box-gut"><b>Prüfkette intakt</b>' +
        r.anzahl + ' festgeschriebene Buchung(en) sind lückenlos verkettet.' +
        (r.kopf ? ' Ketten-Hash: <code>' + esc(r.kopf.slice(0, 24)) + '…</code>' : '') +
        (r.ohneHash ? ' (' + r.ohneHash + ' ältere Buchung(en) noch ohne Hash — ' +
          'werden bei der nächsten Festschreibung verkettet.)' : '') + '</div>';
    } else if (!r.bruchId) {
      box.innerHTML = '<div class="box box-warn"><b>Prüfkette unvollständig</b> ' + r.ohneHash + ' Buchung(en) ohne ursprünglichen Prüfwert.</div>';
    } else {
      box.innerHTML = '<div class="box box-warn"><b>Prüfkette unterbrochen</b>' +
        'Die festgeschriebene Buchung <code>' + esc(r.bruchId) + '</code> stimmt ' +
        'nicht mehr mit ihrem Prüf-Hash überein — sie wurde nach der Festschreibung ' +
        'verändert. Den ursprünglichen Stand aus einer Sicherung wiederherstellen.</div>';
    }
  };
  m.querySelectorAll('[data-storno]').forEach(function (el) {
    el.onclick = function () {
      var orig = null, k;
      for (k = 0; k < a.buchungen.length; k++) {
        if (a.buchungen[k].id === el.dataset.storno) { orig = a.buchungen[k]; break; }
      }
      if (!orig || orig.storniert) return;
      if (Pruefkette.istStorniert(a.buchungen, orig.id)) {
        alert('Diese Buchung ist bereits storniert.'); return;
      }
      if (istRechnungsbuchung(orig)) {
        alert('Buchungen einer Ausgangsrechnung werden nicht einzeln storniert. ' +
          'Die Korrektur erfolgt über eine Stornorechnung.'); return;
      }
      var tag = prompt('Stornodatum im Geschäftsjahr (JJJJ-MM-TT)',orig.datum);
      if(!tag)return;
      if(tag<orig.datum){alert('Storno vor Originaldatum nicht möglich.');return;}
      if(!importZeilen(a,[{
        id: 'B-' + Date.now(), datum: tag,
        betrag: orig.betrag, text: 'Storno: ' + (orig.text || orig.id),
        soll: orig.haben, haben: orig.soll, stornoVon: orig.id
      }]))return;
      orig.storniert=true;
      a.protokoll.push({ zeit: new Date().toISOString(),
        text: 'Stornobuchung zu „' + (orig.text || orig.id) + '" erstellt' });
      speichereStill(function () { renderBuchhaltung(m); });
    };
  });
  m.querySelector('#buUebernehmen').onclick = function () {
    if (!confirm('Kontensalden in Bilanz und GuV übernehmen?\n\nBereits direkt ' +
      'eingegebene Bilanz- und GuV-Werte dieses Abschlusses werden dabei ' +
      'überschrieben.')) return;
    var w = uebernehmeSalden(a);
    speichereStill(function () {
      hinweisToast('Kontensalden in Bilanz und GuV übernommen.');
      uebernahmeHinweise(w);
      setView('editor');
    });
  };
  var ebQuelle = m.querySelector('#ebQuelle');
  var ebVorschau = m.querySelector('#ebVorschau');
  if (ebQuelle && ebVorschau) {
    var ebVorschauZeigen = function () {
      ebVorschau.innerHTML = '<div class="karte-hint" style="margin-top:10px">Lädt …</div>';
      Store.ladeAbschluss(ebQuelle.value).then(function (q) {
        ebVorschau.innerHTML = eroeffnungsVorschauHtml(q);
      });
    };
    ebVorschauZeigen();
    ebQuelle.onchange = ebVorschauZeigen;
  }
  var ebBtn = m.querySelector('#ebUebernehmen');
  if (ebBtn) ebBtn.onclick = function () {
    eroeffnungUebernehmen(a, m.querySelector('#ebQuelle').value, m);
  };
  var dtv = m.querySelector('#dtvExport');
  if (dtv) dtv.onclick = function () {
    try { var txt = datevExport(a, {
      datevBeraterNr: (m.querySelector('#dtvBerater') || {}).value,
      datevMandantNr: (m.querySelector('#dtvMandant') || {}).value
    }); } catch(e) { fehlerToast(e); return; }
    function herunterladen() {
      ladeDatei(txt, 'EXTF_Buchungsstapel_' + (a.bezeichnung || 'Abschluss')
        .replace(/[^\w]+/g, '_') + '.csv', 'text/csv;charset=utf-8');
    }
    if (a.status === 'FESTGESTELLT') return herunterladen();
    var anzahl = (a.buchungen || []).length;
    Promise.all([Belege.sha256Hex(txt), Belege.sha256Hex(Datev.vergleichsinhalt(txt))]).then(function ([hash, inhaltHash]) {
      var letzter = a.letzterDatevExport;
      var diffText = '';
      if (letzter && letzter.hash) {
        if (letzter.hash === hash || letzter.inhaltHash === inhaltHash) {
          diffText = 'Inhalt identisch zur letzten Ausgabe (' +
            datumDe((letzter.zeit || '').slice(0, 10)) + ').';
        } else if (!letzter.inhaltHash) {
          diffText = 'Kein Inhaltsvergleich mit der früheren Ausgabe möglich. Bitte den letzten Stapel prüfen.';
        } else {
          var dn = anzahl - (letzter.anzahl || 0);
          diffText = 'Geändert seit letztem Export (' +
            datumDe((letzter.zeit || '').slice(0, 10)) + '): ' +
            (dn === 0 ? 'gleiche Anzahl, geänderter Stapel'
              : (dn > 0 ? '+' + dn : dn) + ' Buchung(en) Differenz') + '.';
        }
      } else {
        diffText = 'Erster DATEV-Export für diesen Abschluss (' + anzahl + (anzahl === 1 ? ' Buchung).' : ' Buchungen).');
      }
      a.letzterDatevExport = { hash: hash, inhaltHash: inhaltHash, anzahl: anzahl, zeit: new Date().toISOString() };
      speichereStill(function () {
        herunterladen();
        hinweisToast(diffText);
      });
    }).catch(herunterladen);
  };
  /* SHA-256 und Dateiname der Importdatei an das Parser-Ergebnis hängen —
   * Grundlage der Wiederholungserkennung im Importprotokoll. */
  function mitDateiHash(parsed, inhalt, datei, weiter) {
    parsed = parsed || {};
    parsed.dateiname = datei && datei.name;
    if (parsed.fehler) { weiter(parsed); return; }
    Belege.sha256Hex(inhalt).then(function (h) { parsed.dateiHash = h; weiter(parsed); },
      function () { weiter(parsed); });
  }
  function importFile(id, read) {
    const input = m.querySelector('#'+id+'Datei'), box = m.querySelector('#'+id+'Vorschau');
    if (!input || !box) return;
    const discard = document.createElement('button');
    discard.className = 'btn';
    discard.dataset.importDiscard = id;
    discard.textContent = 'Importierte Daten verwerfen';
    discard.hidden = true;
    input.after(discard);
    let generation = 0;
    discard.onclick = () => {
      generation++;
      input.value = '';
      box.replaceChildren();
      discard.hidden = true;
    };
    input.onchange = async () => {
      const file = input.files[0], current = ++generation;
      const active = () => input.isConnected && current === generation && a === S.aktiv;
      discard.hidden = !file;
      box.replaceChildren();
      if (!file) return;
      try { await read(file, active, box); }
      catch (err) { if (active()) box.textContent = 'Datei prüfen. ' + err.message; }
    };
  }
  const encoding = m.querySelector('#datevEncoding');
  encoding.onchange = () => m.querySelector('#datevImpDatei').onchange();
  importFile('datevImp', async (file, active) => {
    const original = await file.arrayBuffer();
    const decoded = BookingUtils.decode(original,encoding.value);
    if (!active()) return;
    const parsed = Datev.parse(decoded.text, receiptOptions());
    parsed.encoding = decoded.encoding;
    mitDateiHash(parsed, new Uint8Array(original), file, p => {
      if (active()) datevVorschau(m,a,p,'#datevImpVorschau');
    });
  });
  for (const [id,type,parse] of [['mt940','MT940',Mt940.parse],['camt','CAMT',Importe.parseCamt],['ibkr','IBKR',Importe.parseIbkrFlex]]) {
    importFile(id, async (file,active) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (active()) mitDateiHash(parse(BookingUtils.decodeBank(bytes, id)), bytes, file, p => {
        if (active()) camtVorschau(m,a,p,type,'#'+id+'Vorschau');
      });
    });
  }
  function dateiBasis() {
    return (a.bezeichnung || 'Abschluss').replace(/[^\w]+/g, '_');
  }
  var journalCsvBtn = m.querySelector('#journalCsv');
  if (journalCsvBtn) journalCsvBtn.onclick = function () {
    ladeDatei(JournalExport.csv(a, receiptOptions()), 'Buchungsjournal_' + dateiBasis() + '.csv',
      'text/csv;charset=utf-8');
  };
  var journalJsonBtn = m.querySelector('#journalJson');
  if (journalJsonBtn) journalJsonBtn.onclick = function () {
    ladeDatei(JournalExport.json(a, receiptOptions()), 'Buchungsjournal_' + dateiBasis() + '.json',
      'application/json;charset=utf-8');
  };
  var gdpduBtn = m.querySelector('#gdpduExport');
  if (gdpduBtn) gdpduBtn.onclick = function () {
    const opts = {receiptNumber:true, receiptPosition:true, extended:true};
    var g;
    try { g = Gdpdu.erzeuge(a, S.unternehmen, opts); }
    catch (error) { fehlerToast(error); return; }
    ladeDatei(g.csv, g.csvDateiname, 'text/csv;charset=utf-8');
    setTimeout(function () {
      ladeDatei(g.indexXml, 'index.xml', 'application/xml;charset=utf-8');
    }, 400);
  };
  importFile('er', async (file,active,box) => {
    const pdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    if (pdf) box.textContent = 'PDF wird entpackt …';
    const data = new Uint8Array(await file.arrayBuffer());
    if (!active()) return;
    const [parsed, dateiHash] = await Promise.all([
      pdf ? Importe.parseERechnungPdf(data) : Importe.parseERechnung(new TextDecoder('utf-8',{fatal:true}).decode(data)),
      Belege.sha256Hex(data)
    ]);
    if (active()) eRechnungVorschau(m, a, {...parsed,dateiHash,dateiname:file.name});
  });
}

/* ===========================================================================
 * Eröffnungsbuchungen / Saldenvortrag
 * ---------------------------------------------------------------------------
 * Eine Jahresabschluss-Buchhaltung beginnt nicht bei null: die Bestände der
 * Eröffnungsbilanz (bzw. des Vorjahres) werden zu Jahresbeginn als Eröffnungs-
 * buchungen gegen das Eröffnungsbilanzkonto 9000 übernommen (Bilanzidentität,
 * § 252 Abs. 1 Nr. 1 HGB).
 * ========================================================================= */

/* HGB-Positions-Label (mit Nummer) zu einer Positions-ID. */
function posLabel(id) {
  var n = Positionen.finde(Positionen.AKTIVA, id) ||
          Positionen.finde(Positionen.PASSIVA, id);
  return n ? (n.nr + ' ' + n.label) : id;
}

/* Plant die Eröffnungsbuchungen aus einem Quell-Abschluss: je belegter
 * Bilanzposition eine Buchung gegen das EBK 9000, das gezeichnete Kapital
 * gegen Konto 2900. Liefert zusätzlich den zu übernehmenden Kapitalblock.
 * Reine Planung - schreibt nichts. */
function eroeffnungsPlan(quelle) {
  var plan = [], warn = [];
  var aktiva = (quelle.werte && quelle.werte.aktiva) || {};
  var passiva = (quelle.werte && quelle.werte.passiva) || {};
  var kap = Berechnung.kapitalRechnen(quelle.kapital, quelle.erfassungsmodus);

  function zeile(soll, haben, betrag, text) {
    plan.push({ soll: soll, haben: haben, betrag: Berechnung.cent(betrag), text: text });
  }
  /* Gezeichnetes Kapital (Nennbetrag) -> Konto 2900 */
  if (kap.gezeichnet >= 0.005) {
    zeile('9000', '2900', kap.gezeichnet, 'Eröffnungsbuchung: Gezeichnetes Kapital');
  }
  /* Nicht eingeforderte ausstehende Einlagen -> Konto 2910 (§ 272 Abs. 1 HGB).
   * Ohne diese Buchung würde "Salden übernehmen" später das volle gezeichnete
   * Kapital als eingefordert ansetzen (salden2werte liest 2900/2910) und die
   * Bilanz ginge um die ausstehenden Einlagen nicht auf. */
  if (kap.nichtEingefordert >= 0.005) {
    zeile('2910', '9000', kap.nichtEingefordert,
      'Eröffnungsbuchung: Ausstehende Einlagen, nicht eingefordert');
  }
  /* Eingefordertes, noch nicht eingezahltes Kapital hat im vereinfachten
   * Buchungsmodell kein Standardkonto -> manuell nachbuchen (Hinweis). */
  if (kap.eingefordertOffen >= 0.005) {
    warn.push('Eingefordertes, noch nicht eingezahltes Kapital (' +
      kap.eingefordertOffen.toFixed(2).replace('.', ',') +
      ' EUR) — als Forderung gegen Gesellschafter manuell gegen 9000 buchen');
  }
  /* Aktiv-Positionen: Soll Sachkonto / Haben EBK */
  Object.keys(aktiva).forEach(function (id) {
    var v = Berechnung.cent(aktiva[id]);
    if (Math.abs(v) < 0.005) return;
    var k = SKR04.EB_KONTO[id];
    if (!k) { warn.push(posLabel(id)); return; }
    if (v >= 0) zeile(k, '9000', v, 'Eröffnungsbuchung: ' + posLabel(id));
    else        zeile('9000', k, -v, 'Eröffnungsbuchung: ' + posLabel(id));
  });
  /* Passiv-Positionen: Soll EBK / Haben Sachkonto */
  Object.keys(passiva).forEach(function (id) {
    if (id === 'P.A.I' || id === 'P.A.V') return;   // automatisch berechnet
    var v = Berechnung.cent(passiva[id]);
    if (Math.abs(v) < 0.005) return;
    var k = SKR04.EB_KONTO[id];
    if (!k) { warn.push(posLabel(id)); return; }
    if (v >= 0) zeile('9000', k, v, 'Eröffnungsbuchung: ' + posLabel(id));
    else        zeile(k, '9000', -v, 'Eröffnungsbuchung: ' + posLabel(id));
  });
  /* Jahresergebnis des Quell-Abschlusses: P.A.V steht nie in werte.passiva
   * (wird live aus der GuV gerechnet) und würde sonst beim Vortrag verloren
   * gehen - die Bilanz des neuen Jahres ginge um genau das Vorjahresergebnis
   * nicht auf. Vortrag auf 2970 (Gewinn) bzw. 2978 (Verlust); eine spätere
   * Ausschüttung wird im neuen Jahr gegen 2970 gebucht. */
  if (quelle.art === 'JAHRESABSCHLUSS') {
    var erg = Berechnung.cent(Berechnung.rechneGuv(quelle).jahresergebnis);
    if (erg >= 0.005) {
      zeile('9000', '2970', erg, 'Eröffnungsbuchung: Gewinnvortrag (Jahresergebnis Vorjahr)');
    } else if (erg <= -0.005) {
      zeile('2978', '9000', -erg, 'Eröffnungsbuchung: Verlustvortrag (Jahresergebnis Vorjahr)');
    }
  }
  return { plan: plan, warn: warn, kapital: {
    gezeichnet: kap.gezeichnet, eingezahlt: kap.eingezahlt,
    eingefordertOffen: kap.eingefordertOffen } };
}

/* Karte „Anfangsbestände" in der Buchhaltung eines Jahresabschlusses. */
function eroeffnungsBox(a) {
  var bereits = a.buchungen.filter(function (b) { return b.eroeffnung; });
  var h = '<div class="karte"><div class="karte-kopf"><div>' +
    '<h2>Anfangsbestände &ndash; Eröffnungsbuchungen</h2>' +
    '<div class="karte-hint">Saldenvortrag aus der Eröffnungsbilanz bzw. dem ' +
    'Vorjahr (Bilanzidentität, § 252 Abs. 1 Nr. 1 HGB).</div></div></div>';

  if (bereits.length) {
    h += '<div class="box box-gut"><b>✓ Eröffnungsbuchungen vorhanden</b>' +
      bereits.length + ' Eröffnungsbuchung(en) sind erfasst (im Journal am Text ' +
      '&bdquo;Eröffnungsbuchung: …&ldquo; erkennbar). Zum Neu-Erzeugen diese zuerst ' +
      'löschen &ndash; möglich, solange sie nicht festgeschrieben sind.</div></div>';
    return h;
  }
  h += '<div class="box box-info"><b>Warum?</b>Eine Jahresabschluss-Buchhaltung ' +
    'beginnt nicht bei null. Die Schlussbestände des Vorjahres &ndash; im ersten ' +
    'Jahr die Eröffnungsbilanz &ndash; werden als Eröffnungsbuchungen gegen das ' +
    'Eröffnungsbilanzkonto <b>9000</b> übernommen. Erst darauf baut die laufende ' +
    'Buchhaltung auf, und erst dann geht die Bilanz auf.</div>';

  var quellen = S.abschluesse.filter(function (x) {
    return x.id !== a.id &&
      (x.art === 'EROEFFNUNGSBILANZ' || x.art === 'JAHRESABSCHLUSS');
  });
  if (!quellen.length) {
    h += '<div class="karte-hint">Kein anderer Abschluss vorhanden. Lege zuerst die ' +
      'Eröffnungsbilanz an &ndash; danach lässt sie sich hier übernehmen.</div></div>';
    return h;
  }
  var opts = quellen.map(function (x) {
    return '<option value="' + esc(x.id) + '"' +
      (a.vorjahrId === x.id ? ' selected' : '') + '>' + esc(x.bezeichnung) +
      (x.art === 'EROEFFNUNGSBILANZ' ? ' — Eröffnungsbilanz' : ' — Jahresabschluss') +
      '</option>';
  }).join('');
  h += '<div class="gitter g2">' +
    feldWrap('Quelle', 'Eröffnungsbilanz oder Vorjahres-Abschluss',
      '<select id="ebQuelle">' + opts + '</select>') +
    '<div style="display:flex;align-items:flex-end"><button class="btn btn-pri" ' +
    'id="ebUebernehmen">Anfangsbestände übernehmen</button></div>' +
    '</div><div id="ebVorschau"></div></div>';
  return h;
}

/* Vorschau-HTML der geplanten Eröffnungsbuchungen für eine Quelle. Dient
 * zugleich als Anleitung für die manuelle Erfassung. Erwartet den VOLL
 * geladenen Quell-Abschluss (S.abschluesse enthält nur Kurzinfos). */
function eroeffnungsVorschauHtml(quelle) {
  if (!quelle) {
    return '<div class="karte-hint" style="margin-top:10px">Quelle konnte nicht ' +
      'geladen werden.</div>';
  }
  var res = eroeffnungsPlan(quelle);
  if (!res.plan.length) {
    return '<div class="karte-hint" style="margin-top:10px">Die gewählte Quelle ' +
      'enthält keine übertragbaren Bestände.</div>';
  }
  var h = '<div class="karte-hint" style="margin-top:12px">Geplante Eröffnungs' +
    'buchungen &ndash; vor dem Übernehmen prüfbar, danach im Journal frei anpassbar. ' +
    'Für die manuelle Erfassung: genau diese Sätze gegen Konto 9000 buchen.</div>';
  h += '<table class="liste"><thead><tr><th>Soll</th><th>Haben</th>' +
    '<th class="rechts">Betrag</th><th>Text</th></tr></thead><tbody>';
  res.plan.forEach(function (p) {
    h += '<tr><td class="mono">' + esc(p.soll) + '</td>' +
      '<td class="mono">' + esc(p.haben) + '</td>' +
      '<td class="rechts mono">' + geld(p.betrag) + '</td>' +
      '<td>' + esc(p.text) + '</td></tr>';
  });
  h += '</tbody></table>';
  /* Plausibilität: das EBK 9000 muss nach vollständigem Vortrag aufgehen
   * (Summe Soll = Summe Haben). Eine Differenz heißt: es fehlen Bestände
   * (z. B. nicht übertragbare Positionen) - früh warnen statt später eine
   * unausgeglichene Bilanz zu hinterlassen. */
  var ebkSoll = 0, ebkHaben = 0;
  res.plan.forEach(function (p) {
    if (p.soll === '9000') ebkSoll += p.betrag;
    if (p.haben === '9000') ebkHaben += p.betrag;
  });
  var ebkDiff = Berechnung.cent(ebkSoll - ebkHaben);
  if (Math.abs(ebkDiff) >= 0.01) {
    h += '<div class="box box-warn" style="margin-top:10px"><b>Eröffnungsbilanzkonto ' +
      'geht nicht auf</b>Die geplanten Buchungen lassen auf Konto 9000 eine Differenz ' +
      'von ' + geld(ebkDiff) + ' EUR. Meist fehlen nicht automatisch übertragbare ' +
      'Positionen (siehe unten) &ndash; diese nach der Übernahme manuell gegen 9000 ' +
      'nachbuchen, sonst geht die Bilanz nicht auf.</div>';
  }
  if (res.warn.length) {
    h += '<div class="box box-warn" style="margin-top:10px"><b>Nicht automatisch ' +
      'übertragbar</b>Für diese Positionen gibt es kein Standardkonto &ndash; bitte ' +
      'manuell gegen Konto 9000 buchen: ' + esc(res.warn.join('; ')) + '.</div>';
  }
  return h;
}

/* Erzeugt die Eröffnungsbuchungen aus der gewählten Quelle und übernimmt
 * deren Kapitalblock. Lädt die Quelle zuvor vollständig nach (S.abschluesse
 * enthält nur Kurzinfos ohne werte/kapital). */
function eroeffnungUebernehmen(a, quelleId, m) {
  Store.ladeAbschluss(quelleId).then(function (quelle) {
    if (!quelle) { alert('Quelle konnte nicht geladen werden.'); return; }
    eroeffnungAnwenden(a, quelle, m);
  });
}
function eroeffnungAnwenden(a, quelle, m) {
  var res = eroeffnungsPlan(quelle);
  if (!res.plan.length) {
    alert('Die gewählte Quelle enthält keine übertragbaren Bestände.'); return;
  }
  var txt = res.plan.length + ' Eröffnungsbuchung(en) aus „' +
    (quelle.bezeichnung || 'Quelle') + '" erzeugen?\n\nDie Buchungen werden ins ' +
    'Journal eingefügt und der Kapitalblock dieses Jahresabschlusses wird aus der ' +
    'Quelle übernommen.';
  if (res.warn.length) txt += '\n\nNicht übertragbar: ' + res.warn.join('; ');
  if (!confirm(txt)) return;

  // Datum der Eröffnungsbuchung: Ist die Quelle eine Eröffnungsbilanz, gilt
  // deren Stichtag (der Gründungstag - ggf. unterjährig) und NICHT stur der
  // 01.01.; bei einem Vorjahres-Abschluss als Quelle der Beginn des neuen
  // Geschäftsjahres (a.gjVon).
  var datum = (quelle.art === 'EROEFFNUNGSBILANZ')
    ? (quelle.stichtag || a.gjVon || a.stichtag)
    : (a.gjVon || quelle.stichtag || a.stichtag);
  datum = datum || new Date().toISOString().slice(0, 10);
  var stamp = Date.now();
  res.plan.forEach(function (p, idx) {
    a.buchungen.push({
      id: 'B-EB-' + stamp + '-' + idx,
      datum: datum, betrag: p.betrag, text: p.text,
      soll: p.soll, haben: p.haben, eroeffnung: true
    });
  });
  a.kapital = a.kapital || {};
  a.kapital.gezeichnet = res.kapital.gezeichnet;
  a.kapital.eingezahlt = res.kapital.eingezahlt;
  a.kapital.eingefordertOffen = res.kapital.eingefordertOffen;
  if (!a.vorjahrId) a.vorjahrId = quelle.id;
  a.protokoll.push({ zeit: new Date().toISOString(),
    text: res.plan.length + ' Eröffnungsbuchung(en) aus „' +
      (quelle.bezeichnung || 'Quelle') + '" übernommen' });
  speichereStill(function () {
    hinweisToast('Eröffnungsbuchungen erzeugt. Mit „Salden übernehmen" in die Bilanz.');
    renderBuchhaltung(m);
  });
}
/* IDs aller Buchungen, auf die eine Gegenbuchung (stornoVon) verweist. Wird
 * einmal je Journal-Darstellung gebildet; je Zeile das ganze Journal zu
 * durchsuchen wäre bei großen Journalen quadratisch. */
function stornierteIds(buchungen) {
  var ids = new Set();
  (buchungen || []).forEach(function (b) { if (b && b.stornoVon) ids.add(b.stornoVon); });
  return ids;
}
/* Aktionsspalte einer Journalzeile. storniertIds: Ergebnis von stornierteIds
 * (optional; ohne wird es für diesen Aufruf gebildet). */
function canDelete(a,b) {
  return BookingUtils.canDelete(b) && !Store.protectedRow(a.id,b.id) && !istRechnungsbuchung(b);
}
function journalAktion(a, b, i, storniertIds) {
  var linked = Store.protectedRow(a.id,b.id);
  var weg = storniertIds || stornierteIds(a.buchungen);
  if (a.status === 'FESTGESTELLT') return '<span class="bu-tag">festgestellt</span>';
  if (b.fest || linked || weg.has(b.id)) {
    if (b.storniert || weg.has(b.id)) return '<span class="bu-tag">storniert</span>';
    if (b.stornoVon) return '<span class="bu-tag">Storno</span>';
    if (linked && !istRechnungsbuchung(b)) return '<span class="bu-tag">Im V3-Journal prüfen</span>';
  }
  if (canDelete(a,b)) {
    return '<button class="btn btn-sm" data-bu-edit="' + esc(b.id) + '">bearbeiten</button> ' +
      '<button class="btn btn-sm btn-gefahr" data-del="' + i + '">löschen</button>';
  }
  // Rechnungsbuchungen gehören zusammen (Erlös + USt): Korrektur nur über
  // eine Stornorechnung, kein Einzelstorno einer Zeile.
  if (istRechnungsbuchung(b)) return '<span class="bu-tag" title="Korrektur über eine ' +
    'Stornorechnung in der Faktura">Rechnung</span>';
  return '<button class="btn btn-sm" data-storno="' + esc(b.id) + '">stornieren</button>';
}
/* Buchung aus einer Ausgangsrechnung (Ausgangsrechnung.buchungenAusRechnung). */
function istRechnungsbuchung(b) {
  return /^B-AR-/.test(String((b && b.id) || ''));
}
function kontenSalden(a) {
  return Abschluss.kontenSalden(a);   // shared/kontenabschluss.js (testbar)
}
function saldenliste(a) {
  var s = kontenSalden(a);
  var keys = Object.keys(s).sort();
  if (!keys.length) return '<div class="karte-hint">Noch keine Buchungen.</div>';
  var trends = Journal.monatsTrend(a);
  var h = '<table class="liste"><thead><tr><th>Konto</th><th>Bezeichnung</th>' +
    '<th class="rechts">Soll</th><th class="rechts">Haben</th><th class="rechts">Saldo</th>' +
    '<th>Trend</th></tr></thead><tbody>';
  keys.forEach(function (nr) {
    var k = SKR04.kontoFinden(nr) || { name: 'unbekannt' };
    var saldo = s[nr].soll - s[nr].haben;
    h += '<tr><td class="mono">' + esc(nr) + '</td><td>' + esc(k.name) + '</td>' +
      '<td class="rechts mono">' + geld(s[nr].soll) + '</td>' +
      '<td class="rechts mono">' + geld(s[nr].haben) + '</td>' +
      '<td class="rechts mono">' + geld(saldo) + '</td>' +
      '<td>' + sparkline(trends[nr] || []) + '</td></tr>';
  });
  h += '</tbody></table>';
  return h;
}

/* Inline-SVG-Sparkline. werte = Array von Zahlen. */
function sparkline(werte) {
  if (!werte || werte.length < 2) return '<span class="bu-tag">—</span>';
  var w = 80, h = 18, n = werte.length;
  var min = Math.min.apply(null, werte), max = Math.max.apply(null, werte);
  var range = max - min;
  if (range === 0) range = 1;  // alle Punkte gleich -> flache Linie zentriert
  var pkt = werte.map(function (v, i) {
    var x = (i / (n - 1)) * w;
    var y = h - ((v - min) / range) * h;
    return Math.round(x * 100) / 100 + ',' + Math.round(y * 100) / 100;
  }).join(' ');
  var last = werte[werte.length - 1], first = werte[0];
  var farbe = last > first ? '#5dc98f' : last < first ? '#c14545' : '#7c91a0';
  return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h +
    '" style="vertical-align:middle"><polyline points="' + pkt +
    '" fill="none" stroke="' + farbe + '" stroke-width="1.5" /></svg>';
}
function uebernehmeSalden(a) {
  // Reine Aggregation in shared/kontenabschluss.js (testbar). Vorzeichenrichtig,
  // damit Kontra-Konten (Skonti/Erlösschmälerungen) ihre Kategorie korrekt mindern;
  // Kapitalblock aus 2900/2910, Umgliederung negativer Konten.
  return Abschluss.uebernehmen(a);
}
/* Meldet Umgliederungen und verbleibende negative Posten nach „Salden übernehmen". */
function uebernahmeHinweise(w) {
  var t = [];
  if (w && w.fehler && w.fehler.length) t.push('Fehler:\n' + w.fehler.join('\n'));
  if (w && w.umgliederungen && w.umgliederungen.length) t.push('Umgegliedert:\n' + w.umgliederungen.join('\n'));
  if (t.length) alert('Kontensalden übernommen.\n\n' + t.join('\n\n'));
}

return { kontenSalden: kontenSalden, uebernehmeSalden: uebernehmeSalden, uebernahmeHinweise: uebernahmeHinweise,
  journalAktion: journalAktion,
  stornierteIds: stornierteIds,
  render: function (m) {
    BuEditId = null;
    journalFilter = {};
    bereich = 'buchen';
    renderBuchhaltung(m);
  } };
})();
