
/* ===========================================================================
 * STEUERN  (Körperschaft-, Gewerbesteuer, Soli - auch für vv-GmbH)
 * ========================================================================= */
function renderSteuer(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>';
  html += '<div class="kopf"><h1>Steuern &ndash; ' + esc(a.bezeichnung) + '</h1>' +
    '<p>Überschlägige Berechnung von ' + gtip('Körperschaftsteuer', 'Körperschaft-') +
    ' und ' + gtip('Gewerbesteuer') + ' &ndash; mit den Besonderheiten der ' +
    'vermögensverwaltenden GmbH (' + gtip('§ 8b KStG') + ', § 9 GewStG). Fachbegriffe ' +
    'mit gepunkteter Linie zeigen beim Überfahren eine Kurzerklärung; das vollständige ' +
    'Glossar steht im gleichnamigen Reiter.</p></div>';
  if (a.art !== 'JAHRESABSCHLUSS') {
    html += '<div class="box box-info">Die Steuerberechnung steht beim ' +
      'Jahresabschluss zur Verfügung &ndash; sie baut auf der GuV auf.</div>';
    m.innerHTML = html;
    m.querySelector('[data-z]').onclick = function () { setView('editor'); };
    return;
  }
  html += '<div class="box box-warn"><b>Orientierungsrechnung</b>Eine überschlägige ' +
    'Schätzung, keine verbindliche Steuerberechnung. Hinzurechnungen und Kürzungen ' +
    'nach §§ 8/9 GewStG sind nur teilweise abgebildet. Im Zweifel Steuerberater ' +
    'hinzuziehen.</div>';

  a.steuer = a.steuer || {};
  function sf(pfad, label, sub, typ) {
    var v = getNested(a, 'steuer.' + pfad);
    if (typ === 'check') {
      return '<label class="checkz"><input type="checkbox" data-st="' + pfad + '"' +
        (v ? ' checked' : '') + '><span>' + label +
        (sub ? ' <span class="sub">&ndash; ' + sub + '</span>' : '') + '</span></label>';
    }
    /* typ 'leer0': leer (nicht erfasst) und 0 sind fachlich verschieden ->
     * eine erfasste 0 anzeigen, leer als null speichern. */
    var anzeige = (typ === 'leer0' && v != null && v !== '' && Number(v) === 0) ? '0' : eingabeWert(v);
    return feldWrap(label, sub, '<input class="zahl" type="text" inputmode="decimal" ' +
      'data-st="' + pfad + '"' + (typ === 'leer0' ? ' data-leer0="1"' : '') +
      ' value="' + anzeige + '">');
  }
  html += '<div class="karte"><h2>Angaben</h2><div class="gitter g2">';
  html += sf('hebesatz', 'Gewerbesteuer-Hebesatz (%)', 'Ihrer Gemeinde, leer für Schätzung mit 400 %', 'leer0');
  html += sf('nichtAbziehbareAufwendungen', 'Nicht abziehbare Betriebsausgaben (EUR)',
    'z. B. 30 % Bewirtung, Geschenke');
  html += sf('beteiligungsertraege', 'Beteiligungserträge / Dividenden (EUR)', '§ 8b KStG');
  html += sf('veraeusserungsgewinne', 'Veräußerungsgewinne aus Anteilen (EUR)',
    '§ 8b Abs. 2 KStG');
  html += sf('auslQuellensteuer', 'Anrechenbare ausländische Quellensteuer (EUR)',
    'auf ausländische Dividenden, § 26 KStG');
  html += sf('immobilienertrag', 'Begünstigter Grundstücksertrag (EUR)',
    'bei erweiterter Kürzung');
  html += sf('grundsteuerAufwand', 'Als Betriebsausgabe erfasste Grundsteuer (EUR)',
    'ab 2025 für betrieblichen Grundbesitz (§ 9 Nr. 1 GewStG)', 'leer0');
  html += '</div><div class="gitter" style="margin-top:12px">';
  html += sf('beteiligungUnter10', 'Streubesitz: Beteiligung unter 10 %',
    'Dividende voll körperschaftsteuerpflichtig (§ 8b Abs. 4 KStG)', 'check');
  html += sf('beteiligungUnter15', 'Beteiligung unter 15 %',
    'Dividende gewerbesteuerpflichtig (§ 8 Nr. 5 GewStG)', 'check');
  html += sf('erweiterteKuerzung', 'Erweiterte Grundstücks-Kürzung beantragt',
    'nur eigener Grundbesitz (§ 9 Nr. 1 Satz 2 GewStG)', 'check');
  html += sf('finanzunternehmen', 'Anteile im Handelsbestand (§ 8b Abs. 7 KStG)',
    'Trading-GmbH / Finanzunternehmen — keine 95-%-Freistellung', 'check');
  html += '</div></div>';
  html += '<div class="karte"><h2>Weitere Sonderfälle</h2>' +
    '<div class="karte-hint">Verlustvortrag, verdeckte Gewinnausschüttung und ' +
    'gewerbesteuerliche Hinzurechnungen. Leer lassen, wenn nicht zutreffend.</div>' +
    '<div class="gitter g2">';
  html += sf('verlustvortrag', 'Verlustvortrag aus Vorjahren (EUR)',
    'körperschaftsteuerlich (§ 10d EStG), mit Mindestbesteuerung');
  html += sf('verlustvortragGewSt', 'Gewerbeverlust aus Vorjahren (EUR)',
    '§ 10a GewStG — eigener Topf; leer = Wert wie KSt-Vortrag, 0 = kein Gewerbeverlust',
    'leer0');
  html += sf('vga', 'Verdeckte Gewinnausschüttung (EUR)', '§ 8 Abs. 3 KStG');
  html += sf('zinsaufwand', 'Entgelte für Schulden / Zinsaufwand (EUR)',
    '§ 8 Nr. 1a GewStG — zu 100 %');
  html += sf('mietenBeweglich', 'Mieten/Pachten bewegliche WG (EUR)',
    '§ 8 Nr. 1d GewStG — zu 20 %');
  html += sf('mietenUnbeweglich', 'Mieten/Pachten unbewegliche WG (EUR)',
    '§ 8 Nr. 1e GewStG — zu 50 %');
  html += sf('lizenzen', 'Lizenz-/Konzessionsentgelte (EUR)',
    '§ 8 Nr. 1f GewStG — zu 25 %');
  html += '</div><div class="gitter" style="margin-top:12px">';
  html += sf('anteilseignerwechsel', 'Anteilseignerwechsel über 50 % im Zeitraum',
    'nicht genutzter Verlustvortrag kann untergehen (§ 8c KStG)', 'check');
  html += '</div></div>';
  html += '<div id="steuerErgebnis"></div>';

  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () {
    mitSpeichern(function () { setView('editor'); });
  };
  m.querySelectorAll('[data-st]').forEach(function (el) {
    var ev = el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(ev, function () {
      var wert = el.type === 'checkbox' ? el.checked
        : (el.dataset.leer0 && !el.value.trim()) ? null
        : (el.classList.contains('zahl') ? Berechnung.num(el.value) : el.value);
      setNested(a, 'steuer.' + el.dataset.st, wert);
      steuerErgebnis(a);
    });
  });
  steuerErgebnis(a);
}
function steuerErgebnis(a) {
  var grund = Steuer.sperrgrund(a, S.unternehmen);
  if (grund) {
    document.getElementById('steuerErgebnis').innerHTML = '<div role="alert" class="box box-warn">' + esc(grund) + '</div>';
    return;
  }
  var guv = Berechnung.rechneGuv(a);
  var s = Steuer.berechne(a, guv);
  function tab(titel, schritte) {
    var h = '<div class="karte"><h2>' + titel + '</h2><table class="pos-tab">';
    schritte.forEach(function (z) { h += steuerZeile(z); });
    return h + '</table></div>';
  }
  var h = gmbhTypHinweis(a);
  h += tab('Körperschaftsteuer', s.kst.schritte);
  h += tab('Gewerbesteuer', s.gewst.schritte);
  h += '<div class="karte"><h2>Gesamtbelastung</h2><table class="pos-tab">' +
    steuerZeile({ text: 'Körperschaftsteuer + Solidaritätszuschlag',
      betrag: Berechnung.cent(s.kst.betrag + s.kst.soli) }) +
    steuerZeile({ text: 'Gewerbesteuer', betrag: s.gewst.betrag }) +
    (s.kst.auslQuellensteuer > 0 ? steuerZeile({ text: '- anrechenbare ausländische ' +
      'Quellensteuer (§ 26 KStG)', betrag: -s.kst.auslQuellensteuer }) : '') +
    steuerZeile({ text: 'Steuerbelastung gesamt', betrag: s.gesamtsteuer, summe: true }) +
    steuerZeile({ text: 'Ergebnis nach Steuern', betrag: s.ergebnisNachSteuern, summe: true }) +
    '</table><div class="karte-hint" style="margin-top:8px">Durchschnittliche ' +
    'Steuerbelastung: ' + geld(s.durchschnittsbelastung) + ' % des Ergebnisses vor ' +
    'Steuern.</div></div>';
  (s.hinweise || []).forEach(function (hw) {
    h += '<div class="box box-warn">' + esc(hw) + '</div>';
  });
  document.getElementById('steuerErgebnis').innerHTML = h;
}
/* Typ-spezifische steuerliche Hinweise je GmbH-Untertyp (Immobilien / Trading
 * / Hybrid). Erscheint oben in der Steuer-Auswertung und reagiert live auf die
 * Eingaben (insb. die erweiterte Grundstückskürzung). */
