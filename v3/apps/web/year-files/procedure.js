/* ===========================================================================
 * GoBD-VERFAHRENSDOKUMENTATION
 * ---------------------------------------------------------------------------
 * Geführter Fragebogen: die unternehmensspezifischen Angaben werden erfasst,
 * der Rest ist vorformuliert. Ergebnis ist ein druckbares Dokument.
 * ========================================================================= */
const controlFields = [
  ['versionen','Verfahrensversion und Änderungsverlauf','Gültig ab, Programmversion, Änderungen, Freigabe und Archiv der Vorversionen'],
  ['system','Systeme und Datenflüsse','Betriebsart, Speicherorte, Schnittstellen, Vorsysteme, Migration und Zuordnung der Datenfelder'],
  ['benutzung','Arbeitsanweisung','Von der Belegannahme bis zum Abschluss, Zeitpunkte, Freigaben, Ausnahmen und Vertretung'],
  ['betrieb','Betrieb und Störungen','Einrichtung, Updates, Ausfallverfahren, Nacharbeiten und Kontrollen nach Änderungen'],
  ['rechte','Rollen und Zugriffsprüfung','Vergabe, Entzug, Funktionstrennung und letzter Kontrollnachweis'],
  ['abgleich','Abstimmung und Festschreibung','Termine, Verantwortliche, Fehlbelege, Storno und getrennter Schutz der Monatsnachweise'],
  ['originale','Elektronische Originale','Eingang und Ausgang, XML und Stornos, Hashabgleich, Index und Ablageort'],
  ['restore','Wiederherstellungsprüfung','Datum, getesteter Zeitraum, Ergebnis und Abweichungen'],
  ['sperren','Aufbewahrung und Löschsperren','Beginn, Verlängerung bei offenen Verfahren und dokumentierte Löschfreigabe'],
  ['zugriff','Datenzugriff der Außenprüfung','Leserechte, Auswertungen und maschinelle Überlassung samt Importtest, Zeitraum und Mandant']
]
function verfahrensDok(u) {
  var v = u.verfahrensdoku || {};
  function f(key, fallback) { return esc(v[key] || fallback || '—'); }
  var h = '<h1>' + esc(u.name || 'Unternehmen') + '</h1>';
  h += '<div class="dok-sub">' + esc((u.plz || '') + ' ' + (u.ort || '')) +
    (u.hrNummer ? ' &middot; ' + esc(u.hrNummer) : '') + '</div>';
  h += '<h1 style="margin-top:14px">Verfahrensdokumentation</h1>';
  h += '<div class="dok-sub">zur ordnungsmäßigen Buchführung nach den GoBD' +
    ' &middot; Ausdruck vom ' + datumDe(new Date().toISOString().slice(0, 10)) + '</div>';
  h += '<h2>1. Allgemeines</h2><p>Diese Verfahrensdokumentation beschreibt das ' +
    'Verfahren der Buchführung und Belegverarbeitung der ' +
    esc(u.name || 'Gesellschaft') + ' nach den Grundsätzen zur ordnungsmäßigen ' +
    'Führung und Aufbewahrung von Büchern, Aufzeichnungen und Unterlagen in ' +
    'elektronischer Form sowie zum Datenzugriff (GoBD).</p>';
  h += '<h2>2. Belegwesen</h2>' +
    '<p><b>Verantwortlich für Belegerfassung und Buchführung:</b> ' +
    f('verantwortlich') + '</p>' +
    '<p><b>Erfassung und Behandlung der Belege:</b> ' +
    f('belegerfassung', 'Erfassung noch zu dokumentieren.') + '</p>' +
    '<p><b>Ablage der Belege:</b> ' + f('belegablage') + '</p>';
  h += '<h2>3. Buchführung</h2>' +
    '<p><b>Eingesetzte Software:</b> ' + f('software', 'OpenBilanz') + '</p>' +
    '<p><b>Kontenrahmen:</b> ' + f('kontenrahmen', 'SKR04') + '</p>' +
    '<p>Bei Änderungen über Jahresakten oder Buchungs-API zeichnet OpenBilanz 3 die betroffenen ' +
    'Journalzeilen mit vorherigem und neuem Stand, Zeitpunkt und Bearbeiter auf. Für manuell erfasste ' +
    'Abschlusswerte und Anhangangaben ist ein eigener Abschlussverlauf abrufbar. Der Verlauf ' +
    'beginnt mit der Nutzung dieser Funktion. Die Anwendung sperrt festgeschriebene Zeilen ' +
    'gegen Bearbeitung und Löschung. Korrekturen erfolgen über Stornobuchungen (§ 146 Abs. 4 AO).</p>';
  h += '<h2>4. Datensicherung und IT</h2>' +
    '<p><b>Datensicherung — Ort und Rhythmus:</b> ' + f('datensicherung') + '</p>' +
    '<p>Der Buchungsverlauf ist Bestandteil der OB3-Sicherung. Ein OBZ-Export der Jahresakten ' +
    'enthält diesen V3-Verlauf nicht. Speicherort, Zugriffsrechte, Sicherungsrhythmus und ' +
    'Wiederherstellungsprüfung sind für den tatsächlichen Betrieb zu dokumentieren.</p>';
  h += '<h2>5. Aufbewahrung</h2>' +
    '<p><b>Aufbewahrungsort der Unterlagen:</b> ' + f('aufbewahrungsort') + '</p>' +
    '<p>Die Regelfristen betragen zehn Jahre für Bücher, Inventare, Eröffnungsbilanzen, Jahresabschlüsse ' +
    'und die zum Verständnis nötigen Organisationsunterlagen, acht Jahre für Buchungsbelege und sechs Jahre ' +
    'für Handels- oder Geschäftsbriefe (§ 257 HGB, § 147 AO). Fristbeginn, weitere Funktionen eines Dokuments, ' +
    'Sondervorschriften und noch offene Steuerverfahren vor jeder Löschung prüfen.</p>';
  h += '<h2>6. Internes Kontrollsystem</h2><p>' +
    f('iks', 'Kontrollen noch zu dokumentieren.') + '</p>';
  h += '<h2>7. Nachweise des Betriebs</h2>' + controlFields.map(([key,label]) =>
    '<p><b>' + esc(label) + '</b><br>' + f(key, 'Offen') + '</p>').join('');
  if (['verantwortlich','belegerfassung','belegablage','datensicherung','aufbewahrungsort','iks',
       ...controlFields.map(([key])=>key)].some(key=>!String(v[key]||'').trim()))
    h = '<p><b>Entwurf · Betriebsangaben fehlen</b></p>' + h;
  h += '<div class="dok-fuss">Erstellt mit OpenBilanz. Die Verfahrens' +
    'dokumentation ist bei Verfahrensänderungen fortzuschreiben.</div>';
  return h;
}
function renderVerfahrensdoku(m) {
  if (!S.unternehmen) { setView('stammdaten'); return; }
  var u = structuredClone(S.unternehmen);
  u.verfahrensdoku = u.verfahrensdoku || {};
  var v = u.verfahrensdoku;
  function fld(key, label, sub, typ) {
    var val = v[key] || '';
    if (typ === 'area') {
      return feldWrap(label, sub, '<textarea data-vd="' + key + '">' + esc(val) +
        '</textarea>');
    }
    return feldWrap(label, sub, '<input data-vd="' + key + '" value="' + esc(val) + '">');
  }
  var html = '<div class="kopf no-print"><h1>Verfahrensdokumentation</h1>' +
    '<p>Geführter Fragebogen für die GoBD-Verfahrensdokumentation.</p></div>';
  html += '<div class="box box-info no-print"><b>GoBD</b>Die GoBD verlangen eine ' +
    'Verfahrensdokumentation, die das Buchführungs- und Belegverfahren ' +
    'nachvollziehbar beschreibt. Die folgenden Angaben füllen die ' +
    'unternehmensspezifischen Teile aus. Die Vorlage an den tatsächlichen Betrieb anpassen. ' +
    'Frühere Eingaben bleiben ab Einführung der Versionierung in der OB3-Sicherung erhalten. ' +
    'Jede freigegebene Fassung einschließlich Anlagen zusätzlich getrennt archivieren. Keine Passwörter eintragen.</div>';
  html += '<div class="karte no-print"><h2>Angaben</h2><div class="gitter g2">' +
    fld('verantwortlich', 'Verantwortlich für Belegerfassung und Buchführung',
      'z. B. die Geschäftsführung') +
    fld('belegablage', 'Ablageort der Belege', 'z. B. Ordner, DMS, Cloud') +
    fld('software', 'Eingesetzte Software', 'Standard: OpenBilanz') +
    fld('kontenrahmen', 'Kontenrahmen', 'SKR04 oder SKR03') +
    fld('datensicherung', 'Datensicherung — Ort und Rhythmus',
      'Betriebsart, Speicherort, OB3-Sicherungen, Zugriff und Wiederherstellung') +
    fld('aufbewahrungsort', 'Aufbewahrungsort der Unterlagen', '') +
    '</div><div class="gitter" style="margin-top:12px">' +
    fld('belegerfassung', 'Erfassung und Behandlung der Belege', '', 'area') +
    fld('iks', 'Internes Kontrollsystem', '', 'area') +
    controlFields.map(([key,label,hint]) => fld(key,label,hint,'area')).join('') +
    '</div><div class="btn-reihe"><button class="btn btn-pri" id="vdSpeichern">' +
    'Speichern &amp; aktualisieren</button></div></div>';
  html += '<div class="btn-reihe no-print"><button class="btn btn-pri" id="vdDruck">' +
    'Drucken / als PDF speichern</button>' +
    (Store.procedureHistory().length ? '<button class="btn" id="vdVerlauf">Änderungsverlauf als JSON</button>' : '') + '</div>';
  html += '<div class="dok">' + verfahrensDok(u) + '</div>';
  m.innerHTML = html;
  m.querySelector('#vdSpeichern').onclick = function () {
    m.querySelectorAll('[data-vd]').forEach(function (el) { v[el.dataset.vd] = el.value; });
    Store.speichereUnternehmen(u).then(function (g) {
      if (g && !g.fehler) S.unternehmen = g;
      hinweisToast('Verfahrensdokumentation gespeichert.');
      renderVerfahrensdoku(m);
    }).catch(fehlerToast);
  };
  var historyButton = m.querySelector('#vdVerlauf');
  if (historyButton) historyButton.onclick = function () {
    ladeDatei(JSON.stringify(Store.procedureHistory(), null, 2), 'Verfahrensverlauf.json', 'application/json');
  };
  m.querySelector('#vdDruck').onclick = function () { window.print(); };
}
