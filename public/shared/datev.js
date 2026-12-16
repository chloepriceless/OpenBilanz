/* ===========================================================================
 * datev.js  -  DATEV-EXTF-Buchungsstapel: Import (parse) und Export (erzeuge)
 * ---------------------------------------------------------------------------
 * Liest einen DATEV-Buchungsstapel im EXTF-Format ein - das Gegenstück zum
 * vorhandenen Export. Aufbau der Datei:
 *   Zeile 1  Kopfsatz   ("EXTF";700;21;"Buchungsstapel";13;…;WJ-Beginn;…)
 *   Zeile 2  Spaltenüberschriften
 *   Zeile 3+ Buchungszeilen (semikolongetrennt, Felder optional in "…")
 *
 * Maßgebliche Spalten: Umsatz, Soll/Haben-Kennzeichen, Konto, Gegenkonto,
 * Belegdatum (TTMM), Buchungstext. Das Jahr stammt aus dem Kopfsatz
 * (Wirtschaftsjahresbeginn).
 *
 * parse(text) liefert { buchungen: [{ datum, betrag, soll, haben, text }], jahr,
 * gruppen, hinweise } oder { fehler: '…' }. gruppen[i] ist die Quellzeile von
 * buchungen[i] — eine DATEV-Zeile mit Steuer ergibt zwei Buchungen, die nur
 * gemeinsam übernommen werden dürfen.
 *
 * Steuer: OpenBilanz bucht die Umsatzsteuer immer als eigene Buchung. DATEV
 * rechnet dagegen auf Automatikkonten (z. B. 4400 „Erlöse 19 % USt“) und bei
 * BU-Schlüsseln die Steuer selbst aus dem Bruttobetrag heraus. Deshalb:
 *   Export  BU-Schlüssel 40 (Aufhebung der Automatik) auf Automatikkonten,
 *           damit DATEV die bereits separat gebuchte Steuer nicht doppelt bildet.
 *   Import  Automatikkonten ohne BU und die BU-Schlüssel 2/3 (USt 7/19 %) und
 *           8/9 (Vorsteuer 7/19 %) werden in Netto- und Steuerbuchung geteilt;
 *           BU 40 bucht ohne Steuer. Andere BU-Schlüssel, Generalumkehr,
 *           Fremdwährung und Automatikkonten mit anderen Sätzen werden mit
 *           Zeilenangabe abgelehnt — kein stilles Falschbuchen. BU 2/3 nur auf
 *           Erlöskonten, die die UStVA demselben Satz zuordnet.
 *   Personenkonten (Debitoren 10000–69999, Kreditoren 70000–99999) werden auf
 *           1200 bzw. 3300 abgebildet und als Hinweis gemeldet.
 * ========================================================================= */