function gmbhTypHinweis(a) {
  var typ = (S.unternehmen && S.unternehmen.gmbhTyp) || '';
  var st = a.steuer || {};
  var info = {
    immobilien: '<b>Immobilien-GmbH</b>Verwaltet die GmbH ausschließlich eigenen ' +
      'Grundbesitz, stellt die erweiterte Grundstückskürzung (§ 9 Nr. 1 Satz 2 ' +
      'GewStG) den Grundstücksertrag praktisch vollständig von der Gewerbesteuer frei.',
    operativ: '<b>Operative GmbH</b>Normaler Gewerbebetrieb: Körperschaft- und ' +
      'Gewerbesteuer auf den Gewinn. Die § 8b-KStG- und § 9-GewStG-Angaben unten ' +
      'sind nur relevant, wenn die GmbH auch Beteiligungen oder eigenen Grundbesitz hält.',
    trading: '<b>Trading-/Wertpapier-GmbH</b>Die 95-%-Freistellung von Dividenden ' +
      'und Veräußerungsgewinnen aus Anteilen (§ 8b KStG) ist nicht an ' +
      'Ausschließlichkeit gebunden. <b>Achtung § 8b Abs. 7 KStG:</b> Werden die ' +
      'Anteile im Handelsbestand gehalten (typische Trading-/Daytrading-GmbH), ' +
      'entfällt die Freistellung — die Gewinne sind dann voll steuerpflichtig.',
    hybrid: '<b>Hybride GmbH</b>§ 8b KStG wirkt auf den Kapitalanlageteil unabhängig ' +
      'von der operativen Tätigkeit. Die erweiterte Grundstückskürzung dagegen ' +
      'entfällt, sobald eine operative Tätigkeit hinzukommt.',
    'vermögensverwaltend': '<b>Vermögensverwaltende GmbH</b>Beteiligungserträge und ' +
      'Veräußerungsgewinne sind nach § 8b KStG zu 95 % steuerfrei — die Streubesitz' +
      'grenzen (< 10 % / < 15 %) beachten.'
  };
  var h = '';
  if (info[typ]) h += '<div class="box box-info">' + info[typ] + '</div>';
  if (st.erweiterteKuerzung && typ && typ !== 'immobilien') {
    h += '<div class="box box-warn"><b>Erweiterte Kürzung gefährdet</b>Die erweiterte ' +
      'Grundstückskürzung setzt <b>ausschließlich</b> die Verwaltung eigenen ' +
      'Grundbesitzes voraus. Bei einer GmbH mit operativer oder sonstiger Tätigkeit ' +
      'entfällt sie <b>vollständig</b> (§ 9 Nr. 1 Satz 2 GewStG) — die Berechnung ' +
      'unten wäre dann zu niedrig angesetzt. Erweiterte Kürzung nur für die reine ' +
      'Immobilien-GmbH ansetzen.</div>';
  } else if (st.erweiterteKuerzung && !typ) {
    h += '<div class="box box-info">Die erweiterte Grundstückskürzung setzt ' +
      'ausschließlich eigenen Grundbesitz voraus. Art der Tätigkeit in den ' +
      'Unternehmensdaten setzen, damit dieser Punkt geprüft werden kann.</div>';
  }
  var anteile = Berechnung.num(st.beteiligungsertraege) > 0 ||
                Berechnung.num(st.veraeusserungsgewinne) > 0;
  if ((typ === 'trading' || typ === 'hybrid') && anteile && !st.finanzunternehmen) {
    h += '<div class="box box-warn"><b>§ 8b Abs. 7 KStG prüfen</b>Bei einer ' +
      'Trading-GmbH mit Anteilen im <b>Handelsbestand</b> sind Dividenden und ' +
      'Veräußerungsgewinne voll steuerpflichtig — die 95-%-Freistellung entfällt. ' +
      'Trifft das zu, unten „Anteile im Handelsbestand" ankreuzen.</div>';
  }
  if (st.finanzunternehmen) {
    h += '<div class="box box-info">§ 8b Abs. 7 KStG aktiv: Dividenden und ' +
      'Veräußerungsgewinne werden voll steuerpflichtig gerechnet — ohne die ' +
      '95-%-Freistellung.</div>';
  }
  return h;
}
function steuerZeile(z) {
  return '<tr class="' + (z.summe ? 'zeile-summe' : 'zeile-R') + '">' +
    '<td class="p-lbl">' + esc(z.text) + '</td>' +
    '<td class="p-wert"><span class="wert-ro">' + geld(z.betrag) + '</span></td></tr>';
}

