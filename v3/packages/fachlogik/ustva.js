/* ===========================================================================
 * ustva.js  -  Umsatzsteuer-Voranmeldung: Kennzahlen-Aufbereitung
 * ---------------------------------------------------------------------------
 * Bereitet die UStVA-Kennzahlen aus den SKR04-USt-Konten eines Zeitraums auf.
 * Eine Aufbereitung, kein ELSTER-Versand.
 *
 * Versteuerungsart (Option .versteuerungsart):
 *   soll - Regelfall (§ 13 UStG): USt entsteht mit der Rechnungsstellung.
 *   ist  - auf Antrag (§ 20 UStG, Vorjahresumsatz <= 800.000 EUR): USt
 *          entsteht mit dem Zahlungseingang.
 *
 * Sonderfälle (weitere Optionen):
 *   .kleinunternehmer        - § 19 UStG: kein USt-Ausweis, kein Vorsteuerabzug.
 *                              § 13b-Steuer wird trotzdem geschuldet und ist
 *                              insoweit voranzumelden (§ 18 Abs. 4a UStG).
 *   .rc13b {netto19,netto7}  - § 13b UStG, MANUELL erfasste Leistungsbezüge
 *                              (Drittland/Bauleistungen -> Kz 84/85).
 *   .gebucht13b {drittlandNetto} - Drittlands-/Bauleistungsanteil der GEBUCHTEN
 *                              § 13b-Beträge (3837/1407): wird von Kz 46/47
 *                              nach Kz 84/85 umgegliedert.
 *   .steuerfrei {mitVorsteuer,ohneVorsteuer} - steuerfreie Umsätze § 4 UStG.
 *
 * Die Kennzahlen folgen dem Buchungsdatum. Bei Ist-Versteuerung sind über
 * Forderungskonten gebuchte Erlöse (Rechnungsmodul) und Zahlungseingänge auf
 * Forderungen nicht nach Zahlungsdatum und Steuersatz zuordenbar - die
 * Aufbereitung wird dann gesperrt (Ergebnis .gesperrt).
 * ========================================================================= */
