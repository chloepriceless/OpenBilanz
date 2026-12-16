/* ===========================================================================
 * kontenabschluss.js  -  Salden -> Bilanz-/GuV-Werte (reine Abschluss-Logik)
 * ---------------------------------------------------------------------------
 * Aggregiert die Kontensalden eines Buchhaltungs-Abschlusses zu den HGB-
 * Bilanzpositionen (§ 266) und GuV-Kategorien (§ 275). Aus app.js extrahiert,
 * damit die Logik testbar ist (uebernehmeSalden ruft salden2werte auf).
 *
 * Saldo je Konto = soll - haben  (Aktiv/Aufwand normal positiv; Passiv/Ertrag
 * normal negativ). VORZEICHENRICHTIG aggregiert:
 *   AKTIV  : + saldo
 *   PASSIV : - saldo
 *   ERTRAG : - saldo   (Haben-Überhang = Ertrag; Soll-Überhang mindert -> Kontra)
 *   AUFWAND: + saldo   (Soll-Überhang = Aufwand; Haben-Überhang mindert -> Kontra)
 * Damit mindern Kontra-Konten (Erlösschmälerungen, erhaltene/gewährte Skonti,
 * Boni, Nachlässe) ihre Kategorie KORREKT — ein früheres Math.abs hätte sie
 * fälschlich aufaddiert und die Bilanz unausgeglichen gelassen.
 * ========================================================================= */
