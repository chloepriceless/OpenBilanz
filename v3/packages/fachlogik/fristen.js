/* ===========================================================================
 * fristen.js  -  laufende Fristen pro Abschluss mit Ampel-Bewertung
 * ---------------------------------------------------------------------------
 * Aus Unternehmen + Abschluss-Liste eine lebende Frist-Uebersicht erzeugen.
 *
 *   naechsteFristen(unternehmen, abschluesse, heute?) -> [{
 *     titel:      'Jahresabschluss aufstellen 2024'
 *     frist:      'YYYY-MM-DD'   (Datum der Pflicht)
 *     restTage:   17            (positiv = Frist liegt in der Zukunft)
 *     ampel:      'rot'         (verstrichen)
 *               | 'gelb'        (≤ 30 Tage bis Frist)
 *               | 'gruen'       (mehr als 30 Tage)
 *     paragraph:  '§ 264 Abs. 1 HGB'
 *     sprung:     { view: 'editor', abschlussId: '...' }   - optional
 *   }, ...]
 *
 * Pure Funktion - liefert Daten, kein DOM. UI uebernimmt app.js.
 * ========================================================================= */
(function (root, factory) {
  var api = factory(typeof module !== 'undefined' && module.exports ? require('./journal.js') : root.Journal);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Fristen = api;
})(typeof self !== 'undefined' ? self : this, function (Journal) {
  'use strict';

  function iso(d) {
    if (!(d instanceof Date) || isNaN(d.getTime())) return '';
    return String(d.getFullYear()).padStart(4, '0') + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }
  function parse(s) {
    if (s instanceof Date) return isNaN(s.getTime()) ? null : s;
    if (!s) return null;
    var text = String(s);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (m) {
      var y = Number(m[1]), mon = Number(m[2]), day = Number(m[3]);
      var local = new Date(y, mon - 1, day);
      if (local.getFullYear() !== y || local.getMonth() !== mon - 1 ||
          local.getDate() !== day) return null;
      return local;
    }
    var d = new Date(text);
    return isNaN(d.getTime()) ? null : d;
  }
  function letzterTagImMonat(d) {
    return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  }
  function addMonate(d, m, monatsende) {
    // Robust gegen Monatsende: 31.01. + 1 Monat = 28./29.02., nicht 03.03.
    var ziel = new Date(d.getFullYear(), d.getMonth() + m, 1);
    var letzterTag = letzterTagImMonat(ziel);
    // monatsende: Liegt d auf dem Monatsletzten, ist das Ergebnis ebenfalls der
    // Monatsletzte (30.06. + 6 Monate = 31.12., nicht 30.12.) - so enden die
    // "ersten sechs Monate des Geschäftsjahrs" (§ 264 Abs. 1 HGB).
    if (monatsende && d.getDate() === letzterTagImMonat(d)) {
      return new Date(ziel.getFullYear(), ziel.getMonth(), letzterTag);
    }
    return new Date(ziel.getFullYear(), ziel.getMonth(),
      Math.min(d.getDate(), letzterTag));
  }
  /* Ostersonntag (gregorianisch, Anonymer Algorithmus nach Meeus/Jones/Butcher). */
  function ostersonntag(j) {
    var a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4;
    var f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    var hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    var l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
    var monat = Math.floor((hh + l - 7 * m + 114) / 31), tag = ((hh + l - 7 * m + 114) % 31) + 1;
    return new Date(j, monat - 1, tag);
  }
  /* Bundeseinheitliche gesetzliche Feiertage. Landesfeiertage (z. B.
   * Fronleichnam, Reformationstag) sind NICHT berücksichtigt. */
  function bundesfeiertag(d) {
    var j = d.getFullYear(), md = (d.getMonth() + 1) * 100 + d.getDate();
    if ([101, 501, 1003, 1225, 1226].indexOf(md) >= 0) return true;
    var o = ostersonntag(j), diff = tagsZwischen(d, o);
    return [-2, 1, 39, 50].indexOf(diff) >= 0;   // Karfreitag, Ostermontag, Himmelfahrt, Pfingstmontag
  }
  /* § 108 Abs. 3 AO: Fällt das Fristende auf einen Sonnabend, Sonntag oder
   * gesetzlichen Feiertag, endet die Frist mit dem nächsten Werktag. */
  function naechsterWerktag(d) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    while (x.getDay() === 0 || x.getDay() === 6 || bundesfeiertag(x)) {
      x = new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1);
    }
    return x;
  }
  function addJahre(d, j) {
    return addMonate(d, j * 12);
  }
  function tagsZwischen(a, b) {
    // Kalendertage statt verstrichener Stunden (auch nach 12 Uhr und bei Zeitumstellung).
    function tag(d) { return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
    return (tag(a) - tag(b)) / 86400000;
  }
  function ampel(restTage) {
    if (restTage < 0) return 'rot';
    if (restTage <= 30) return 'gelb';
    return 'gruen';
  }

  /* Übermittlungs-Hinweise je Pflicht-Art: WOHIN + WIE die Sache übermittelt wird.
   * Rechtsstand mit Primärquelle verifiziert (§ 325 HGB: Einreichung beim
   * Unternehmensregister, NICHT mehr Bundesanzeiger — seit DiRUG 2022; § 18 UStG:
   * elektronisch über die amtliche Schnittstelle = ELSTER ans Finanzamt). */
  var UEBERMITTLUNG = {
    offenlegung: {
      text: 'Elektronisch an das Unternehmensregister übermitteln (seit 2022 dort, ' +
            'nicht mehr beim Bundesanzeiger).',
      link: 'https://www.unternehmensregister.de', linkText: 'unternehmensregister.de'
    },
    ustva: {
      text: 'Elektronisch über ELSTER ans Finanzamt (authentifiziert, amtlich ' +
            'vorgeschriebener Datensatz).',
      link: 'https://www.elster.de', linkText: 'elster.de'
    },
    aufstellung: {
      text: 'Interne Pflicht — keine Übermittlung an eine Behörde. Grundlage für die ' +
            'Offenlegung und die E-Bilanz ans Finanzamt (ELSTER/ERiC, § 5b EStG).',
      link: 'https://www.elster.de', linkText: 'elster.de (E-Bilanz)'
    },
    feststellung: {
      text: 'Beschluss der Gesellschafter über den Jahresabschluss und die Ergebnisverwendung dokumentieren.'
    },
    aufbewahrung: {
      text: 'Keine Abgabe — im Unternehmen geordnet aufbewahren und auf Verlangen ' +
            '(z. B. Betriebsprüfung) vorlegen.'
    },
    'aufbewahrung-belege': {
      text: 'Keine Abgabe — Belege im Unternehmen aufbewahren und auf Verlangen ' +
            '(z. B. Betriebsprüfung) vorlegen.'
    }
  };
  function uebermittlungFuer(art) { return UEBERMITTLUNG[art] || null; }

  function naechsteFristen(unternehmen, abschluesse, heute) {
    var h = parse(heute) || new Date();
    var liste = [];

    // Pro Abschluss: Aufstellungs- und Offenlegungsfristen
    (abschluesse || []).forEach(function (a) {
      var stichtag = parse(a.stichtag);
      if (!stichtag) return;
      var bez = a.bezeichnung || a.stichtag || '';
      // Ohne Aufstellungs- und Feststellungsdatum ist nur eine Planung möglich.
      // § 257 Abs. 5 HGB und § 147 Abs. 4 AO können unterschiedliche Jahre ergeben.
      var eroeffnung = a.art === 'EROEFFNUNGSBILANZ';
      var erstellt = parse(a.aufgestelltAm), festgestellt = parse(a.festgestelltAm);
      var basis = Math.max(stichtag.getFullYear(), erstellt ? erstellt.getFullYear() : 0,
        festgestellt ? festgestellt.getFullYear() : 0);
      var offen = !erstellt || (!eroeffnung && !festgestellt);
      if (offen && !eroeffnung) basis = Math.max(basis, stichtag.getFullYear()+1);
      var plan = offen ? ' (Schätzung, tatsächliche Daten prüfen)' : '';
      // Eroeffnungsbilanz: nur Aufbewahrungsfrist
      if (a.art === 'EROEFFNUNGSBILANZ') {
        var aufEB = new Date(basis+10,11,31);
        liste.push({
          titel: 'Aufbewahrung Eröffnungsbilanz · ' + bez + plan,
          frist: iso(aufEB),
          restTage: tagsZwischen(aufEB, h),
          ampel: ampel(tagsZwischen(aufEB, h)),
          paragraph: '§ 257 HGB · § 147 AO',
          art: 'aufbewahrung',
          sprung: { view: 'editor', abschlussId: a.id }
        });
        return;
      }
      // Jahresabschluss aufstellen (§ 264 Abs. 1 HGB): kleine und Kleinst-
      // Kapitalgesellschaften 6 Monate (Satz 4), mittelgroße/große 3 Monate
      // (Satz 3) nach dem Abschlussstichtag. Ohne Einstufung (undefined): 6 Monate
      // (Zielgruppe des Tools ist die kleine GmbH); ein UNBEKANNTER Klassenwert
      // (Fremd-Import) fällt bewusst auf die strengeren 3 Monate.
      var istKlein = !a.groessenklasse || a.groessenklasse === 'KLEINST' ||
                     a.groessenklasse === 'KLEIN';
      var aufstellung = addMonate(stichtag, istKlein ? 6 : 3, true);
      liste.push({
        titel: 'Jahresabschluss aufstellen · ' + bez,
        frist: iso(aufstellung),
        restTage: tagsZwischen(aufstellung, h),
        ampel: ampel(tagsZwischen(aufstellung, h)),
        paragraph: istKlein ? '§ 264 Abs. 1 S. 4 HGB (bis zu 6 Monate bei ordnungsgemäßem Geschäftsgang, kleine/Kleinst-KapG)'
                            : '§ 264 Abs. 1 S. 3 HGB (3 Monate, mittelgroße/große KapG)',
        art: 'aufstellung',
        sprung: { view: 'editor', abschlussId: a.id }
      });
      if (unternehmen && ['GmbH', 'UG', 'gGmbH'].indexOf(unternehmen.rechtsform) >= 0) {
        var beschluss = addMonate(stichtag, istKlein ? 11 : 8, true);
        liste.push({
          titel: 'Feststellung und Ergebnisverwendung · ' + bez,
          frist: iso(beschluss),
          restTage: tagsZwischen(beschluss, h),
          ampel: ampel(tagsZwischen(beschluss, h)),
          paragraph: '§ 42a Abs. 2 GmbHG (' + (istKlein ? 11 : 8) + ' Monate)',
          art: 'feststellung',
          sprung: { view: 'beschluesse', abschlussId: a.id }
        });
      }
      // Offenlegung: 12 Monate nach Stichtag (§ 325 Abs. 1a HGB)
      var offenlegung = addJahre(stichtag, 1);
      liste.push({
        titel: 'Offenlegung beim Unternehmensregister · ' + bez,
        frist: iso(offenlegung),
        restTage: tagsZwischen(offenlegung, h),
        ampel: ampel(tagsZwischen(offenlegung, h)),
        paragraph: '§ 325 Abs. 1a HGB',
        art: 'offenlegung',
        sprung: { view: 'offenlegung', abschlussId: a.id }
      });
      // Planungsdatum, keine automatische Löschfreigabe.
      var auf = new Date(basis+10,11,31);
      liste.push({
        titel: 'Aufbewahrung · ' + bez + plan,
        frist: iso(auf),
        restTage: tagsZwischen(auf, h),
        ampel: ampel(tagsZwischen(auf, h)),
        paragraph: '§ 257 HGB · § 147 AO',
        art: 'aufbewahrung',
        sprung: null
      });
      // Aufbewahrung Buchungsbelege: 8 Jahre (verkürzt durch BEG IV, Bundesrat
      // 18.10.2024, anzuwenden ab 01.01.2025). Nur Belege - Bücher/Abschlüsse
      // bleiben bei 10 Jahren (§ 257 Abs. 1 Nr. 4 i.V.m. Abs. 4 HGB / § 147 AO).
      var aufBel = new Date(stichtag.getFullYear()+8,11,31);
      liste.push({
        titel: 'Aufbewahrung Buchungsbelege · ' + bez + ' (Entstehungsjahr je Beleg prüfen)',
        frist: iso(aufBel),
        restTage: tagsZwischen(aufBel, h),
        ampel: ampel(tagsZwischen(aufBel, h)),
        paragraph: '§ 257 Abs. 1 Nr. 4 HGB · § 147 AO (BEG IV)',
        art: 'aufbewahrung-belege',
        sprung: null
      });
    });

    // UStVA: naechster 10. eines Monats (Vormonats-USt). Kleinunternehmer
    // (Unternehmen.kleinunternehmer === true) skip - AUSSER im Meldezeitraum
    // wurden § 13b-Konten (3837/3835) oder Erwerbsteuer-Konten (3804/3802/3809)
    // bebucht: diese Steuern schuldet auch der Kleinunternehmer, die
    // Voranmeldung ist insoweit abzugeben (§ 18 Abs. 4a UStG; § 19 Abs. 1
    // laesst das unberuehrt).
    var jahr = h.getFullYear(), monat = h.getMonth();
    // Termin ist der 10. des Folgemonats, verschoben auf den naechsten Werktag
    // (§ 108 Abs. 3 AO). Ist der Termin dieses Monats noch nicht verstrichen,
    // ist er der naechste; sonst der des Folgemonats.
    var ustVa = naechsterWerktag(new Date(jahr, monat, 10));
    var dieserMonat = tagsZwischen(ustVa, h) >= 0;
    if (!dieserMonat) ustVa = naechsterWerktag(new Date(jahr, monat + 1, 10));
    var verschoben = ustVa.getDate() !== 10;
    var klein = !!(unternehmen && (unternehmen.kleinunternehmer === true ||
      unternehmen.kleinunternehmer === 'ja'));
    // Monat, den die naechste Voranmeldung abdeckt (als 'JJJJ-MM').
    var periode = iso(dieserMonat ? new Date(jahr, monat - 1, 1)
                                  : new Date(jahr, monat, 1)).slice(0, 7);
    var hat13bImZeitraum = klein && (abschluesse || []).some(function (a) {
      return (a.ustSonderMonate || Journal.kurzinfo(a).ustSonderMonate).indexOf(periode) >= 0;
    });
    if (!klein || hat13bImZeitraum) {
      liste.push({
        titel: 'UStVA für ' + monatsname(monat, dieserMonat) +
               (klein ? ' (§ 13b-/Erwerbsteuer trotz Kleinunternehmerregelung)' : ''),
        frist: iso(ustVa),
        restTage: tagsZwischen(ustVa, h),
        ampel: ampel(tagsZwischen(ustVa, h)),
        paragraph: (klein ? '§ 18 Abs. 4a UStG' : '§ 18 UStG') +
          (verschoben ? ' · § 108 Abs. 3 AO (Wochenende/Feiertag)' : ''),
        art: 'ustva',
        sprung: null
      });
    }

    // Sortierung: drohende Fristen (rot, gelb) zuerst, danach nach Datum
    var sortIdx = { rot: 0, gelb: 1, gruen: 2 };
    liste.sort(function (a, b) {
      if (a.ampel !== b.ampel) return sortIdx[a.ampel] - sortIdx[b.ampel];
      return a.frist.localeCompare(b.frist);
    });
    // Übermittlungs-Hinweis (wohin/wie) je Eintrag anhängen
    liste.forEach(function (f) { f.uebermittlung = uebermittlungFuer(f.art); });
    return liste;
  }

  /* ustvaFrist(periodeBis, { dauerfrist }) -> { frist, verschoben, paragraph } | null
   * Abgabe- und Zahlungstermin der Voranmeldung für einen Voranmeldungszeitraum
   * (Monat oder Quartal), der am Monatsletzten periodeBis endet:
   *   § 18 Abs. 1 UStG: bis zum 10. Tag nach Ablauf des Zeitraums,
   *   § 46 UStDV: mit Dauerfristverlängerung einen Monat später,
   *   § 108 Abs. 3 AO: Sonnabend, Sonntag oder (bundeseinheitlicher)
   *   Feiertag -> nächster Werktag. */
  function ustvaFrist(periodeBis, optionen) {
    var ende = /^\d{4}-\d{2}-\d{2}$/.test(String(periodeBis || '')) ? parse(periodeBis) : null;
    if (!ende) return null;
    var dfv = !!(optionen && optionen.dauerfrist);
    var regulaer = new Date(ende.getFullYear(), ende.getMonth() + (dfv ? 2 : 1), 10);
    var frist = naechsterWerktag(regulaer);
    var verschoben = tagsZwischen(frist, regulaer) !== 0;
    return {
      frist: iso(frist),
      verschoben: verschoben,
      paragraph: '§ 18 Abs. 1 UStG' + (dfv ? ' · § 46 UStDV (Dauerfristverlängerung)' : '') +
        (verschoben ? ' · § 108 Abs. 3 AO (Wochenende/Feiertag)' : '')
    };
  }

  function monatsname(monatIdx0, vormonat) {
    var namen = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
                 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
    var idx = vormonat ? (monatIdx0 - 1 + 12) % 12 : monatIdx0;
    return namen[idx];
  }

  return { naechsteFristen: naechsteFristen, uebermittlungFuer: uebermittlungFuer,
           ustvaFrist: ustvaFrist };
});