(function (root, factory) {
  var api = factory(typeof module !== 'undefined' && module.exports ? require('./berechnung.js') : root.Berechnung);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Ustva = api;
})(typeof self !== 'undefined' ? self : this, function (Berechnung) {
  'use strict';

  function cent(v) {
    var n = Number(v) || 0;
    return Math.sign(n) * Math.round(Math.abs(n) * 100) / 100;
  }
  // Apply the rate to integer cents. A full reversal in a later period must
  // also reverse a half-cent rounded up on the original return.
  function steuer(netto, satz) {
    var basis = Math.round(Math.abs(netto) * 100);
    return Math.sign(netto) * Math.round(basis * satz / 100) / 100;
  }
  function n(v) { return Number(v) || 0; }

  /* SKR04-Erlöskonten mit festem Steuersatz, aus denen die UStVA die
   * steuerpflichtigen Umsätze (netto) zieht. Erlösschmälerungen, Skonti, Boni
   * und Rabatte stehen auf derselben Seite (Soll) und mindern die Kennzahl;
   * unentgeltliche Wertabgaben (46xx), Sachbezüge (494x), Anlagenverkäufe
   * (4845) und Vermietung (4862) sind ebenfalls steuerpflichtige Umsätze.
   * Satz je Konto laut Kontobezeichnung des amtlichen DATEV-SKR04. */
  var ERLOES_19 = ['4000', '4400', '4186', '4315', '4569', '4579', '4640', '4645',
    '4646', '4660', '4680', '4686', '4720', '4726', '4736', '4748', '4760', '4790',
    '4836', '4845', '4862', '4945', '4947', '4948'];
  var ERLOES_0 = ['4290', '4719', '4734']; // § 12 Abs. 3 UStG, USt 1 A Zeile 15
  var ERLOES_7  = ['4300', '4310', '4566', '4576', '4630', '4650', '4670', '4710',
    '4725', '4731', '4746', '4750', '4780', '4941'];
  /* SKR04 2026, DATEV 11175: AM 4300–09, 4400–09 und 4410–19. Eine
   * eigene Vorlage hat in konto() und traegtBei() weiterhin Vorrang. */
  for (var n19 = 4401; n19 <= 4419; n19++) ERLOES_19.push(String(n19));
  for (var n7 = 4301; n7 <= 4309; n7++) ERLOES_7.push(String(n7));
  /* Steuerfreie Umsätze nach Vordruckzeile (Erlöse und ihre Schmälerungen). */
  var KZ41 = ['4125', '4724', '4743', '4848'];                 // § 4 Nr. 1b
  var KZ43 = ['4150', '4120', '4705', '4565', '4575', '4842', '4844']; // § 4 Nr. 1a, 2-7
  var KZ48 = ['4100', '4105', '4160', '4564', '4574', '4841', '4861']; // § 4 Nr. 8-29
  /* Erlöskonten ohne eindeutige Vordruckzeile bzw. mit einem hier nicht
   * abgebildeten Steuersatz: nicht automatisch übernehmen, aber melden. */
  var OHNE_ZUORDNUNG = ['4110', '4138', '4139', '4140', '4320', '4727', '4745',
    '4510', '4520', '4130', '4135', '4136', '4180', '4200', '4330', '4340',
    '4560', '4570', '4600', '4700', '4723', '4729', '4730', '4769', '4770', '4834',
    '4849', '4860', '4940', '4946'];
  /* Abziehbare Vorsteuer aus Rechnungen (Kz 66), Einfuhrumsatzsteuer (Kz 62). */
  var VORSTEUER = ['1400', '1401', '1406'];
  var EUST = ['1433'];
  /* Vorsteuerkonten, die erst aufgeteilt bzw. gesondert gemeldet werden müssen. */
  var VORSTEUER_OHNE_ZUORDNUNG = ['1410', '1411', '1412', '1413', '1416', '1417',
    '1419', '1431', '1432', '1436'];
  /* Kleinunternehmer (§ 19 Abs. 1 UStG): Erlöse und ihre Schmälerungen. SKR04 2026:
   * 4184 „Steuerfreie Erlöse Kleinunternehmer nach § 19 Abs. 1 UStG“, 4707
   * „Erlösschmälerungen für steuerfreie Umsätze nach § 19 Abs. 1 UStG“; 4185 „Erlöse
   * als Kleinunternehmer“ aus dem OpenBilanz-Kontenplan. Nur beim Kleinunternehmer
   * Kz 48, sonst ohne Vordruckzeile. */
  var KLEIN = ['4184', '4185', '4707'];
  /* Vordruck USt 1 A 2026, Zeile 34 (Kz 60): steuerpflichtige Umsätze, für die der
   * Leistungsempfänger die Steuer nach § 13b Abs. 5 UStG schuldet (4337, Mobilfunkgeräte
   * u. a. 4335, deren Skonti 4741/4738). Zeile 35 (Kz 21): nicht steuerbare sonstige
   * Leistungen nach § 18b Satz 1 Nr. 2 UStG (4336 und ihre Skonti 4742). */
  var KZ60 = ['4337', '4335', '4741', '4738'];
  var KZ21 = ['4336', '4742'];
  /* Steuerkonten mit eigener Vordruckzeile, die hier nicht abgebildet ist (Kz 63
   * Durchschnittssätze, Kz 64 Berichtigung nach § 15a, Kz 94/96 Neufahrzeuge, Kz 69
   * aus Dreiecksgeschäft und Umsatzsteuerlager, im Inland steuerpflichtige
   * EU-Lieferungen): ändern die Zahllast, deshalb nie stillschweigend weglassen. */
  var STEUER_OHNE_ZUORDNUNG = ['1484', '1376', '1377', '1396', '1397', '1398', '1399',
    '3807', '3808', '3819', '3834', '3839'];
  /* SKR04-Forderungen (B.II) - Indiz für eine Soll-typische Buchung: Forderungen aus
   * Lieferungen und Leistungen samt Wechseln, zweifelhaften Forderungen und Forderungen
   * gegen verbundene Unternehmen und Beteiligungen (1200-1295), dazu 1340. */
  var FORDERUNGEN = ['1200', '1210', '1221', '1225', '1235', '1240', '1241', '1245',
    '1260', '1261', '1265', '1266', '1267', '1268', '1269', '1270', '1271', '1275',
    '1280', '1281', '1285', '1286', '1287', '1288', '1289', '1290', '1291', '1295', '1340'];
  /* Saldenvorträge (Eröffnungsbuchungen) tragen Bestände aus dem Vorjahr vor - kein
   * Umsatz und keine Steuer des Zeitraums. */
  var VORTRAG = ['9000'];
  /* Erwerbsteuer ohne Vorsteuerabzug: Der amtliche SKR04 2026 führt 3809
   * („Umsatzsteuer aus innergemeinschaftlichem Erwerb ohne Vorsteuerabzug“)
   * OHNE Steuersatz - dorthin läuft die Steuer zu 7 % wie zu 19 %. Den Satz
   * trägt allein das Erwerbskonto der Gegenseite („… innergemeinschaftlicher
   * Erwerb ohne Vorsteuer und 7 % bzw. 19 % Umsatzsteuer“). */
  var ERWERB_OHNE_VST_7 = ['5166', '5430'];
  var ERWERB_OHNE_VST_19 = ['5167', '5435'];

  function istErloeskonto(nr) {
    return ERLOES_19.indexOf(nr) >= 0 || ERLOES_7.indexOf(nr) >= 0 || ERLOES_0.indexOf(nr) >= 0;
  }
  /* Eigene Konten (Unternehmensdaten.eigeneKonten: { nr, vorlage }) folgen der
   * steuerlichen Zuordnung ihres Vorlage-Kontos. */
  function vorlagenAbbildung(eigene) {
    var m = {};
    (eigene || []).forEach(function (k) {
      if (k && k.nr && k.vorlage && String(k.nr) !== String(k.vorlage)) m[String(k.nr)] = String(k.vorlage);
    });
    return m;
  }
  function kontoEuro(betrag) { return cent(betrag).toFixed(2).replace('.', ','); }

  /* berechne(buchungen, von, bis, optionen)
   *   buchungen: [ { datum, soll, haben, betrag } ]
   *   von, bis:  ISO-Datum (einschließend), leer = unbegrenzt
   *   optionen.eigeneKonten: [ { nr, vorlage } ] - eigene Konten folgen ihrer Vorlage
   * Rückgabe: { kz81, kz86, ust19, ust7, kz84, kz41, kz43, kz48, kz62, kz89, kz93,
   *             kz21, kz60, kz65, kz69,
   *             ustErwerb19, ustErwerb7, ustBerechnet, ustGebucht, kz66, kz83,
   *             versteuerungsart, kleinunternehmer, gesperrt, sperrgrund,
   *             nichtZugeordnet: [Konto], hinweise: [String] }
   *   nichtZugeordnet: bebuchte Konten, deren Beträge in KEINER Kennzahl stehen
   *   (siehe hinweise) - die Aufbereitung ist dann unvollständig.
   *   gesperrt = true: die Kennzahlen sind für diesen Zeitraum NICHT verlässlich
   *   (siehe sperrgrund) und dürfen nicht angemeldet werden. */
  function berechne(buchungen, von, bis, optionen) {
    var opt = optionen || {};
    var art = opt.versteuerungsart === 'ist' ? 'ist' : 'soll';
    var klein = !!opt.kleinunternehmer;
    var rc = opt.rc13b || {};
    var geb = opt.gebucht13b || {};
    var sf = opt.steuerfrei || {};

    var vorlage = vorlagenAbbildung(opt.eigeneKonten);
    function konto(nr) { return nr ? (vorlage[String(nr)] || String(nr)) : nr; }
    var s = {};
    var erloesUeberForderung = 0;
    var forderungsAusgleich = 0;
    var euNetto = 0, euSteuer = 0, schaetzung = false;
    // Das Original kann außerhalb des gerade betrachteten Monats liegen.
    var originalNetto = new Map();
    (buchungen || []).forEach(function (b) {
      if (b && b.id && b.euNetto != null && b.euNetto !== '') originalNetto.set(b.id, Berechnung.buchungsbetrag(b.euNetto));
    });
    var erwerbOhneVst = { 7: 0, 19: 0, offen: 0 };
    (buchungen || []).forEach(function (b) {
      if (!b) return;
      var d = b.datum || '';
      if (von && d < von) return;
      if (bis && d > bis) return;
      var betrag = Berechnung.buchungsbetrag(b.betrag);
      var soll = konto(b.soll), haben = konto(b.haben);
      if (VORTRAG.indexOf(soll) >= 0 || VORTRAG.indexOf(haben) >= 0) return;
      if (soll)  { s[soll]  = s[soll]  || { soll: 0, haben: 0 }; s[soll].soll  += betrag; }
      if (haben) { s[haben] = s[haben] || { soll: 0, haben: 0 }; s[haben].haben += betrag; }
      if ((soll === '3837') !== (haben === '3837')) {
        var sign = haben === '3837' ? 1 : -1;
        var basis = b.stornoVon ? originalNetto.get(b.stornoVon) :
          b.euNetto == null || b.euNetto === '' ? undefined : Berechnung.buchungsbetrag(b.euNetto);
        if (Number.isFinite(basis) && basis > 0 &&
            Math.round(Math.round(basis * 100) * 19 / 100) === Math.round(betrag * 100)) {
          euNetto = cent(euNetto + sign * basis);
          euSteuer = cent(euSteuer + sign * betrag);
        } else schaetzung = true;
      }
      /* Erlös (Haben) gebucht gegen eine Forderung (Soll) = typische Soll-Buchung */
      if (haben && istErloeskonto(haben) && FORDERUNGEN.indexOf(soll) >= 0) {
        erloesUeberForderung = cent(erloesUeberForderung + betrag);
      }
      /* Forderung im Haben gegen ein anderes Konto = Ausgleich einer (auch
       * früher gebuchten) Forderung: Zahlungseingang, Ausbuchung oder Storno.
       * Umbuchungen zwischen Forderungskonten zählen nicht. */
      if (haben && FORDERUNGEN.indexOf(haben) >= 0 && FORDERUNGEN.indexOf(soll) < 0) {
        forderungsAusgleich = cent(forderungsAusgleich + betrag);
      }
      /* 3809 je Buchung dem Satz des Gegenkontos zuordnen (Haben mehrt, Soll
       * mindert, z. B. ein Storno). Ohne passendes Gegenkonto bleibt der Satz offen. */
      if ((soll === '3809') !== (haben === '3809')) {
        var gegen = haben === '3809' ? soll : haben;
        var wert = haben === '3809' ? betrag : -betrag;
        var satz = ERWERB_OHNE_VST_7.indexOf(gegen) >= 0 ? 7
          : ERWERB_OHNE_VST_19.indexOf(gegen) >= 0 ? 19 : 'offen';
        erwerbOhneVst[satz] = cent(erwerbOhneVst[satz] + wert);
      }
    });
    function hs(nr) { var k = s[nr]; return k ? cent(k.haben - k.soll) : 0; }
    function sh(nr) { var k = s[nr]; return k ? cent(k.soll - k.haben) : 0; }
    function summeHs(liste) { return cent(liste.reduce(function (t, nr) { return t + hs(nr); }, 0)); }
    function summeSh(liste) { return cent(liste.reduce(function (t, nr) { return t + sh(nr); }, 0)); }
    function bebucht(liste) { return liste.filter(function (nr) { return hs(nr) !== 0; }); }

    var kz81 = summeHs(ERLOES_19);              // Umsätze 19 % (netto)
    var kz87 = summeHs(ERLOES_0);
    var kz86 = summeHs(ERLOES_7);               // Umsätze 7 % (netto)
    var ust19 = steuer(kz81, 19);
    var ust7  = steuer(kz86, 7);
    var ustBerechnet = cent(ust19 + ust7);
    var ustGebucht = cent(hs('3806') + hs('3801'));
    var vorsteuerKonten = summeSh(VORSTEUER);   // abziehbare Vorsteuer (Kz 66)
    var eustGebucht = summeSh(EUST);            // entstandene Einfuhrumsatzsteuer (Kz 62)

    /* § 13b UStG - Steuerschuldnerschaft des Leistungsempfängers.
     * Amtliche Kennzahlen-Semantik (UStVA-Vordruck):
     *   Kz 46/47 = sonstige Leistungen nach § 3a Abs. 2 UStG EU-ansässiger
     *              Unternehmer (§ 13b Abs. 1) - Kz 46 Bemessungsgrundlage,
     *              Kz 47 Steuer.
     *   Kz 84/85 = andere § 13b-Leistungen (§ 13b Abs. 2: Bauleistungen,
     *              Drittlands-Leistende) - Kz 84 Bemessungsgrundlage, Kz 85 Steuer.
     *   Kz 67    = die als Vorsteuer abziehbare § 13b-Steuer (getrennt von Kz 66).
     * GEBUCHTE § 13b-Beträge (3837 USt / 1407 VSt, je 19 %) fließen automatisch
     * ein: 3837 nach Kz 47 (EU-Regelfall, z. B. Auslands-SaaS aus dem
     * Gemeinschaftsgebiet). Bei erfasster Nettobasis diese direkt übernehmen.
     * Nur den Rest aus der Steuer schätzen. Der Drittlands-/
     * Bauleistungsanteil der gebuchten Beträge wird über gebucht13b.drittlandNetto
     * nach Kz 84/85 umgegliedert; die Zahllast ist gegen die Aufteilung invariant. */
    var ust13bGebucht = hs('3837');           // USt nach § 13b 19 % (gebucht)
    var vst13bGebucht = sh('1407');           // abziehbare VSt nach § 13b 19 % (gebucht)
    var drittNetto = n(geb.drittlandNetto);
    var drittSteuer = steuer(drittNetto, 19);
    var manuellSteuer = cent(steuer(n(rc.netto19), 19) + steuer(n(rc.netto7), 7));
    var kz47 = cent(ust13bGebucht - drittSteuer);
    var kz46 = cent(euNetto + cent(kz47 - euSteuer) / 0.19);
    var kz84 = cent(n(rc.netto19) + n(rc.netto7) + drittNetto);
    var kz85 = cent(manuellSteuer + drittSteuer);
    /* § 4 UStG - steuerfreie Umsätze. Aus den Buchungskonten (gebuchte
     * Ausgangsrechnungen) gezogen, plus manuell nacherfasste Beträge (additiv,
     * analog zur § 13b-Mechanik). Amtliche Vordruckzeilen (BMF-Vordruckmuster):
     *   Kz 41 = innergem. Lieferungen § 4 Nr. 1b an Abnehmer mit USt-IdNr
     *           (Konto 4125) - zusätzlich ZM-pflichtig (§ 18a UStG).
     *   Kz 43 = weitere steuerfreie Umsätze MIT Vorsteuerabzug, z. B.
     *           Ausfuhrlieferungen / § 4 Nr. 2-7 UStG (Konto 4150) + manuell.
     *   Kz 48 = steuerfreie Umsätze OHNE Vorsteuerabzug (§ 4 Nr. 8-29 UStG,
     *           Konten 4100/4105/4160 u. a.) + manuell.
     * (Kz 44 = innergem. Lieferung NEUER Fahrzeuge an Abnehmer ohne USt-IdNr -
     * seltener Sonderfall, hier nicht abgebildet.) */
    var sfMitGebucht = summeHs(KZ43);
    var sfOhneGebucht = summeHs(KZ48);
    var kz41 = summeHs(KZ41);                                 // innergem. Lieferungen
    var kz43 = cent(sfMitGebucht + n(sf.mitVorsteuer));       // weitere steuerfrei mit VSt
    var kz48 = cent(sfOhneGebucht + n(sf.ohneVorsteuer));     // steuerfrei ohne VSt
    /* Kz 45 - übrige nicht steuerbare Umsätze (Leistungsort nicht im Inland):
     * 4338 (Drittland) + 4339 (anderes EU-Land, kein § 3a-Abs.-2-Fall).
     * Die EU-B2B-Leistungen nach § 3a Abs. 2 (Konto 4336) gehören dagegen in
     * Kz 21 + Zusammenfassende Meldung - nur Hinweis, keine Automatik. */
    var kz45 = cent(hs('4338') + hs('4339'));
    var kz21 = summeHs(KZ21);
    var kz60 = summeHs(KZ60);
    var kleinErloese = summeHs(KLEIN);
    /* Kz 65 (Nachsteuer, Wechsel der Besteuerungsform) und Kz 69 (unrichtig oder
     * unberechtigt ausgewiesene Steuer, § 14c UStG) - Konten laut SKR04 eigens für
     * diese Kennzahlen. */
    var kz65 = hs('3832');
    var kz69 = hs('3852');

    /* Innergemeinschaftlicher Erwerb (§ 1 Abs. 1 Nr. 5 UStG): Warenkauf von
     * EU-Unternehmern. Gebuchtes Paar 1404 an 3804 (Erwerbs-Vorsteuer an
     * Erwerbsteuer 19 %). Vordruck USt 1 A 2026: Kz 89 (Zeile 25) und Kz 93
     * (Zeile 26) = Bemessungsgrundlage der Erwerbe zu 19 % bzw. 7 % (Steuer
     * wird daraus berechnet), Kz 61 = die daraus abziehbare Vorsteuer (§ 15
     * Abs. 1 S. 1 Nr. 3 UStG). BMG wie bei § 13b aus der gebuchten Steuer
     * rückgerechnet. */
    var ustErwerbMitVst = hs('3804');         // Erwerbsteuer 19 % (gebucht)
    /* 3809 = Erwerbsteuer OHNE Vorsteuerabzug (z. B. bei steuerfreien
     * Ausgangsumsätzen): geschuldet, aber ohne Gegenposten in Kz 61. */
    var ustErwerbOhneVst = hs('3809');
    var ustErwerbGebucht = cent(ustErwerbMitVst + ustErwerbOhneVst);
    var vstErwerbGebucht = sh('1404');        // Erwerbs-Vorsteuer 19 % (gebucht)
    var ustErwerb19 = cent(ustErwerbMitVst + erwerbOhneVst[19]);
    var ustErwerb7 = cent(erwerbOhneVst[7]);
    var kz89 = cent(ustErwerb19 / 0.19);
    var kz93 = cent(ustErwerb7 / 0.07);

    var hinweise = [];
    if (opt.pruefeBemessungsgrundlagen && (kz89 || kz93))
      hinweise.push('Die Bemessungsgrundlagen für Kz 89/93 sind aus der Erwerbsteuer geschätzt. Volle Euro anhand der tatsächlichen Nettobeträge prüfen.');
    if (opt.pruefeBemessungsgrundlagen && (schaetzung || drittSteuer))
      hinweise.push('Kz 46 enthält eine Schätzung aus der Steuer auf 3837. Nettobeträge und Drittlandanteil anhand der Originalrechnungen prüfen und bei der Übertragung korrigieren.');
    var gesperrt = false, sperrgrund = '';
    var sperrgruende = [];
    var kz66, kz67, kz61, kz62, kz83;
    if (klein) {
      /* § 19 UStG: kein USt-Ausweis, kein Vorsteuerabzug. ABER: § 13b-Steuer
       * und Erwerbsteuer werden auch vom Kleinunternehmer geschuldet und sind
       * insoweit voranzumelden (§ 19 Abs. 1 lässt § 18 Abs. 4a UStG ausdrücklich
       * unberührt; § 18 Abs. 4a nennt § 1 Abs. 1 Nr. 5 und § 13b Abs. 5). Ein
       * Vorsteuerabzug besteht mangels steuerpflichtiger Ausgangsumsätze nicht
       * (§ 15 Abs. 2 UStG). */
      kz66 = 0;
      kz67 = 0;
      kz61 = 0;
      kz62 = 0;
      /* Ein Kleinunternehmer kann die Steuerbefreiung § 4 Nr. 1b (innergem.
       * Lieferung) und den Vorsteuerabzug nicht in Anspruch nehmen (§ 19 Abs. 1
       * UStG); auf 4125/4150 gebuchte Beträge sind reine § 19-Umsätze, keine
       * Kz-41-/Kz-43-/ZM-pflichtigen Lieferungen. */
      var sfKleinRoh = cent(kz41 + kz43);
      kz41 = 0;
      kz43 = 0;
      /* Anleitung USt 1 A 2026 (Zeilen 22/23): Die nach § 19 Abs. 1 UStG
       * steuerfreien Umsätze gehören in Zeile 23 (Kz 48), nicht als
       * steuerpflichtige Umsätze in Kz 81/86 - relevant, wenn der
       * Kleinunternehmer nach § 18 Abs. 4a UStG anmelden muss. */
      /* Umsätze mit Steuerschuldnerschaft des Kunden (Kz 60) setzen einen
       * steuerpflichtigen Umsatz voraus (§ 13b Abs. 2, Abs. 5 UStG); beim
       * Kleinunternehmer sind sie nach § 19 Abs. 1 UStG steuerfrei - ebenfalls Kz 48. */
      kz48 = cent(kz48 + kz81 + kz86 + kz87 + sfKleinRoh + kleinErloese + kz60);
      kz60 = 0;
      kz81 = 0;
      kz86 = 0;
      kz87 = 0;
      ust19 = 0;
      ust7 = 0;
      ustBerechnet = 0;
      kz83 = cent(kz85 + kz47 + ustErwerbGebucht);
      kz65 = 0;
      kz69 = 0;
      var kleinUst = cent(hs('3806') + hs('3801') + hs('3832') + hs('3852'));
      if (kleinUst !== 0) {
        /* Gesperrt statt weggelassen: Weist ein Kleinunternehmer Umsatzsteuer aus,
         * schuldet er sie nach § 14c UStG. Ob und wie das in der Voranmeldung steht
         * (Kz 69), lässt sich aus den Buchungen nicht sicher ableiten. */
        sperrgruende.push('Kleinunternehmer (§ 19 UStG): Auf den Konten 3806/3801/3832/3852 ' +
          'sind ' + kontoEuro(kleinUst) + ' EUR Umsatzsteuer gebucht. Als Kleinunternehmer ' +
          'wird keine Umsatzsteuer ausgewiesen; eine trotzdem in einer Rechnung ausgewiesene ' +
          'Steuer wird nach § 14c UStG geschuldet. Rechnungen und Buchungen prüfen: Ist die ' +
          'Steuer zu Unrecht gebucht, umbuchen; ist sie in Rechnungen ausgewiesen, die ' +
          'Rechnungen berichtigen oder die Voranmeldung (Kz 69) selbst klären.');
      }
      hinweise.push('Kleinunternehmer (§ 19 UStG): Es wird keine Umsatzsteuer ' +
        'ausgewiesen und kein Vorsteuerabzug geltend gemacht; eine ' +
        'Umsatzsteuer-Voranmeldung ist regelmäßig nicht abzugeben. ' +
        ((von || bis) && (von || bis) < '2025-01-01' ? 'Historische Umsatzgrenzen und Umsatzprognose nach damaligem Recht prüfen. ' :
          'Ab 2025 gelten 25.000 EUR (Vorjahr) bzw. 100.000 EUR (laufendes Jahr), im Gründungsjahr 25.000 EUR. ') +
        'Die Kennzahlen dienen nur der Übersicht.');
      if (kz83 > 0 || vst13bGebucht > 0 || vstErwerbGebucht > 0) {
        hinweise.push('Ausnahme: Die Steuer auf bezogene § 13b-Leistungen und ' +
          'innergemeinschaftliche Erwerbe (' + kz83.toFixed(2).replace('.', ',') +
          ' EUR) wird auch als Kleinunternehmer geschuldet - die Voranmeldung ist ' +
          'insoweit abzugeben (§ 18 Abs. 4a UStG). Die auf 1407/1404 gebuchte ' +
          'Vorsteuer ist NICHT abziehbar (§ 15 Abs. 2 UStG).');
      }
      if (eustGebucht !== 0) {
        hinweise.push('Einfuhrumsatzsteuer (Konto 1433: ' + kontoEuro(eustGebucht) +
          ' EUR) ist als Kleinunternehmer nicht als Vorsteuer abziehbar (§ 15 Abs. 2 UStG).');
      }
      if (sfKleinRoh > 0) {
        hinweise.push('Als Kleinunternehmer (§ 19 UStG) ist die Steuerbefreiung für ' +
          'innergemeinschaftliche Lieferungen (§ 4 Nr. 1b UStG) nicht anwendbar und ' +
          'es besteht kein Vorsteuerabzug. Auf den Konten 4125/4150 gebuchte Beträge (' +
          sfKleinRoh.toFixed(2).replace('.', ',') + ' EUR) sind reine § 19-Umsätze - ' +
          'keine Kz-41-/Kz-43-Lieferungen und ohne Zusammenfassende Meldung; sie stehen ' +
          'mit den übrigen § 19-Umsätzen in Kz 48. Buchung/Zuordnung prüfen.');
      }
    } else {
      /* Kz 67 = § 13b-Vorsteuer, getrennt von Kz 66 (nur allgemeine Vorsteuer
       * aus Eingangsrechnungen): die tatsächlich GEBUCHTE 1407-Vorsteuer plus -
       * für die manuell erfassten Leistungen ohne Buchung - deren Steuer bei
       * unterstellter voller Abzugsberechtigung. */
      kz66 = cent(vorsteuerKonten);
      kz67 = cent(manuellSteuer + vst13bGebucht);
      kz61 = cent(vstErwerbGebucht);
      kz62 = cent(eustGebucht);
      kz83 = cent(ustBerechnet + kz85 + kz47 + ustErwerbGebucht - kz66 - kz67 - kz61 - kz62 +
        kz65 + kz69);
      if (art === 'ist' && (erloesUeberForderung > 0 || forderungsAusgleich !== 0)) {
        /* Gesperrt statt umgesetzt: Die Zahlungseingänge (Bank an Forderung)
         * lassen sich ohne Rechnungsbezug weder einer Rechnung noch einem
         * Steuersatz zuordnen (Teilzahlungen, Mischsätze). Eine Zuordnung nach
         * Rechnungsdatum wäre bei Ist-Versteuerung falsch. Das gilt auch für
         * Zahlungen auf Forderungen, die in einem früheren Zeitraum gebucht
         * wurden: Die Steuer entsteht erst im Zahlungszeitraum. */
        var anlass = [];
        if (erloesUeberForderung > 0) {
          anlass.push('Erlöse von ' + kontoEuro(erloesUeberForderung) + ' EUR über ein ' +
            'Forderungskonto gebucht (z. B. aus dem Rechnungsmodul)');
        }
        if (forderungsAusgleich !== 0) {
          anlass.push('Forderungen von ' + kontoEuro(forderungsAusgleich) + ' EUR ' +
            'ausgeglichen (z. B. Zahlungseingang Bank an Forderung, auch für ' +
            'Rechnungen aus früheren Zeiträumen)');
        }
        var istGrund = 'Ist-Versteuerung (§ 20 UStG): Im Zeitraum wurden ' +
          anlass.join(' und ') + '. Bei Ist-Versteuerung entsteht die ' +
          'Umsatzsteuer erst mit dem Zahlungseingang - auch bei Teilzahlungen nur ' +
          'anteilig. Diese Zuordnung nach Zahlungsdatum kann OpenBilanz noch nicht ' +
          'automatisch vornehmen; die Kennzahlen dieses Zeitraums sind deshalb ' +
          'gesperrt. Die vereinnahmten Entgelte je Steuersatz für den Zeitraum ' +
          'selbst ermitteln (Zahlungseingänge laut Kontoauszug) und in ELSTER ' +
          'eintragen.';
        sperrgruende.push(istGrund);
      }
      if (manuellSteuer > 0) {
        hinweise.push('§ 13b UStG (manuell erfasst): Die Steuer von ' +
          manuellSteuer.toFixed(2).replace('.', ',') + ' EUR auf die manuell ' +
          'eingetragenen Leistungen wurde als Vorsteuer (Kz 67) gegengerechnet ' +
          '(volle Vorsteuerabzugsberechtigung unterstellt). Bei eingeschränktem ' +
          'Vorsteuerabzug ist der Betrag manuell zu kürzen.');
      }
      if ((ust13bGebucht !== 0 || vst13bGebucht !== 0) &&
          Math.abs(vst13bGebucht - ust13bGebucht) > 0.005) {
        hinweise.push('§ 13b UStG: Die gebuchte Vorsteuer (Konto 1407: ' +
          vst13bGebucht.toFixed(2).replace('.', ',') + ' EUR) weicht von der ' +
          'gebuchten Steuer (Konto 3837: ' + ust13bGebucht.toFixed(2).replace('.', ',') +
          ' EUR) ab. Das ist nur bei eingeschränktem Vorsteuerabzug richtig - ' +
          'sonst Buchungen prüfen (beide Seiten gehören paarweise gebucht).');
      }
      if ((ustErwerbMitVst !== 0 || vstErwerbGebucht !== 0) &&
          Math.abs(vstErwerbGebucht - ustErwerbMitVst) > 0.005) {
        hinweise.push('Innergemeinschaftlicher Erwerb: Die gebuchte Erwerbs-Vorsteuer ' +
          '(Konto 1404: ' + vstErwerbGebucht.toFixed(2).replace('.', ',') + ' EUR) weicht ' +
          'von der gebuchten Erwerbsteuer (Konto 3804: ' +
          ustErwerbMitVst.toFixed(2).replace('.', ',') + ' EUR) ab. Das ist nur bei ' +
          'eingeschränktem Vorsteuerabzug richtig - sonst Buchungen prüfen.');
      }
      if (kz48 > 0) {
        hinweise.push('Steuerfreie Umsätze ohne Vorsteuerabzug (§ 4 Nr. 8 ff. UStG, ' +
          'z. B. Vermietung § 4 Nr. 12): Die darauf entfallende Vorsteuer ist nicht ' +
          'abziehbar - bei gemischten Umsätzen ist eine Vorsteueraufteilung nach ' +
          '§ 15 Abs. 4 UStG erforderlich.');
      }
    }
    /* Plausi-Hinweise unabhängig von der Besteuerungsform. */
    if (erwerbOhneVst.offen !== 0) {
      /* Gesperrt statt 19 % unterstellt: Ein 7-%-Erwerb (z. B. Bücher,
       * Lebensmittel) landete sonst mit falscher Bemessungsgrundlage in Kz 89. */
      sperrgruende.push('Innergemeinschaftlicher Erwerb ohne Vorsteuerabzug: Auf Konto 3809 ' +
        'sind ' + kontoEuro(erwerbOhneVst.offen) + ' EUR Erwerbsteuer gegen ein Konto ' +
        'gebucht, das keinen Steuersatz trägt. Konto 3809 nimmt laut SKR04 die Steuer zu ' +
        '7 % und zu 19 % auf; ohne Satz lässt sich die Bemessungsgrundlage weder Kz 89 ' +
        '(19 %) noch Kz 93 (7 %) zuordnen. Die Erwerbsteuer gegen das passende Erwerbskonto ' +
        'buchen: 5435 oder 5167 (ohne Vorsteuer und 19 % Umsatzsteuer) bzw. 5430 oder 5166 ' +
        '(ohne Vorsteuer und 7 % Umsatzsteuer).');
    }
    if (ustErwerbOhneVst !== 0) {
      hinweise.push('Innergemeinschaftlicher Erwerb ohne Vorsteuerabzug (Konto 3809: ' +
        kontoEuro(ustErwerbOhneVst) + ' EUR): Die Steuer ist in Kz 83 enthalten, ohne ' +
        'Gegenposten in Kz 61. Der Steuersatz folgt dem Gegenkonto (5435/5167: Kz 89, ' +
        '19 %; 5430/5166: Kz 93, 7 %).' + (kz93 !== 0 ? ' Erwerbe zu 7 %: Kz 93 = ' +
        kontoEuro(kz93) + ' EUR Bemessungsgrundlage, ' + kontoEuro(ustErwerb7) + ' EUR Steuer.' : ''));
    }
    if (sperrgruende.length) {
      gesperrt = true;
      sperrgrund = sperrgruende.join(' ');
      sperrgruende.forEach(function (g) { hinweise.push(g); });
    }
    var ohneZuordnung = bebucht(klein ? OHNE_ZUORDNUNG : OHNE_ZUORDNUNG.concat(KLEIN));
    if (ohneZuordnung.length) {
      hinweise.push('Erlöskonten ohne eindeutigen Steuersatz bzw. ohne eindeutige ' +
        'Vordruckzeile sind bebucht (Konto ' + ohneZuordnung.join(', ') + ') - diese ' +
        'Beträge sind in den Kennzahlen NICHT enthalten. Auf ein Konto mit Steuersatz ' +
        '(z. B. 4400/4300, 4720/4710) umbuchen oder in ELSTER manuell ergänzen.');
    }
    if (sh('1434') !== 0) {
      hinweise.push('Vorsteuer auf 1434 ist bis zum Abzug zurückgestellt. Bei Umbuchung auf 1401/1406 wird sie in Kz 66 automatisch berücksichtigt. Nicht nochmals ergänzen.');
    }
    var vstOhneZuordnung = VORSTEUER_OHNE_ZUORDNUNG.filter(function (nr) { return sh(nr) !== 0; });
    if (vstOhneZuordnung.length) {
      hinweise.push('Vorsteuerkonten ohne automatische Zuordnung sind bebucht (Konto ' +
        vstOhneZuordnung.join(', ') + ', z. B. aufzuteilende Vorsteuer) - diese ' +
        'Beträge sind in Kz 66 NICHT enthalten. Erst aufteilen bzw. umbuchen oder in ' +
        'ELSTER manuell ergänzen.');
    }
    if (kz48 > 0 && sfOhneGebucht > 0 && n(sf.ohneVorsteuer) > 0) {
      hinweise.push('Steuerfreie Umsätze ohne Vorsteuerabzug (Kz 48): Es sind sowohl ' +
        'Beträge GEBUCHT (' + kontoEuro(sfOhneGebucht) + ' EUR) als auch manuell ' +
        'eingetragen (' + kontoEuro(n(sf.ohneVorsteuer)) + ' EUR). Das manuelle Feld ' +
        'ist nur für NICHT gebuchte Umsätze gedacht - sonst erscheint derselbe Umsatz ' +
        'doppelt in Kz 48.');
    }
    if (ust13bGebucht !== 0 && (n(rc.netto19) !== 0 || n(rc.netto7) !== 0)) {
      hinweise.push('Achtung, mögliche Doppelerfassung: Auf Konto 3837 sind § 13b-' +
        'Beträge GEBUCHT und zusätzlich sind manuelle § 13b-Leistungen eingetragen. ' +
        'Die manuellen Felder sind nur für Leistungen gedacht, die NICHT gebucht ' +
        'wurden - sonst erscheint dieselbe Leistung doppelt in der Voranmeldung.');
    }
    if (drittSteuer > 0 && drittSteuer > ust13bGebucht) {
      hinweise.push('Die Drittland-Aufteilung (' + drittNetto.toFixed(2).replace('.', ',') +
        ' EUR netto = ' + drittSteuer.toFixed(2).replace('.', ',') + ' EUR Steuer) ist ' +
        'größer als die auf Konto 3837 gebuchte § 13b-Steuer (' +
        ust13bGebucht.toFixed(2).replace('.', ',') + ' EUR) - Eingabe prüfen.');
    }
    if (hs('3835') !== 0 || sh('1408') !== 0) {
      hinweise.push('Die generischen § 13b-Konten 3835/1408 (ohne Steuersatz) sind ' +
        'bebucht - sie können keiner Vordruckzeile automatisch zugeordnet werden. ' +
        'Auf 3837/1407 (19 %) umbuchen oder die Beträge manuell erfassen.');
    }
    if (hs('3802') !== 0 || sh('1402') !== 0) {
      hinweise.push('Die generischen Erwerbskonten 3802/1402 (ohne Steuersatz) sind ' +
        'bebucht - sie können keiner Vordruckzeile automatisch zugeordnet werden. ' +
        'Auf 3804/1404 (19 %) umbuchen oder in ELSTER manuell ergänzen.');
    }
    var steuerOhneZuordnung = bebucht(STEUER_OHNE_ZUORDNUNG);
    if (steuerOhneZuordnung.length) {
      hinweise.push('Steuerkonten mit einer hier nicht abgebildeten Vordruckzeile sind ' +
        'bebucht (Konto ' + steuerOhneZuordnung.join(', ') + ', z. B. Kz 63, 64, 94/96) - ' +
        'diese Beträge sind in den Kennzahlen NICHT enthalten.');
    }
    var nichtZugeordnet = ohneZuordnung.concat(vstOhneZuordnung, steuerOhneZuordnung,
      ['3835', '1408', '3802', '1402'].filter(function (nr) { return hs(nr) !== 0; }));
    if (kz21 !== 0) {
      hinweise.push('Sonstige Leistungen nach § 3a Abs. 2 UStG an Unternehmer in anderen ' +
        'EU-Staaten (Kz 21: ' + kontoEuro(kz21) + ' EUR) sind zusätzlich in der ' +
        'Zusammenfassenden Meldung (§ 18a UStG) anzugeben.');
    }
    if (hs('4339') !== 0) {
      hinweise.push('Erlöse auf Konto 4339 (im anderen EU-Land steuerbar) sind in ' +
        'Kz 45 enthalten. Werden diese Umsätze über das OSS-Verfahren erklärt, ' +
        'gehören sie nicht in die Voranmeldung - Kz 45 dann manuell kürzen.');
    }
    if (kz41 > 0) {
      hinweise.push('Innergemeinschaftliche Lieferungen (Kz 41: ' +
        kz41.toFixed(2).replace('.', ',') + ' EUR, Konto 4125) sind zusätzlich in ' +
        'der Zusammenfassenden Meldung (§ 18a UStG) an das Bundeszentralamt für ' +
        'Steuern zu melden; die USt-IdNr des Abnehmers muss zum Leistungszeitpunkt ' +
        'gültig sein, sonst entfällt die Steuerbefreiung.');
    }
    if (kz43 > 0 && sfMitGebucht > 0 && n(sf.mitVorsteuer) > 0) {
      hinweise.push('Steuerfreie Umsätze mit Vorsteuerabzug (Kz 43): Es sind sowohl ' +
        'Beträge GEBUCHT (' + cent(sfMitGebucht).toFixed(2).replace('.', ',') +
        ' EUR) als auch manuell eingetragen (' + cent(n(sf.mitVorsteuer)).toFixed(2).replace('.', ',') +
        ' EUR). Das manuelle Feld ist nur für NICHT gebuchte Umsätze gedacht - sonst ' +
        'erscheint derselbe Umsatz doppelt in Kz 43.');
    }
    return {
      kz81: kz81, kz86: kz86, kz87: kz87, ust19: ust19, ust7: ust7,
      kz45: kz45, kz46: kz46, kz47: kz47, kz21: kz21, kz60: kz60, kz65: kz65, kz69: kz69,
      kz84: kz84, kz85: kz85, kz41: kz41, kz43: kz43, kz48: kz48,
      kz89: kz89, kz93: kz93, kz61: kz61, kz62: kz62,
      ustErwerb19: ustErwerb19, ustErwerb7: ustErwerb7,
      ust13bGebucht: ust13bGebucht, vst13bGebucht: vst13bGebucht,
      ustErwerbGebucht: ustErwerbGebucht, vstErwerbGebucht: vstErwerbGebucht,
      ustBerechnet: ustBerechnet, ustGebucht: ustGebucht,
      kz66: kz66, kz67: kz67,
      kz83: kz83, vorsteuerKonten: cent(vorsteuerKonten),
      versteuerungsart: art, kleinunternehmer: klein,
      gesperrt: gesperrt, sperrgrund: sperrgrund, nichtZugeordnet: nichtZugeordnet,
      hinweise: hinweise
    };
  }

  /* Konten je Kennzahl - nur zum Nachvollziehen der Beträge (Buchungsliste).
   * Die Berechnung selbst steht in berechne(). */
  var KONTEN_JE_KZ = {
    '81': ERLOES_19, '86': ERLOES_7, '87': ERLOES_0, '41': KZ41, '43': KZ43, '48': KZ48,
    '45': ['4338', '4339'], '46': ['3837'], '47': ['3837'], '84': ['3837'], '85': ['3837'],
    '67': ['1407'], '21': KZ21, '60': KZ60, '65': ['3832'], '69': ['3852'],
    '89': ['3804'].concat(ERWERB_OHNE_VST_19), '93': ERWERB_OHNE_VST_7, '61': ['1404'], '66': VORSTEUER, '62': EUST
  };

  /* traegtBei(kz, soll, haben, optionen): Trägt eine Buchung zur Kennzahl bei? Gleiche
   * Regeln wie berechne(): Erwerbe ohne Vorsteuerabzug nur als Paar 3809 gegen das
   * Erwerbskonto, Eröffnungsbuchungen nie, Kz 48 beim Kleinunternehmer mit allen
   * § 19-Umsätzen. */
  function traegtBei(kz, soll, haben, optionen) {
    var opt = optionen || {};
    var vorlage = vorlagenAbbildung(opt.eigeneKonten);
    var s = soll ? (vorlage[String(soll)] || String(soll)) : soll;
    var h = haben ? (vorlage[String(haben)] || String(haben)) : haben;
    if (VORTRAG.indexOf(s) >= 0 || VORTRAG.indexOf(h) >= 0) return false;
    function seite(liste) { return liste.indexOf(s) >= 0 || liste.indexOf(h) >= 0; }
    function paar(liste) {
      return (s === '3809' && liste.indexOf(h) >= 0) || (h === '3809' && liste.indexOf(s) >= 0);
    }
    if (kz === '93') return paar(ERWERB_OHNE_VST_7);
    if (kz === '89') return seite(['3804']) || paar(ERWERB_OHNE_VST_19);
    if (kz === '48' && opt.kleinunternehmer) {
      return seite([].concat(ERLOES_19, ERLOES_7, ERLOES_0, KZ41, KZ43, KZ48, KLEIN, KZ60));
    }
    return seite(KONTEN_JE_KZ[kz] || []);
  }

  return { berechne: berechne, cent: cent, KONTEN_JE_KZ: KONTEN_JE_KZ, traegtBei: traegtBei,
           ERLOES_19: ERLOES_19, ERLOES_7: ERLOES_7, FORDERUNGEN: FORDERUNGEN,
           KZ41: KZ41, KZ43: KZ43, KZ48: KZ48, VORSTEUER: VORSTEUER, EUST: EUST };
});