/* ===========================================================================
 * BUCHHALTUNG (Modus 2) - Buchungsjournal nach SKR04
 * ========================================================================= */
/* DATEV-Buchungsstapel-Export (EXTF): siehe Datev.erzeuge in shared/datev.js. */
/* ===========================================================================
 * UMSATZSTEUER-VORANMELDUNG (UStVA)
 * ---------------------------------------------------------------------------
 * Bereitet die UStVA-Kennzahlen aus den SKR04-USt-Konten eines Zeitraums auf.
 * Eine Aufbereitung, kein ELSTER-Versand.
 * ========================================================================= */
/* Die UStVA-Kennzahlen-Berechnung liegt in packages/fachlogik/ustva.js (testbar). */
function renderUstva(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  if (a.art !== 'JAHRESABSCHLUSS') { setView('editor'); return; }
  a.buchungen = a.buchungen || [];
  var jahr = String(a.gjBis || a.stichtag || '').slice(0, 4) ||
             String(new Date().getFullYear());
  var von0 = a.gjVon || (jahr + '-01-01');
  var bis0 = a.gjBis || a.stichtag || (jahr + '-12-31');
  var vart = (S.unternehmen && S.unternehmen.versteuerungsart) === 'ist' ? 'ist' : 'soll';
  var klein = Ausgangsrechnung.istKleinunternehmer(S.unternehmen);
  var vartText = vart === 'ist'
    ? 'Ist-Versteuerung (§ 20 UStG) — die Umsatzsteuer entsteht mit dem ' +
      'Zahlungseingang; Erlöse zum Zahlungsdatum buchen. Über Forderungen gebuchte ' +
      'Rechnungen sperren die Aufbereitung des Zeitraums.'
    : 'Soll-Versteuerung (§ 13 UStG, Regelfall) — Erlöse zum Leistungsdatum buchen. ' +
      'Die Umsatzsteuer entsteht mit Ablauf des Voranmeldungszeitraums, in dem die Leistung ausgeführt wird. ' +
      'Bei Anzahlungen gilt insoweit der Voranmeldungszeitraum des Zahlungseingangs.';

  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>' +
    '<div class="kopf"><h1>Umsatzsteuer-Voranmeldung &ndash; ' + esc(a.bezeichnung) +
    '</h1><p>Bereitet die UStVA-Kennzahlen aus den Buchungen auf. Für eine ' +
    'monatliche Voranmeldung den Zeitraum auf den Monat einstellen.</p></div>';
  html += '<div class="box box-info"><b>Aufbereitung, kein Versand</b>Die ' +
    'Voranmeldung wird über ELSTER übermittelt. Hier werden die Kennzahlen aus den ' +
    'SKR04-Konten ermittelt: Erlöse mit festem Steuersatz laut Kontenrahmen (z. B. ' +
    '4400/4000, Erlösschmälerungen 4720/4736, Sachbezüge 4947/4948, Privatnutzung ' +
    '4640/4645 → Kz 81; 4300 u. a. → Kz 86), Vorsteuer 1400/1401/1406 (Kz 66), ' +
    'Einfuhrumsatzsteuer 1433 (Kz 62), § 13b-Leistungsbezüge 3837/1407 (Kz 46/47/67), ' +
    'innergem. Erwerb 3804/3809/1404 (Kz 89/61), steuerfreie Umsätze 4125 (Kz 41), ' +
    '4150 (Kz 43), 4100/4105 (Kz 48), nicht steuerbare Auslandsumsätze 4338/4339 (Kz 45).' +
    '<br><b>Versteuerungsart:</b> ' + vartText +
    ' (Einstellung in den Unternehmensdaten.)</div>';
  if (klein) {
    html += '<div class="box box-warn"><b>Kleinunternehmer (§ 19 UStG)</b>Laut ' +
      'Unternehmensdaten wird die Kleinunternehmerregelung angewendet: kein ' +
      'USt-Ausweis, kein Vorsteuerabzug. Eine Voranmeldung ist dann regelmäßig ' +
      'nicht abzugeben — <b>außer</b> es wird Steuer nach § 13b UStG geschuldet ' +
      '(bezogene Auslands-Leistungen, Konto 3837): die ist auch als ' +
      'Kleinunternehmer anzumelden (§ 18 Abs. 4a UStG) und nicht als Vorsteuer ' +
      'abziehbar.</div>';
  }
  html += '<div class="karte"><h2>Zeitraum</h2><div class="gitter g3">' +
    feldWrap('von', '', '<input type="date" id="ustVon" value="' + esc(von0) + '">') +
    feldWrap('bis', '', '<input type="date" id="ustBis" value="' + esc(bis0) + '">') +
    '</div></div>';
  html += '<div class="karte"><h2>Sonderfälle</h2><div class="karte-hint">' +
    'Beträge, die sich nicht aus den Buchungen ergeben — jeweils netto eintragen, ' +
    'sonst leer lassen. Auf 3837/1407 <b>gebuchte</b> § 13b-Beträge fließen ' +
    'automatisch ein (Kz 46/47) — hier nicht noch einmal eintragen.</div>' +
    '<div class="gitter g2">' +
    feldWrap('§ 13b NICHT gebucht: Drittland/Bauleistungen 19 % (netto) → Kz 84/85', '',
      '<input type="number" step="0.01" id="ust13b19">') +
    feldWrap('§ 13b NICHT gebucht: Drittland/Bauleistungen 7 % (netto) → Kz 84/85', '',
      '<input type="number" step="0.01" id="ust13b7">') +
    feldWrap('Davon Drittland/Bauleistung in den GEBUCHTEN § 13b-Beträgen (netto) → Kz 84/85', '',
      '<input type="number" step="0.01" id="ust13bDritt">') +
    feldWrap('Steuerfreie Umsätze MIT Vorsteuerabzug, NICHT gebucht', '',
      '<input type="number" step="0.01" id="ustSfMit">') +
    feldWrap('Steuerfreie Umsätze OHNE Vorsteuerabzug (§ 4 Nr. 8-29), NICHT gebucht', '',
      '<input type="number" step="0.01" id="ustSfOhne">') +
    '</div></div><div id="ustvaErgebnis"></div>';
  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };

  function zeile(kz, txt, betrag, opt) {
    opt = opt || {};
    return '<tr class="' + (opt.summe ? 'zeile-summe' : 'zeile-R') + '">' +
      '<td class="mono">' + (kz || '') + '</td><td class="p-lbl">' + txt + '</td>' +
      '<td class="p-wert"><span class="wert-ro">' + geld(betrag) + '</span></td></tr>';
  }
  function zahl(id) { var el = m.querySelector('#' + id); return el ? Berechnung.num(el.value) : 0; }
  function zeigen() {
    var von = m.querySelector('#ustVon').value, bis = m.querySelector('#ustBis').value;
    if (!von || !bis || von > bis || von < von0 || bis > bis0) {
      document.getElementById('ustvaErgebnis').innerHTML =
        '<div class="box box-warn">Bitte einen Zeitraum innerhalb des Abschlusses auswählen.</div>';
      return;
    }
    var opt = {
      pruefeBemessungsgrundlagen: true,
      versteuerungsart: vart, kleinunternehmer: klein,
      eigeneKonten: (S.unternehmen && S.unternehmen.eigeneKonten) || [],
      rc13b: { netto19: zahl('ust13b19'), netto7: zahl('ust13b7') },
      gebucht13b: { drittlandNetto: zahl('ust13bDritt') },
      steuerfrei: { mitVorsteuer: zahl('ustSfMit'), ohneVorsteuer: zahl('ustSfOhne') }
    };
    var u = Store.journalVat(a.id, von, bis, opt) || Ustva.berechne(a.buchungen, von, bis, opt);
    if (u.gesperrt) {
      document.getElementById('ustvaErgebnis').innerHTML =
        '<div class="box box-warn"><b>Aufbereitung gesperrt</b>' + esc(u.sperrgrund) + '</div>';
      return;
    }
    var h = '<div class="karte"><h2>Kennzahlen</h2><table class="pos-tab">' +
      zeile('81', 'Steuerpflichtige Umsätze zum Steuersatz 19 % (netto)', u.kz81) +
      zeile('86', 'Steuerpflichtige Umsätze zum Steuersatz 7 % (netto)', u.kz86) +
      (u.kz87 ? zeile('87', 'Umsätze zum Nullsteuersatz', u.kz87) : '') +
      zeile('', 'Umsatzsteuer 19 %', u.ust19) +
      zeile('', 'Umsatzsteuer 7 %', u.ust7) +
      (u.kz46 ? zeile('46', 'Bezogene EU-Leistungen § 13b Abs. 1 UStG (Bemessungsgrundlage, netto)', u.kz46) : '') +
      (u.kz47 ? zeile('47', 'Steuer auf bezogene EU-Leistungen (§ 13b Abs. 1 UStG)', u.kz47) : '') +
      (u.kz84 ? zeile('84', 'Andere Leistungen § 13b Abs. 2 UStG (Bemessungsgrundlage, netto)', u.kz84) : '') +
      (u.kz85 ? zeile('85', 'Steuer auf andere Leistungen (§ 13b Abs. 2 UStG)', u.kz85) : '') +
      (u.kz89 ? zeile('89', 'Innergemeinschaftliche Erwerbe 19 % (Bemessungsgrundlage, netto)', u.kz89) : '') +
      (u.kz93 ? zeile('93', 'Innergemeinschaftliche Erwerbe 7 % (Bemessungsgrundlage, netto)', u.kz93) : '') +
      (u.ustErwerbGebucht ? zeile('', 'Steuer auf innergemeinschaftliche Erwerbe (Konto 3804)', u.ustErwerbGebucht) : '') +
      (u.kz41 ? zeile('41', 'Innergemeinschaftliche Lieferungen (§ 4 Nr. 1b UStG, an Abnehmer mit USt-IdNr.)', u.kz41) : '') +
      (u.kz43 ? zeile('43', 'Weitere steuerfreie Umsätze mit Vorsteuerabzug (Ausfuhr, § 4 Nr. 2-7 UStG)', u.kz43) : '') +
      (u.kz48 ? zeile('48', 'Steuerfreie Umsätze ohne Vorsteuerabzug (§ 4 Nr. 8-29 UStG)', u.kz48) : '') +
      (u.kz60 ? zeile('60','Umsätze, für die der Leistungsempfänger die Steuer schuldet',u.kz60) : '') +
      (u.kz21 ? zeile('21','Nicht steuerbare sonstige Leistungen (§ 18b Satz 1 Nr. 2 UStG)',u.kz21) : '') +
      (u.kz45 ? zeile('45', 'Übrige nicht steuerbare Umsätze (Leistungsort nicht im Inland)', u.kz45) : '') +
      zeile('', '= Umsatzsteuer', Berechnung.cent(u.ustBerechnet + u.kz85 + u.kz47 + u.ustErwerbGebucht), { summe: true }) +
      zeile('66', 'Abziehbare Vorsteuerbeträge aus Rechnungen', u.kz66) +
      (u.kz67 ? zeile('67', 'Vorsteuer aus Leistungen i. S. d. § 13b UStG', u.kz67) : '') +
      (u.kz61 ? zeile('61', 'Vorsteuer aus dem innergemeinschaftlichen Erwerb', u.kz61) : '') +
      (u.kz62 ? zeile('62', 'Entstandene Einfuhrumsatzsteuer', u.kz62) : '') +
      (u.kz65 ? zeile('65','Nachsteuer und Steuer infolge des Wechsels der Besteuerungsform',u.kz65) : '') +
      (u.kz69 ? zeile('69','Unrichtig oder unberechtigt ausgewiesene Steuer',u.kz69) : '') +
      (u.kz39 ? zeile('39', 'Abzug der festgesetzten Sondervorauszahlung', u.kz39) : '') +
      zeile('83', 'Verbleibende Umsatzsteuer-Vorauszahlung', u.kz83, { summe: true }) +
      '</table>';
    h += '<div class="karte-hint" style="margin-top:8px">' +
      (u.kz83 < 0 ? 'Negativer Wert = Vorsteuerüberschuss (Erstattung). ' : '') +
      'In der Buchhaltung erfasste Umsatzsteuer (Konten 3806/3801): ' +
      geld(u.ustGebucht) + ' EUR' +
      (Math.abs(u.ustGebucht - u.ustBerechnet) > 0.5
        ? ' — weicht von der aus den Netto-Erlösen berechneten USt ab; bitte die ' +
          'USt-Buchungen prüfen.'
        : '.') + '</div></div>';
    (u.hinweise || []).forEach(function (hw) {
      h += '<div class="box box-warn">' + esc(hw) + '</div>';
    });
    document.getElementById('ustvaErgebnis').innerHTML = h;
  }
  ['ustVon', 'ustBis', 'ust13b19', 'ust13b7', 'ust13bDritt', 'ustSfMit', 'ustSfOhne'].forEach(function (id) {
    var el = m.querySelector('#' + id);
    if (el) el.addEventListener('input', zeigen);
  });
  zeigen();
}

