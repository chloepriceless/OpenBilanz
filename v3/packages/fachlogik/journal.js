/* Gemeinsame, rein lesende Journalabfragen für Browser und Node. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./berechnung.js'));
  else root.Journal = factory(root.Berechnung);
})(typeof self !== 'undefined' ? self : this, function (Berechnung) {
  'use strict';

  // Für die Startseite genügen Zähler und Meldezeiträume. Keine Buchungstexte
  // oder Beleginformationen mit der gesamten Abschlussliste transportieren.
  function kurzinfo(a) {
    var monate = new Set(), aktivitaet = {}, offen = 0, letzte = '';
    var buchungen = a.buchungen || [];
    buchungen.forEach(function (b) {
      if (!b) return;
      if (!b.fest) offen++;
      var d = String(b.datum || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      if (d > letzte) letzte = d;
      var monat = d.slice(0,7);
      if (!aktivitaet[monat]) aktivitaet[monat] = {offen:0, fest:0};
      aktivitaet[monat][b.fest ? 'fest' : 'offen']++;
      if (['3837', '3835', '3804', '3802', '3809'].some(function (nr) {
        return String(b.soll) === nr || String(b.haben) === nr;
      })) monate.add(d.slice(0, 7));
    });
    return { id: a.id, art: a.art, bezeichnung: a.bezeichnung, stichtag: a.stichtag,
      groessenklasse: a.groessenklasse, status: a.status, geaendertAm: a.geaendertAm,
      ...(a.aufgestelltAm ? { aufgestelltAm: a.aufgestelltAm } : {}),
      ...(a.festgestelltAm ? { festgestelltAm: a.festgestelltAm } : {}),
      gjVon: a.gjVon, gjBis: a.gjBis, aktivitaet: aktivitaet,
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
        zahl.format(Berechnung.num(b.betrag)), Berechnung.num(b.betrag).toFixed(2).replace('.', ',')].join(' ').toLowerCase();
      if (worte.every(function (w) { return text.indexOf(w) !== -1; })) treffer.push(i);
    });
    if (f.sortierung === 'datum' || f.sortierung === 'betrag') {
      treffer.sort(function (i,j) {
        return f.sortierung === 'betrag' ? Berechnung.buchungsbetrag(buchungen[j].betrag) - Berechnung.buchungsbetrag(buchungen[i].betrag) :
          String(buchungen[j].datum).localeCompare(String(buchungen[i].datum));
      });
    }
    return treffer;
  }
  // Kalender- und abweichende Geschäftsjahre ohne lokale Zeitzonen rechnen.
  // Auch Buchungen außerhalb des Zeitraums sichtbar lassen.
  function verlauf(a) {
    var werte = a.aktivitaet || {}, monate = new Set(Object.keys(werte));
    function index(d) {
      if (!/^\d{4}-(0[1-9]|1[0-2])-/.test(d)) return NaN;
      return Number(d.slice(0,4)) * 12 + Number(d.slice(5,7)) - 1;
    }
    var ende = index(a.gjBis || a.stichtag), start = a.gjVon ? index(a.gjVon) : ende - 11;
    if (ende - start <= 12) {
      for (var i = start; i <= ende; i++) {
        monate.add(Math.floor(i/12) + '-' + String(i%12 + 1).padStart(2,'0'));
      }
    }
    return Array.from(monate).sort().map(function (monat) {
      var m = werte[monat] || {offen:0, fest:0};
      return {monat:monat, offen:m.offen, fest:m.fest, anzahl:m.fest + m.offen};
    });
  }
  // Original und Gegenbuchung wirken ab dem jeweiligen Buchungsmonat.
  function monatsTrend(a) {
    var trends = {}, konten = new Map(), monate = verlauf(a);
    function add(konto, monat, cents) {
      if (!konten.has(konto)) konten.set(konto, {});
      var salden = konten.get(konto);
      salden[monat] = (salden[monat] || 0) + cents;
    }
    (a.buchungen || []).forEach(function (b) {
      if (!b.datum) return;
      var monat = String(b.datum).slice(0, 7), cents = Math.round(Berechnung.buchungsbetrag(b.betrag) * 100);
      add(b.soll, monat, cents);
      add(b.haben, monat, -cents);
    });
    konten.forEach(function (salden, konto) {
      var saldo = 0;
      trends[konto] = monate.map(function (m) {
        saldo += salden[m.monat] || 0;
        return saldo / 100;
      });
    });
    return trends;
  }
  return { kurzinfo: kurzinfo, filter: filter, verlauf: verlauf, monatsTrend: monatsTrend };
});
