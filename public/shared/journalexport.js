/* ===========================================================================
 * journalexport.js  -  Buchungsjournal als CSV und JSON exportieren
 * ---------------------------------------------------------------------------
 * Maschinenlesbarer Export der Buchungssätze eines Abschlusses:
 *   csv(abschluss)  - Semikolon-CSV mit Kopfzeile, für Tabellenkalkulation.
 *   json(abschluss) - JSON mit Metadaten, für eigene Skripte/Pipelines.
 *
 * Der vollständige maschinenlesbare Datenexport (Unternehmen + alle
 * Abschlüsse) ist die unverschlüsselte .obz-Sicherung - sie ist reines JSON.
 * Aufbau aller Formate: siehe DATENFORMATE.md.
 * ========================================================================= */
(function (root, factory) {
  var Version = (typeof module !== 'undefined' && module.exports)
    ? require('./version.js') : root.Version;
  var ReceiptFields = (typeof module !== 'undefined' && module.exports) ? require('./receipt-fields.js') : root.ReceiptFields;
  var api = factory(Version, ReceiptFields);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JournalExport = api;
})(typeof self !== 'undefined' ? self : this, function (Version, ReceiptFields) {
  'use strict';

  /* CSV-Feld: in "…" einschließen, sobald Sonderzeichen vorkommen. */
  function feld(s) {
    s = String(s == null ? '' : s);
    return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function betrag2(v) {
    return (Math.round((Number(v) || 0) * 100) / 100).toFixed(2);
  }

  /* Buchungsjournal als CSV (Semikolon-getrennt, mit Kopfzeile, BOM für Excel). */
  function csv(abschluss, options) {
    options = ReceiptFields.options(options);
    var bu = (abschluss && abschluss.buchungen) || [];
    var zeilen = ['Datum;Soll;Haben;Betrag;Text;Festgeschrieben' + (options.receiptNumber ? ';Belegnummer' : '') + (options.receiptPosition ? ';Belegposition' : '')];
    bu.forEach(function (b) {
      zeilen.push([
        feld(b.datum), feld(b.soll), feld(b.haben),
        betrag2(b.betrag).replace('.', ','), feld(b.text),
        b.fest ? 'ja' : 'nein'
      ].concat(options.receiptNumber ? [feld(b.belegnummer)] : [], options.receiptPosition ? [feld(b.belegposition)] : []).join(';'));
    });
    return '﻿' + zeilen.join('\r\n') + '\r\n';
  }

  /* Buchungsjournal als JSON mit Metadaten. */
  function json(abschluss, options) {
    var a = abschluss || {};
    return JSON.stringify({
      format: 'openbilanz-journal',
      version: 1,
      exportiertAm: new Date().toISOString(),
      erzeugtMit: Version.signatur(),
      abschluss: {
        id: a.id || null, bezeichnung: a.bezeichnung || null,
        art: a.art || null, stichtag: a.stichtag || null
      },
      buchungen: (a.buchungen || []).map(function (b) {
        return ReceiptFields.project({
          datum: b.datum || null, soll: b.soll || null, haben: b.haben || null,
          betrag: Math.round((Number(b.betrag) || 0) * 100) / 100,
          text: b.text || '', festgeschrieben: !!b.fest,
          belegnummer: b.belegnummer || '', belegposition: b.belegposition || ''
        }, options);
      })
    }, null, 2);
  }

  return { csv: csv, json: json };
});
