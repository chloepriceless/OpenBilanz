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
 * Automatikkonten sind die im amtlichen SKR04 2026 mit AM/AV gekennzeichneten
 * Konten (Liste AUTOMATIKKONTEN unten), nicht Konten mit Steuersatz im Namen.
 *   Export  BU-Schlüssel 40 (Aufhebung der Automatik) auf Automatikkonten, die
 *           eine Steuer errechnen, damit DATEV die bereits separat gebuchte
 *           Steuer nicht doppelt bildet. Steuerfreie Automatikkonten ohne BU.
 *   Import  Automatikkonten ohne BU und die BU-Schlüssel 2/3 (USt 7/19 %) und
 *           8/9 (Vorsteuer 7/19 %) werden in Netto- und Steuerbuchung geteilt;
 *           BU 40 und steuerfreie Automatikkonten buchen ohne Steuer. Andere
 *           BU-Schlüssel, Generalumkehr, Fremdwährung, Automatikkonten mit
 *           anderen Sätzen, mit Umsatz- und Vorsteuer zugleich (Kombikonten)
 *           oder ohne bestimmbaren Satz (Sammelkonten wie 4730) werden ohne BU 40
 *           mit Zeilenangabe abgelehnt — kein stilles Falschbuchen. BU 2/3 nur
 *           auf Erlöskonten, die die UStVA demselben Satz zuordnet. Eigene
 *           Konten im Bereich eines Automatikkontos, deren Vorlage die UStVA
 *           mit einem anderen Satz meldet, werden ohne BU 40 abgelehnt.
 *   Personenkonten (Debitoren 10000–69999, Kreditoren 70000–99999) werden auf
 *           1200 bzw. 3300 abgebildet und als Hinweis gemeldet.
 * ========================================================================= */
