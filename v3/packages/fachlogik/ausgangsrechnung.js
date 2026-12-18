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
  var api = factory(typeof module !== 'undefined' && module.exports ? require('./xrechnung-ubl.js') : root.XRechnungUBL);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Ausgangsrechnung = api;
})(typeof self !== 'undefined' ? self : this, function (UBL) {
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
    erloeseSteuerfreiOhneVst:'4100', /* Steuerfreie Umsätze § 4 Nr. 8 ff. UStG (UStVA Kz 48) */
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
      /* Nur die USt-IdNr. aus den Rechnungs-Angaben. Die Wirtschafts-IdNr.
       * (§ 139c AO, Form DE123456789-00001) ist keine USt-IdNr. und gehört
       * nicht als BT-31 auf die Rechnung. */
      ustId:           r.ustId           || '',
      rechtsangaben: [d.rechtsform === 'UG' ? 'UG (haftungsbeschränkt)' : d.rechtsform, d.sitz && 'Sitz: ' + d.sitz, r.registergericht || d.registergericht,
        Array.isArray(d.geschaeftsfuehrer) && d.geschaeftsfuehrer.length && 'Geschäftsführung: ' + d.geschaeftsfuehrer.join(', '),
        d.aufsichtsratsvorsitz && 'Aufsichtsratsvorsitz: ' + d.aufsichtsratsvorsitz].filter(Boolean).join(' · '),
      registergericht: r.registergericht || d.registergericht || '',
      hrNummer:        r.hrNummer        || d.hrNummer        || '',
      ansprechpartner: r.ansprechpartner || (d.geschaeftsfuehrer || [])[0] || '',
      telefon:         r.telefon         || '',
      email:           r.email           || '',
      bank:            r.bank            || {},
      kleinunternehmer: istKleinunternehmer(d)
    };
  }
  function istKleinunternehmer(u) {
    return !!u && (u.kleinunternehmer === 'ja' || u.kleinunternehmer === true);
  }
  /* Steuerfall gegen die Stammdaten: Ein Kleinunternehmer, der USt ausweist,
   * schuldet sie nach § 14c Abs. 1 UStG; umgekehrt fehlte ohne § 19 die
   * Umsatzsteuer. Liefert die Fehlermeldung oder ''. */
  function steuerfallFehler(besonderheit, kleinunternehmer) {
    var bes = besonderheit || 'NORMAL';
    if (kleinunternehmer && bes === 'NORMAL')
      return 'Laut Stammdaten gilt die Kleinunternehmerregelung (§ 19 UStG). Ein USt-Ausweis würde nach § 14c UStG geschuldet. Steuerlogik „§ 19 UStG — Kleinunternehmer" wählen oder die Stammdaten ändern.';
    if (!kleinunternehmer && bes === 'KLEINUNTERNEHMER_19')
      return 'Laut Stammdaten gilt keine Kleinunternehmerregelung (§ 19 UStG). Steuerlogik prüfen oder die Stammdaten ändern.';
    return '';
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
    /* § 4 Nr. 8-29 UStG (z. B. Vermietung, Finanzumsätze): steuerfrei OHNE
     * Vorsteuerabzug -> 4100, in der UStVA Kz 48 statt Kz 43. */
    if (besonderheit === 'STEUERFREI_§4_OHNE_VST') {
      return { erlos: KTO.erloeseSteuerfreiOhneVst, ust: null };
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
  function buchungsdatum(r) {
    if (r.art === 'STORNO') return r.datum;
    function gueltig(d) {
      return /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) &&
        new Date(d).toISOString().slice(0,10) === d;
    }
    var von = r.leistungszeitraumVon, bis = r.leistungszeitraumBis;
    if ((von || bis) && (!gueltig(von) || !gueltig(bis) || von > bis ||
        (r.leistungsdatum && r.leistungsdatum !== bis)))
      throw Error('Leistungszeitraum prüfen. Als Leistungsdatum das Ende angeben oder das Einzelterminfeld leeren.');
    var tag = bis || r.leistungsdatum;
    if (!gueltig(tag) || !gueltig(r.datum)) throw Error('Gültiges Leistungs- und Rechnungsdatum erforderlich.');
    if (tag > r.datum) throw Error('Vorausrechnungen gesondert prüfen und manuell buchen.');
    if (r.besonderheit === 'INNERGEM_LIEFERUNG') {
      // § 18b UStG: spätestens im auf die Lieferung folgenden Monat.
      var grenze = new Date(Date.UTC(+tag.slice(0,4), +tag.slice(5,7) + 1, 0)).toISOString().slice(0,10);
      return r.datum < grenze ? r.datum : grenze;
    }
    return tag.slice(0,7) === r.datum.slice(0,7) ? r.datum : tag;
  }
  function buchungenAusRechnung(r, idStamp, aktuell) {
    var stamp = String(idStamp || Date.now());
    var out = [];
    var bes = r.besonderheit || 'NORMAL';
    var standard = bes === 'NORMAL';
    if (!Object.prototype.hasOwnProperty.call(UBL.STEUERLOGIK, bes)) throw Error('Steuerlogik prüfen.');
    if (!r.positionen || !r.positionen.length) throw Error('Positionen fehlen.');
    r.positionen.forEach(function (p) {
      var menge = Number(p.menge), preis = Number(p.einzelpreis);
      if (!(menge > 0 && preis > 0) || Math.round(menge*10000)/10000 !== menge ||
          Math.round(preis*100)/100 !== preis ||
          !Number.isSafeInteger(Math.round(menge*10000)*Math.round(preis*100)) ||
          UBL.positionsNetto(menge,preis) <= 0) throw Error('Menge und Preis prüfen. Mindestens ein Cent pro Position.');
      if (standard && ![7,19].includes(Number(p.ustSatz))) throw Error('Steuersatz 7 oder 19 % wählen.');
    });
    var datum = aktuell || r.leistungsdatum || r.leistungszeitraumBis ? buchungsdatum(r) : r.datum;
    var perSatz = UBL.summen(r).agg.gruppen;
    var i = 0;
    /* Stornorechnung: dieselben Sätze mit vertauschtem Soll und Haben,
     * datiert auf die Stornorechnung (Berichtigung im Storno-Zeitraum). */
    var storno = r.art === 'STORNO';
    function satz(id, gegen, betrag, text) {
      return { id: id, datum: datum,
        soll: storno ? gegen : KTO.forderungLuL, haben: storno ? KTO.forderungLuL : gegen,
        betrag: betrag, text: text.slice(0, 200) };
    }
    Object.keys(perSatz).forEach(function (k) {
      var g = perSatz[k];
      var kk = konten(bes, g.satz);
      if (aktuell && bes === 'KLEINUNTERNEHMER_19' && r.art !== 'STORNO' && r.datum >= '2026-01-01') kk.erlos = '4184';
      if (aktuell && bes === 'KLEINUNTERNEHMER_19' && r.art === 'STORNO' && aktuell === '4184') kk.erlos = '4184';
      var ust = g.ust;
      var textBase = (storno ? 'Stornorechnung ' + (r.nummer || '') + ' zu ' + (r.stornoVon || '')
                             : 'Ausgangsrechnung ' + (r.nummer || '')) +
        ((r.kundeSnapshot && r.kundeSnapshot.name) ? ' ' + r.kundeSnapshot.name : '');
      /* Forderung an Erlös (netto). */
      out.push(satz('B-AR-' + stamp + '-' + (i++), kk.erlos, g.netto,
        textBase + (standard ? ' (Netto ' + g.satz + '%)' : '')));
      if (standard && ust > 0.005 && kk.ust) {
        /* USt-Buchung: zusätzlicher Forderungs-Anteil gegen Umsatzsteuer.
         * Üblicher Brutto-Split: Forderung 119 an Erlös 100 + USt 19. */
        out.push(satz('B-AR-' + stamp + '-' + (i++), kk.ust, ust,
          textBase + ' (USt ' + g.satz + '%)'));
      }
    });
    if(r.art==='GUTSCHRIFT') throw Error('Gutschrift fachlich prüfen und getrennt buchen. Keine automatische Erlösbuchung.');
    return out;
  }

  function pruefeRechnung(r, a, aktuell) {
    var bis = a.gjBis || a.stichtag;
    var von = a.gjVon || String(bis).slice(0,4)+'-01-01';
    if (!bis || !/^\d{4}-\d{2}-\d{2}$/.test(r.datum) || isNaN(Date.parse(r.datum)) ||
        new Date(r.datum).toISOString().slice(0,10) !== r.datum || r.datum < von || r.datum > bis)
      throw Error('Rechnungsdatum muss im Geschäftsjahr liegen.');
    var e = r.ausstellerSnapshot;
    /* Die Stornorechnung übernimmt den Steuerfall des Originals, auch wenn
     * sich die Stammdaten inzwischen geändert haben. */
    if (r.art !== 'STORNO' && e && typeof e.kleinunternehmer === 'boolean') {
      var sf = steuerfallFehler(r.besonderheit, e.kleinunternehmer);
      if (sf) throw Error(sf);
    }
    if (aktuell && r.art !== 'STORNO') {
      var leistung = r.leistungszeitraumBis || r.leistungsdatum;
      if (leistung < von || r.leistungszeitraumVon && r.leistungszeitraumVon < von || buchungsdatum(r) < von) throw Error('Leistung außerhalb des Geschäftsjahrs gesondert prüfen.');
      if (r.besonderheit === 'INNERGEM_LIEFERUNG' || r.besonderheit === 'INNERGEM_LEISTUNG') {
        var k = r.kundeSnapshot || {};
        var problem = UBL.euFehler(r.besonderheit === 'INNERGEM_LIEFERUNG', k.ustId, e && e.ustId, k.land);
        if (problem) throw Error(problem);
      }
    }
    var rows = buchungenAusRechnung(r, 'probe', aktuell);
    var s = UBL.summen(r);
    if (s.netto !== r.netto || s.ust !== r.ust || s.brutto !== r.brutto ||
        rows.reduce(function (sum,b) { return sum + Math.round(100*b.betrag); }, 0) !== Math.round(100*r.brutto))
      throw Error('Rechnungsbeträge passen nicht zu den Buchungen.');
  }
  /* Felder, die eine Stornorechnung unverändert vom Original übernimmt. */
  var STORNO_FELDER = ['positionen', 'besonderheit', 'kundeId', 'kundeSnapshot', 'leistungsdatum',
    'leistungszeitraumVon', 'leistungszeitraumBis', 'bestellnr', 'leitwegId', 'netto', 'ust', 'brutto'];
  /* Buchungen der Rechnung (Gruppe B-AR-<stamp>-n zu buchungId B-AR-<stamp>-0),
   * die schon im Journal einzeln storniert wurden. Frühere Versionen erlaubten
   * das, ohne den Rechnungsstatus zu ändern; eine Stornorechnung würde diese
   * Buchungen dann ein zweites Mal umkehren. */
  function einzelStornos(original, buchungen) {
    var m = /^(B-AR-.+-)0$/.exec(String((original && original.buchungId) || ''));
    if (!m) return [];
    var prefix = m[1];
    function inGruppe(id) {
      id = String(id || '');
      return id.indexOf(prefix) === 0 && /^\d+$/.test(id.slice(prefix.length));
    }
    var weg = {};
    (buchungen || []).forEach(function (b) {
      if (!b) return;
      if (b.stornoVon && inGruppe(b.stornoVon)) weg[b.stornoVon] = true;
      if (b.storniert && inGruppe(b.id)) weg[b.id] = true;
    });
    return Object.keys(weg).sort();
  }
  function stornierbar(original, buchungen) {
    if (!original || !original.fest || !original.nummer) return 'Nur festgeschriebene Rechnungen lassen sich stornieren.';
    if ((original.art || 'RECHNUNG') !== 'RECHNUNG') return 'Nur Rechnungen lassen sich stornieren, keine Storno- oder Gutschriftsbelege.';
    if (original.status === 'STORNIERT' || original.stornoDurch) return 'Rechnung ' + original.nummer + ' ist bereits storniert.';
    var weg = einzelStornos(original, buchungen);
    if (weg.length) return 'Buchungen der Rechnung ' + original.nummer + ' wurden bereits im Journal einzeln storniert (' +
      weg.join(', ') + '). Eine Stornorechnung würde sie ein zweites Mal umkehren. Die Korrektur bitte im ' +
      'Journal abstimmen (gegebenenfalls mit der Steuerberatung) statt eine Stornorechnung zu erstellen.';
    return '';
  }
  /* Entwurf der Stornorechnung zu einer festgeschriebenen Rechnung. Nummer,
   * Buchungen und Festschreibung folgen wie beim Versand. Beträge bleiben
   * positiv; die Belegart STORNO (XRechnung-Typ 381 mit Bezug BT-25/BT-26)
   * kehrt die Buchungen um. */
  function erzeugeStorno(original, datum, eigene, id, buchungen) {
    var grund = stornierbar(original, buchungen);
    if (grund) throw Error(grund);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(datum || '')) || datum < original.datum)
      throw Error('Datum der Stornorechnung darf nicht vor der Originalrechnung liegen.');
    var kopie = JSON.parse(JSON.stringify(original));
    var s = { id: id || ('AR-' + Date.now()), nummer: '', art: 'STORNO', datum: datum,
      stornoVon: original.nummer, stornoVonDatum: original.datum, stornoVonId: original.id || '',
      faelligkeit: '', zahlungsbedingungen: '',
      hinweis: 'Stornorechnung zu Rechnung ' + original.nummer + ' vom ' + original.datum + '.',
      ausstellerSnapshot: kopie.ausstellerSnapshot || JSON.parse(JSON.stringify(eigene || {})),
      status: 'ENTWURF', fest: false, versandAm: '', buchungId: '', protokoll: [] };
    STORNO_FELDER.forEach(function (k) { if (kopie[k] !== undefined) s[k] = kopie[k]; });
    return s;
  }
  function pruefeStorno(alt, a, s) {
    var orig = (alt.ausgangsrechnungen || []).find(function (x) { return x.fest && x.nummer === s.stornoVon; });
    var grund = stornierbar(orig, alt.buchungen);
    if (grund) throw Error(grund);
    if (s.stornoVonDatum !== orig.datum || s.datum < orig.datum ||
        STORNO_FELDER.some(function (k) { return JSON.stringify(s[k]) !== JSON.stringify(orig[k]); }))
      throw Error('Stornorechnung muss der Originalrechnung entsprechen.');
    var neu = (a.ausgangsrechnungen || []).find(function (x) { return x.fest && x.nummer === orig.nummer; });
    if (!neu || neu.status !== 'STORNIERT' || neu.stornoDurch !== s.nummer)
      throw Error('Originalrechnung muss als storniert markiert sein.');
  }
  function stornoKonto(alt,r) {
    var orig = (alt.ausgangsrechnungen||[]).find(function(o){return o.fest && o.nummer===r.stornoVon;});
    var row = orig && (alt.buchungen||[]).find(function(b){return b.id===orig.buchungId;});
    return row && row.haben;
  }
  function pruefeVergabe(alt, a, abschluesse, aktuell) {
    var vorher = (alt.ausgangsrechnungen || []).filter(function(r){return r.fest;});
    var neu = (a.ausgangsrechnungen || []).filter(function(r){return r.fest;});
    var hinzu = neu.filter(function(r){return !vorher.some(function(v){return v.nummer===r.nummer;});});
    if (hinzu.length !== 1 || neu.length !== vorher.length+1) throw Error('Genau eine neue Rechnung erforderlich.');
    var r = hinzu[0];
    if (!r.nummer || abschluesse.some(function(j){
      return (j.ausgangsrechnungen || []).some(function(b){return b.fest && b.nummer===r.nummer;});
    })) throw Error('Rechnungsnummer bereits vergeben oder leer.');
    if (r.art === 'STORNO') pruefeStorno(alt, a, r);
    pruefeRechnung(r, alt, aktuell);
    var stamp = /^B-AR-(.+)-0$/.exec(r.buchungId);
    if (!stamp) throw Error('Buchungsverweis fehlt.');
    if (aktuell && r.art === 'STORNO') aktuell = stornoKonto(alt,r);
    buchungenAusRechnung(r, stamp[1], aktuell).forEach(function(b){
      var found = (a.buchungen||[]).find(function(n){return n.id===b.id;});
      if (!found || !found.fest || (alt.buchungen||[]).some(function(n){return n.id===b.id;}) ||
          Object.keys(b).some(function(k){return found[k] !== b[k];})) throw Error('Rechnungsbuchung stimmt nicht überein.');
    });
  }

  return {
    buchungsdatum: buchungsdatum, pruefeRechnung: pruefeRechnung, pruefeVergabe: pruefeVergabe, stornoKonto: stornoKonto,
    KONTEN: KTO, konten: konten,
    defaults: defaults,
    eigeneAusUnternehmen: eigeneAusUnternehmen,
    istKleinunternehmer: istKleinunternehmer,
    steuerfallFehler: steuerfallFehler,
    naechsteNummer: naechsteNummer,
    vergebeNummer: vergebeNummer,
    buchungenAusRechnung: buchungenAusRechnung,
    stornierbar: stornierbar, erzeugeStorno: erzeugeStorno,
    formatNummer: formatNummer
  };
});