(function (root, factory) {
  var api = factory(
    typeof require === 'function' ? require('./skr04.js') : root.SKR04,
    typeof require === 'function' ? require('./berechnung.js') : root.Berechnung
  );
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Abschluss = api;
})(typeof self !== 'undefined' ? self : this, function (SKR04, Berechnung) {
  'use strict';

  /* Umgliederung von Konten mit „falschem" Saldo (§ 246 Abs. 2 HGB, kein
   * Verrechnen von Vermögen und Schulden): ein Bankkonto im Haben ist eine
   * Verbindlichkeit gegenüber Kreditinstituten, ein Forderungs-/Vorsteuerkonto im
   * Haben eine sonstige Verbindlichkeit, ein Verbindlichkeits-/Umsatzsteuerkonto
   * im Soll ein sonstiger Vermögensgegenstand (debitorischer Kreditor). Die
   * Aktiva laufen hier auf römischer Ebene (wie die Kontenzuordnung). */
  var UMGLIEDERUNG = {
    'AKTIV:B.IV':  { seite: 'PASSIV', pos: 'P.C.2' },
    'AKTIV:B.II':  { seite: 'PASSIV', pos: 'P.C.8' },
    'PASSIV:P.C.4': { seite: 'AKTIV', pos: 'B.II' },
    'PASSIV:P.C.8': { seite: 'AKTIV', pos: 'B.II' }
  };
  /* Nicht jedes Konto eines umzugliedernden Postens darf umgegliedert werden:
   * Kontra- und Verrechnungskonten haben ihren „falschen" Saldo planmäßig und
   * mindern ihren Posten (Wertberichtigungen auf Forderungen, Gegenkonten der
   * Debitorenaufteilung, Verrechnungs-/Überleitungskonten). Kasse und
   * Geldtransit sind kein Kontokorrentkredit: ein Haben-Saldo der Kasse ist ein
   * Buchungsfehler (§ 146 AO), keine Verbindlichkeit gegenüber Kreditinstituten.
   * Umgegliedert werden nur Bankkonten (B.IV), Forderungs- und Steuerforderungs-
   * konten (B.II) sowie Verbindlichkeits- und Steuerkonten (P.C.4/P.C.8). */
  var KONTRA_B_II = { '1246': 1, '1247': 1, '1248': 1, '1249': 1, '1258': 1, '1259': 1,
    '1276': 1, '1277': 1, '1296': 1, '1297': 1, '1490': 1, '1495': 1, '1498': 1, '3695': 1 };
  function istBank(nr) { var n = Number(nr); return n >= 1700 && n <= 1850; }
  function istKasse(nr) { var n = Number(nr); return n >= 1600 && n <= 1699; }
  // Eigene Konten folgen ihrem Vorlage-Konto (wie in der UStVA).
  function stammNr(konto) { return String((konto.eigen && konto.vorlage) || konto.nr || ''); }
  function umgliederbar(konto) {
    var nr = stammNr(konto);
    if (konto.pos === 'B.IV') return istBank(nr);
    if (konto.pos === 'B.II') {
      return !KONTRA_B_II[nr] && !/wertberichtigung|gegenkonto|verrechnungskonto|überleitungskonto/i.test(konto.name || '');
    }
    return true;
  }
  /* Umsatzsteuer-Verrechnung: Umsatzsteuer, Vorsteuer und Umsatzsteuer-
   * Vorauszahlungen sind Ansprüche aus demselben Steuerschuldverhältnis
   * gegenüber demselben Finanzamt. Die Vorsteuer wird von der Steuer abgesetzt
   * (§ 16 Abs. 2 UStG), Vorauszahlungen und Erstattungen sind aufrechenbar
   * (§ 226 AO). Wegen dieser Aufrechnungslage greift das Verrechnungsverbot des
   * § 246 Abs. 2 HGB nicht: alle Konten unten werden zu EINEM Saldo
   * zusammengefasst, ein Soll-Saldo steht unter B.II (sonstige
   * Vermögensgegenstände), ein Haben-Saldo unter P.C.8 (sonstige
   * Verbindlichkeiten).
   * Kontenauswahl (SKR04, abgeglichen mit dem DATEV-SKR04 „Gültig für 2026“):
   *   1376, 1377, 1396-1399  Vorsteuerberichtigung nach § 15a UStG
   *   1400-1419              abziehbare und aufzuteilende Vorsteuer
   *   1420-1425              Forderungen aus USt-Vorauszahlungen,
   *                          USt-Forderungen laufendes Jahr/Vorjahr/frühere Jahre
   *   1431, 1432, 1436, 1484 Vorsteuer (USt-Lager, Neufahrzeuge, Dreiecksgeschäft,
   *                          Durchschnittssätze)
   *   1433                   entstandene Einfuhrumsatzsteuer (als Vorsteuer
   *                          abziehbar, § 15 Abs. 1 Nr. 2 UStG)
   *   3800-3809, 3819        Umsatzsteuer (auch innergem. Erwerb, im Inland
   *                          steuerpflichtige EU-Lieferungen, Dreiecksgeschäft)
   *   3820, 3830             USt-Vorauszahlungen, Sondervorauszahlung 1/11
   *   3832, 3834, 3835, 3837, 3839  Nachsteuer, Neufahrzeuge, § 13b, USt-Lager
   *   3840, 3841, 3845, 3860 USt laufendes Jahr/Vorjahr/frühere Jahre,
   *                          Verbindlichkeiten aus USt-Vorauszahlungen
   *   3851, 3852             unrichtig/unberechtigt ausgewiesene Steuer (§ 14c)
   * Bewusst NICHT verrechnet: Vorsteuer erst in der Folgeperiode abziehbar
   * (1434) und noch nicht fällige Umsatzsteuer (3810-3816, 3865) - noch keine
   * Aufrechnungslage; aufgeschobene Einfuhrumsatzsteuer (3850, von der
   * Zollverwaltung erhoben, § 226 Abs. 4 AO), OSS-Umsatzsteuer (3831),
   * Umsatzsteuer und Steuern anderer Länder (3817, 3818, 1440, 3854), andere
   * Steuerarten (Lohn-, Körperschaft-, Gewerbe-, Verbrauchsteuern: 1427, 1435,
   * 1450, 37xx, 30xx) und das Verrechnungskonto Ist-Versteuerung (1490). */
  var UST_VERRECHNUNG = {};
  ('1376 1377 1396-1399 1400-1419 1420-1425 1431 1432 1433 1436 1484 3800-3809 3819 ' +
   '3820 3830 3832 3834 3835 3837 3839 3840 3841 3845 3851 3852 3860').split(' ').forEach(function (e) {
    var b = e.split('-'), n;
    for (n = Number(b[0]); n <= Number(b[1] || b[0]); n++) UST_VERRECHNUNG[String(n)] = true;
  });
  function ustVerrechnung(konto) {
    return !!konto && (konto.seite === 'AKTIV' || konto.seite === 'PASSIV') && !!UST_VERRECHNUNG[stammNr(konto)];
  }
  /* Verrechneter Saldo (soll - haben) aller Umsatzsteuer-Verrechnungskonten.
   * salden: { kontoNr: { soll, haben } }. eigeneKonten (optional, aus den
   * Unternehmensdaten): eigene Konten, die nicht per SKR04.setEigene()
   * registriert sind, folgen so trotzdem ihrer Vorlage (z. B. auf 3806). */
  function ustNetto(salden, eigeneKonten) {
    var summe = 0;
    var finde = eigeneKonten && SKR04.kontoFinderMit ? SKR04.kontoFinderMit(eigeneKonten) : SKR04.kontoFinden;
    Object.keys(salden || {}).forEach(function (nr) {
      if (ustVerrechnung(finde(nr)))
        summe += (Number(salden[nr].soll) || 0) - (Number(salden[nr].haben) || 0);
    });
    return Berechnung.cent(summe);
  }

  /* Bilanzausweis eines Kontos nach seinem Saldo (soll - haben):
   * { seite, pos, umgegliedert } oder null (kein Bilanzkonto).
   * ustSaldo: verrechneter Saldo aller Umsatzsteuer-Verrechnungskonten (siehe
   * ustNetto). Ist er angegeben, steht ein solches Konto dort, wo der
   * verrechnete Saldo ausgewiesen wird - so bleibt der Kontennachweis mit der
   * Bilanz deckungsgleich. */
  function ausweis(konto, saldo, ustSaldo) {
    if (!konto || (konto.seite !== 'AKTIV' && konto.seite !== 'PASSIV')) return null;
    if (typeof ustSaldo === 'number' && isFinite(ustSaldo) && ustVerrechnung(konto)) {
      var ziel = ustSaldo > 0.005 ? { seite: 'AKTIV', pos: 'B.II' } : { seite: 'PASSIV', pos: 'P.C.8' };
      return { seite: ziel.seite, pos: ziel.pos,
               umgegliedert: ziel.seite !== konto.seite || ziel.pos !== konto.pos };
    }
    var falsch = konto.seite === 'AKTIV' ? saldo < -0.005 : saldo > 0.005;
    var u = falsch && UMGLIEDERUNG[konto.seite + ':' + konto.pos];
    if (u && !umgliederbar(konto)) u = null;
    return u ? { seite: u.seite, pos: u.pos, umgegliedert: true }
             : { seite: konto.seite, pos: konto.pos, umgegliedert: false };
  }

  /* salden: { kontoNr: { soll, haben } }  (z.B. aus kontenSalden()).
   * opt.guvVerfahren: 'GKV' | 'UKV' | 'KLEINST' (Default GKV).
   * opt.eigeneKonten: eigene Konten ohne SKR04.setEigene() (siehe ustNetto).
   * Rückgabe: { aktiva:{pos:betrag}, passiva:{pos:betrag}, guv:{posId:betrag},
   *             kapitalGezeichnet: Zahl|null, kapitalNichtEingefordert,
   *             umgliederungen: [Text], fehler: [Text] } */
  function salden2werte(salden, opt) {
    opt = opt || {};
    var guvVerfahren = opt.guvVerfahren || 'GKV';
    var aktiva = {}, passiva = {}, guv = {}, kapitalGezeichnet = null, kapitalNichtEingefordert = 0;
    var umgliederungen = [], fehler = [];
    var finde = opt.eigeneKonten && SKR04.kontoFinderMit ? SKR04.kontoFinderMit(opt.eigeneKonten) : SKR04.kontoFinden;
    var ust = ustNetto(salden, opt.eigeneKonten), ustTeile = [];
    Object.keys(salden || {}).forEach(function (nr) {
      var k = finde(nr);
      if (!k) return;                              // unbekanntes Konto -> ignorieren (s. app.js-Validierung)
      var saldo = (salden[nr].soll || 0) - (salden[nr].haben || 0);
      if (nr === '2910') {                          // Ausstehende Einlagen, nicht eingefordert (§ 272 Abs.1)
        kapitalNichtEingefordert = Berechnung.cent(saldo);   // Soll-Saldo -> offen vom gez. Kapital abgesetzt
        return;
      }
      if (k.seite === 'PASSIV' && k.pos === 'P.A.I') {
        // Gezeichnetes Kapital: 2900 und alle weiteren Kapitalkonten der Position
        // (z. B. 2908 Kapitalerhöhung aus Gesellschaftsmitteln) -> Kapitalblock.
        kapitalGezeichnet = Berechnung.cent((kapitalGezeichnet || 0) - saldo);
        return;
      }
      if (k.seite === 'EBK') return;                // Eröffnungsbilanzkonto: reines Verrechnungskonto
      if (k.seite === 'AKTIV' || k.seite === 'PASSIV') {
        if (k.pos === 'P.A.V') return;              // Jahresergebnis wird automatisch berechnet
        var aw = ausweis(k, saldo, ust);
        if (ustVerrechnung(k)) {
          if (Math.abs(saldo) >= 0.005) ustTeile.push(nr);
        } else if (k.pos === 'B.IV' && istKasse(stammNr(k)) && saldo < -0.005) {
          fehler.push('Konto ' + nr + ' (' + k.name + ') hat einen Haben-Saldo ' + betragText(-saldo) +
            ' EUR. Ein Kassenbestand kann nicht negativ sein (§ 146 AO), Kassenbuchungen prüfen.');
        }
        if (aw.umgegliedert && !ustVerrechnung(k)) {
          umgliederungen.push('Konto ' + nr + ' (' + k.name + ') mit ' +
            (saldo < 0 ? 'Haben' : 'Soll') + '-Saldo ' + betragText(Math.abs(saldo)) +
            ' EUR wird unter ' + aw.pos + ' ausgewiesen.');
        }
        if (aw.seite === 'AKTIV') aktiva[aw.pos] = Berechnung.cent((aktiva[aw.pos] || 0) + saldo);
        else passiva[aw.pos] = Berechnung.cent((passiva[aw.pos] || 0) - saldo);
      } else if (k.seite === 'ERTRAG' || k.seite === 'AUFWAND') {
        var gid = SKR04.KAT_GUV[k.kat] && SKR04.KAT_GUV[k.kat][guvVerfahren];
        var betrag = (k.seite === 'ERTRAG') ? -saldo : saldo;
        if (gid) guv[gid] = Berechnung.cent((guv[gid] || 0) + betrag);
      }
    });
    if (ustTeile.length > 1) {
      umgliederungen.push('Umsatzsteuer- und Vorsteuerkonten ' + ustTeile.sort().join(', ') +
        ' verrechnet (§ 16 Abs. 2 UStG, § 226 AO): ' + (ust > 0.005 ? 'Soll' : 'Haben') + '-Saldo ' +
        betragText(Math.abs(ust)) + ' EUR unter ' + (ust > 0.005 ? 'B.II' : 'P.C.8') + '.');
    } else if (ustTeile.length === 1) {
      var k1 = finde(ustTeile[0]);
      if (ausweis(k1, ust, ust).umgegliedert)
        umgliederungen.push('Konto ' + ustTeile[0] + ' (' + k1.name + ') mit ' + (ust < 0 ? 'Haben' : 'Soll') +
          '-Saldo ' + betragText(Math.abs(ust)) + ' EUR wird unter ' + (ust > 0.005 ? 'B.II' : 'P.C.8') +
          ' ausgewiesen.');
    }
    // Was nach der Umgliederung negativ bleibt, ist ein Buchungsfehler: ein
    // negativer Aktiv-/Schuldposten darf nicht still in die Bilanz gehen.
    Object.keys(aktiva).forEach(function (pos) {
      if (aktiva[pos] < -0.005) fehler.push('Aktivposten ' + pos + ' ist negativ (' +
        betragText(aktiva[pos]) + ' EUR). Buchungen der Konten dieses Postens prüfen.');
    });
    Object.keys(passiva).forEach(function (pos) {
      if (pos.indexOf('P.A') === 0) return;         // Eigenkapital darf negativ sein (Verlustvortrag)
      if (passiva[pos] < -0.005) fehler.push('Passivposten ' + pos + ' ist negativ (' +
        betragText(passiva[pos]) + ' EUR). Buchungen der Konten dieses Postens prüfen.');
    });
    return { aktiva: aktiva, passiva: passiva, guv: guv, kapitalGezeichnet: kapitalGezeichnet,
             kapitalNichtEingefordert: kapitalNichtEingefordert,
             umgliederungen: umgliederungen, fehler: fehler };
  }
  function betragText(n) {
    return (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
  }

  /* Kontensalden eines Abschlusses aus seinen Buchungen: { nr: { soll, haben } }.
   * Storno-Paare bleiben drin und heben sich auf. */
  function kontenSalden(a) {
    var s = {};
    ((a && a.buchungen) || []).forEach(function (b) {
      if (!b) return;
      s[b.soll] = s[b.soll] || { soll: 0, haben: 0 };
      s[b.haben] = s[b.haben] || { soll: 0, haben: 0 };
      s[b.soll].soll += Berechnung.num(b.betrag);
      s[b.haben].haben += Berechnung.num(b.betrag);
    });
    return s;
  }

  /* „Salden übernehmen": schreibt die aus den Buchungen aggregierten Werte und
   * den Kapitalblock in den Abschluss (mutiert a). Rückgabe wie salden2werte.
   * eigeneKonten: optional, wie opt.eigeneKonten in salden2werte. */
  function uebernehmen(a, eigeneKonten) {
    var w = salden2werte(kontenSalden(a), { guvVerfahren: a.guvVerfahren || 'GKV',
      eigeneKonten: eigeneKonten });
    // Kapital aus Buchungen (2900 gezeichnet / 2910 nicht eingefordert) -> SELBSTKONSISTENTER
    // Kapitalblock, ohne Direkteingabe-Reste. Sonst erzeugen stale eingezahlt/eingefordertOffen
    // eine falsche bzw. unausgeglichene Bilanz (eingefordertOffen würde als Phantom-Forderung
    // auf die Aktivseite gehen). Greift auch, wenn nur 2910 (ohne 2900) gebucht wurde.
    if (w.kapitalGezeichnet !== null || w.kapitalNichtEingefordert > 0) {
      a.kapital = a.kapital || {};
      if (w.kapitalGezeichnet !== null) a.kapital.gezeichnet = w.kapitalGezeichnet;
      var gez = Berechnung.cent(a.kapital.gezeichnet);
      var nichtEing = w.kapitalNichtEingefordert;
      if (nichtEing > gez) nichtEing = gez;          // nicht mehr absetzbar als der Nennbetrag
      a.kapital.nichtEingefordert = nichtEing;        // § 272 Abs. 1: offen abgesetzt
      a.kapital.eingefordertOffen = 0;                // im Buchungsmodell kein eigenes 2910-Forderungskonto
      a.kapital.eingezahlt = Berechnung.cent(gez - nichtEing);   // = eingefordertes Kapital
    }
    a.werte = a.werte || {};
    a.werte.aktiva = w.aktiva;
    a.werte.passiva = w.passiva;
    a.werte.guv = w.guv;
    a.erfassungsmodus = 'BUCHHALTUNG';
    return w;
  }

  /* Abgleich der gespeicherten Bilanz-/GuV-Werte mit den Kontensalden. Die Werte
   * entstehen nur per „Salden übernehmen"; jede spätere Buchung (oder eine
   * Direkteingabe neben dem Journal) lässt sie veralten. Abschlüsse ohne
   * Buchungen (reine Direkteingabe) gelten als aktuell.
   * Rückgabe: { pruefbar, aktuell, abweichungen: [{ bereich, pos, gespeichert, gebucht }] } */
  function werteAbgleich(a, eigeneKonten) {
    if (!a || !(a.buchungen || []).length) return { pruefbar: false, aktuell: true, abweichungen: [] };
    var kopie = { guvVerfahren: a.guvVerfahren, buchungen: a.buchungen,
      kapital: JSON.parse(JSON.stringify(a.kapital || {})), werte: {} };
    uebernehmen(kopie, eigeneKonten);
    var abw = [], w = a.werte || {};
    function vergleiche(bereich, alt, neu) {
      if (bereich === 'guv' && a.art === 'EROEFFNUNGSBILANZ') return;
      var keys = {};
      Object.keys(alt || {}).concat(Object.keys(neu || {})).forEach(function (k) { keys[k] = true; });
      Object.keys(keys).sort().forEach(function (k) {
        if (k === 'P.A.I' || k === 'P.A.V') return;   // berechnet die Bilanz selbst
        var x = Berechnung.cent((alt || {})[k]), y = Berechnung.cent((neu || {})[k]);
        if (Math.abs(x - y) >= 0.005) abw.push({ bereich: bereich, pos: k, gespeichert: x, gebucht: y });
      });
    }
    vergleiche('aktiva', w.aktiva, kopie.werte.aktiva);
    vergleiche('passiva', w.passiva, kopie.werte.passiva);
    vergleiche('guv', w.guv, kopie.werte.guv);
    ['gezeichnet', 'nichtEingefordert', 'eingefordertOffen'].forEach(function (f) {
      var x = Berechnung.cent((a.kapital || {})[f]), y = Berechnung.cent(kopie.kapital[f]);
      if (Math.abs(x - y) >= 0.005) abw.push({ bereich: 'kapital', pos: f, gespeichert: x, gebucht: y });
    });
    return { pruefbar: true, aktuell: !abw.length, abweichungen: abw };
  }
  /* Kurztext einer Abweichung für Meldungen. */
  function abweichungText(d) {
    var namen = { aktiva: 'Aktiva', passiva: 'Passiva', guv: 'GuV', kapital: 'Kapital' };
    return namen[d.bereich] + ' ' + d.pos + ': gespeichert ' + betragText(d.gespeichert) +
      ' EUR, laut Buchungen ' + betragText(d.gebucht) + ' EUR';
  }

  /* ---- AfA je Geschäftsjahr ------------------------------------------------
   * Abschreibungen laufen je Wirtschaftsjahr (§ 7 EStG, § 253 HGB), nicht je
   * Kalenderjahr. opt.gjBeginnMonat (1-12, Standard 1) legt den Beginn des
   * Geschäftsjahres fest; ein Geschäftsjahr trägt die Jahreszahl seines Endes
   * (01.07.2025-30.06.2026 = GJ 2026), wie gjBis des Jahresabschlusses. */
  function gjBeginnMonat(opt) {
    var m = parseInt(opt && opt.gjBeginnMonat, 10);
    return m >= 1 && m <= 12 ? m : 1;
  }
  /* Beginnmonat aus dem Ende eines Geschäftsjahres (ISO-Datum gjBis). */
  function gjBeginnAusEnde(gjBis) {
    var m = parseInt(String(gjBis || '').slice(5, 7), 10);
    return m >= 1 && m <= 12 ? (m % 12) + 1 : 1;
  }
  /* Geschäftsjahr (Jahreszahl des Endes) und Monatsnummer 1-12 darin. */
  function gjVon(iso, beginn) {
    var j = parseInt(String(iso || '').slice(0, 4), 10) || 0;
    var m = parseInt(String(iso || '').slice(5, 7), 10) || 0;
    if (!j) return { jahr: 0, monat: 0 };
    if (!m) m = 1;
    return { jahr: (beginn > 1 && m >= beginn) ? j + 1 : j, monat: ((m - beginn + 12) % 12) + 1 };
  }

  /* AfA-Plan einer Anlage: [{ jahr, monate, afa, teilwert, buchwert, abgang }] je
   * Geschäftsjahr. Degressive AfA: höchstens das Dreifache der linearen, gedeckelt
   * auf 30 % (bewegliche WG, Anschaffung 01.07.2025-31.12.2027); Wechsel zur
   * linearen Restwert-AfA, sobald diese höher ist. Erstes Jahr monatsgenau. */
  function afaPlan(anlage, opt) {
    var beginn = gjBeginnMonat(opt);
    var AK = Berechnung.num(anlage.anschaffungskosten);
    var ND = parseInt(anlage.nutzungsdauer, 10) || 0;
    var an = gjVon(anlage.anschaffungsdatum, beginn);
    var jahr0 = an.jahr, monat0 = an.monat || 1;
    if (!(AK > 0) || !ND || !jahr0) return [];
    var degressiv = anlage.methode === 'degressiv';
    var satz = Math.min(3 / ND, 0.30);
    var linJahr = AK / ND;
    // außerplanmäßige Teilwertabschreibung (§ 253 Abs. 3 S. 5/6 HGB)
    var twJahr = gjVon(anlage.teilwertDatum, beginn).jahr;
    var twBetrag = Berechnung.num(anlage.teilwertBetrag);
    // Abgang (Verkauf/Verschrottung) - der Plan endet im Geschäftsjahr des Abgangs
    var ab = gjVon(anlage.abgangDatum, beginn);
    var abJahr = ab.jahr, abMonat = ab.monat || 12;
    var plan = [], bw = AK, jahr = jahr0, restMon = ND * 12;
    while (bw > 0.005 && plan.length < ND + 4 && restMon > 0) {
      var startM = (jahr === jahr0) ? monat0 : 1;
      var endM = (abJahr && jahr === abJahr) ? abMonat : 12;
      var mon = Math.max(0, endM - startM + 1);
      if (mon > restMon) mon = restMon;
      var afa;
      if (degressiv) {
        afa = Math.max(bw * satz * (mon / 12), restMon > 0 ? bw * mon / restMon : bw);
      } else {
        afa = linJahr * (mon / 12);
      }
      if (afa > bw) afa = bw;
      afa = Math.round(afa * 100) / 100;
      var tw = 0;
      if (twJahr === jahr && twBetrag > 0) {
        tw = Math.min(twBetrag, Math.round((bw - afa) * 100) / 100);
        if (tw < 0) tw = 0;
      }
      bw = Math.round((bw - afa - tw) * 100) / 100;
      var istAbgang = !!(abJahr && jahr === abJahr);
      plan.push({ jahr: jahr, monate: mon, afa: afa, teilwert: tw,
                  buchwert: bw, abgang: istAbgang });
      restMon -= mon;
      if (istAbgang) break;             // nach dem Abgangsjahr endet der Plan
      jahr++;
    }
    // Rundungsrest in die letzte Zeile (nur ohne Abgang - beim Abgang bleibt
    // der Restbuchwert stehen und wird über die Abgangsbuchung ausgebucht)
    if (bw > 0.005 && plan.length && !plan[plan.length - 1].abgang) {
      var last = plan[plan.length - 1];
      last.afa = Math.round((last.afa + bw) * 100) / 100;
      last.buchwert = 0;
    }
    return plan;
  }
  /* AfA-Zeile eines Geschäftsjahres. */
  function afaImJahr(anlage, jahr, opt) {
    var p = afaPlan(anlage, opt), i;
    for (i = 0; i < p.length; i++) if (p[i].jahr === jahr) return p[i];
    if (p.length && jahr > p[p.length - 1].jahr)
      return { jahr: jahr, monate: 0, afa: 0, teilwert: 0, buchwert: 0 };
    return { jahr: jahr, monate: 0, afa: 0, teilwert: 0,
             buchwert: Berechnung.num(anlage.anschaffungskosten) };
  }
  /* kumulierte Abschreibung (planmäßige AfA + Teilwert) bis Ende des Geschäftsjahres. */
  function afaKumuliert(anlage, jahr, opt) {
    var s = 0;
    afaPlan(anlage, opt).forEach(function (z) {
      if (z.jahr <= jahr) s += z.afa + (z.teilwert || 0);
    });
    return Math.round(s * 100) / 100;
  }
  /* Geschäftsjahr der Anschaffung bzw. des Abgangs (0 = keins erfasst). */
  function gjJahr(iso, opt) { return gjVon(iso, gjBeginnMonat(opt)).jahr; }
  /* Erster Tag des Geschäftsjahres mit der Jahreszahl jahr (ISO). */
  function gjStart(jahr, opt) {
    var b = gjBeginnMonat(opt);
    return (b > 1 ? jahr - 1 : jahr) + '-' + (b < 10 ? '0' : '') + b + '-01';
  }
  function anschaffungsJahr(anlage, opt) {
    return gjVon(anlage && anlage.anschaffungsdatum, gjBeginnMonat(opt)).jahr;
  }
  function abgangsJahr(anlage, opt) {
    return gjVon(anlage && anlage.abgangDatum, gjBeginnMonat(opt)).jahr;
  }
  /* Restbuchwert zum Abgang (Buchwert am Ende des Abgangs-Geschäftsjahres). */
  function restbuchwertAbgang(anlage, opt) {
    var p = afaPlan(anlage, opt);
    var z = p[p.length - 1];
    return (z && z.abgang) ? z.buchwert : 0;
  }

  return { salden2werte: salden2werte, ausweis: ausweis, ustNetto: ustNetto, ustVerrechnung: ustVerrechnung,
           kontenSalden: kontenSalden,
           afaPlan: afaPlan, afaImJahr: afaImJahr, afaKumuliert: afaKumuliert,
           anschaffungsJahr: anschaffungsJahr, abgangsJahr: abgangsJahr,
           restbuchwertAbgang: restbuchwertAbgang, gjBeginnAusEnde: gjBeginnAusEnde,
           gjJahr: gjJahr, gjStart: gjStart,
           uebernehmen: uebernehmen, werteAbgleich: werteAbgleich, abweichungText: abweichungText };
});