/* ===========================================================================
 * KAPITALERTRAGSTEUER  -  Assistent zur Gewinnausschüttung
 * ========================================================================= */
function renderKapst(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  if (a.art !== 'JAHRESABSCHLUSS') { setView('editor'); return; }
  if (S.unternehmen?.rechtsform === 'gGmbH') {
    m.innerHTML = '<div class="box box-warn">Keine Gewinnausschüttung an Gesellschafter bei Gemeinnützigkeit (§ 55 AO). Sonderfälle getrennt prüfen.</div>';
    return;
  }
  a.kapst = a.kapst || {};
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>';
  html += '<div class="kopf"><h1>Kapitalertragsteuer &ndash; ' + esc(a.bezeichnung) +
    '</h1><p>Bei einer Gewinnausschüttung behält die GmbH Kapitalertragsteuer ein ' +
    'und meldet sie an. Dieser Assistent berechnet die Beträge.</p></div>';
  html += '<div class="box box-info"><b>Kapitalertragsteuer</b>Auf eine offene ' +
    'Gewinnausschüttung fallen 25 % Kapitalertragsteuer zzgl. 5,5 % Solidaritäts' +
    'zuschlag auf die Kapitalertragsteuer an (§§ 43, 43a EStG). Die GmbH behält ' +
    'den Betrag ein, zahlt nur den Nettobetrag aus und meldet die Steuer ' +
    'elektronisch über ELSTER an. Bei regulären GmbH-Ausschüttungen den steuerlichen Zufluss nach § 44 Abs. 1 und 2 EStG anhand von Beschluss und Fälligkeit prüfen. Die Steuer ist grundsätzlich zu diesem Zeitpunkt abzuführen. ' +
    'Eine etwaige Kirchensteuer der Gesellschafter ist hier nicht ' +
    'abgebildet.</div>';
  html += '<div class="karte"><h2>Angaben</h2><div class="gitter g2">' +
    feldWrap('Ausschüttungsbetrag brutto (EUR)', 'beschlossene Ausschüttung',
      '<input class="zahl" type="text" inputmode="decimal" id="ksBrutto" value="' +
      eingabeWert(a.kapst.brutto) + '">') +
    feldWrap('Steuerlicher Zuflusstag (§ 44 EStG)', '',
      '<input type="date" id="ksDatum" value="' + esc(a.kapst.datum || '') + '">') +
    '</div></div><div id="ksErgebnis"></div>';
  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () {
    mitSpeichern(function () { setView('editor'); });
  };
  function zeile(lbl, betrag, summe) {
    return '<tr class="' + (summe ? 'zeile-summe' : 'zeile-R') + '"><td class="p-lbl">' +
      lbl + '</td><td class="p-wert"><span class="wert-ro">' + geld(betrag) +
      '</span></td></tr>';
  }
  function zeigen() {
    var brutto = Berechnung.num(m.querySelector('#ksBrutto').value);
    var datum = m.querySelector('#ksDatum').value;
    a.kapst.brutto = brutto; a.kapst.datum = datum;
    if (brutto < 0) {
      m.querySelector('#ksErgebnis').textContent = 'Eine Ausschüttung darf nicht negativ sein.';
      return;
    }
    var kapst = Berechnung.cent(brutto * 0.25);
    var soli = Steuer.soli(kapst);
    var abzug = Berechnung.cent(kapst + soli);
    var frist = datum;
    var h = '<div class="karte"><h2>Berechnung</h2><table class="pos-tab">' +
      zeile('Ausschüttung brutto', brutto) +
      zeile('Kapitalertragsteuer 25 %', kapst) +
      zeile('Solidaritätszuschlag 5,5 % der Kapitalertragsteuer', soli) +
      zeile('= einzubehaltender Steuerabzug', abzug, true) +
      zeile('= Nettoauszahlung an die Gesellschafter', Berechnung.cent(brutto - abzug), true) +
      zeile('KapESt abzuführen bei einziger Ausschüttung zu diesem Zeitpunkt', Math.floor(kapst)) +
      '</table><div class="karte-hint" style="margin-top:8px">' +
      'Für die Abführung die Kapitalertragsteuer aller gleichzeitig fälligen Ausschüttungen zuerst addieren, dann auf volle Euro abrunden (§ 44 Abs. 1 EStG). ' +
      (frist ? 'Abführung bei bestätigtem Zufluss am <b>' + datumDe(frist) + '</b>. ' : '') +
      'Buchung: der einbehaltene Steuerabzug auf Konto 3700 (Verbindlichkeiten aus ' +
      'Steuern), die Nettoauszahlung über das Bankkonto. Den ' +
      'Ergebnisverwendungsbeschluss erzeugt der Reiter „Gesellschafterbeschlüsse".' +
      '</div></div>';
    document.getElementById('ksErgebnis').innerHTML = h;
  }
  m.querySelector('#ksBrutto').addEventListener('input', zeigen);
  m.querySelector('#ksDatum').addEventListener('input', zeigen);
  zeigen();
}

