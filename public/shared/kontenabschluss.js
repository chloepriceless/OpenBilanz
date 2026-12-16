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
  /* Bilanzausweis eines Kontos nach seinem Saldo (soll - haben):
   * { seite, pos, umgegliedert } oder null (kein Bilanzkonto). */
  function ausweis(konto, saldo) {
    if (!konto || (konto.seite !== 'AKTIV' && konto.seite !== 'PASSIV')) return null;
    var falsch = konto.seite === 'AKTIV' ? saldo < -0.005 : saldo > 0.005;
    var u = falsch && UMGLIEDERUNG[konto.seite + ':' + konto.pos];
    return u ? { seite: u.seite, pos: u.pos, umgegliedert: true }
             : { seite: konto.seite, pos: konto.pos, umgegliedert: false };
  }

  /* salden: { kontoNr: { soll, haben } }  (z.B. aus kontenSalden()).
   * opt.guvVerfahren: 'GKV' | 'UKV' | 'KLEINST' (Default GKV).
   * Rückgabe: { aktiva:{pos:betrag}, passiva:{pos:betrag}, guv:{posId:betrag},
   *             kapitalGezeichnet: Zahl|null, kapitalNichtEingefordert,
   *             umgliederungen: [Text], fehler: [Text] } */
  function salden2werte(salden, opt) {
    opt = opt || {};
    var guvVerfahren = opt.guvVerfahren || 'GKV';
    var aktiva = {}, passiva = {}, guv = {}, kapitalGezeichnet = null, kapitalNichtEingefordert = 0;
    var umgliederungen = [], fehler = [];
    Object.keys(salden || {}).forEach(function (nr) {
      var k = SKR04.kontoFinden(nr);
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
        var aw = ausweis(k, saldo);
        if (aw.umgegliedert) {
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
   * den Kapitalblock in den Abschluss (mutiert a). Rückgabe wie salden2werte. */
  function uebernehmen(a) {
    var w = salden2werte(kontenSalden(a), { guvVerfahren: a.guvVerfahren || 'GKV' });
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
  function werteAbgleich(a) {
    if (!a || !(a.buchungen || []).length) return { pruefbar: false, aktuell: true, abweichungen: [] };
    var kopie = { guvVerfahren: a.guvVerfahren, buchungen: a.buchungen,
      kapital: JSON.parse(JSON.stringify(a.kapital || {})), werte: {} };
    uebernehmen(kopie);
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

  return { salden2werte: salden2werte, ausweis: ausweis, kontenSalden: kontenSalden,
           uebernehmen: uebernehmen, werteAbgleich: werteAbgleich, abweichungText: abweichungText };
});
