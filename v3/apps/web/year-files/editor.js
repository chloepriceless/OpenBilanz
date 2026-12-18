/* OpenBilanz · BilanzEditor */
var BilanzEditor = (function () {
'use strict';

var bereich;

/* ===========================================================================
 * EDITOR  (Bilanz + GuV + Kapital + Anhang)
 * ========================================================================= */
/* ---- Erklaerungen zu jeder Position der Eroeffnungsbilanz -------------- */
var ERKLAERUNG = {
  'kapital.gezeichnet': { was: 'Das im Gesellschaftsvertrag festgelegte Stammkapital (Nennbetrag). Bei der GmbH mindestens 25.000 € (§ 5 GmbHG).', beispiel: '25.000 € bei einer Standard-GmbH.' },
  'kapital.eingezahlt': { was: 'Der Teil des Stammkapitals, der schon auf das Geschäftskonto eingezahlt ist. Bei GmbH-Bargründung vor Anmeldung mindestens 25 % je Anteil und insgesamt mindestens 12.500 € einzahlen (§ 7 GmbHG). Für die UG gilt Volleinzahlung (§ 5a GmbHG).', beispiel: '12.500 € — die Hälfte zur Gründung eingezahlt.' },
  'kapital.eingefordertOffen': { was: 'Betrag, den die GmbH von den Gesellschaftern bereits angefordert hat, der aber noch nicht auf dem Konto ist. Erscheint als Forderung auf der Aktivseite.', beispiel: 'Meist 0 € — der Rest wird oft erst später eingefordert.' },
  'A':   { was: 'Alles, was dauerhaft dem Geschäftsbetrieb dient (länger als ein Jahr).', beispiel: 'Gebäude, Maschinen, Firmen-Pkw, langfristige Beteiligungen.' },
  'A.I': { was: 'Nicht-körperliche Werte: gekaufte Software, Lizenzen, Patente, ein entgeltlich erworbener Firmenwert.', beispiel: 'Eine als Sacheinlage eingebrachte Software-Lizenz, 4.000 €. Bei reiner Bargründung: 0 €.' },
  'A.II':{ was: 'Körperliche, dauerhaft genutzte Gegenstände — Grundstücke, Gebäude, Maschinen, Fahrzeuge, Büroausstattung.', beispiel: 'Ein als Sacheinlage eingebrachter Firmen-Pkw, 15.000 €. Bei Bargründung: 0 €.' },
  'A.III':{ was: 'Langfristige Geldanlagen: Beteiligungen an anderen Firmen, Anteile, Wertpapiere zur Daueranlage.', beispiel: 'Eine 30-%-Beteiligung an einer anderen GmbH, 10.000 €.' },
  'B':   { was: 'Vermögen, das nur kurzfristig im Unternehmen ist und sich laufend umschlägt.', beispiel: 'Bankguthaben, Kasse, Warenvorräte, offene Kundenforderungen.' },
  'B.I': { was: 'Roh-, Hilfs- und Betriebsstoffe, Waren, unfertige und fertige Erzeugnisse.', beispiel: 'Ein als Sacheinlage eingebrachtes Warenlager, 5.000 €. Bei Bargründung: 0 €.' },
  'B.II':{ was: 'Geld, das der GmbH zusteht, aber noch nicht da ist (offene Rechnungen, Vorsteuer). Hier erscheint auch eingefordertes, noch nicht eingezahltes Stammkapital.', beispiel: 'Eine neue GmbH hat meist 0 € — es wurde noch nichts geleistet.' },
  'B.III':{ was: 'Kurzfristig gehaltene Wertpapiere (nicht zur Daueranlage bestimmt).', beispiel: 'Bei Gründung in der Regel 0 €.' },
  'B.IV':{ was: 'Bargeld in der Kasse und Guthaben auf den Geschäftskonten — bei einer Bargründung der wichtigste Aktivposten.', beispiel: 'Das auf das Geschäftskonto eingezahlte Stammkapital, z. B. 12.500 €.' },
  'C':   { was: 'Vor dem Stichtag gezahlte Beträge, die wirtschaftlich erst ein späteres Jahr betreffen.', beispiel: 'Im Dezember vorausgezahlte Januar-Miete. Bei Gründung meist 0 €.' },
  'D':   { was: 'Künftige Steuerentlastung aus Unterschieden zwischen Handels- und Steuerbilanz.', beispiel: 'Für eine kleine GmbH selten relevant — meist 0 €.' },
  'E':   { was: 'Sonderposten, wenn Deckungsvermögen (z. B. für Pensionen) verrechnet wird.', beispiel: 'Sehr selten — bei Gründung 0 €.' },
  'P.A': { was: 'Das Kapital, das den Gesellschaftern gehört — bei Gründung im Wesentlichen das Stammkapital.', beispiel: 'Gezeichnetes Kapital 25.000 €.' },
  'P.A.II':{ was: 'Einlagen der Gesellschafter, die über das Stammkapital hinausgehen (Aufgeld, freiwillige Zuzahlungen).', beispiel: 'Bei einer reinen Bargründung zu 25.000 €: 0 €.' },
  'P.A.III':{ was: 'Aus früheren Gewinnen einbehaltene (nicht ausgeschüttete) Beträge.', beispiel: 'Bei Gründung 0 € — es gab noch keinen Gewinn.' },
  'P.A.IV':{ was: 'Ergebnis aus Vorjahren, das weder ausgeschüttet noch in Rücklagen gestellt wurde.', beispiel: 'Bei Gründung 0 €.' },
  'P.B': { was: 'Verpflichtungen, die dem Grund nach feststehen, aber in Höhe oder Zeitpunkt noch ungewiss sind.', beispiel: 'Steuer- oder Pensionsrückstellungen. Bei Gründung meist 0 €.' },
  'P.C': { was: 'Sicher feststehende Schulden gegenüber Dritten — Darlehen, offene Lieferantenrechnungen, Steuerschulden.', beispiel: 'Ein zur Gründung aufgenommenes Bankdarlehen; bei reiner Bargründung: 0 €.' },
  'P.D': { was: 'Vor dem Stichtag erhaltene Beträge, die wirtschaftlich ein späteres Jahr betreffen.', beispiel: 'Bei Gründung meist 0 €.' },
  'P.E': { was: 'Künftige Steuerbelastung aus Unterschieden zwischen Handels- und Steuerbilanz.', beispiel: 'Für kleine GmbH selten — meist 0 €.' }
};
function erklSichtbar() {
  return S.erklaerungen && S.aktiv && S.aktiv.art === 'EROEFFNUNGSBILANZ';
}
function erklRow(id) {
  if (!erklSichtbar() || !ERKLAERUNG[id]) return '';
  var e = ERKLAERUNG[id];
  return '<tr class="erkl-zeile"><td colspan="3"><span class="erkl">' +
    '<b>Gefordert:</b> ' + esc(e.was) + ' <b>Beispiel:</b> ' + esc(e.beispiel) +
    '</span></td></tr>';
}
function erklFeld(key, label) {
  if (!erklSichtbar() || !ERKLAERUNG[key]) return '';
  var e = ERKLAERUNG[key];
  return '<div class="erkl"><b>' + esc(label) + ':</b> ' + esc(e.was) +
    ' <b>Beispiel:</b> ' + esc(e.beispiel) + '</div>';
}

function renderEditor(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  var istEB = a.art === 'EROEFFNUNGSBILANZ';

  var tabs = { daten: 'Eckdaten', bilanz: 'Bilanz' };
  if (!istEB) tabs.guv = 'GuV';
  tabs.anhang = 'Anhang';
  if (!istEB) tabs.vergleich = 'Vorjahr';
  tabs.pruefung = 'Prüfung';
  var html = '<div class="kopf karte-kopf"><div><div class="auftakt">Abschluss bearbeiten</div>' +
    '<h1 id="edTitel">' + esc(a.bezeichnung) + '</h1></div><div class="btn-reihe">' +
    (!istEB ? '<button class="btn" data-v="buchhaltung">' + symbol('journal') + 'Buchhaltung</button>' : '') +
    '<button class="btn" data-v="druck">Druckansicht</button>' +
    '<button class="btn btn-pri" id="edSpeichern">Speichern</button></div></div>' +
    '<div id="statusbox"></div>' + Bereiche.leiste(tabs) + '<section data-panel="daten">';

  if (istEB) {
    html += '<div class="box box-info"><b>Was ist die Eröffnungsbilanz?</b>' +
      'Jede GmbH stellt zu Beginn ihres Geschäftsbetriebs eine Eröffnungsbilanz auf ' +
      '(§ 242 Abs. 1 HGB). Sie zeigt zum Gründungsstichtag, was die GmbH besitzt ' +
      '(Aktiva) und woher das Geld stammt (Passiva) — beide Seiten ergeben denselben ' +
      'Betrag. Bei der typischen Bargründung ist sie kurz: auf der Aktivseite das ' +
      'eingezahlte Stammkapital als Bankguthaben, auf der Passivseite das gezeichnete ' +
      'Kapital. Zu jeder Position findest du unten — wenn „Erklärungen" aktiv ist — ' +
      'was gefordert wird und ein Beispiel.</div>';
  }

  /* Eckdaten */
  html += '<div class="karte"><h2>Eckdaten</h2><div class="gitter g3">';
  html += feldWrap('Bezeichnung', '', '<input data-pfad="bezeichnung" value="' +
    esc(a.bezeichnung) + '">');
  html += feldWrap('Bilanzstichtag', '', '<input type="date" data-pfad="stichtag" value="' +
    esc(a.stichtag) + '">');
  if (!istEB) {
    html += feldWrap('Geschäftsjahr von', '', '<input type="date" data-pfad="gjVon" value="' +
      esc(a.gjVon) + '">');
    html += feldWrap('Geschäftsjahr bis', '', '<input type="date" data-pfad="gjBis" value="' +
      esc(a.gjBis) + '">');
    var vjOpt = '<option value="">– kein Vorjahr –</option>' +
      S.abschluesse.filter(function (x) { return x.id !== a.id; }).map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (a.vorjahrId === x.id ? ' selected' : '') + '>' +
          esc(x.bezeichnung) + '</option>';
      }).join('');
    html += feldWrap('Vorjahres-Abschluss', 'für die Vorjahresspalte (§ 265 Abs. 2 HGB)',
      '<select data-pfad="vorjahrId">' + vjOpt + '</select>');
    html += feldWrap('GuV-Verfahren', '', '<select data-pfad="guvVerfahren">' +
      opt('GKV', 'Gesamtkostenverfahren (§ 275 Abs. 2)', a.guvVerfahren) +
      opt('UKV', 'Umsatzkostenverfahren (§ 275 Abs. 3)', a.guvVerfahren) +
      opt('KLEINST', 'Verkürzt für Kleinstgesellschaften (§ 275 Abs. 5)', a.guvVerfahren) +
      '</select>');
  }
  html += feldWrap('Größenklasse', 'Die Automatik prüft nur ein Jahr. Zwei aufeinanderfolgende Stichtage, Sonderfälle bei Neugründung und Ausschlüsse nach §§ 267, 267a HGB selbst prüfen.', '<select data-pfad="groessenklasse">' +
    opt('KLEINST', 'Kleinstkapitalgesellschaft (§ 267a)', a.groessenklasse) +
    opt('KLEIN', 'kleine Kapitalgesellschaft (§ 267 Abs. 1)', a.groessenklasse) +
    opt('MITTEL', 'mittelgroße Kapitalgesellschaft', a.groessenklasse) +
    opt('GROSS', 'große Kapitalgesellschaft', a.groessenklasse) +
    '</select>');
  html += '</div></div>';

  /* Kapital */
  html += '<div class="karte"><h2>Gezeichnetes Kapital ' +
          '<span class="reg">&middot; § 272 Abs. 1 HGB</span></h2>' +
          '<div class="karte-hint">Bei der GmbH ist das Stammkapital das gezeichnete Kapital. ' +
          'Nicht eingeforderte ausstehende Einlagen werden offen vom gezeichneten Kapital ' +
          'abgesetzt (Nettomethode).</div><div class="gitter g3">';
  html += feldWrap('Gezeichnetes Kapital (Nennbetrag)', 'Stammkapital lt. Vertrag',
    '<input class="zahl" type="text" inputmode="decimal" data-pfad="kapital.gezeichnet" value="' +
    eingabeWert(a.kapital?.gezeichnet) + '">');
  html += feldWrap('davon eingezahlt', 'tatsächlich auf das Konto eingezahlt',
    '<input class="zahl" type="text" inputmode="decimal" data-pfad="kapital.eingezahlt" value="' +
    eingabeWert(a.kapital?.eingezahlt) + '">');
  html += feldWrap('davon eingefordert, aber unbezahlt', 'von der GmbH angefordert, noch offen',
    '<input class="zahl" type="text" inputmode="decimal" data-pfad="kapital.eingefordertOffen" value="' +
    eingabeWert(a.kapital?.eingefordertOffen) + '">');
  html += '</div>' +
    (erklSichtbar() ? '<div class="erkl-box">' +
      erklFeld('kapital.gezeichnet', 'Gezeichnetes Kapital') +
      erklFeld('kapital.eingezahlt', 'davon eingezahlt') +
      erklFeld('kapital.eingefordertOffen', 'davon eingefordert, aber unbezahlt') +
      '</div>' : '') +
    '<table class="pos-tab" style="margin-top:10px">' +
    kapZeile('Gezeichnetes Kapital (Nennbetrag)', 'kapital:gezeichnet') +
    kapZeile('davon eingezahlt', 'kapital:eingezahlt') +
    kapZeile('davon eingefordert, aber noch nicht eingezahlt', 'kapital:eingefordertOffen') +
    kapZeile('davon nicht eingefordert (offen abgesetzt, § 272 Abs. 1 HGB)', 'kapital:nichtEingefordert') +
    kapZeile('= Eingefordertes Kapital (Ausweis Passiva A. I.)', 'kapital:eingefordertesKapital') +
    '</table>' +
    '<div class="box box-info" style="margin-top:10px"><b>Ausstehende Einlagen buchen (SKR04)</b>' +
    'Beispiel GmbH-Gründung: Stammkapital 25.000 €, davon 12.500 € sofort eingezahlt, ' +
    '12.500 € (noch) nicht eingefordert. Buchungssatz:<br>' +
    '<span class="mono">Bank (1800) 12.500 € + Ausstehende Einlagen, nicht eingefordert ' +
    '(2910) 12.500 € &nbsp;an&nbsp; Gezeichnetes Kapital (2900) 25.000 €</span><br>' +
    'Konto <b>2910</b> wird offen vom gezeichneten Kapital abgesetzt (§ 272 Abs. 1 S. 2 HGB) — ' +
    'die Bilanz weist dann nur das eingeforderte Kapital aus. Werden ausstehende Einlagen ' +
    '<b>eingefordert</b>, aber noch nicht eingezahlt, gehören sie stattdessen gesondert unter ' +
    'die Forderungen auf der Aktivseite (§ 272 Abs. 1 S. 3 HGB).</div></div>';

  html += '</section><section data-panel="bilanz">';
  /* Bilanz */
  html += '<div class="karte"><div class="karte-kopf"><div>' +
    '<h2>Bilanz <span class="reg">&middot; § 266 HGB</span></h2>' +
    '<div class="karte-hint">Trage die Beträge je Position ein. Summen und ' +
    'Bilanzgleichung werden automatisch berechnet.</div></div>' +
    (istEB ? '<label class="checkz" style="align-items:center;white-space:nowrap">' +
      '<input type="checkbox" id="chkErkl"' + (S.erklaerungen ? ' checked' : '') +
      '><span>Erklärungen</span></label>' : '') +
    '</div>' +
    '<div class="bilanz-seiten">' +
    '<div><div class="seite-titel">Aktiva</div>' + bilanzSeite('aktiva') + '</div>' +
    '<div><div class="seite-titel">Passiva</div>' + bilanzSeite('passiva') + '</div>' +
    '</div></div>';

  html += '</section><section data-panel="guv">';
  /* GuV */
  if (!istEB) {
    html += '<div class="karte"><h2>Gewinn- und Verlustrechnung ' +
      '<span class="reg">&middot; § 275 HGB</span></h2>' +
      '<div class="karte-hint">Erträge positiv eingeben, Aufwendungen ebenfalls als ' +
      'positive Zahl &ndash; das Vorzeichen ergibt sich aus der Position.</div>' +
      '<div id="guvBox">' + guvTabelle(a) + '</div></div>';
  }

  html += '</section><section data-panel="vergleich">';
  /* Vorjahresvergleich (Diff-View) */
  if (!istEB) {
    html += '<div class="karte" id="vergleichKarte"><h2>Vorjahresvergleich ' +
      '<span class="reg">&middot; § 265 Abs. 2 HGB</span></h2>' +
      '<div class="karte-hint">Δ-Übersicht zwischen Vorjahr und aktuellem Abschluss. ' +
      'Wesentliche Abweichungen sind im Anhang zu erläutern.</div>' +
      '<div id="vergleichBox"><i>Verknüpfe unter „Eckdaten" einen Vorjahres-' +
      'Abschluss, dann erscheint hier die Δ-Tabelle.</i></div></div>';
  }

  html += '</section><section data-panel="pruefung"><div id="pruefMeldungen"></div>';
  /* Closing-Checkliste */
  if (!istEB) {
    var ck = Closing.pruefeJaReadiness(a);
    var offen = ck.filter(function (p) { return p.status === 'offen'; }).length;
    var info  = ck.filter(function (p) { return p.status === 'info'; }).length;
    var ok2   = ck.filter(function (p) { return p.status === 'ok'; }).length;
    html += '<div class="karte"><h2>Abschluss-Checkliste</h2>' +
      '<div class="karte-hint">Erinnerungsstütze vor der Feststellung: ' +
      ok2 + ' erledigt, ' + offen + ' offen, ' + info + ' zur Prüfung.</div>' +
      '<table class="liste"><tbody>';
    ck.forEach(function (p, i) {
      var farbe = p.status === 'ok'    ? '#5dc98f'
                : p.status === 'offen' ? '#c14545'
                : '#7c91a0';
      var ic = p.status === 'ok' ? '✓' : p.status === 'offen' ? '!' : '?';
      var dot = '<span style="display:inline-block;width:18px;height:18px;border-radius:50%;' +
        'background:' + farbe + ';color:#fff;text-align:center;line-height:18px;font-size:11px;' +
        'font-weight:600;margin-right:6px">' + ic + '</span>';
      var sprung = p.sprung
        ? ' <button class="btn btn-sm" data-csprung="' + esc(p.sprung.view) + '">Öffnen</button>'
        : '';
      html += '<tr><td>' + dot + '<b>' + esc(p.titel) + '</b>' +
        (p.paragraph ? ' <span class="reg">· ' + esc(p.paragraph) + '</span>' : '') +
        '<div class="karte-hint" style="margin-top:2px">' + esc(p.detail) + '</div></td>' +
        '<td class="rechts">' + sprung + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }

  html += '</section><section data-panel="anhang">';
  /* Anhang */
  html += anhangKarte(a);

  m.innerHTML = html + '</section>';
  Bereiche.binden(m, bereich, function (id) { bereich = id; });
  bindeEditor(m);
  if (a.status === 'FESTGESTELLT') m.querySelectorAll('[data-pfad],[data-pos],#edSpeichern').forEach(el => { el.disabled = true; });
  m.querySelectorAll('[data-csprung]').forEach(function (el) {
    el.onclick = function () {
      var ziel = el.dataset.csprung;
      if (ziel === 'editor') {
        var bilanz = m.querySelector('[data-bereich=bilanz]');
        bilanz.click();
        bilanz.focus();
      } else mitSpeichern(function () { setView(ziel); });
    };
  });
  aktualisiereStatus();
}
function opt(v, label, akt) {
  return '<option value="' + v + '"' + (akt === v ? ' selected' : '') + '>' + label + '</option>';
}
function kapZeile(label, zelle) {
  return '<tr class="zeile-R"><td class="p-lbl">' + label + '</td>' +
    '<td class="p-wert"><span class="wert-ro" data-zelle="' + zelle + '">0,00</span></td></tr>';
}

/* ---- Bilanzseite rendern ---------------------------------------------- */
function bilanzSeite(seite) {
  var baum = seite === 'aktiva' ? Positionen.AKTIVA : Positionen.PASSIVA;
  var rows = [];
  baum.forEach(function (b) {
    if (b.kinder && b.kinder.length) {
      rows.push(zeileSum(b, seite));
      b.kinder.forEach(function (k) {
        if (seite === 'passiva' && k.id === 'P.A.I') {
          rows.push(kapitalAusweisZeilen(k));     // § 272 Abs. 1 HGB: offener Nettoausweis
        } else {
          rows.push(b.auto || k.auto ? zeileAuto(k, seite) : zeileInput(k, seite));
          if (seite === 'aktiva' && k.id === 'B.II') rows.push(hinweisBII());
        }
      });
    } else if (b.auto) {
      rows.push(zeileAuto(b, seite));
    } else {
      rows.push(zeileInput(b, seite));
    }
  });
  rows.push('<tr class="zeile-summe"><td class="p-nr"></td><td class="p-lbl">' +
    (seite === 'aktiva' ? 'Summe Aktiva' : 'Summe Passiva') + '</td>' +
    '<td class="p-wert"><span class="wert-ro" data-zelle="' +
    (seite === 'aktiva' ? 'summeAktiva' : 'summePassiva') + '">0,00</span></td></tr>');
  return '<table class="pos-tab">' + rows.join('') + '</table>';
}
function zeileSum(node, seite) {
  return '<tr class="zeile-B"><td class="p-nr">' + node.nr + '</td>' +
    '<td class="p-lbl">' + esc(node.label) + '</td>' +
    '<td class="p-wert"><span class="wert-ro" data-zelle="' + seite + ':' + node.id +
    '">0,00</span></td></tr>' + erklRow(node.id);
}
function positionsWert(wert) {
  return wert === 0 ? '0' : esc(eingabeWert(wert));
}
function zeileInput(node, seite) {
  var cls = node.typ === 'B' ? 'zeile-B' : (node.typ === 'R' ? 'zeile-R' : 'zeile-N');
  var v = ((S.aktiv.werte && S.aktiv.werte[seite]) || {})[node.id];
  return '<tr class="' + cls + '"><td class="p-nr">' + node.nr + '</td>' +
    '<td class="p-lbl">' + esc(node.label) + '</td>' +
    '<td class="p-wert"><input class="zahl" type="text" inputmode="decimal" ' +
    'aria-label="' + esc(node.label) + '" data-werte="' + seite + '" data-pos="' + node.id + '" value="' + positionsWert(v) +
    '"></td></tr>' + erklRow(node.id);
}
function zeileAuto(node, seite) {
  return '<tr class="zeile-auto"><td class="p-nr">' + node.nr + '</td>' +
    '<td class="p-lbl">' + esc(node.label) + autoHinweis(node.id) + '</td>' +
    '<td class="p-wert"><span class="wert-ro" data-zelle="' + seite + ':' + node.id +
    '">0,00</span></td></tr>' + erklRow(node.id);
}
/* § 272 Abs. 1 HGB — Gezeichnetes Kapital mit offener Absetzung der nicht
 * eingeforderten ausstehenden Einlagen. Nettomethode: Nennbetrag, davon offen
 * abgesetzt die nicht eingeforderten Einlagen, Restgröße = eingefordertes Kapital
 * (Hauptspalte = der Betrag, der in die EK-Summe einfließt). Sind alle Einlagen
 * eingefordert (nichtEingefordert == 0), genügt die normale Einzelzeile. */
function kapitalAusweisZeilen(node) {
  var kap = Berechnung.kapitalRechnen((S.aktiv && S.aktiv.kapital) || {},
    S.aktiv && S.aktiv.erfassungsmodus);
  if (kap.nichtEingefordert <= 0) return zeileAuto(node, 'passiva');
  return '<tr class="zeile-R"><td class="p-nr">' + node.nr + '</td>' +
    '<td class="p-lbl">' + esc(node.label) + '</td>' +
    '<td class="p-wert"><span class="wert-ro" data-zelle="kapital:gezeichnet">0,00</span></td></tr>' +
    '<tr class="zeile-N"><td class="p-nr"></td>' +
    '<td class="p-lbl"><span class="sub">abzüglich nicht eingeforderte ausstehende Einlagen</span></td>' +
    '<td class="p-wert"><span class="wert-ro" data-zelle="kapital:nichtEingefordertNeg">0,00</span></td></tr>' +
    '<tr class="zeile-R"><td class="p-nr"></td>' +
    '<td class="p-lbl">Eingefordertes Kapital <span class="reg">&middot; § 272 Abs. 1 HGB</span></td>' +
    '<td class="p-wert"><span class="wert-ro" data-zelle="kapital:eingefordertesKapital">0,00</span></td></tr>' +
    '<tr class="zeile-N"><td class="p-nr"></td>' +
    '<td class="p-lbl"><span class="sub">davon eingezahlt</span></td>' +
    '<td class="p-wert"><span class="wert-ro" data-zelle="kapital:eingezahlt">0,00</span></td></tr>' +
    (kap.eingefordertOffen > 0
      ? '<tr class="zeile-N"><td class="p-nr"></td>' +
        '<td class="p-lbl"><span class="sub">davon eingefordert, noch nicht eingezahlt ' +
        '<span class="reg">&middot; § 272 Abs. 1 S. 3 HGB</span></span></td>' +
        '<td class="p-wert"><span class="wert-ro" data-zelle="kapital:eingefordertOffen">0,00</span></td></tr>'
      : '') +
    erklRow(node.id);
}
function autoHinweis(id) {
  if (id === 'P.A.I') return ' <span class="sub">(aus Kapitalangaben)</span>';
  if (id === 'P.A.V') return ' <span class="sub">(aus der GuV)</span>';
  if (id === 'F')     return ' <span class="sub">(§ 268 Abs. 3 HGB)</span>';
  return '';
}
function hinweisBII() {
  return '<tr><td colspan="3" class="mini-hint" id="hintBII"></td></tr>';
}

/* ---- GuV-Tabelle ------------------------------------------------------- */
function guvTabelle(a) {
  var schema = Positionen.guvSchema(a.guvVerfahren);
  var rows = schema.map(function (p) {
    var berechnet = !!p.formel;
    var cls = 'zeile-' + (p.art === 'Z' ? 'Z' : p.art === 'S' ? 'S' : 'N') +
              (p.art === 'A' ? ' art-A' : '');
    var wertZelle = berechnet
      ? '<span class="wert-ro" data-zelle="guv:' + p.id + '">0,00</span>'
      : '<input class="zahl" type="text" inputmode="decimal" aria-label="' + esc(p.label) + '" data-werte="guv" data-pos="' +
        p.id + '" value="' + positionsWert(a.werte?.guv?.[p.id]) + '">';
    return '<tr class="' + cls + '"><td class="g-nr">' + p.nr + '</td>' +
      '<td class="g-lbl">' + esc(p.label) + '</td>' +
      '<td class="g-wert">' + wertZelle + '</td></tr>';
  });
  return '<table class="pos-tab guv-tab">' + rows.join('') + '</table>';
}

/* ---- Anhang ------------------------------------------------------------ */
function anhangKarte(a) {
  var kleinst = a.groessenklasse === 'KLEINST';
  var h = '<div class="karte"><h2>Anhang' + (a.art === 'EROEFFNUNGSBILANZ'
    ? ' / Erläuterungen' : '') + ' <span class="reg">&middot; §§ 284 ff. HGB</span></h2>';
  if (kleinst) {
    h += '<div class="box box-info" style="margin-bottom:12px"><b>Kleinstkapitalgesellschaft</b>' +
      'Sie dürfen auf einen Anhang verzichten (§ 264 Abs. 1 Satz 5 HGB), wenn die ' +
      'folgenden Angaben unter der Bilanz gemacht werden. Genau das macht die Druckansicht.</div>';
  }
  h += '<div class="gitter">';
  if (!kleinst) {
    h += feldWrap('Bilanzierungs- und Bewertungsmethoden', '§ 284 Abs. 2 Nr. 1 HGB',
      '<textarea data-pfad="anhang.methoden">' + esc(a.anhang?.methoden || '') + '</textarea>');
  }
  h += '<div class="gitter g2">' +
    feldWrap('Durchschnittliche Zahl der Arbeitnehmer', '§ 285 Nr. 7 HGB',
      '<input type="number" data-pfad="anhang.arbeitnehmer" value="' +
      esc(a.anhang?.arbeitnehmer || '') + '">') +
    feldWrap('Verbindlichkeiten mit Restlaufzeit > 5 Jahre (EUR)', '§ 285 Nr. 1 HGB',
      '<input data-pfad="anhang.restlaufzeit5" value="' + esc(a.anhang?.restlaufzeit5 || '') + '">') +
    '</div>';
  h += feldWrap('Haftungsverhältnisse', '§ 251 / § 268 Abs. 7 HGB',
    '<textarea data-pfad="anhang.haftungsverhaeltnisse">' +
    esc(a.anhang?.haftungsverhaeltnisse || '') + '</textarea>');
  h += feldWrap('Vorschüsse / Kredite an die Geschäftsführung', '§ 285 Nr. 9 Buchst. c HGB',
    '<textarea data-pfad="anhang.organkredite">' + esc(a.anhang?.organkredite || '') + '</textarea>');
  if (a.art === 'JAHRESABSCHLUSS') {
    h += feldWrap('Vorschlag zur Ergebnisverwendung', 'Verwendung des Jahresergebnisses',
      '<textarea data-pfad="anhang.ergebnisverwendung">' +
      esc(a.anhang?.ergebnisverwendung || '') + '</textarea>');
  }
  h += feldWrap('Sonstige Angaben', 'optional',
    '<textarea data-pfad="anhang.sonstiges">' + esc(a.anhang?.sonstiges || '') + '</textarea>');
  h += '</div></div>';
  return h;
}

/* ---- Editor: Ereignisse ------------------------------------------------ */
function bindeEditor(m) {
  m.querySelectorAll('[data-z]').forEach(function (el) {
    el.onclick = function () { mitSpeichern(function () { setView(el.dataset.z); }); };
  });
  m.querySelectorAll('[data-v]').forEach(function (el) {
    el.onclick = function () { mitSpeichern(function () { setView(el.dataset.v); }); };
  });
  var sp = m.querySelector('#edSpeichern');
  if (sp) sp.onclick = function () {
    speichereStill(function () { hinweisToast('Abschluss gespeichert.'); });
  };
  var ce = m.querySelector('#chkErkl');
  if (ce) ce.onchange = function () { S.erklaerungen = ce.checked; renderEditor(m); };
  // Bilanz-/GuV-Positionswerte (IDs enthalten Punkte -> eigene Behandlung)
  m.querySelectorAll('[data-pos]').forEach(function (el) {
    el.addEventListener('input', function () {
      var b = el.dataset.werte;
      if (!S.aktiv.werte) S.aktiv.werte = {};
      if (!S.aktiv.werte[b]) S.aktiv.werte[b] = {};
      if (el.value.trim() === '') delete S.aktiv.werte[b][el.dataset.pos];
      else S.aktiv.werte[b][el.dataset.pos] = Berechnung.num(el.value);
      aktualisiereStatus();
    });
  });
  // Übrige Felder
  m.querySelectorAll('[data-pfad]').forEach(function (el) {
    var ev = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, function () {
      var p = el.dataset.pfad, v = el.value;
      if (el.classList.contains('zahl') || el.type === 'number') v = Berechnung.num(v);
      setNested(S.aktiv, p, v);
      if (p === 'bezeichnung') m.querySelector('#edTitel').textContent = v;
      // Direkteingabe der Kapitalangaben -> zurück in den Eingabe-Modus, damit die
      // §272-Ableitung greift und ein zuvor gebuchtes 2910 nicht stale weiterwirkt.
      if (p.indexOf('kapital.') === 0) S.aktiv.erfassungsmodus = 'DIREKT';
      if (p === 'groessenklasse') S.aktiv.groessenklasseAuto = false;
      if (p === 'guvVerfahren') { renderEditor(document.getElementById('main')); return; }
      aktualisiereStatus();
    });
  });
}
/* ---- Editor: Statusberechnung ----------------------------------------- */
function aktualisiereStatus() {
  var a = S.aktiv;
  // Größenklasse automatisch
  if (a.groessenklasseAuto && a.status !== 'FESTGESTELLT') {
    var vor = Berechnung.berechne(a);
    var merk = {
      bilanzsumme: vor.bilanz.summeAktiva,
      umsatz: (a.merkmale && a.merkmale.umsatz) || vor.guv.werte['gkv.1'] ||
              vor.guv.werte['ukv.1'] || vor.guv.werte['kst.1'] || 0,
      arbeitnehmer: (a.anhang && a.anhang.arbeitnehmer) || 0
    };
    var ek = Berechnung.bestimmeGroessenklasse(merk, a.gjVon || a.stichtag, {});
    a.groessenklasse = ek.klasse;
    document.querySelector('[data-pfad=groessenklasse]').value = ek.klasse;
  }
  // Vorjahres-Abschluss für die Abweichungsprüfung (§ 265 Abs. 2 HGB) einmalig
  // je Vorjahr-Id nachladen und zwischenspeichern (aktualisiereStatus läuft bei
  // jeder Eingabe - kein Nachladen pro Tastendruck).
  var vj = (S.vorjahr && S.vorjahr.id === a.vorjahrId) ? S.vorjahr : null;
  if (!a.vorjahrId) { S.vorjahr = null; }
  else if (!vj && S.vorjahrLaedt !== a.vorjahrId) {
    S.vorjahrLaedt = a.vorjahrId;
    Store.ladeAbschluss(a.vorjahrId).then(function (v) {
      S.vorjahrLaedt = null;
      if (v && !v.fehler && S.aktiv === a && a.vorjahrId === v.id) {
        S.vorjahr = v;
        if (S.view === 'editor') aktualisiereStatus();
      }
    }, function () {
      // Bei Ladefehler das Lade-Flag zurücksetzen, sonst bleibt der Vorjahres-
      // vergleich dauerhaft leer (Flag === vorjahrId verhindert jeden Retry).
      S.vorjahrLaedt = null;
    });
  }
  var pr = Berechnung.pruefe({ ...a, rechtsform:S.unternehmen?.rechtsform }, vj);
  var r = pr.berechnung;

  document.querySelectorAll('[data-zelle]').forEach(function (el) {
    var z = el.dataset.zelle, wert = 0;
    if (z === 'summeAktiva') wert = r.bilanz.summeAktiva;
    else if (z === 'summePassiva') wert = r.bilanz.summePassiva;
    else if (z.indexOf('aktiva:') === 0) wert = r.bilanz.aktiva[z.slice(7)] || 0;
    else if (z.indexOf('passiva:') === 0) wert = r.bilanz.passiva[z.slice(8)] || 0;
    else if (z.indexOf('guv:') === 0) wert = r.guv.werte[z.slice(4)] || 0;
    else if (z === 'kapital:gezeichnet') wert = r.bilanz.kapital.gezeichnet;
    else if (z === 'kapital:eingezahlt') wert = r.bilanz.kapital.eingezahlt;
    else if (z === 'kapital:eingefordertOffen') wert = r.bilanz.kapital.eingefordertOffen;
    else if (z === 'kapital:nichtEingefordert') wert = r.bilanz.kapital.nichtEingefordert;
    else if (z === 'kapital:nichtEingefordertNeg') wert = -r.bilanz.kapital.nichtEingefordert;
    else if (z === 'kapital:eingefordertesKapital') wert = r.bilanz.kapital.eingefordertesKapital;
    el.textContent = geld(wert);
  });
  var hb = document.getElementById('hintBII');
  if (hb) {
    hb.textContent = r.bilanz.kapital.eingefordertOffen > 0
      ? 'Darin enthalten: ' + geld(r.bilanz.kapital.eingefordertOffen) +
        ' EUR eingefordertes, noch nicht eingezahltes Kapital (automatisch, § 272 Abs. 1 S. 3 HGB).'
      : '';
  }
  renderStatusbox(pr);
  aktualisiereVergleichBox();
}

/* Befüllt die Vorjahresvergleichs-Karte. Funktioniert nur, wenn ein
 * Vorjahres-Abschluss verknüpft und nachgeladen wurde. */
function aktualisiereVergleichBox() {
  var box = document.getElementById('vergleichBox');
  if (!box) return;
  var a = S.aktiv, vj = (S.vorjahr && S.vorjahr.id === a.vorjahrId) ? S.vorjahr : null;
  if (!a.vorjahrId) {
    box.innerHTML = '<i>Verknüpfe unter „Eckdaten" einen Vorjahres-Abschluss, ' +
      'dann erscheint hier die Δ-Tabelle.</i>';
    return;
  }
  if (!vj) {
    box.innerHTML = '<i>Vorjahres-Abschluss wird geladen …</i>';
    return;
  }
  var r  = Berechnung.berechne(a);
  var rv = Berechnung.berechne(vj);

  function pfeil(d) {
    if (Math.abs(d) < 0.005) return '<span style="color:var(--ink-mut)">—</span>';
    return d > 0
      ? '<span style="color:#5dc98f">▲</span>'
      : '<span style="color:#c14545">▼</span>';
  }
  function prozent(neu, alt) {
    if (Math.abs(alt) < 0.005) return alt === 0 && neu === 0 ? '—' : 'neu';
    var p = ((neu - alt) / Math.abs(alt)) * 100;
    return (p > 0 ? '+' : '') + (Math.round(p * 10) / 10) + ' %';
  }
  function row(label, alt, neu) {
    var d = neu - alt;
    if (Math.abs(alt) < 0.005 && Math.abs(neu) < 0.005) return '';
    return '<tr><td>' + esc(label) + '</td>' +
      '<td class="rechts mono">' + geld(alt) + '</td>' +
      '<td class="rechts mono">' + geld(neu) + '</td>' +
      '<td class="rechts mono">' + geld(d) + '</td>' +
      '<td class="rechts mono">' + prozent(neu, alt) + '</td>' +
      '<td class="rechts">' + pfeil(d) + '</td></tr>';
  }
  function tabelle(titel, eintraege) {
    if (!eintraege.length) return '';
    return '<h3 style="margin-top:14px">' + esc(titel) + '</h3>' +
      '<table class="liste"><thead><tr><th>Position</th>' +
      '<th class="rechts">Vorjahr</th><th class="rechts">Aktuell</th>' +
      '<th class="rechts">Δ EUR</th><th class="rechts">Δ %</th><th></th>' +
      '</tr></thead><tbody>' + eintraege.join('') + '</tbody></table>';
  }

  // Bilanz-Aktiva
  var aktiva = [], passiva = [], guv = [];
  function durchlaufe(baum, ergebnis, pruefer) {
    baum.forEach(function (p) {
      if (p.id) {
        var v = pruefer(p.id);
        ergebnis.push(row(p.label || p.id, v.alt, v.neu));
      }
      if (p.kinder) durchlaufe(p.kinder, ergebnis, pruefer);
    });
  }
  durchlaufe(Positionen.AKTIVA, aktiva, function (id) {
    return { alt: rv.bilanz.aktiva[id] || 0, neu: r.bilanz.aktiva[id] || 0 };
  });
  durchlaufe(Positionen.PASSIVA, passiva, function (id) {
    return { alt: rv.bilanz.passiva[id] || 0, neu: r.bilanz.passiva[id] || 0 };
  });
  // GuV-Positionen je Verfahren
  var verf = r.guv.verfahren;
  var guvBaum = { GKV: Positionen.GUV_GKV, UKV: Positionen.GUV_UKV,
                  KLEINST: Positionen.GUV_KLEINST }[verf] || [];
  if (rv.guv.verfahren === verf) {
    guvBaum.forEach(function (p) {
      if (!p.id) return;
      var alt = rv.guv.werte[p.id] || 0, neu = r.guv.werte[p.id] || 0;
      var z = row(p.label || p.id, alt, neu);
      if (z) guv.push(z);
    });
  } else {
    guv.push('<tr><td colspan="6"><i>Vorjahr-GuV verwendet ein anderes Verfahren (' +
      esc(rv.guv.verfahren) + ' vs. ' + esc(verf) + ') — kein Direktvergleich.</i></td></tr>');
  }

  // Summen oben
  var kopf = tabelle('Bilanzsummen', [
    row('Aktiva gesamt', rv.bilanz.summeAktiva, r.bilanz.summeAktiva),
    row('Eigenkapital',  rv.bilanz.eigenkapital, r.bilanz.eigenkapital),
    row('Jahresergebnis', rv.guv.jahresergebnis || 0, r.guv.jahresergebnis || 0)
  ].filter(Boolean));
  var t1 = tabelle('Aktiva', aktiva.filter(Boolean));
  var t2 = tabelle('Passiva', passiva.filter(Boolean));
  var t3 = tabelle('Gewinn- und Verlustrechnung (' + verf + ')', guv);
  box.innerHTML = kopf + t1 + t2 + t3;
}

function renderStatusbox(pr) {
  var r = pr.berechnung, a = S.aktiv;
  function wert(label, zahl, klasse) {
    return '<div class="' + (klasse || '') + '"><span>' + label + '</span><strong>' +
      geld(zahl) + ' €</strong></div>';
  }
  var ok = r.bilanz.ausgeglichen;
  document.getElementById('statusbox').innerHTML =
    wert('Summe Aktiva', r.bilanz.summeAktiva) + wert('Summe Passiva', r.bilanz.summePassiva) +
    wert(ok ? 'Ausgeglichen' : 'Differenz', r.bilanz.differenz, ok ? 'gleich' : 'ungleich') +
    (a.art === 'JAHRESABSCHLUSS' ? wert('Jahresergebnis', r.guv.jahresergebnis) : '');
  document.querySelector('[data-bereich=pruefung]').textContent = 'Prüfung · ' + pr.meldungen.length;
  var h = '<div class="karte"><h2>Prüfung</h2><p class="karte-hint">' + esc(klasseName(a.groessenklasse)) + '</p>';
  if (!pr.meldungen.length) {
    h += '<div class="meldung m-info">Keine Beanstandungen.</div>';
  } else {
    pr.meldungen.forEach(function (mld) {
      h += '<div class="meldung m-' + mld.stufe + '">' + esc(mld.text) + '</div>';
    });
  }
  h += '</div>';
  document.getElementById('pruefMeldungen').innerHTML = h;
}

return { render: function (m) { bereich = 'daten'; renderEditor(m); } };
})();