(function (root, factory) {
  var node = typeof module !== 'undefined' && module.exports;
  var Version = node ? require('./version.js') : root.Version;
  var SKR04 = node ? require('./skr04.js') : root.SKR04;
  var Ustva = node ? require('./ustva.js') : root.Ustva;
  var api = factory(Version, SKR04, Ustva, node ? require('./berechnung.js') : root.Berechnung);
  if (node) module.exports = api;
  else root.Datev = api;
})(typeof self !== 'undefined' ? self : this, function (Version, SKR04, Ustva, Berechnung) {
  'use strict';

  /* Steuerkonten je Art und Satz (SKR04). Nur diese Sätze werden beim Import
   * aufgeteilt; alles andere wird abgelehnt. */
  var STEUERKONTO = { USt: { 7: '3801', 19: '3806' }, VSt: { 7: '1401', 19: '1406' } };
  /* DATEV-Steuerschlüssel (BU-Schlüssel ohne Berichtigungsschlüssel). */
  var BU_STEUER = { '2': { art: 'USt', satz: 7 }, '3': { art: 'USt', satz: 19 },
    '8': { art: 'VSt', satz: 7 }, '9': { art: 'VSt', satz: 19 } };

  /* Automatikkonten des DATEV-Standardkontenrahmens SKR04, Ausgabe „Gültig für
   * 2026“ (DATEV Art.-Nr. 11175, Stand 2026-01-01): alle Konten mit der
   * Hauptfunktion AM (automatische Errechnung der Umsatzsteuer, 109 Konten) und
   * AV (automatische Errechnung der Vorsteuer, 85 Konten). Ein Bereich wie
   * „4400-4409“ steht im Kontenrahmen als „AM 4400 -09“: die Funktion gilt für
   * jedes Konto des Bereichs (Erläuterung im Kontenrahmen, „z. B. AM 4300-09“),
   * also auch für eigene Konten darin. Konten außerhalb dieser Liste — auch
   * reservierte („R“) Altkonten wie 4566 oder 5726 — sind keine Automatikkonten.
   *
   * Gruppiert nach der Steuer, die DATEV auf dem Konto errechnet, abgeleitet aus
   * der amtlichen Kontenbezeichnung:
   *   'USt 19' … 'VSt 5'  Satz steht in der Bezeichnung („Erlöse 19 % USt“)
   *   'USt 0', 'VSt 0'    steuerfrei, nicht steuerbar, Steuerschuld beim
   *                       Leistungsempfänger (§ 13b), Dreiecksgeschäft, § 19 oder
   *                       „0 % USt“: DATEV errechnet keine Steuer
   *                       — auch die Skontokonten dazu (4738, 4741, 4742 § 13b
   *                       bzw. Steuerschuld des Empfängers, 4743 steuerfreie
   *                       ig. Lieferung, UStVA Kz 41)
   *   'USt ?', 'VSt ?'    Sammelkonten („S/AM“, „S/AV“) ohne Satz in der
   *                       Bezeichnung, z. B. 4730 Gewährte Skonti, 4745 Skonti
   *                       aus im Inland steuerpflichtigen EU-Lieferungen, 5730
   *                       Erhaltene Skonti: der Satz ist aus dem Konto nicht
   *                       bestimmbar
   *   'kombi'             Vorsteuer und/oder Umsatzsteuer zugleich
   *                       (innergemeinschaftlicher Erwerb, §§ 13a/13b UStG,
   *                       Dreiecksgeschäft als letzter Abnehmer), auch „ohne
   *                       Vorsteuer und 19 % Umsatzsteuer“ */
  var AUTOMATIKKONTEN = {
    'USt 19': '3272 4133 4134 4136 4315-4319 4400-4409 4410-4419 4449 4569 4620-4626 ' +
      '4640-4644 4645 4646 4660-4666 4680-4684 4686-4687 4708 4709 4720-4721 4726 ' +
      '4736 4748 4760-4761 4790-4791 4836 4845 4862 4865 4945 4947 4948 6286 6885 ' +
      '6936 6938',
    'USt 7': '3260 4300-4309 4310-4314 4334 4610-4615 4616 4630-4635 4636 4650-4655 4656 ' +
      '4670-4675 4676 4710-4711 4725 4731 4746 4750-4751 4780-4781 4941 6281 6931 ' +
      '6933',
    'USt 16': '3270 4340-4349 4834',
    'USt 5': '3261',
    'USt 0': '3264 4100-4104 4105 4110 4120 4125 4130 4135 4139 4140 4150 4160 4165 4184 ' +
      '4290 4335 4336 4337 4338 4339 4564 4565 4701 4702 4703 4704 4705 4706 4707 ' +
      '4719 4724 4734 4738 4741 4742 4743 4841 4842 4844 4848 4861 4866 4867 6884 6888 6932',
    'USt ?': '4730 4745',
    'VSt 19': '1186 5130-5139 5192 5400-5409 5418 5715 5720-5721 5736 5738 5755 5760-5761 ' +
      '5785 5790-5791 5906',
    'VSt 7': '1181 5110-5119 5191 5300-5309 5347 5710-5711 5714 5731 5734 5750-5751 5754 ' +
      '5780-5781 5784 5908',
    'VSt 16': '1184',
    'VSt 9,0': '5787 5795',
    'VSt 7,8': '5171 5540-5549',
    'VSt 5,5': '5170 5505-5509 5794 5798',
    'VSt 5': '1182',
    'VSt 0': '5550 5552',
    'VSt ?': '5730 5733',
    'kombi': '5160 5162-5163 5166 5167 5175 5176 5189 5420-5424 5425-5429 5430 5435 5440 ' +
      '5553 5560 5565 5717 5718 5724 5725 5741 5743 5744 5745 5746 5748 5792 5793 ' +
      '5910 5913 5915 5920-5921 5923 5925-5926 5930 5933 5935 5940-5941 5943 ' +
      '5945-5946 5950 5951 5953 5954'
  };
  var AUTOMATIK = {};
  Object.keys(AUTOMATIKKONTEN).forEach(function (gruppe) {
    var teil = gruppe.split(' ');
    var wert = teil[0] === 'kombi' ? { art: 'kombi', satz: 0 }
      : { art: teil[0], satz: teil[1] === '?' ? null : Number(teil[1].replace(',', '.')) };
    AUTOMATIKKONTEN[gruppe].split(' ').forEach(function (eintrag) {
      var b = eintrag.split('-'), von = Number(b[0]), bis = Number(b[1] || b[0]);
      for (var n = von; n <= bis; n++) AUTOMATIK[String(n)] = wert;
    });
  });

  /* Automatikkonto? Liefert null oder { art: 'USt'|'VSt'|'kombi', satz }.
   * satz null = Satz nicht bestimmbar (Sammelkonto); satz 0 bei 'USt'/'VSt' =
   * DATEV errechnet keine Steuer. 'kombi' und Sätze ohne eigenes Steuerkonto
   * werden beim Import abgelehnt. Maßgeblich ist allein die Kontonummer: die
   * Automatik hängt in DATEV am Konto, nicht an seiner Bezeichnung. */
  function automatik(nr) {
    var a = AUTOMATIK[String(nr == null ? '' : nr)];
    return a ? { art: a.art, satz: a.satz } : null;
  }
  /* Errechnet DATEV auf diesem Automatikkonto eine Steuer? Nur dann braucht der
   * Export BU 40 und der Import eine Aufteilung bzw. Ablehnung. */
  function errechnetSteuer(a) {
    return !!a && (a.art === 'kombi' || a.satz !== 0);
  }

  /* Satz, mit dem die UStVA ein Konto als Umsatz meldet: 19, 7, 0 (steuerfreie
   * Umsätze, Kz 41/43/48) oder null (keine Satzzuordnung). */
  function ustvaSatz(nr) {
    if (!Ustva) return null;
    if (Ustva.ERLOES_19.indexOf(nr) >= 0) return 19;
    if (Ustva.ERLOES_7.indexOf(nr) >= 0) return 7;
    if ([].concat(Ustva.KZ41 || [], Ustva.KZ43 || [], Ustva.KZ48 || []).indexOf(nr) >= 0) return 0;
    return null;
  }
  /* Eigenes Konto im Bereich eines Umsatzsteuer-Automatikkontos, dessen Vorlage
   * die UStVA mit einem anderen Satz meldet (z. B. 4301 mit Vorlage 4400: DATEV
   * errechnet 7 %, die UStVA meldet 19 %)? Liefert dann den Satz der Vorlage,
   * sonst null. Gleicher Gedanke wie die Satzprüfung der BU-Schlüssel. */
  function vorlagenSatzAbweichend(nr, a) {
    if (!a || a.art !== 'USt' || a.satz === null || !SKR04) return null;
    var k = SKR04.kontoFinden(nr);
    if (!k || !k.eigen || !k.vorlage || String(k.vorlage) === nr) return null;
    var satz = ustvaSatz(String(k.vorlage));
    return satz !== null && satz !== a.satz ? satz : null;
  }

  /* Für Bank-CSV nur vollständige Felder zitieren. Insbesondere dürfen
   * einzelne Ziffern nicht über Anführungszeichen hinweg verbunden werden.
   * Vorhandene DATEV-Dateien behalten die bisherige Lesart. */
  function splitCsv(zeile, streng) {
    var out = [], cur = '', q = false, geschlossen = false, i, c;
    for (i = 0; i < zeile.length; i++) {
      c = zeile.charAt(i);
      if (q) {
        if (c === '"' && zeile.charAt(i + 1) === '"') { cur += '"'; i++; }
        else if (c === '"') { q = false; geschlossen = true; }
        else cur += c;
      } else if (c === '"') {
        if (streng && (geschlossen || cur.trim())) return null;
        q = true;
      } else if (c === ';') {
        out.push(cur); cur = ''; geschlossen = false;
      } else {
        if (streng && geschlossen && !/\s/.test(c)) return null;
        cur += c;
      }
    }
    if (q) return null;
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

  function parse(text, options) {
    options = options || {};
    var roh = String(text || '').replace(/^﻿/, '')
      .replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var zeilen = roh.split('\n').filter(function (l) { return l.length > 0; });
    if (!zeilen.length || zeilen[0].indexOf('EXTF') < 0) {
      return { fehler: 'Keine DATEV-EXTF-Datei — die Kopfzeile "EXTF" fehlt.' };
    }
    if (zeilen.length < 3) {
      return { fehler: 'Die Datei enthält keine Buchungszeilen.' };
    }
    var kopf = splitCsv(zeilen[0]), felder = splitCsv(zeilen[1]);
    if (!kopf || !felder) return { fehler: 'Nicht geschlossenes Anführungszeichen im DATEV-Kopf.' };
    var start = String(kopf[12] || '').trim();
    var jahr = start.slice(0,4);
    if (!/^\d{8}$/.test(start) || !gueltig(jahr+'-'+start.slice(4,6)+'-'+start.slice(6)))
      return {fehler:'Ungültiger Geschäftsjahresbeginn im Kopfsatz.'};
    var skl = String(kopf[13] || '').trim();
    if (skl && skl !== '4')
      return { fehler: 'Sachkontenlänge ' + skl + ' wird nicht unterstützt — OpenBilanz arbeitet mit ' +
        'vierstelligen SKR04-Konten.' };
    /* Ersatzzeichen im Kopf = falsch dekodierte Datei: Spalten wie
     * „BU-Schlüssel“ wären nicht erkennbar und würden still übergangen. */
    if (/\uFFFD/.test(zeilen[0] + zeilen[1]))
      return { fehler: 'Die Spaltenüberschriften enthalten unlesbare Zeichen (Zeichenkodierung nicht ' +
        'erkannt). Bitte die Datei aus DATEV als UTF-8 oder Windows-1252 (ANSI) exportieren. Es wurde ' +
        'nichts übernommen.' };
    var spalten = felder.map(function (s) { return s.toLowerCase().trim(); });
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
    var iUms = spalten.findIndex(function (s) { return /^umsatz(?:\s|$)/.test(s); }), iSH = idx('soll/haben-kennzeichen'), iKto = genau(['konto']),
        iGeg = idx('gegenkonto'), iDat = idx('belegdatum'), iTxt = idx('buchungstext'), iBeleg = genau(['belegfeld 1']);
    // Bevorzuge den exakten Spaltennamen auch bei vorangestelltem Gegenkonto.
    if (iKto < 0) iKto = spalten.findIndex(function (s) { return /^konto\b/.test(s); });
    var iBu = genau(['bu-schlüssel', 'bu-schluessel', 'bu']), iWkz = genau(['wkz umsatz']),
        iKurs = genau(['kurs']), iBasis = genau(['basis-umsatz']), iGu = idx('generalumkehr');
    if (iSH < 0) iSH = genau(['soll-/haben-kennzeichen']);
    // A damaged or duplicated BU header must never silently turn BU 40 into automatic tax.
    if (spalten.some(function (s, i) { return i !== iBu && /^bu(?:$|[^a-z]*schl)/.test(s); }))
      return { fehler: 'BU-Schlüssel nicht eindeutig lesbar. Zeichensatz und Spaltenüberschriften prüfen. Es wurde nichts übernommen.' };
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
      if (!z || z.length < 3) return problem;
      if (iBu < 0 && iGeg === 7 && iDat === 9 && feld(z, 8) &&
          [iUms, iSH, iKto, iWkz, iKurs, iBasis, iGu, iTxt, iBeleg].indexOf(8) < 0)
        return ablehnen('Ein Wert an der Stelle des BU-Schlüssels hat keine erkennbare Überschrift.');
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
      var rawText = String(iTxt >= 0 ? z[iTxt] || '' : '');
      var pos = options.receiptNumber && options.receiptPosition && /^(\d+)\. (.*)$/.exec(rawText);
      var text = pos ? pos[2] : rawText.trim();
      var receipt = {};
      if (options.receiptNumber) {
        receipt.belegnummer = String(iBeleg >= 0 ? z[iBeleg] || '' : '').trim();
        if (!/^\d*$/.test(receipt.belegnummer)) return ablehnen('Nichtnumerisches Belegfeld 1.');
        if (options.receiptPosition) receipt.belegposition = pos ? pos[1] : '';
      }
      /* Steuer bestimmen: Automatikkonto (ohne BU bzw. BU 40) oder BU-Schlüssel. */
      var bu = feld(z, iBu).replace(/^0+(?=\d)/, '');
      if (bu === '0') bu = '';
      var amK = automatik(konto), amG = automatik(gegen), steuer = null, seite = null;
      if (amK && amG && bu !== '40' && (errechnetSteuer(amK) || errechnetSteuer(amG)))
        return ablehnen('Konto und Gegenkonto sind beide Automatikkonten.');
      if (amK || amG) {
        if (bu && bu !== '40')
          return ablehnen('BU-Schlüssel ' + bu + ' auf dem Automatikkonto ' + (amK ? konto : gegen) +
            ' wird nicht unterstützt.');
        if (!bu) {
          var abw = [konto, gegen].filter(function (nr) {
            return vorlagenSatzAbweichend(nr, automatik(nr)) !== null;
          })[0];
          if (abw)
            return ablehnen('Konto ' + abw + ' ist ein eigenes Konto mit der Vorlage ' +
              SKR04.kontoFinden(abw).vorlage + '. DATEV errechnet auf diesem Kontenbereich automatisch ' +
              automatik(abw).satz + ' % Umsatzsteuer, die Umsatzsteuer-Voranmeldung meldet das Konto ' +
              'wie seine Vorlage mit ' + vorlagenSatzAbweichend(abw, automatik(abw)) + ' % und würde die ' +
              'Steuer falsch melden. Bitte in DATEV mit BU-Schlüssel 40 und separater Steuerbuchung ' +
              'exportieren oder das eigene Konto mit einer Vorlage desselben Satzes anlegen.');
        }
        /* Steuerfreie Automatikkonten (Satz 0): DATEV errechnet keine Steuer,
         * die Zeile wird unverändert übernommen. */
        if (!bu && (errechnetSteuer(amK) || errechnetSteuer(amG))) {
          seite = errechnetSteuer(amK) ? konto : gegen;
          steuer = seite === konto ? amK : amG;
          if (steuer.satz === null)
            return ablehnen('Automatikkonto ' + seite + ' ist ein Sammelkonto ohne festen Steuersatz — ' +
              'DATEV hätte die Steuer mit einem aus der Datei nicht erkennbaren Satz errechnet. Bitte in ' +
              'DATEV mit BU-Schlüssel 40 und separater Steuerbuchung exportieren.');
        }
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
        buchungen.push({ ...receipt, datum: datum, betrag: brutto, soll: soll, haben: haben, text: text });
        gruppen.push(gruppe);
        continue;
      }
      var stKonto = (STEUERKONTO[steuer.art] || {})[steuer.satz];
      if (!stKonto)
        return ablehnen('Automatikkonto ' + seite + ' (' + (steuer.art === 'kombi' ? 'Umsatzsteuer und ' +
          'ggf. Vorsteuer, z. B. innergemeinschaftlicher Erwerb oder § 13b UStG' : steuer.satz + ' %') +
          ') wird beim Import nicht unterstützt — die von DATEV errechnete Steuer ginge verloren. Bitte in ' +
          'DATEV mit BU-Schlüssel 40 und separater Steuerbuchung exportieren.');
      var stCent = Math.round(brutto * 100 * steuer.satz / (100 + steuer.satz));
      var nettoCent = Math.round(brutto * 100) - stCent;
      var andere = seite === soll ? haben : soll;
      buchungen.push({ ...receipt, datum: datum, betrag: nettoCent / 100,
        soll: seite === soll ? seite : andere, haben: seite === soll ? andere : seite,
        text: text });
      gruppen.push(gruppe);
      if (stCent > 0) { buchungen.push({ ...receipt, datum: datum, betrag: stCent / 100,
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

  /* Längere interne Belegangaben bleiben zulässig. Bereits vor einer
   * Festschreibung auf die Grenzen der DATEV-Ausgabe hinweisen. */
  function belegHinweis(b, options) {
    if (!options || !options.receiptNumber) return '';
    if (!/^\d{0,36}$/.test(String(b.belegnummer || '')))
      return 'DATEV-Export mit dieser Belegnummer nicht möglich. Belegfeld 1 unterstützt höchstens 36 Ziffern.';
    var pos = options.receiptPosition && b.belegposition;
    if (!pos) return '';
    var text = String(pos) + '. ' + String(b.text || '');
    if (!/^\d+$/.test(pos) || text.length > 60 || /[\r\n]/.test(text))
      return 'DATEV-Export mit dieser Position nicht möglich. Nur Ziffern verwenden. Position und Buchungstext dürfen zusammen höchstens 60 Zeichen in einer Zeile haben.';
    return '';
  }

  /* Erzeugt einen DATEV-Buchungsstapel im EXTF-Format (CSV, semikolongetrennt):
   * Kopfsatz + Spaltenüberschriften + je Buchung eine Datenzeile (Format
   * Buchungsstapel, Version 13). Spaltenreihenfolge nach DATEV-Format-
   * beschreibung; vor Übergabe an den Steuerberater dessen DATEV-Import
   * gegenprüfen. */
  function erzeuge(a, u, options) {
    options = options || {};
    a = a || {}; u = u || {};
    var bu = a.buchungen || [];
    var eigene = new Set((u.eigeneKonten || []).map(function (k) { return String(k.nr); }));
    function unpassend(nr) { return eigene.has(String(nr)) && !/^\d{4}$/.test(nr); }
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
      var wert = b && Berechnung.buchungsbetrag(b.betrag), tag = b && String(b.datum || '').replace(/-/g, '');
      if (!b || !gueltig(b.datum) || tag < wjBeginn || tag > bis || !/^\d+$/.test(b.soll) ||
          !/^\d+$/.test(b.haben) || String(b.soll) === String(b.haben) || !(wert > 0) ||
          !Number.isSafeInteger(Math.round(wert * 100)) || Math.abs(wert * 100 - Math.round(wert * 100)) > 0.0001)
        throw Error('DATEV – Datum, Konten und Betrag in Buchung ' + (i+1) + ' prüfen.');
      if (unpassend(b.soll) || unpassend(b.haben))
        throw Error('DATEV – eigene Sachkonten müssen vierstellig sein. Buchung ' + (i+1) + ' prüfen.');
      var ttmm = ttmmAus(b.datum);
      var umsatz = wert.toFixed(2).replace('.', ',');
      /* OpenBilanz bucht die Steuer separat: auf Automatikkonten die DATEV-
       * Automatik mit BU 40 aufheben, sonst entstünde die Steuer doppelt.
       * Steuerfreie Automatikkonten (Satz 0) errechnen keine Steuer und
       * bleiben ohne BU, damit DATEV sie wie vorgesehen zuordnet. */
      var buSchluessel = errechnetSteuer(automatik(b.soll)) || errechnetSteuer(automatik(b.haben)) ? '40' : '';
      var beleg = options.receiptNumber ? String(b.belegnummer || '') : '';
      var pos = options.receiptNumber && options.receiptPosition ? String(b.belegposition || '') : '';
      var hinweis = belegHinweis(b, options);
      if (hinweis) throw Error('Buchung ' + (i+1) + ' · ' + hinweis);
      var text = (pos ? pos + '. ' : '') + String(b.text || '');
      if (!pos && options.receiptNumber && options.receiptPosition && (text.length > 60 || /[\r\n]/.test(text)))
        throw Error('DATEV-Buchungstext inkl. Position ist zu lang oder mehrzeilig in Buchung ' + (i+1));
      zeilen.push([umsatz, '"S"', '"EUR"', '', '', '', b.soll, b.haben, buSchluessel,
        ttmm, beleg ? q(beleg) : '', '', '', q(text.replace(/[\r\n\t]+/g,' ').slice(0, 60))].join(';'));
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

  // Only ignore the generation timestamp in our own EXTF header. Keep the actual file intact.
  function vergleichsinhalt(text) {
    return text.replace(/^(\uFEFF?"EXTF";\d+;21;"Buchungsstapel";\d+;)\d{17};/, '$1;');
  }
  return { parse: parse, splitCsv: splitCsv, erzeuge: erzeuge, automatik: automatik, vergleichsinhalt: vergleichsinhalt,
           dekodiere: dekodiere, belegHinweis: belegHinweis };
});
