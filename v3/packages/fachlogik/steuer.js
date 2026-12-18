/* ===========================================================================
 * steuer.js  -  Überschlägige Steuerberechnung (KSt, Soli, GewSt)
 * ---------------------------------------------------------------------------
 * Berechnet aus dem handelsrechtlichen Jahresergebnis überschlägig die
 * Ertragsteuern einer GmbH - mit den Besonderheiten der VERMOEGENS-
 * VERWALTENDEN GmbH und weiteren Sonderfällen:
 *   - § 8b KStG     Beteiligungserträge/Veräußerungsgewinne 95 % steuerfrei
 *   - § 8b Abs. 4   Streubesitz < 10 % -> Dividende voll körperschaftsteuerpfl.
 *   - § 8 Nr. 5 /   Streubesitz < 15 % -> Dividende gewerbesteuerpflichtig
 *     § 9 Nr. 2a GewStG
 *   - § 9 Nr. 1 GewStG  einfache und erweiterte Grundstücks-Kürzung
 *   - § 8 Nr. 1 GewStG  Hinzurechnung von Finanzierungsanteilen
 *   - § 10d EStG / § 10a GewStG  Verlustvortrag mit Mindestbesteuerung
 *   - § 8 Abs. 3 KStG  verdeckte Gewinnausschüttung
 *
 * WICHTIG: Dies ist eine überschlägige Orientierungsrechnung, KEINE
 * verbindliche Steuerberechnung. Hinzurechnungen/Kürzungen nach §§ 8/9 GewStG
 * sind nur teilweise abgebildet. Im Zweifel Steuerberater hinzuziehen.
 *
 * Sätze: KSt 15 % bis VZ 2027, danach stufenweise Absenkung (14 % 2028 …
 * 10 % ab 2032) nach dem steuerlichen Investitionssofortprogramm 2025;
 * Soli 5,5 % auf die KSt, GewSt-Steuermesszahl 3,5 % (§ 11 GewStG).
 * Kapitalgesellschaften haben KEINEN gewerbesteuerlichen Freibetrag.
 *
 * Mindestbesteuerung beim Verlustvortrag: über dem Sockelbetrag von 1 Mio EUR
 * sind für die KSt (§ 10d Abs. 2 EStG) in den VZ 2024–2027 70 % abziehbar
 * (Wachstumschancengesetz), ab VZ 2028 wieder 60 %. Für den gewerbesteuerlichen
 * Fehlbetrag (§ 10a GewStG) gelten durchgehend 60 % — die Anhebung gilt dort
 * nicht.
 * ========================================================================= */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Steuer = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KST_SATZ = 0.15;       // § 23 Abs. 1 KStG - Satz bis VZ 2027
  var SOLI_SATZ = 0.055;     // SolzG - 5,5 % der Körperschaftsteuer
  var GEWST_MESSZAHL = 0.035;// § 11 Abs. 2 GewStG
  var GEWST_HZ_FREIBETRAG = 200000;   // § 8 Nr. 1 GewStG - Freibetrag
  var MINDESTBEST_SOCKEL = 1000000;   // § 10d Abs. 2 EStG - Sockelbetrag

  /* Körperschaftsteuersatz nach Veranlagungszeitraum. Das "Gesetz für ein
   * steuerliches Investitionssofortprogramm" (2025) senkt den Satz ab VZ 2028
   * stufenweise: 2028 -> 14 %, 2029 -> 13 %, 2030 -> 12 %, 2031 -> 11 %,
   * ab 2032 -> 10 %. Ohne erkennbaren VZ gilt der aktuelle Satz (15 %). */
  function kstSatz(vz) {
    var j = parseInt(vz, 10);
    if (!j || j <= 2027) return 0.15;
    if (j >= 2032) return 0.10;
    return { 2028: 0.14, 2029: 0.13, 2030: 0.12, 2031: 0.11 }[j];
  }
  /* Veranlagungszeitraum aus dem Abschluss: Jahr des Wirtschaftsjahr-Endes. */
  function vzAus(abschluss) {
    var d = (abschluss && (abschluss.gjBis || abschluss.stichtag)) || '';
    return parseInt(String(d).slice(0, 4), 10) || 0;
  }

  function n(v) {
    if (typeof v === 'number') return isNaN(v) ? 0 : v;
    var s = String(v == null ? '' : v).replace(/\s/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');  // "1.234,56" -> "1234.56"
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');   // "12.500" -> Tausender
    var x = parseFloat(s);
    return isNaN(x) ? 0 : x;
  }
  function cent(v) { return Math.round(n(v) * 100) / 100; }

  /* Mindestbesteuerungs-Quote (§ 10d Abs. 2 EStG) für den 1 Mio EUR
   * übersteigenden Betrag: durch das Wachstumschancengesetz auf 70 % für die
   * VZ 2024–2027 angehoben, ab VZ 2028 wieder 60 %. Maßgeblich für die
   * Körperschaftsteuer; der Gewerbeverlust (§ 10a GewStG) bleibt bei 60 %. */
  function mindestbestQuoteKSt(vz) {
    var j = parseInt(vz, 10);
    return (j >= 2024 && j <= 2027) ? 0.70 : 0.60;
  }

  /* Verlustabzug nach § 10d Abs. 2 EStG / § 10a GewStG mit Mindestbesteuerung:
   * bis zum Sockelbetrag (1 Mio EUR) voll, darüber nur zur übergebenen Quote
   * (KSt 70 % in VZ 2024–2027 bzw. 60 %, GewSt durchgehend 60 %) des
   * übersteigenden Betrags. Liefert abziehbaren Betrag und Restvortrag. */
  function verlustabzug(einkommen, vortrag, quote) {
    einkommen = cent(einkommen); vortrag = cent(n(vortrag));
    quote = (quote == null) ? 0.60 : quote;
    if (einkommen <= 0 || vortrag <= 0) return { abzug: 0, rest: vortrag };
    var grenze = einkommen <= MINDESTBEST_SOCKEL ? einkommen
      : cent(MINDESTBEST_SOCKEL + (einkommen - MINDESTBEST_SOCKEL) * quote);
    var abzug = cent(Math.min(vortrag, grenze));
    return { abzug: abzug, rest: cent(vortrag - abzug) };
  }

  // § 4 SolzG: Bruchteile eines Cents entfallen.
  function soliBetrag(basis) {
    return Math.floor(Math.round(basis * 100) * 11 / 200) / 100;
  }
  function sperrgrund(a, firma) {
    var st = a.steuer || {}, jahr = vzAus(a);
    if (firma && firma.rechtsform === 'gGmbH')
      return 'gGmbH: Steuerbegünstigung und steuerpflichtige Geschäftsbetriebe getrennt prüfen. Keine pauschale Steuerschätzung.';
    var minimum = jahr >= 2027 ? 280 : 200;
    if (st.hebesatz != null && st.hebesatz !== '' && n(st.hebesatz) < minimum)
      return 'Hebesatz der Gemeinde prüfen. Mindesthebesatz ' + minimum + ' % (§§ 16, 36 GewStG).';
    if (!st.erweiterteKuerzung) {
      if (jahr && jahr < 2025 && (n(st.gezahlteGrundsteuer) || n(st.grundsteuerAufwand)))
        return 'Einfache Grundstückskürzung vor 2025 gesondert berechnen. Grundsteueraufwand gilt erst ab 2025.';
      if (n(st.gezahlteGrundsteuer) && st.grundsteuerAufwand == null)
        return 'Altbestand mit gezahlter Grundsteuer. Den als Betriebsausgabe erfassten Betrag neu eingeben, gegebenenfalls 0.';
      if (n(st.grundsteuerAufwand) < 0) return 'Grundsteuererstattung gesondert prüfen.';
    }
    return '';
  }
  function bilanzvortrag(ab) {
    return cent(ab.werte && ab.werte.passiva && ab.werte.passiva['P.A.IV']);
  }
  function verwendungsFehler(firma, ab, erg, s, bilanz) {
    if (![s.aussch, s.ruecklage, erg].every(Number.isFinite) || s.aussch < 0 || s.ruecklage < 0)
      return 'Nur gültige, nicht negative Beträge für Ausschüttung und Rücklage angeben.';
    if (firma.rechtsform === 'gGmbH' && s.aussch > 0)
      return 'Keine Gewinnausschüttung an Gesellschafter bei Gemeinnützigkeit (§ 55 AO).';
    var vortrag = bilanzvortrag(ab);
    var verlust = Math.max(0, -vortrag);
    var kapital = n(ab.kapital && ab.kapital.gezeichnet) || n(firma.stammkapital);
    if (firma.rechtsform === 'UG' && erg > 0) {
      if (!kapital || kapital >= 25000 || (n(firma.stammkapital) && kapital !== n(firma.stammkapital)))
        return 'Bitte Stammkapital und Anwendung des § 5a Abs. 5 GmbHG vor einem individuellen Beschluss prüfen.';
      if (s.verlust == null || !Number.isFinite(s.verlust) || s.verlust < 0)
        return 'Verlustvortrag aus dem Vorjahr angeben, gegebenenfalls 0.';
      if (cent(s.verlust) !== verlust)
        return 'Verlustvortrag stimmt nicht mit dem Abschluss (P.A.IV) überein. Bitte Bilanz prüfen.';
      var rest = Math.max(0, Math.round(erg * 100) - Math.round(verlust * 100));
      var minimum = Math.ceil(rest / 4);
      if (Math.round(s.ruecklage * 100) < minimum)
        return 'Gesetzliche Rücklage der UG nach § 5a Abs. 3 GmbHG mindestens ' +
          (minimum / 100).toFixed(2).replace('.', ',') + ' EUR. Die gesamte Einstellung für dieses Jahr angeben.';
    }
    if (cent(s.aussch + s.ruecklage) > Math.max(0, cent(erg + vortrag)))
      return 'Gewinn- oder Verlustvortrag berücksichtigen. Der verbleibende Betrag reicht nicht aus (§ 29 GmbHG).';
    if (bilanz && s.aussch > 0 && (!kapital || cent(bilanz.eigenkapital - s.aussch) < kapital))
      return 'Kapitalerhalt nach § 30 GmbHG gesondert prüfen. Das verbleibende Eigenkapital deckt das Stammkapital nicht sicher.';
    return '';
  }

  /* berechnet die Steuern.
   * abschluss: Abschluss-Objekt mit .steuer-Block und (für JA) GuV-Werten.
   * guvErgebnis: Ergebnis von Berechnung.rechneGuv (optional, sonst 0).      */
  function berechne(abschluss, guvErgebnis) {
    var st = (abschluss && abschluss.steuer) || {};
    var guv = guvErgebnis || { werte: {}, jahresergebnis: 0 };
    var hinweise = [];
    var vz = vzAus(abschluss);

    // Ergebnis vor Ertragsteuern = Jahresergebnis + verbuchte Steuern vom Einkommen
    var steuernVomEinkommen = n(guv.werte['gkv.14']) + n(guv.werte['ukv.13']) + n(guv.werte['kst.7']);
    var vorSteuern = cent(n(guv.jahresergebnis) + steuernVomEinkommen);
    /* Die verkürzte Kleinst-GuV (§ 275 Abs. 5 HGB) führt nur EINE Position
     * "Steuern" (kst.7); Ertrag- und sonstige Steuern lassen sich daraus nicht
     * trennen. Sie wird hier vollständig in das Ergebnis vor Ertragsteuern
     * zurückgerechnet — sind sonstige Steuern enthalten, ist die Bemessungs-
     * grundlage entsprechend zu hoch angesetzt. */
    if (n(guv.werte['kst.7']) !== 0) {
      hinweise.push('Verkürzte Kleinst-GuV: Die Position "Steuern" umfasst Ertrag- ' +
        'UND sonstige Steuern; sie wird vollständig in das Ergebnis vor ' +
        'Ertragsteuern zurückgerechnet. Sind darin sonstige Steuern enthalten, ' +
        'die Bemessungsgrundlage entsprechend mindern.');
    }

    var hebesatz = n(st.hebesatz) || 400;
    var minimum = vz >= 2027 ? 280 : 200;
    if (hebesatz < minimum) {
      hinweise.push('Unzulässiger Hebesatz. Untergrenze mit ' + minimum + ' % berechnet. Gemeindesatz prüfen.');
      hebesatz = minimum;
    }
    var grundsteuer = st.grundsteuerAufwand == null ? n(st.gezahlteGrundsteuer) : n(st.grundsteuerAufwand);
    var divid = n(st.beteiligungsertraege);
    var veraeuss = n(st.veraeusserungsgewinne);
    var nichtAbzb = n(st.nichtAbziehbareAufwendungen);
    var vga = n(st.vga);
    var verlustvortrag = n(st.verlustvortrag);            // § 10d EStG (KSt)
    /* § 10a GewStG ist ein rechtlich GETRENNTER Topf. Eigenes Feld; nur wenn
     * es LEER ist (nicht erfasst: undefined/null/''), wird als Näherung der
     * KSt-Vortrag angesetzt (mit Hinweis). Eine ausdrücklich erfasste 0 heißt
     * "kein Gewerbeverlust" und bleibt 0. */
    var gewRoh = st.verlustvortragGewSt;
    var hatGewVortrag = !(gewRoh == null || String(gewRoh).trim() === '');
    var verlustvortragGew = hatGewVortrag ? n(st.verlustvortragGewSt) : verlustvortrag;
    var zinsen = n(st.zinsaufwand);
    var mietBew = n(st.mietenBeweglich);
    var mietUnbew = n(st.mietenUnbeweglich);
    var lizenzen = n(st.lizenzen);

    /* ---- Körperschaftsteuer ---- */
    var kstSchritte = [];
    var zvE = vorSteuern;
    kstSchritte.push({ text: 'Ergebnis vor Ertragsteuern (Handelsbilanz)', betrag: vorSteuern });

    if (nichtAbzb > 0) {
      zvE = cent(zvE + nichtAbzb);
      kstSchritte.push({ text: '+ nicht abziehbare Betriebsausgaben', betrag: nichtAbzb });
    }
    if (vga > 0) {
      zvE = cent(zvE + vga);
      kstSchritte.push({ text: '+ verdeckte Gewinnausschüttung (§ 8 Abs. 3 KStG)', betrag: vga });
    }
    // § 8b KStG - Dividenden. Abs. 7: Anteile im Handelsbestand einer
    // Trading-/Finanzunternehmens-GmbH sind von der Freistellung ausgenommen.
    if (divid > 0) {
      if (st.finanzunternehmen) {
        kstSchritte.push({ text: 'Dividenden voll steuerpflichtig (Anteile im ' +
          'Handelsbestand, § 8b Abs. 7 KStG)', betrag: 0 });
      } else if (st.beteiligungUnter10) {
        kstSchritte.push({ text: 'Dividenden voll steuerpflichtig (Streubesitz < 10 %, ' +
          '§ 8b Abs. 4 KStG)', betrag: 0 });
      } else {
        var divFrei = cent(divid * 0.95);
        zvE = cent(zvE - divFrei);
        kstSchritte.push({ text: '- 95 % der Beteiligungserträge steuerfrei ' +
          '(§ 8b Abs. 1/5 KStG)', betrag: -divFrei });
      }
    }
    // § 8b Abs. 2/3 KStG - Veräußerungsgewinne (keine Streubesitzgrenze;
    // Abs. 7: Ausnahme fuer Anteile im Handelsbestand)
    if (veraeuss > 0) {
      if (st.finanzunternehmen) {
        kstSchritte.push({ text: 'Veräußerungsgewinne voll steuerpflichtig (Anteile ' +
          'im Handelsbestand, § 8b Abs. 7 KStG)', betrag: 0 });
      } else {
        var verFrei = cent(veraeuss * 0.95);
        zvE = cent(zvE - verFrei);
        kstSchritte.push({ text: '- 95 % der Veräußerungsgewinne steuerfrei ' +
          '(§ 8b Abs. 2/3 KStG)', betrag: -verFrei });
      }
    }
    if (zvE < 0) zvE = 0;
    // Verlustvortrag § 10d EStG (i. V. m. § 8 Abs. 1 KStG) - Mindestbesteuerung
    // mit der für den VZ geltenden Quote (70 % VZ 2024-2027, sonst 60 %).
    // Rechtsstand verifiziert 2026-06-10: aktueller Normtext § 10d Abs. 2 = 70 %
    // (erstmals VZ 2024, § 52 Abs. 18b EStG, Wachstumschancengesetz); die Rückkehr
    // auf 60 % ab VZ 2028 ist im Änderungsgesetz angelegt, steht aber noch nicht
    // im abrufbaren Normtext - bei VZ-2028-Abschlüssen Rechtsstand erneut prüfen.
    var kstQuote = mindestbestQuoteKSt(vz);
    var vvKst = verlustabzug(zvE, verlustvortrag, kstQuote);
    if (vvKst.abzug > 0) {
      zvE = cent(zvE - vvKst.abzug);
      kstSchritte.push({ text: '- Verlustvortrag (§ 10d EStG, Mindestbesteuerung ' +
        Math.round(kstQuote * 100) + ' %)', betrag: -vvKst.abzug });
    }
    var satz = kstSatz(vz);
    // § 31 Abs. 1 Satz 2 KStG: einzelne Steuerbeträge zugunsten der
    // Gesellschaft auf volle Euro runden, ohne vorherige Cent-Rundung.
    var kst = Math.floor(Math.round(zvE * 100) * Math.round(satz * 100) / 10000);
    kstSchritte.push({ text: '= zu versteuerndes Einkommen', betrag: zvE, summe: true });
    kstSchritte.push({ text: 'Körperschaftsteuer ' + Math.round(satz * 100) + ' % (§ 31 Abs. 1 KStG)' +
      (vz && vz >= 2028 ? ' (VZ ' + vz + ')' : ''), betrag: kst });

    // § 26 KStG - Anrechnung ausländischer Quellensteuer auf die KSt. Der
    // Anrechnungshöchstbetrag ist hier vereinfacht die anfallende KSt; die
    // genaue Begrenzung (anteilige deutsche Steuer auf die ausländischen
    // Einkünfte, getrennt je Staat) erfordert die ausländischen Einkünfte.
    // Die Anrechnung mindert die FESTGESETZTE KSt und damit auch die
    // Bemessungsgrundlage des Solidaritätszuschlags (§ 3 Abs. 1 Nr. 1 SolzG) -
    // der Soli wird deshalb erst nach der Anrechnung bemessen.
    var auslQuSt = n(st.auslQuellensteuer);
    var quStAnrechenbar = auslQuSt > 0 ? Math.min(Math.ceil(cent(auslQuSt)), kst) : 0;
    if (auslQuSt > 0) {
      kstSchritte.push({ text: '- anrechenbare ausländische Quellensteuer (§ 26 KStG)' +
        (quStAnrechenbar < auslQuSt ? ' - auf den Höchstbetrag begrenzt' : ''),
        betrag: -quStAnrechenbar });
    }
    // Solidaritätszuschlag auf die festgesetzte (um die § 26-Anrechnung
    // geminderte) Körperschaftsteuer, § 3 Abs. 1 Nr. 1 SolzG.
    var soli = soliBetrag(kst - quStAnrechenbar);
    kstSchritte.push({ text: 'Solidaritätszuschlag 5,5 %', betrag: soli });

    /* ---- Gewerbesteuer ---- */
    var gewSchritte = [];
    var gewerbeertrag = vorSteuern;
    gewSchritte.push({ text: 'Gewinn aus Gewerbebetrieb', betrag: vorSteuern });
    if (nichtAbzb > 0) {
      gewerbeertrag = cent(gewerbeertrag + nichtAbzb);
      gewSchritte.push({ text: '+ nicht abziehbare Betriebsausgaben', betrag: nichtAbzb });
    }
    if (vga > 0) {
      gewerbeertrag = cent(gewerbeertrag + vga);
      gewSchritte.push({ text: '+ verdeckte Gewinnausschüttung', betrag: vga });
    }
    // § 8b wirkt auch gewerbesteuerlich (entfaellt bei § 8b Abs. 7)
    if (divid > 0 && !st.beteiligungUnter10 && !st.finanzunternehmen) {
      var divFreiG = cent(divid * 0.95);
      gewerbeertrag = cent(gewerbeertrag - divFreiG);
      gewSchritte.push({ text: '- 95 % Beteiligungserträge (§ 8b KStG)', betrag: -divFreiG });
      // Streubesitz < 15 %: Hinzurechnung nach § 8 Nr. 5 GewStG
      if (st.beteiligungUnter15) {
        gewerbeertrag = cent(gewerbeertrag + divFreiG);
        gewSchritte.push({ text: '+ Hinzurechnung Streubesitzdividende ' +
          '(< 15 %, § 8 Nr. 5 GewStG)', betrag: divFreiG });
      }
    }
    if (veraeuss > 0 && !st.finanzunternehmen) {
      var verFreiG = cent(veraeuss * 0.95);
      gewerbeertrag = cent(gewerbeertrag - verFreiG);
      gewSchritte.push({ text: '- 95 % Veräußerungsgewinne (§ 8b KStG)', betrag: -verFreiG });
    }
    // § 8 Nr. 1 GewStG - Hinzurechnung von Finanzierungsanteilen: 25 % der
    // Summe aus Zinsen (100 %), Mieten bewegl. WG (20 %), Mieten unbewegl. WG
    // (50 %) und Lizenzen (25 %), soweit sie den Freibetrag 200.000 EUR
    // übersteigt.
    var hzBasis = cent(zinsen + mietBew * 0.20 + mietUnbew * 0.50 + lizenzen * 0.25);
    var hzUeber = Math.max(0, cent(hzBasis - GEWST_HZ_FREIBETRAG));
    var hinzurechnung = cent(hzUeber * 0.25);
    if (hinzurechnung > 0) {
      gewerbeertrag = cent(gewerbeertrag + hinzurechnung);
      gewSchritte.push({ text: '+ Hinzurechnungen (§ 8 Nr. 1 GewStG, 25 % über ' +
        'Freibetrag 200.000 EUR)', betrag: hinzurechnung });
    }
    // § 9 Nr. 1 GewStG - Grundstücks-Kürzung
    if (st.erweiterteKuerzung && n(st.immobilienertrag) > 0) {
      var kuerz = cent(Math.min(n(st.immobilienertrag), Math.max(gewerbeertrag, 0)));
      gewerbeertrag = cent(gewerbeertrag - kuerz);
      gewSchritte.push({ text: '- erweiterte Kürzung Grundbesitz ' +
        '(§ 9 Nr. 1 Satz 2 GewStG)', betrag: -kuerz });
    } else if (!st.erweiterteKuerzung && grundsteuer > 0 && (!vz || vz >= 2025)) {
      /* § 9 Nr. 1 Satz 1 GewStG i. d. F. des JStG 2024 (ab Erhebungszeitraum
       * 2025): Kürzung um die im Erhebungszeitraum als Betriebsausgabe erfasste
       * Grundsteuer für den zum Betriebsvermögen gehörenden Grundbesitz - kein
       * Prozentsatz eines Einheits-/Grundsteuerwerts mehr. */
      var kuerzE = cent(grundsteuer);
      gewerbeertrag = cent(gewerbeertrag - kuerzE);
      gewSchritte.push({ text: '- einfache Kürzung: Grundsteueraufwand ' +
        '(§ 9 Nr. 1 Satz 1 GewStG)', betrag: -kuerzE });
    }
    if (gewerbeertrag < 0) gewerbeertrag = 0;
    // Gewerbeverlust § 10a GewStG - Mindestbesteuerung durchgehend mit 60 %
    // (die Anhebung auf 70 % gilt nur für § 10d EStG, nicht für die GewSt).
    var vvGew = verlustabzug(gewerbeertrag, verlustvortragGew, 0.60);
    if (vvGew.abzug > 0) {
      gewerbeertrag = cent(gewerbeertrag - vvGew.abzug);
      gewSchritte.push({ text: '- Gewerbeverlust (§ 10a GewStG)', betrag: -vvGew.abzug });
    }
    // auf volle 100 EUR abrunden (§ 11 Abs. 1 GewStG); kein Freibetrag für KapG
    var gewerbeertragGerundet = Math.floor(gewerbeertrag / 100) * 100;
    var messbetrag = cent(gewerbeertragGerundet * GEWST_MESSZAHL);
    var gewst = cent(messbetrag * hebesatz / 100);
    gewSchritte.push({ text: '= Gewerbeertrag (abgerundet)', betrag: gewerbeertragGerundet, summe: true });
    gewSchritte.push({ text: 'Steuermessbetrag 3,5 %', betrag: messbetrag });
    gewSchritte.push({ text: 'Gewerbesteuer (Hebesatz ' + hebesatz + ' %)', betrag: gewst });

    /* ---- Hinweise zu den Sonderfällen ---- */
    if (vga > 0) {
      hinweise.push('Verdeckte Gewinnausschüttung: außerbilanziell dem Einkommen ' +
        'hinzugerechnet. Sie löst beim Gesellschafter zusätzlich Kapitalertragsteuer ' +
        'aus (siehe Kapitalertragsteuer-Assistent) - im Zweifel steuerlich prüfen lassen.');
    }
    if (verlustvortrag > 0 && !hatGewVortrag) {
      hinweise.push('Verlustvortrag: körperschaftsteuerlicher (§ 10d EStG) und ' +
        'gewerbesteuerlicher Fehlbetrag (§ 10a GewStG) sind rechtlich getrennte ' +
        'Töpfe; da kein gewerbesteuerlicher Fehlbetrag erfasst ist (Feld leer), wird ' +
        'derselbe Wert für beide angesetzt. Weichen sie ab, den Gewerbeverlust im ' +
        'eigenen Feld erfassen - auch 0, wenn kein Gewerbeverlust besteht.');
    } else if (verlustvortrag > 0 && hatGewVortrag && verlustvortragGew === 0) {
      hinweise.push('Gewerbeverlust (§ 10a GewStG) ist ausdrücklich mit 0 erfasst: ' +
        'Es wird kein Gewerbeverlust abgezogen, obwohl ein körperschaftsteuerlicher ' +
        'Verlustvortrag besteht. Ist der Gewerbeverlust unbekannt, das Feld leeren - ' +
        'dann wird näherungsweise der KSt-Vortrag angesetzt.');
    }
    if (auslQuSt > 0) {
      hinweise.push('Ausländische Quellensteuer: hier vereinfacht bis zur Höhe der ' +
        'Körperschaftsteuer angerechnet (§ 26 KStG). Der Anrechnungshöchstbetrag ist ' +
        'tatsächlich je Staat auf die anteilige deutsche Steuer auf die ausländischen ' +
        'Einkünfte begrenzt. Wichtig: Bei nach § 8b KStG zu 95 % steuerfreien ' +
        'Dividenden ist die Quellensteuer regelmäßig nur sehr begrenzt anrechenbar - ' +
        'unbedingt steuerlich prüfen lassen.');
    }
    if (st.anteilseignerwechsel) {
      hinweise.push('§ 8c KStG: Bei einem Anteilseignerwechsel von mehr als 50 % ' +
        'geht ein nicht genutzter Verlustvortrag grundsätzlich unter. Ein Antrag ' +
        'nach § 8d KStG (fortführungsgebundener Verlustvortrag) kann das verhindern - ' +
        'steuerlich prüfen lassen.');
    }

    var gesamt = cent(kst + soli + gewst - quStAnrechenbar);
    return {
      ergebnisVorSteuern: vorSteuern,
      kst: { zvE: zvE, betrag: kst, soli: soli, satz: satz,
             auslQuellensteuer: quStAnrechenbar, schritte: kstSchritte },
      gewst: { gewerbeertrag: gewerbeertragGerundet, messbetrag: messbetrag,
               betrag: gewst, hebesatz: hebesatz, schritte: gewSchritte },
      hinzurechnungGewSt: hinzurechnung,
      verlustvortrag: { eingesetztKst: vvKst.abzug, eingesetztGewSt: vvGew.abzug,
                        restKst: vvKst.rest, restGewSt: vvGew.rest },
      hinweise: hinweise,
      gesamtsteuer: gesamt,
      ergebnisNachSteuern: cent(vorSteuern - gesamt),
      durchschnittsbelastung: vorSteuern > 0 ? cent(gesamt / vorSteuern * 100) : 0
    };
  }

  return { bilanzvortrag: bilanzvortrag, sperrgrund: sperrgrund, soli: soliBetrag, verwendungsFehler: verwendungsFehler, berechne: berechne, kstSatz: kstSatz, verlustabzug: verlustabzug,
           mindestbestQuoteKSt: mindestbestQuoteKSt,
           KST_SATZ: KST_SATZ, SOLI_SATZ: SOLI_SATZ, GEWST_MESSZAHL: GEWST_MESSZAHL,
           GEWST_HZ_FREIBETRAG: GEWST_HZ_FREIBETRAG, cent: cent };
});