(function (root, factory) {
  var node = typeof module !== 'undefined' && module.exports;
  var Version = node ? require('./version.js') : root.Version;
  var SKR04 = node ? require('./skr04.js') : root.SKR04;
  var Ustva = node ? require('./ustva.js') : root.Ustva;
  var api = factory(Version, SKR04, Ustva);
  if (node) module.exports = api;
  else root.Datev = api;
})(typeof self !== 'undefined' ? self : this, function (Version, SKR04, Ustva) {
  'use strict';

  /* Steuerkonten je Art und Satz (SKR04). Nur diese Sätze werden beim Import
   * aufgeteilt; alles andere wird abgelehnt. */
  var STEUERKONTO = { USt: { 7: '3801', 19: '3806' }, VSt: { 7: '1401', 19: '1406' } };
  /* DATEV-Steuerschlüssel (BU-Schlüssel ohne Berichtigungsschlüssel). */
  var BU_STEUER = { '2': { art: 'USt', satz: 7 }, '3': { art: 'USt', satz: 19 },
    '8': { art: 'VSt', satz: 7 }, '9': { art: 'VSt', satz: 19 } };

  /* Automatikkonto? Im SKR04 tragen die DATEV-Automatikkonten den Steuersatz im
   * Namen („Erlöse 19 % USt“, „Wareneingang 7 % Vorsteuer“). Liefert null oder
   * { art: 'USt'|'VSt'|'kombi', satz }. 'kombi' = Vorsteuer und Umsatzsteuer
   * zugleich (innergemeinschaftlicher Erwerb, § 13b) — beim Import nicht
   * unterstützt. */
  function automatik(nr) {
    var k = SKR04 && SKR04.kontoFinden ? SKR04.kontoFinden(String(nr || '')) : null;
    if (!k || !k.name) return null;
    var name = String(k.name);
    var m = /(\d+(?:,\d+)?)\s?%\s*(USt|Vorsteuer|Vorst)\b/i.exec(name);
    if (!m) return null;
    if (/Vorst/i.test(name) && /(?:\bUSt\b|Umsatzsteuer)/i.test(name)) return { art: 'kombi', satz: 0 };
    return { art: /^Vorst/i.test(m[2]) ? 'VSt' : 'USt', satz: Number(m[1].replace(',', '.')) };
  }

  /* Zerlegt eine DATEV-CSV-Zeile (Trenner ';', Felder optional in "…"). */
  function splitCsv(zeile) {
    var out = [], cur = '', q = false, i, c;
    for (i = 0; i < zeile.length; i++) {
      c = zeile.charAt(i);
      if (q) {
        if (c === '"' && zeile.charAt(i + 1) === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') { q = true; }
      else if (c === ';') { out.push(cur); cur = ''; }
      else { cur += c; }
    }
    out.push(cur);
    return out;
  }

  /* DATEV-Betrag "1.234,56" -> 1234.56 */
  function betragNum(s) {
    var text = String(s || '').trim();
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text)) return 0;
    var n = Number(text.replace(/\./g, '').replace(',', '.'));
    return Number.isSafeInteger(Math.round(n*100)) ? n : 0;
  }
  function gueltig(d) {
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && isFinite(Date.parse(d)) &&
      new Date(d).toISOString().slice(0,10) === d;
  }
  /* DATEV-Belegdatum TTMM aus einem Datum — toleriert ISO 'YYYY-MM-DD' UND das
   * kompakte 'YYYYMMDD' (das Fallback-Stichtagsdatum liegt kompakt vor). Liefert
   * Leerstring, wenn kein vollständiges Datum vorhanden ist. */
  function ttmmAus(datum) {
    var d = String(datum || '').replace(/\D/g, '');
    if (d.length < 8) return '';
    return d.slice(6, 8) + d.slice(4, 6);
  }

  function parse(text) {
    var roh = String(text || '').replace(/^﻿/, '')
      .replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var zeilen = roh.split('\n').filter(function (l) { return l.length > 0; });
    if (!zeilen.length || zeilen[0].indexOf('EXTF') < 0) {
      return { fehler: 'Keine DATEV-EXTF-Datei — die Kopfzeile "EXTF" fehlt.' };
    }
    if (zeilen.length < 3) {
      return { fehler: 'Die Datei enthält keine Buchungszeilen.' };
    }
    var start = String(splitCsv(zeilen[0])[12] || '').trim();
    var jahr = start.slice(0,4);
    if (!/^\d{8}$/.test(start) || !gueltig(jahr+'-'+start.slice(4,6)+'-'+start.slice(6)))
      return {fehler:'Ungültiger Geschäftsjahresbeginn im Kopfsatz.'};
    var skl = String(splitCsv(zeilen[0])[13] || '').trim();
    if (skl && skl !== '4')
      return { fehler: 'Sachkontenlänge ' + skl + ' wird nicht unterstützt — OpenBilanz arbeitet mit ' +
        'vierstelligen SKR04-Konten.' };
    /* Ersatzzeichen im Kopf = falsch dekodierte Datei: Spalten wie
     * „BU-Schlüssel“ wären nicht erkennbar und würden still übergangen. */
    if (/\uFFFD/.test(zeilen[0] + zeilen[1]))
      return { fehler: 'Die Spaltenüberschriften enthalten unlesbare Zeichen (Zeichenkodierung nicht ' +
        'erkannt). Bitte die Datei aus DATEV als UTF-8 oder Windows-1252 (ANSI) exportieren. Es wurde ' +
        'nichts übernommen.' };
    var spalten = splitCsv(zeilen[1]).map(function (s) { return s.toLowerCase().trim(); });
    function idx(teil) {
      for (var i = 0; i < spalten.length; i++) {
        if (spalten[i].indexOf(teil) >= 0) return i;
      }
      return -1;
    }
    function genau(namen) {
      for (var i = 0; i < spalten.length; i++) {
        if (namen.indexOf(spalten[i]) >= 0) return i;
      }
      return -1;
    }
    /* "soll/haben-kennzeichen" - das längere Stück trennt die Spalte sicher von
     * der Umsatzspalte "Umsatz (ohne Soll/Haben-Kz)". */
    var iUms = idx('umsatz'), iSH = idx('soll/haben-kennzeichen'), iKto = idx('konto'),
        iGeg = idx('gegenkonto'), iDat = idx('belegdatum'), iTxt = idx('buchungstext');
    var iBu = genau(['bu-schlüssel', 'bu-schluessel', 'bu']), iWkz = genau(['wkz umsatz']),
        iKurs = genau(['kurs']), iBasis = genau(['basis-umsatz']), iGu = idx('generalumkehr');
    if (iUms < 0 || iKto < 0 || iGeg < 0 || iDat < 0 || iSH < 0) {
      return { fehler: 'Umsatz, Soll/Haben, Konto, Gegenkonto oder Belegdatum fehlt — kein gültiger ' +
        'DATEV-Buchungsstapel.' };
    }
    function feld(z, i) { return i >= 0 ? String(z[i] || '').trim() : ''; }
    var buchungen = [], gruppen = [], hinweise = [];
    for (var r = 2; r < zeilen.length; r++) {
      var z = splitCsv(zeilen[r]);
      var problem = {fehler:'Ungültige Buchungsdaten in Zeile ' + (r+1)};
      var ablehnen = function (grund) {
        return { fehler: 'DATEV-Zeile ' + (r+1) + ': ' + grund + ' Es wurde nichts übernommen.' };
      };
      if (z.length < 3) return problem;
      var betrag = betragNum(z[iUms]);
      if (!(betrag > 0) || !isFinite(betrag)) return problem;
      var sh = String(z[iSH] || '').trim().toUpperCase();
      var konto = String(z[iKto] || '').trim(), gegen = String(z[iGeg] || '').trim();
      if (!/^[SH]$/.test(sh) || !/^\d+$/.test(konto) || !/^\d+$/.test(gegen) || konto === gegen) return problem;
      var wkz = feld(z, iWkz).toUpperCase();
      if ((wkz && wkz !== 'EUR') || feld(z, iKurs) || feld(z, iBasis))
        return ablehnen('Fremdwährung (WKZ/Kurs/Basis-Umsatz) wird nicht unterstützt — bitte einen ' +
          'Stapel in EUR verwenden.');
      if (/^(?:1|ja)$/i.test(feld(z, iGu)))
        return ablehnen('Generalumkehr wird nicht unterstützt.');
      /* Personenkonten (fünfstellig) auf Sammelkonten abbilden; führende Nullen
       * der Sachkonten ergänzen (DATEV schreibt 0420 oft als 420). */
      var pers = {};
      var abbild = function (nr) {
        if (nr.length < 4) return nr.padStart(4, '0');
        if (nr.length === 5 && /^[1-9]/.test(nr)) {
          var ziel = /^[1-6]/.test(nr) ? '1200' : '3300';
          pers[ziel] = nr;
          hinweise.push('Zeile ' + (r+1) + ': ' + (ziel === '1200' ? 'Debitor ' : 'Kreditor ') + nr +
            ' als ' + ziel + (ziel === '1200' ? ' (Forderungen aus L+L)' : ' (Verbindlichkeiten aus L+L)') +
            ' übernommen.');
          return ziel;
        }
        return nr;
      };
      konto = abbild(konto); gegen = abbild(gegen);
      if (konto === gegen) return ablehnen('Konto und Gegenkonto sind nach der Abbildung identisch.');
      var bd = String(z[iDat] || '').trim().padStart(4,'0');
      if (!/^\d{4}$/.test(bd)) return problem;
      var mmdd = bd.slice(2)+bd.slice(0,2);
      var datum = (Number(jahr) + (mmdd < start.slice(4) ? 1 : 0)) + '-' + bd.slice(2) + '-' + bd.slice(0,2);
      if (!gueltig(datum)) return problem;
      var text = String(iTxt >= 0 ? z[iTxt] : '').trim();
      /* Steuer bestimmen: Automatikkonto (ohne BU bzw. BU 40) oder BU-Schlüssel. */
      var bu = feld(z, iBu).replace(/^0+(?=\d)/, '');
      if (bu === '0') bu = '';
      var amK = automatik(konto), amG = automatik(gegen), steuer = null, seite = null;
      if (amK && amG && bu !== '40') return ablehnen('Konto und Gegenkonto sind beide Automatikkonten.');
      if (amK || amG) {
        if (bu && bu !== '40')
          return ablehnen('BU-Schlüssel ' + bu + ' auf dem Automatikkonto ' + (amK ? konto : gegen) +
            ' wird nicht unterstützt.');
        if (!bu) { steuer = amK || amG; seite = amK ? konto : gegen; }
      } else if (bu && bu !== '40' && bu !== '1') {
        steuer = BU_STEUER[bu];
        if (!steuer)
          return ablehnen('BU-Schlüssel ' + bu + ' wird nicht unterstützt (unterstützt: 2, 3, 8, 9 und 40).');
        /* Der BU-Schlüssel gehört zum Gegenkonto. Steht dort ein Geld- oder
         * Personenkonto, trägt das Konto die Steuer. */
        var zahl = function (nr) {
          var k = SKR04 && SKR04.kontoFinden(nr);
          return !!pers[nr] || nr === '1200' || nr === '3300' || !!(k && k.pos === 'B.IV');
        };
        seite = !zahl(gegen) ? gegen : (!zahl(konto) ? konto : null);
        if (!seite) return ablehnen('BU-Schlüssel ' + bu + ' zwischen zwei Geld- oder Personenkonten.');
        /* Umsatzsteuer-Schlüssel nur auf Erlöskonten, die die UStVA demselben
         * Satz zuordnet: Die UStVA rechnet die Steuer aus dem Erlöskonto, nicht
         * aus dem BU-Schlüssel. BU 2 (7 %) auf 4000 würde sonst als 19 %-Umsatz
         * gemeldet, BU 3 auf einem Konto ohne Satzzuordnung ganz fehlen. */
        if (steuer.art === 'USt' && Ustva) {
          var kSeite = SKR04 && SKR04.kontoFinden(seite);
          var basis = kSeite && kSeite.vorlage ? String(kSeite.vorlage) : seite;
          var passend = steuer.satz === 19 ? Ustva.ERLOES_19 : Ustva.ERLOES_7;
          if (passend.indexOf(basis) < 0)
            return ablehnen('BU-Schlüssel ' + bu + ' (Umsatzsteuer ' + steuer.satz + ' %) auf Konto ' +
              seite + ' wird nicht unterstützt — die Umsatzsteuer-Voranmeldung ordnet dieses Konto ' +
              'nicht dem Satz ' + steuer.satz + ' % zu und würde die Steuer falsch melden. Bitte in ' +
              'DATEV auf ein Erlöskonto mit ' + steuer.satz + ' % umbuchen (z. B. ' +
              (steuer.satz === 19 ? '4400' : '4300') + ').');
        }
      }
      /* Soll/Haben-Kennzeichen bezieht sich auf "Konto". */
      var soll = sh === 'H' ? gegen : konto;
      var haben = sh === 'H' ? konto : gegen;
      var brutto = Math.round(betrag * 100) / 100;
      var gruppe = r + 1;
      if (!steuer) {
        buchungen.push({ datum: datum, betrag: brutto, soll: soll, haben: haben, text: text });
        gruppen.push(gruppe);
        continue;
      }
      var stKonto = (STEUERKONTO[steuer.art] || {})[steuer.satz];
      if (!stKonto)
        return ablehnen('Automatikkonto ' + seite + ' (' + (steuer.art === 'kombi' ? 'Vorsteuer und ' +
          'Umsatzsteuer' : steuer.satz + ' %') + ') wird beim Import nicht unterstützt — bitte in DATEV mit ' +
          'BU-Schlüssel 40 und separater Steuerbuchung exportieren.');
      var stCent = Math.round(brutto * 100 * steuer.satz / (100 + steuer.satz));
      var nettoCent = Math.round(brutto * 100) - stCent;
      var andere = seite === soll ? haben : soll;
      buchungen.push({ datum: datum, betrag: nettoCent / 100,
        soll: seite === soll ? seite : andere, haben: seite === soll ? andere : seite,
        text: text });
      gruppen.push(gruppe);
      if (stCent > 0) { buchungen.push({ datum: datum, betrag: stCent / 100,
        soll: seite === soll ? stKonto : andere, haben: seite === soll ? andere : stKonto,
        text: (text ? text + ' · ' : '') + (steuer.art === 'VSt' ? 'Vorsteuer ' : 'USt ') + steuer.satz + ' %' });
        gruppen.push(gruppe);
      }
    }
    if (!buchungen.length) {
      return { fehler: 'Keine verwertbaren Buchungszeilen gefunden.' };
    }
    return { buchungen: buchungen, jahr: jahr, gruppen: gruppen, hinweise: hinweise };
  }

  /* Erzeugt einen DATEV-Buchungsstapel im EXTF-Format (CSV, semikolongetrennt):
   * Kopfsatz + Spaltenüberschriften + je Buchung eine Datenzeile (Format
   * Buchungsstapel, Version 13). Spaltenreihenfolge nach DATEV-Format-
   * beschreibung; vor Übergabe an den Steuerberater dessen DATEV-Import
   * gegenprüfen. */
  function erzeuge(a, u) {
    a = a || {}; u = u || {};
    var bu = a.buchungen || [];
    var jahr = String(a.gjBis || a.stichtag || '').slice(0, 4) ||
               String(new Date().getFullYear());
    var wjBeginn = String(a.gjVon || (jahr + '-01-01')).replace(/-/g, '');
    var bis = String(a.gjBis || a.stichtag || (jahr + '-12-31')).replace(/-/g, '');
    function q(s) { return '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"'; }
    function p2(x) { return (x < 10 ? '0' : '') + x; }
    var d = new Date();
    var ts = '' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) +
      p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + '000';
    var berater = String(u.datevBeraterNr || '').replace(/\D/g, '');
    var mandant = String(u.datevMandantNr || '').replace(/\D/g, '');
    var kopf = ['"EXTF"', '700', '21', '"Buchungsstapel"', '13', ts, '', '""',
      q('OpenBilanz v' + Version.app), '""', berater, mandant, wjBeginn, '4', wjBeginn, bis,
      q('OpenBilanz ' + (a.bezeichnung || '')), '""', '1', '', '0', '"EUR"',
      '', '', '', '', '', '', '', '', ''].join(';');
    var spalten = ['Umsatz (ohne Soll/Haben-Kz)', 'Soll/Haben-Kennzeichen', 'WKZ Umsatz',
      'Kurs', 'Basis-Umsatz', 'WKZ Basis-Umsatz', 'Konto', 'Gegenkonto', 'BU-Schluessel',
      'Belegdatum', 'Belegfeld 1', 'Belegfeld 2', 'Skonto', 'Buchungstext']
      .map(q).join(';');
    var zeilen = [];
    bu.forEach(function (b, i) {
      var wert = b && Number(b.betrag), tag = b && String(b.datum || '').replace(/-/g, '');
      if (!b || !gueltig(b.datum) || tag < wjBeginn || tag > bis || !/^\d+$/.test(b.soll) ||
          !/^\d+$/.test(b.haben) || String(b.soll) === String(b.haben) || !(wert > 0) ||
          !Number.isSafeInteger(Math.round(wert * 100)) || Math.abs(wert * 100 - Math.round(wert * 100)) > 0.0001)
        throw Error('DATEV – Datum, Konten und Betrag in Buchung ' + (i+1) + ' prüfen.');
      var ttmm = ttmmAus(b.datum);
      var umsatz = wert.toFixed(2).replace('.', ',');
      /* OpenBilanz bucht die Steuer separat: auf Automatikkonten die DATEV-
       * Automatik mit BU 40 aufheben, sonst entstünde die Steuer doppelt. */
      var buSchluessel = automatik(b.soll) || automatik(b.haben) ? '40' : '';
      zeilen.push([umsatz, '"S"', '"EUR"', '', '', '', b.soll, b.haben, buSchluessel,
        ttmm, '', '', '', q(String(b.text || '').replace(/[\r\n\t]+/g,' ').slice(0, 60))].join(';'));
    });
    return '﻿' + kopf + '\r\n' + spalten + '\r\n' +
      zeilen.join('\r\n') + (zeilen.length ? '\r\n' : '');
  }

  /* Dateiinhalt (ArrayBuffer/Uint8Array) in Text: DATEV schreibt EXTF-Dateien
   * je nach Einstellung als UTF-8 oder Windows-1252 (ANSI). Erst streng als
   * UTF-8 lesen, sonst als Windows-1252 — sonst würde aus „BU-Schlüssel“ ein
   * unlesbarer Spaltenname und der Steuerschlüssel ginge verloren. */
  function dekodiere(daten) {
    var bytes = daten instanceof Uint8Array ? daten : new Uint8Array(daten || []);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
  }

  return { parse: parse, splitCsv: splitCsv, erzeuge: erzeuge, automatik: automatik,
           dekodiere: dekodiere };
});
