/* ===========================================================================
 * gdpdu.js  -  GDPdU-Export (Datenträgerüberlassung, Z3-Zugriff)
 * ---------------------------------------------------------------------------
 * Erzeugt eine Datenträgerüberlassung nach dem GDPdU-Beschreibungsstandard:
 * das Buchungsjournal als CSV (reine Datenzeilen) und eine beschreibende
 * index.xml, die Spalten, Typen und Trennzeichen für die Prüfsoftware der
 * Finanzverwaltung (z. B. IDEA) definiert.
 *
 * erzeuge(abschluss, unternehmen) -> { csvDateiname, csv, indexXml }
 * ========================================================================= */
(function (root, factory) {
  var calc = typeof module !== 'undefined' && module.exports ? require('./berechnung.js') : root.Berechnung;
  var api = factory(calc);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Gdpdu = api;
})(typeof self !== 'undefined' ? self : this, function (calc) {
  'use strict';

  function feld(s) {
    s = String(s == null ? '' : s);
    return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function xmlEsc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  function betrag2(v) {
    var cents = Math.round(calc.buchungsbetrag(v) * 100);
    var digits = String(Math.abs(cents)).padStart(3, '0');
    return (cents < 0 ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2);
  }

  /* Spaltenbeschreibung des Buchungsjournals (Reihenfolge = CSV-Reihenfolge). */
  var SPALTEN = [
    { name: 'Datum',           typ: 'date' },
    { name: 'Soll',            typ: 'alpha' },
    { name: 'Haben',           typ: 'alpha' },
    { name: 'Betrag',          typ: 'num' },
    { name: 'Buchungstext',    typ: 'alpha' },
    { name: 'Festgeschrieben', typ: 'alpha' },
    { name: 'Belegnummer', typ: 'alpha' },
    { name: 'Belegposition', typ: 'alpha' }
  ];

  // Erweiterung für den vollständigen Journalexport aus den Jahresakten.
  // Wert und Spaltentyp stehen in derselben Definition wie der Spaltenname.
  var ZUSATZ = [
    ['BuchungID', 'id'], ['StornoVon', 'stornoVon'], ['Storniert', function(b){return b.storniert ? 'ja' : 'nein';}],
    ['Leistungsdatum', 'leistungsdatum'], ['Rechnungsdatum', 'rechnungsdatum'], ['Rechnungseingang', 'rechnungseingang'],
    ['EUNetto', 'euNetto', 'num'], ['Steuersatz', 'steuersatz'], ['Steuerbetrag','steuerbetrag','num'], ['UStIDNr','ustIdNr'],
    ['ERechnungSHA256', 'eRechnungHash'], ['Belegname', function(b){return b.beleg && b.beleg.name;}],
    ['BelegSHA256', function(b){return b.beleg && b.beleg.sha256;}], ['AfAQuelle','afaQuelle'],
    ['FestAm', 'festAm'], ['Kettenposition', 'ketteNr'], ['Kettenformat', 'ketteVersion'], ['SHA256', 'hash'],
    ['Belegdatum', 'belegdatum'], ['Belegreferenz', 'belegreferenz']
  ].map(function (item) {return {name:item[0],value:item[1],typ:item[2] || 'alpha'};});

  function zusatzWerte(b) {
    return ZUSATZ.map(function(s) {
      var v = typeof s.value === 'function' ? s.value(b) : b[s.value];
      return s.typ === 'num' && v !== undefined && v !== null && v !== '' ? betrag2(v).replace('.', ',') : feld(v);
    });
  }

  /* CSV: reine Datenzeilen (ohne Kopf - die Spalten beschreibt die index.xml). */
  function csv(abschluss, options) {
    options = options || {};
    var bu = (abschluss && abschluss.buchungen) || [];
    var zeilen = bu.map(function (b) {
      return [
        feld(b.datum), feld(b.soll), feld(b.haben),
        betrag2(b.betrag).replace('.', ','), feld(b.text),
        b.fest ? 'ja' : 'nein'
      ].concat(options.receiptNumber ? [feld(b.belegnummer)] : [], options.receiptNumber && options.receiptPosition ? [feld(b.belegposition)] : [], options.extended ? zusatzWerte(b) : []).join(';');
    });
    return zeilen.join('\r\n') + (zeilen.length ? '\r\n' : '');
  }

  /* index.xml nach GDPdU-Beschreibungsstandard (gdpdu-01-09-2004.dtd). */
  function indexXml(abschluss, unternehmen, csvDateiname, options) {
    options = options || {};
    var a = abschluss || {}, u = unternehmen || {};
    var bis = a.gjBis || a.stichtag || '';
    var von = a.gjVon || (bis ? String(bis).slice(0,4) + '-01-01' : '');
    if (options.extended) {
      function validDate(day) {
        if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
        var date = new Date(day + 'T00:00:00Z');
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === day;
      }
      if (!validDate(von) || !validDate(bis) || von > bis ||
          (a.buchungen || []).some(function(b){ return !validDate(b.datum) || b.datum < von || b.datum > bis; }))
        throw Error('Zeitraum oder Buchungsdatum im Journal prüfen.');
    }
    var spaltenXml = SPALTEN.concat(options.extended ? ZUSATZ : []).filter(function(s){return (s.name !== 'Belegnummer' || options.receiptNumber) && (s.name !== 'Belegposition' || options.receiptNumber && options.receiptPosition);}).map(function (s) {
      var typ = s.typ === 'num' ? '<Numeric><Accuracy>2</Accuracy></Numeric>'
        : s.typ === 'date' ? '<Date><Format>YYYY-MM-DD</Format></Date>'
        : '<AlphaNumeric/>';
      return '        <VariableColumn>\n' +
        '          <Name>' + xmlEsc(s.name) + '</Name>\n' +
        '          ' + typ + '\n' +
        '        </VariableColumn>';
    }).join('\n');
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      (options.extended ? '' : '<!DOCTYPE DataSet SYSTEM "gdpdu-01-09-2004.dtd">\n') +
      '<DataSet>\n' +
      '  <Version>1.0</Version>\n' +
      '  <DataSupplier>\n' +
      '    <Name>' + xmlEsc(u.name || 'GmbH') + '</Name>\n' +
      '    <Location>' + xmlEsc(u.ort || '') + '</Location>\n' +
      '    <Comment>Datenträgerüberlassung aus OpenBilanz</Comment>\n' +
      '  </DataSupplier>\n' +
      '  <Media>\n' +
      '    <Name>Buchungsjournal ' + xmlEsc(a.bezeichnung || '') + '</Name>\n' +
      '    <Table>\n' +
      '      <URL>' + xmlEsc(csvDateiname) + '</URL>\n' +
      '      <Name>Buchungsjournal</Name>\n' +
      '      <Description>Buchungssätze des Abschlusses</Description>\n' +
      '      <Validity><Range><From>' + xmlEsc(von) + '</From><To>' + xmlEsc(bis) +
        '</To></Range><Format>YYYY-MM-DD</Format></Validity>\n' +
      '      <UTF8/>\n' +
      '      <DecimalSymbol>,</DecimalSymbol>\n' +
      '      <DigitGroupingSymbol>.</DigitGroupingSymbol>\n' +
      '      <VariableLength>\n' +
      '        <ColumnDelimiter>;</ColumnDelimiter>\n' +
      '        <RecordDelimiter>&#13;&#10;</RecordDelimiter>\n' +
      '        <TextEncapsulator>"</TextEncapsulator>\n' +
      spaltenXml + '\n' +
      '      </VariableLength>\n' +
      '    </Table>\n' +
      '  </Media>\n' +
      '</DataSet>\n';
  }

  function erzeuge(abschluss, unternehmen, options) {
    var basis = String((abschluss && abschluss.bezeichnung) || 'Abschluss')
      .replace(/[^\w]+/g, '_');
    var csvName = 'Buchungsjournal_' + basis + '.csv';
    return {
      csvDateiname: csvName,
      csv: csv(abschluss, options),
      indexXml: indexXml(abschluss, unternehmen, csvName, options)
    };
  }

  return { erzeuge: erzeuge, csv: csv, indexXml: indexXml, SPALTEN: SPALTEN };
});
