/* ===========================================================================
 * mt940.js  -  Parser für SWIFT-MT940-Kontoauszüge
 * ---------------------------------------------------------------------------
 * MT940 ist das klassische deutsche Kontoauszugsformat; viele Banken bieten
 * es alternativ oder anstelle von CAMT.053 an. Zeilenbasiertes Textformat mit
 * Feld-Tags (:NN:). Relevant für den Bankimport:
 *   :61: Umsatzzeile (Wertstellung, Buchungsdatum, Soll/Haben, Betrag)
 *   :86: Verwendungszweck / Auftraggeber (strukturiert per ?NN-Subfeldern)
 *
 * parse(text) liefert { tx: [{ datum, betrag, eingang, zweck, partner }], uebersprungen }
 * oder { fehler: '…' } - dieselbe Form wie der CAMT.053-Parser, damit die
 * Import-Vorschau wiederverwendet werden kann.
 * ========================================================================= */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Mt940 = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* YYMMDD -> YYYY-MM-DD. Zweistelliges Jahr: > 50 wird als 19YY gelesen
   * (historische Auszuege), sonst 20YY - das uebliche Fenster-Verfahren. */
  function isoDatum(yymmdd) {
    if (!/^\d{6}$/.test(yymmdd)) return '';
    var yy = yymmdd.slice(0, 2);
    var jh = parseInt(yy, 10) > 50 ? '19' : '20';
    var datum = jh + yy + '-' + yymmdd.slice(2, 4) + '-' + yymmdd.slice(4, 6);
    return isFinite(Date.parse(datum)) && new Date(datum).toISOString().slice(0, 10) === datum ? datum : '';
  }

  /* Buchungsdatum MMDD zum Valutadatum (YYYY-MM-DD): Das Jahr ist das der
   * Wertstellung; liegen beide über einen Jahreswechsel (Valuta 02.01., Buchung
   * 31.12. oder umgekehrt), wird das Jahr angepasst - maßgeblich ist der
   * nächstliegende Kalendertag. */
  function buchungsdatum(valutaIso, mmdd) {
    var j = Number(valutaIso.slice(0, 4)), best = '', abstand = Infinity;
    [j - 1, j, j + 1].forEach(function (y) {
      var d = y + '-' + mmdd.slice(0, 2) + '-' + mmdd.slice(2, 4);
      var t = Date.parse(d);
      if (!isFinite(t) || new Date(t).toISOString().slice(0, 10) !== d) return;
      var a = Math.abs(t - Date.parse(valutaIso));
      if (a < abstand) { abstand = a; best = d; }
    });
    // Ein ungültiger 29. Februar darf nicht in ein fernes Schaltjahr ausweichen.
    return abstand <= 183 * 86400000 ? best : '';
  }

  /* :61: Umsatzzeile - Wertstellung, optionales Buchungsdatum, Soll/Haben-
   * Kennzeichen und Betrag. Gebucht wird zum Buchungsdatum (wie bei CAMT
   * BookgDt), ohne Buchungsdatum zur Wertstellung. */
  function parse61(inhalt) {
    var c = inhalt.split('\n')[0];
    var valuta = c.slice(0, 6);
    var rest = c.slice(6);
    var datum = isoDatum(valuta);
    if (!datum) return null;
    /* optionales Buchungsdatum MMDD */
    if (/^\d{4}/.test(rest)) {
      datum = buchungsdatum(datum, rest.slice(0, 4));
      if (!datum) return null;
      rest = rest.slice(4);
    }
    /* Soll/Haben-Kennzeichen: C, D, RC (Storno Gutschrift), RD (Storno Last). */
    var mk = rest.match(/^(RC|RD|C|D)/);
    if(!mk)return null;
    var mark = mk[1];
    rest = rest.slice(mark.length);
    /* optionaler Währungs-/Funds-Code (ein Buchstabe) vor dem Betrag */
    if (/^[A-Za-z]/.test(rest)) rest = rest.slice(1);
    // Nach dem Betrag darf kein beliebiger Rest als Geschäftsvorfall gelten.
    var am = rest.match(/^(\d+(?:,\d{0,2})?)(?=[NF][A-Z0-9]{3}|S\d{3}|$)/);
    if(!am)return null;
    var betrag = Number(am[1].replace(',', '.'));
    if (!Number.isSafeInteger(Math.round(betrag * 100))) return null;
    /* 0,00-Umsatz: keine Buchungswirkung, wird übersprungen und gezählt. */
    if (!(betrag > 0)) return { nullzeile: true };
    return {
      datum: datum,
      betrag: Math.abs(betrag),
      eingang: mark === 'C' || mark === 'RD',
      zweck: '', partner: ''
    };
  }

  /* :86: Verwendungszweck. Strukturiert: ?20-?29 = Zweck, ?32/?33 = Name. */
  function parse86(inhalt) {
    var c = inhalt.replace(/\n/g, '');
    if (c.indexOf('?') >= 0) {
      var zweck = '', partner = '', re = /\?(\d\d)([^?]*)/g, mm;
      while ((mm = re.exec(c))) {
        var code = parseInt(mm[1], 10);
        if (code >= 20 && code <= 29) zweck += mm[2];
        else if (code === 32 || code === 33) partner += mm[2];
      }
      return { zweck: zweck.trim(), partner: partner.trim() };
    }
    return { zweck: c.trim(), partner: '' };
  }

  function parse(text) {
    var roh = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var bloecke = [], cur = null;
    roh.split('\n').forEach(function (ln) {
      var m = ln.match(/^:(\d{2}[A-Z]?):(.*)$/);
      if (m) { cur = { tag: m[1].replace(/[A-Z]$/, ''), inhalt: m[2] }; bloecke.push(cur); }
      else if (cur && ln !== '-') { cur.inhalt += '\n' + ln; }
    });
    var accounts = bloecke.filter(function (b) { return b.tag === '25'; })
      .map(function (b) { return b.inhalt.trim().replace(/\s/g, ''); });
    if (new Set(accounts).size > 1)
      return { fehler: 'MT940 – Auszüge je Konto getrennt importieren. Mehrere Kontokennungen in Feld 25.' };
    var tx = [], offen = null, fehler=false, nullzeilen = 0;
    bloecke.forEach(function (b) {
      if((b.tag==='60'||b.tag==='62')&&/^[CD]\d{6}(?!EUR)[A-Z]{3}/i.test(b.inhalt))fehler=true;
      if (b.tag === '61') {
        if (offen && !offen.nullzeile) tx.push(offen);
        offen = parse61(b.inhalt);
        if(!offen)fehler=true;
        else if (offen.nullzeile) nullzeilen++;
      } else if (b.tag === '86' && offen && !offen.nullzeile) {
        var info = parse86(b.inhalt);
        offen.zweck = info.zweck;
        offen.partner = info.partner;
      }
    });
    if (offen && !offen.nullzeile) tx.push(offen);
    if(fehler)return {fehler:'MT940 – Datum, Richtung, Betrag oder Währung prüfen. Keine Zeilen übernommen.'};
    if (!tx.length) {
      return { fehler: nullzeilen ? 'Der Auszug enthält nur Umsätze über 0,00 € — nichts zu buchen.'
        : 'Keine Umsätze (:61:) gefunden — ist das eine MT940-Datei?' };
    }
    return { tx: tx, uebersprungen: nullzeilen };
  }

  return { parse: parse, isoDatum: isoDatum };
});
