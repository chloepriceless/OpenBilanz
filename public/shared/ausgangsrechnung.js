/* ===========================================================================
 * ausgangsrechnung.js  -  Helfer für ausgehende Rechnungen
 * ---------------------------------------------------------------------------
 * Bündelt die Cross-Cutting-Logik, die Stammdaten, Editor und Renderer
 * gemeinsam brauchen:
 *
 *   defaults(unternehmen)            sichere Default-Strukturen für fehlende
 *                                    Stammdatenfelder (rechnungsAngaben,
 *                                    rechnungsnummern, kunden, …)
 *   eigeneAusUnternehmen(u)          aus Unternehmensdaten die effektiven
 *                                    Rechnungs-Eigen-Angaben ableiten
 *                                    (rechnungsAngaben hat Vorrang vor den
 *                                    Hauptfeldern)
 *   naechsteNummer(u, datum)         lückenlose nächste Rechnungsnummer aus
 *                                    dem Schema. Mutiert u.rechnungsnummern
 *                                    NICHT — Vergabe geschieht erst beim
 *                                    Festschreiben (s. vergebeNummer).
 *   vergebeNummer(u, datum)          tatsächlicher Vergabevorgang (mutiert)
 *   buchungenAusRechnung(r, idStamp) Buchungssatz/-sätze (Forderung, USt,
 *                                    optional § 13b) für eine versendete
 *                                    Rechnung
 *
 * Steuerlogik konsistent zu xrechnung-ubl.js (STEUERLOGIK).
 * ========================================================================= */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Ausgangsrechnung = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* SKR04-Konten, die der Buchungsautomat verwendet. Wir bleiben strikt
   * auf konservativen, weit verbreiteten Standardkonten — keine Spezialfälle. */
  var KTO = {
    forderung:        '1200',  /* Bank — wird beim Versand auf Forderung umgehängt; */
                               /* tatsächlich: 1200 = Forderungen aLuL (SKR04) */
    forderungLuL:     '1200',  /* Forderungen aus Lieferungen und Leistungen */
    erloese19:        '4400',  /* Erlöse 19 % USt */
    erloese7:         '4300',  /* Erlöse 7 % USt */
    erloeseInnergem:  '4125',  /* Steuerfreie innergem. Lieferung § 4 Nr. 1b UStG */
    erloeseSteuerfrei:'4150',  /* Sonstige steuerfreie Umsätze (z. B. § 4 Nr. 2-7 UStG) */
    erloeseEU:        '4336',
    erloese13b:       '4337',  /* Steuerschuldnerschaft des Leistungsempfängers */
    ust19:            '3806',  /* Umsatzsteuer 19 % (SKR04) */
    ust7:             '3801'   /* Umsatzsteuer 7 % (SKR04) */
  };

  function num(s) {
    // Gespeicherte JS-Zahl unveraendert durchreichen (sonst wuerde z. B. 1.234
    // ueber den String-Pfad als Tausender "1234" fehlinterpretiert).
    if (typeof s === 'number') return isFinite(s) ? s : 0;
    var t = String(s == null ? '' : s).replace(/\s/g, '');
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');  // "1.234,56" -> "1234.56"
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');   // "12.500" -> Tausender
    var n = parseFloat(t);
    return isFinite(n) ? n : 0;
  }
  function cent(n) { return Math.round((num(n) + Number.EPSILON) * 100) / 100; }

  /* Schlüssel im Pro-Jahr-Zähler. Schemata MIT {JAHR} bekommen je Kalenderjahr
   * einen eigenen, lückenlosen Kreis; Schemata OHNE {JAHR} (durchlaufende
   * Nummerierung) teilen sich den gemeinsamen Schlüssel '*'. */
  function zaehlerKey(schema, datum) {
    return /\{JAHR\}/.test(String(schema || 'RE-{JAHR}-{NR:04}'))
      ? String(jahrAus(datum)) : '*';
  }
  /* Migriert das alte Single-Zähler-Modell { jahr, naechste } self-migrating
   * (idempotent) auf den Pro-Jahr-Zähler { zaehler: { <jahr>: <naechste> } }.
   * Behebt H2: ein globaler Zähler wurde bei Rücksprung ins schon-begonnene
   * Jahr fälschlich auf 1 zurückgesetzt → Doppelnummer (§ 14 Abs. 4 Nr. 4 UStG).
   * Greift genau einmal — sobald `zaehler` existiert, ist es ein No-Op. */
  function migriereNummern(rn) {
    if (rn && (!rn.zaehler || typeof rn.zaehler !== 'object')) {
      rn.zaehler = {};
      /* Alten Single-Zähler übernehmen. Bei {JAHR}-Schema ohne gültiges `jahr`
       * (Altzustand des UI-Zweitbefunds: `naechste` wurde ohne `jahr` gesetzt)
       * den manuell gesetzten Startwert auf das laufende Kalenderjahr RETTEN,
       * statt ihn zu verwerfen — sonst lautloser Verlust + Reset-auf-1 mit
       * Doppelnummern-Potenzial (§ 14 Abs. 4 Nr. 4 UStG / GoBD). */
      if (rn.naechste > 0) {
        var key = /\{JAHR\}/.test(String(rn.schema || 'RE-{JAHR}-{NR:04}'))
          ? String(rn.jahr > 0 ? rn.jahr : new Date().getFullYear()) : '*';
        rn.zaehler[key] = rn.naechste;
      }
    }
    return rn;
  }

  function defaults(u) {
    var d = u || {};
    if (!d.kunden)         d.kunden = [];
    if (!d.rechnungsnummern) d.rechnungsnummern = { schema: 'RE-{JAHR}-{NR:04}',
                                                     zaehler: {} };
    migriereNummern(d.rechnungsnummern);
    if (!d.rechnungsAngaben) d.rechnungsAngaben = {};
    return d;
  }
  function eigeneAusUnternehmen(u) {
    var d = defaults(u);
    var r = d.rechnungsAngaben || {};
    return {
      name:            r.name            || d.name            || '',
      strasse:         r.strasse         || d.strasse         || '',
      plz:             r.plz             || d.plz             || '',
      ort:             r.ort             || d.ort             || '',
      land:            r.land            || 'DE',
      stNr:            r.stNr            || d.steuernummer    || '',
      ustId:           r.ustId           || d.wirtschaftsidnr || '',
      registergericht: r.registergericht || d.registergericht || '',
      hrNummer:        r.hrNummer        || d.hrNummer        || '',
      ansprechpartner: r.ansprechpartner || (d.geschaeftsfuehrer || [])[0] || '',
      telefon:         r.telefon         || '',
      email:           r.email           || '',
      bank:            r.bank            || {}
    };
  }
  /* Schema-Platzhalter ersetzen. Unterstützt {JAHR} und {NR[:<breite>]}. */
  function formatNummer(schema, jahr, nr) {
    var s = String(schema || 'RE-{JAHR}-{NR:04}');
    s = s.replace(/\{JAHR\}/g, String(jahr));
    s = s.replace(/\{NR(?::(\d+))?\}/g, function (_, breite) {
      var b = parseInt(breite, 10) || 0;
      var str = String(nr);
      while (str.length < b) str = '0' + str;
      return str;
    });
    return s;
  }
  function jahrAus(datum) {
    var m = /^(\d{4})/.exec(String(datum || ''));
    return m ? parseInt(m[1], 10) : new Date().getFullYear();
  }
  /* Liefert die nächste freie Rechnungsnummer für das gegebene Datum, OHNE
   * den Zähler zu mutieren — für Vorschauen im Editor. */
  function naechsteNummer(u, datum) {
    var d = defaults(u);
    var rn = d.rechnungsnummern;
    var j = jahrAus(datum);
    var nr = rn.zaehler[zaehlerKey(rn.schema, datum)] || 1;
    return formatNummer(rn.schema, j, nr);
  }
  /* Tatsächlicher Vergabevorgang: Zähler des betroffenen Jahres weiterstellen,
   * neue Nummer zurückgeben. Jeder Kalenderjahr-Kreis (bzw. der durchlaufende
   * Kreis bei Schemata ohne {JAHR}) zählt unabhängig — ein Rücksprung ins
   * Vorjahr stellt NUR dessen Zähler weiter und lässt das laufende Jahr
   * unberührt (kein fälschlicher Reset → keine Doppelnummer). */
  function vergebeNummer(u, datum) {
    var d = defaults(u);
    var rn = d.rechnungsnummern;
    var j = jahrAus(datum);
    var key = zaehlerKey(rn.schema, datum);
    var nr = rn.zaehler[key] || 1;
    rn.zaehler[key] = nr + 1;
    return formatNummer(rn.schema, j, nr);
  }
  /* Wählt das passende Erlös-/USt-Konto für eine Position abhängig von der
   * Steuerlogik der Rechnung und vom Steuersatz der Position. */
  function konten(besonderheit, ustSatz) {
    if (besonderheit === 'INNERGEM_LEISTUNG') return { erlos: KTO.erloeseEU, ust: null };
    if (besonderheit === 'REVERSE_CHARGE_13b') {
      return { erlos: KTO.erloese13b, ust: null };
    }
    if (besonderheit === 'INNERGEM_LIEFERUNG') {
      return { erlos: KTO.erloeseInnergem, ust: null };
    }
    if (besonderheit === 'STEUERFREI_§4') {
      return { erlos: KTO.erloeseSteuerfrei, ust: null };
    }
    if (besonderheit === 'KLEINUNTERNEHMER_19') {
      return { erlos: '4185', ust: null };
    }
    /* NORMAL: Satz entscheidet. 19 → 4400/3806; 7 → 4300/3801. */
    if (Math.abs(num(ustSatz) - 7) < 0.001) {
      return { erlos: KTO.erloese7, ust: KTO.ust7 };
    }
    return { erlos: KTO.erloese19, ust: KTO.ust19 };
  }
  /* Erzeugt die Buchungssätze für eine Ausgangsrechnung. Pro Erlöskonto/Satz
   * eine eigene Buchung (Forderung an Erlös) + eine USt-Buchung gegen die
   * Forderung. So bleibt die Aufteilung im Buchungsjournal sichtbar.
   *
   * Rückgabe: Array von Buchungs-Objekten (id, datum, soll, haben, betrag,
   * text), die der Aufrufer direkt in a.buchungen pushen kann. */
  function buchungenAusRechnung(r, idStamp) {
    var stamp = String(idStamp || Date.now());
    var out = [];
    /* Pro Satz das Mengengerüst zusammenrechnen. */
    var perSatz = {};
    (r.positionen || []).forEach(function (p) {
      var n = cent(num(p.menge) * num(p.einzelpreis));
      var satz = num(p.ustSatz);
      var k = String(satz);
      if (!perSatz[k]) perSatz[k] = { satz: satz, netto: 0 };
      perSatz[k].netto = cent(perSatz[k].netto + n);
    });
    var bes = r.besonderheit || 'NORMAL';
    var standard = (bes === 'NORMAL');
    /* Für Sonderfälle alles auf einen 0-%-Block zusammenkippen — die
     * Aufteilung nach Position ist dort steuerlich irrelevant. */
    if (!standard) {
      var summe = 0;
      Object.keys(perSatz).forEach(function (k) { summe = cent(summe + perSatz[k].netto); });
      perSatz = { '0': { satz: 0, netto: summe } };
    }
    var i = 0;
    Object.keys(perSatz).forEach(function (k) {
      var g = perSatz[k];
      var kk = konten(bes, g.satz);
      var ust = cent(g.netto * (standard ? g.satz / 100 : 0));
      var textBase = 'Ausgangsrechnung ' + (r.nummer || '') +
        ((r.kundeSnapshot && r.kundeSnapshot.name) ? ' ' + r.kundeSnapshot.name : '');
      /* Forderung an Erlös (netto). */
      out.push({
        id: 'B-AR-' + stamp + '-' + (i++),
        datum: r.datum,
        soll: KTO.forderungLuL,
        haben: kk.erlos,
        betrag: g.netto,
        text: (textBase + (standard ? ' (Netto ' + g.satz + '%)' : '')).slice(0, 200)
      });
      if (standard && ust > 0.005 && kk.ust) {
        /* USt-Buchung: zusätzlicher Forderungs-Anteil gegen Umsatzsteuer.
         * Üblicher Brutto-Split: Forderung 119 an Erlös 100 + USt 19. */
        out.push({
          id: 'B-AR-' + stamp + '-' + (i++),
          datum: r.datum,
          soll: KTO.forderungLuL,
          haben: kk.ust,
          betrag: ust,
          text: (textBase + ' (USt ' + g.satz + '%)').slice(0, 200)
        });
      }
    });
    if(r.art==='GUTSCHRIFT') throw Error('Gutschrift fachlich prüfen und getrennt buchen. Keine automatische Erlösbuchung.');
    return out;
  }

  return {
    KONTEN: KTO,
    defaults: defaults,
    eigeneAusUnternehmen: eigeneAusUnternehmen,
    naechsteNummer: naechsteNummer,
    vergebeNummer: vergebeNummer,
    buchungenAusRechnung: buchungenAusRechnung,
    formatNummer: formatNummer
  };
});