/* ===========================================================================
 * BWA  -  Betriebswirtschaftliche Auswertung
 * ========================================================================= */
/* Leitet aus der GuV eines Abschlusses die BWA-Kennzahlen ab. */
function bwaDaten(a, r) {
  var w = r.guv.werte || {};
  var v = a.guvVerfahren || 'GKV';
  function g(id) { return Berechnung.num(w[id]); }
  if (v === 'GKV') {
    var umsatz = g('gkv.1');
    var gesamt = Berechnung.cent(umsatz + g('gkv.2') + g('gkv.3'));
    var material = g('gkv.5');
    var rohertrag = Berechnung.cent(gesamt - material);
    var personal = g('gkv.6'), abschr = g('gkv.7'), sonstA = g('gkv.8'), sonstE = g('gkv.4');
    var betrErg = Berechnung.cent(rohertrag - personal - abschr - sonstA + sonstE);
    var finErg = Berechnung.cent(g('gkv.9') + g('gkv.10') + g('gkv.11') -
                                 g('gkv.12') - g('gkv.13'));
    var vorSt = Berechnung.cent(betrErg + finErg);
    var steuern = Berechnung.cent(g('gkv.14') + g('gkv.16'));
    return { verfahren: v, voll: true,
      zeilen: [
        ['Umsatzerlöse', umsatz],
        ['Bestandsveränderung / aktivierte Eigenleistung', Berechnung.cent(g('gkv.2') + g('gkv.3'))],
        ['= Gesamtleistung', gesamt, 'Z'],
        ['− Materialaufwand', -material],
        ['= Rohertrag', rohertrag, 'Z'],
        ['− Personalaufwand', -personal],
        ['− Abschreibungen', -abschr],
        ['− sonstige betriebliche Aufwendungen', -sonstA],
        ['+ sonstige betriebliche Erträge', sonstE],
        ['= Betriebsergebnis', betrErg, 'Z'],
        ['+ Finanzergebnis', finErg],
        ['= Ergebnis vor Steuern', vorSt, 'Z'],
        ['− Steuern', -steuern],
        ['= Jahresergebnis', Berechnung.cent(vorSt - steuern), 'S']
      ],
      umsatz: umsatz, gesamtleistung: gesamt, rohertrag: rohertrag,
      personal: personal, ergebnis: Berechnung.cent(vorSt - steuern) };
  }
  var umsatzX = v === 'UKV' ? g('ukv.1') : g('kst.1');
  return { verfahren: v, voll: false,
    zeilen: [['Umsatzerlöse', umsatzX],
             ['= Jahresergebnis', r.guv.jahresergebnis, 'S']],
    umsatz: umsatzX, ergebnis: r.guv.jahresergebnis };
}
function renderBwa(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  if (a.art !== 'JAHRESABSCHLUSS') { setView('editor'); return; }
  var r = Berechnung.berechne(a);
  var d = bwaDaten(a, r);
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>';
  html += '<div class="kopf"><h1>BWA &ndash; ' + esc(a.bezeichnung) + '</h1>' +
    '<p>Betriebswirtschaftliche Auswertung aus der Gewinn- und Verlustrechnung — ' +
    'eine interne Auswertung, keine amtliche Rechnung.</p></div>';
  if (!d.voll) {
    html += '<div class="box box-info">Die strukturierte BWA leitet sich aus der ' +
      'Gesamtkosten-Gliederung ab. Dieser Abschluss nutzt das ' +
      (d.verfahren === 'UKV' ? 'Umsatzkostenverfahren' : 'verkürzte Kleinst-Verfahren') +
      ' — ausgewiesen werden Umsatz, Jahresergebnis und die Bilanzkennzahlen.</div>';
  }
  html += '<div class="karte"><h2>Kurzfristige Erfolgsrechnung</h2><table class="pos-tab">';
  d.zeilen.forEach(function (z) {
    var cls = z[2] === 'S' ? 'zeile-summe' : (z[2] === 'Z' ? 'zeile-Z' : 'zeile-R');
    html += '<tr class="' + cls + '"><td class="p-lbl">' + esc(z[0]) + '</td>' +
      '<td class="p-wert"><span class="wert-ro">' + geld(z[1]) + '</span></td></tr>';
  });
  html += '</table></div>';
  function proz(zaehler, nenner) {
    return nenner ? (Math.round(zaehler / nenner * 1000) / 10).toLocaleString('de-DE') + ' %'
                  : '–';
  }
  function kz(lbl, wert) {
    return '<tr class="zeile-R"><td class="p-lbl">' + lbl + '</td>' +
      '<td class="p-wert"><span class="wert-ro">' + wert + '</span></td></tr>';
  }
  html += '<div class="karte"><h2>Kennzahlen</h2><table class="pos-tab">' +
    kz('Umsatzrentabilität (Jahresergebnis / Umsatz)', proz(d.ergebnis, d.umsatz));
  if (d.voll) {
    html += kz('Rohertragsquote (Rohertrag / Gesamtleistung)',
      proz(d.rohertrag, d.gesamtleistung)) +
      kz('Personalkostenquote (Personal / Gesamtleistung)',
      proz(d.personal, d.gesamtleistung));
  }
  html += kz('Eigenkapitalquote (Eigenkapital / Bilanzsumme)',
    proz(r.bilanz.eigenkapital, r.bilanz.summeAktiva)) + '</table></div>';

  // Kommentar / Notizen zur BWA (z. B. fuer Bank, Gesellschafter, Steuerberater)
  html += '<div class="karte"><h2>Kommentar / Notizen</h2>' +
    '<div class="karte-hint">Freitext zur Erläuterung der BWA. Wird auf der ' +
    'Druckansicht (BWA-Block) mit ausgegeben — gut für Vorlage bei Bank oder ' +
    'Gesellschafterversammlung.</div>' +
    '<textarea id="bwaKommentar" rows="5" style="width:100%;font-family:inherit">' +
    esc(a.bwaKommentar || '') + '</textarea>' +
    '<div class="btn-reihe" style="margin-top:8px">' +
    '<button class="btn" id="bwaKomSpeichern">Kommentar speichern</button>' +
    '<span id="bwaKomStatus" class="bu-tag" style="margin-left:10px"></span></div></div>';

  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };
  var btn = m.querySelector('#bwaKomSpeichern');
  if (btn) btn.onclick = function () {
    a.bwaKommentar = document.getElementById('bwaKommentar').value;
    speichereStill(function () {
      var st = document.getElementById('bwaKomStatus');
      if (st) {
        st.textContent = 'gespeichert';
        setTimeout(function () { if (st) st.textContent = ''; }, 2500);
      }
    });
  };
}

