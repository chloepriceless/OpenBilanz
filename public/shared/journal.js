/* Gemeinsame, rein lesende Journalabfragen für Browser und Node. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.Journal = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Für die Startseite genügen Zähler und Meldezeiträume. Keine Buchungstexte
  // oder Beleginformationen mit der gesamten Abschlussliste transportieren.
  function kurzinfo(a) {
    var monate = new Set(), offen = 0, letzte = '';
    var buchungen = a.buchungen || [];
    buchungen.forEach(function (b) {
      if (!b) return;
      if (!b.fest) offen++;
      var d = String(b.datum || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      if (d > letzte) letzte = d;
      if (['3837', '3835', '3804', '3802'].some(function (nr) {
        return String(b.soll) === nr || String(b.haben) === nr;
      })) monate.add(d.slice(0, 7));
    });
    return { id: a.id, art: a.art, bezeichnung: a.bezeichnung, stichtag: a.stichtag,
      groessenklasse: a.groessenklasse, status: a.status, geaendertAm: a.geaendertAm,
      anzahl: buchungen.length, offen: offen, letzteBuchung: letzte,
      ustSonderMonate: Array.from(monate).sort() };
  }

  var zahl = new Intl.NumberFormat('de-DE', {minimumFractionDigits:2, maximumFractionDigits:2});

  // Originalindizes bleiben für Bearbeiten und Löschen erhalten.
  function filter(buchungen, f) {
    var worte = (f.suche || '').trim().toLowerCase().split(/\s+/);
    var treffer = [];
    buchungen.forEach(function (b, i) {
      if (f.status === 'offen' && b.fest) return;
      if (f.status === 'fest' && !b.fest) return;
      if (f.status === 'storno' && !(b.storniert || b.stornoVon)) return;
      if (f.status === 'ohneBeleg' && b.beleg) return;
      if (f.monat && String(b.datum || '').slice(0, 7) !== f.monat) return;
      if (!worte[0]) { treffer.push(i); return; }
      var text = [b.datum, b.text, b.soll, b.haben, b.beleg && b.beleg.name, b.betrag,
        zahl.format(b.betrag), Number(b.betrag).toFixed(2).replace('.', ',')].join(' ').toLowerCase();
      if (worte.every(function (w) { return text.indexOf(w) !== -1; })) treffer.push(i);
    });
    return treffer;
  }
  return { kurzinfo: kurzinfo, filter: filter };
});