/* ===========================================================================
 * FRISTEN & PFLICHTEN
 * ========================================================================= */
function renderFristen(m) {
  var html = '<div class="kopf"><h1>Fristen &amp; Pflichten</h1>' +
    '<p>Die wichtigsten gesetzlichen Pflichten rund um den Jahresabschluss einer ' +
    'kleinen GmbH.</p></div>';

  // Lebende Fristen-Uebersicht aus dem aktuellen Datenbestand
  var liveFristen = Store.deadlines(S.unternehmen, S.abschluesse);
  if (liveFristen.length) {
    html += '<div class="karte"><h2>Aktuelle Fristen (aus deinen Daten)</h2>' +
      '<div class="karte-hint">Berechnet aus den Stichtagen deiner angelegten ' +
      'Abschlüsse — rot = verstrichen, gelb = innerhalb 30 Tagen, grün = > 30 Tage.</div>' +
      '<table class="liste"><thead><tr><th>Frist</th><th>Datum</th>' +
      '<th class="rechts">Resttage</th><th>Grundlage</th><th>Pflicht</th>' +
      '</tr></thead><tbody>';
    liveFristen.forEach(function (f) {
      var farbe = f.ampel === 'rot'  ? '#c14545'
                : f.ampel === 'gelb' ? '#e3b341'
                : '#5dc98f';
      var dot = '<span style="display:inline-block;width:10px;height:10px;' +
        'border-radius:50%;background:' + farbe + ';margin-right:6px"></span>';
      var rest = fristRest(f.restTage);
      var sprung = f.sprung
        ? ' <span class="btn btn-sm" data-fsprung="' + esc(JSON.stringify(f.sprung)) +
          '">öffnen</span>'
        : '';
      var ueb = f.uebermittlung
        ? '<div class="frist-uebermittlung" style="margin:3px 0 0 16px;font-size:11px;' +
          'color:#666;line-height:1.45">↪ ' + esc(f.uebermittlung.text) +
          (f.uebermittlung.link
            ? ' <a href="' + esc(f.uebermittlung.link) + '" target="_blank" rel="noopener">' +
              esc(f.uebermittlung.linkText || f.uebermittlung.link) + '</a>'
            : '') + '</div>'
        : '';
      html += '<tr><td>' + dot + esc(f.titel) + ueb + '</td>' +
        '<td class="mono">' + esc(f.frist) + '</td>' +
        '<td class="rechts mono">' + esc(rest) + '</td>' +
        '<td>' + esc(f.paragraph) + '</td>' +
        '<td>' + sprung + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }

  html += '<div class="karte"><h2>Was ist abzugeben?</h2><table class="frist-tab"><tbody>' +
    fr('Eröffnungsbilanz', 'Zu Beginn des Handelsgewerbes (§ 242 Abs. 1 HGB). ' +
       'Elektronisch ans Finanzamt nach § 5b EStG.') +
    fr('Jahresabschluss aufstellen', 'Grundsätzlich in den ersten drei Monaten des Folgegeschäftsjahrs. ' +
       'Kleine und Kleinstgesellschaften dürfen bei ordnungsgemäßem Geschäftsgang bis zu sechs Monate nutzen (§ 264 Abs. 1 HGB).') +
    fr('Feststellung und Ergebnisverwendung', 'Die Gesellschafter einer GmbH oder UG beschließen darüber in den ersten acht Monaten des Folgegeschäftsjahrs, bei kleinen und Kleinstgesellschaften in den ersten elf (§ 42a Abs. 2 GmbHG).') +
    fr('E-Bilanz ans Finanzamt', 'Bilanz und GuV elektronisch per Datenfernübertragung ' +
       '(§ 5b EStG), als XBRL über ERiC.') +
    fr('Offenlegung', 'Beim Unternehmensregister, innerhalb von 12 Monaten nach dem ' +
       'Bilanzstichtag, bei kapitalmarktorientierten Gesellschaften grundsätzlich schon nach vier Monaten (§ 325 HGB). ' +
       'Für Kleinstgesellschaften ist eine Hinterlegung der Bilanz mit Mitteilung zur Größenklasse möglich (§ 326 HGB).') +
    fr('Körperschaft-, Gewerbe-, Umsatzsteuererklärung', 'Elektronisch über ELSTER. ' +
       'Ohne Berater regulär 7 Monate nach Jahresende.') +
    '</tbody></table></div>';

  html += '<div class="karte"><h2>Wenn die Offenlegung versäumt wird</h2>' +
    '<div class="box box-warn"><b>Ordnungsgeld &ndash; § 335 HGB</b>' +
    'Das Bundesamt für Justiz kann ein Ordnungsgeldverfahren einleiten. Nach Zustellung der Androhung ' +
    'die sechswöchige Frist zur Nachholung oder zum Einspruch beachten. Ermäßigungen sind an Voraussetzungen gebunden.</div></div>';

  html += '<div class="karte"><h2>Aufbewahrung</h2><table class="frist-tab"><tbody>' +
    fr('10 Jahre', 'Jahresabschlüsse, Eröffnungsbilanzen, Inventare, Handelsbücher ' +
       '(§ 257 HGB, § 147 AO).') +
    fr('8 Jahre', 'Buchungsbelege (seit 2025 verkürzt durch das 4. Bürokratie' +
       'entlastungsgesetz).') +
    fr('6 Jahre', 'Empfangene und abgesandte Handels-/Geschäftsbriefe.') +
    '</tbody></table></div>';

  html += '<div class="box box-info"><b>Wichtiger Hinweis</b>Dieses Tool unterstützt dich ' +
    'bei der Erstellung der Bilanzen, ersetzt aber keine Steuer- oder Rechtsberatung. ' +
    'Bei komplexen Sachverhalten (Sacheinlagen, latente Steuern, Bewertungsfragen) ziehen ' +
    'Sie im Zweifel fachlichen Rat hinzu.</div>';

  m.innerHTML = html;
  m.querySelectorAll('[data-fsprung]').forEach(function (el) {
    el.onclick = function () {
      var s;
      try { s = JSON.parse(el.dataset.fsprung); } catch (e) { return; }
      if (s.abschlussId) mitSpeichern(function () { oeffneAbschluss(s.abschlussId, s.view); });
      else if (s.view) setView(s.view);
    };
  });
}

function fr(d, t) {
  return '<tr><td class="f-d">' + d + '</td><td>' + t + '</td></tr>';
}
