/* ===========================================================================
 * importe.js  -  Parser für XML-Fremdformate: Bankimport und E-Rechnung
 * ---------------------------------------------------------------------------
 * Liest die XML-basierten Importformate ein und liefert je Format eine
 * einheitliche Vorschau-Struktur:
 *   parseCamt(xml)        CAMT.053 (ISO-20022-Kontoauszug)  -> { tx: [...] }
 *   parseIbkrFlex(xml)    Interactive-Brokers-Flex-Bericht  -> { tx: [...] }
 *   parseERechnung(xml)   XRechnung / ZUGFeRD (CII und UBL) -> { rechnung: {} }
 *   parseERechnungPdf(b)  ZUGFeRD-PDF/A-3 → XML extrahieren, dann parseERechnung
 *   bankKontoVorschlag(text, eingang)  SKR04-Gegenkonto-Heuristik
 *   eRechnungBuchungen(r, opt)  Buchungssätze einer Eingangsrechnung/Gutschrift
 *   bankBuchungen(t, opt)  Buchungssätze eines Bankumsatzes (optional brutto geteilt)
 *   isoDat(s)             Datumsnormalisierung -> 'YYYY-MM-DD'
 *
 * Ergänzt die reinen Textparser mt940.js und datev.js um die XML-Formate.
 * parseCamt / parseIbkrFlex nutzen DOMParser (browser-only). parseERechnung
 * ist auf einen eigenen Mini-XML-Tag-Finder umgestellt und läuft in Browser
 * und Node — damit ist die Funktion in der Node-Test-Suite gegenprüfbar.
 * ========================================================================= */
(function (root, factory) {
  var node = typeof module !== 'undefined' && module.exports;
  var api = factory(node ? require('./skr04.js') : root.SKR04, node ? require('./ustva.js') : root.Ustva);
  if (node) module.exports = api;
  else root.Importe = api;
})(typeof self !== 'undefined' ? self : this, function (SKR04, Ustva) {
  'use strict';

  /* Datumshilfe: extrahiert YYYY-MM-DD aus Datumsfeldern (YYYYMMDD u. a.). */
  function isoDat(s) {
    var d = String(s || '').replace(/[^0-9]/g, '').slice(0, 8);
    return d.length === 8 ? d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8)
                          : String(s || '').slice(0, 10);
  }

  /* Bankimport CAMT.053 (ISO 20022 Kontoauszug). Parst die XML-Datei und
   * liefert die Umsätze als [{ datum, betrag, eingang, zweck, partner }]. */
  function parseCamt(xmlText) {
    var doc;
    try { doc = new DOMParser().parseFromString(String(xmlText), 'application/xml'); }
    catch (e) { return { fehler: 'Die Datei ist kein gültiges XML.' }; }
    if (!doc || doc.getElementsByTagName('parsererror').length) {
      return { fehler: 'Die Datei ist kein gültiges XML.' };
    }
    function all(root, name) {
      var out = [], els = root.getElementsByTagName('*'), i;
      for (i = 0; i < els.length; i++) if (els[i].localName === name) out.push(els[i]);
      return out;
    }
    function first(root, name) { var a = all(root, name); return a.length ? a[0] : null; }
    function txt(el) { return el ? String(el.textContent || '').trim() : ''; }
    // Beträge von Einzelposten, Gebühren und Wechselkursen sind keine Konto-Umsätze.
    function direct(el, name) {
      return Array.from(el.children).filter(function (child) {
        return child.localName === name;
      });
    }
    function bookingDate(entry) {
      var dates = direct(entry, 'BookgDt');
      if (!dates.length) dates = direct(entry, 'ValDt');
      if (dates.length !== 1) return '';
      var day = direct(dates[0], 'Dt'), time = direct(dates[0], 'DtTm');
      if (day.length + time.length !== 1) return '';
      var raw = txt(day[0] || time[0]);
      if (time.length) {
        if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))?$/.test(raw))
          return '';
        // Den Kalendertag der Bank erhalten, auch bei einer Uhrzeit nahe Mitternacht.
        raw = raw.slice(0, 10);
      }
      if (!/^\d{4}-\d\d-\d\d$/.test(raw) || !isFinite(Date.parse(raw))) return '';
      return new Date(raw).toISOString().slice(0, 10) === raw ? raw : '';
    }
    function partner(entry, incoming) {
      var details = all(entry, 'TxDtls');
      if (details.length > 1) return 'Sammelbuchung (' + details.length + ')';
      var parties = first(entry, 'RltdPties');
      if (!parties) return '';
      var role = first(parties, incoming ? 'Dbtr' : 'Cdtr');
      return role ? txt(first(role, 'Nm')) : '';
    }
    // Ein abweichender Originalbetrag in TxDtls ist bei einem EUR-Umsatz
    // möglich. Maßgeblich sind Auszugskonto und Betrag direkt an Ntry.
    var statements = all(doc, 'Stmt');
    var accounts = statements.flatMap(function (stmt) { return direct(stmt, 'Acct'); });
    // Die Vorschau hat nur ein Zielkonto. Monatsauszüge desselben Kontos
    // dürfen in einer Datei stehen, verschiedene Konten müssen getrennt bleiben.
    if (statements.length > 1 || accounts.length > 1) {
      var identifiers = accounts.map(function (acct) {
        var id = direct(acct, 'Id')[0];
        if (!id) return '';
        var iban = txt(direct(id, 'IBAN')[0]);
        if (iban) return 'iban:' + iban.replace(/\s/g, '').toUpperCase();
        var other = direct(id, 'Othr')[0];
        if (!other || !txt(direct(other, 'Id')[0])) return '';
        return 'other:' + JSON.stringify([txt(direct(other, 'Id')[0]), txt(direct(other, 'Issr')[0]),
          txt(direct(other, 'SchmeNm')[0]), txt(first(acct, 'BICFI') || first(acct, 'BIC'))]);
      });
      if (statements.some(function (stmt) { return direct(stmt, 'Acct').length !== 1; }) ||
          identifiers.includes('') || new Set(identifiers).size !== 1)
        return { fehler: 'CAMT – Auszüge je Konto getrennt importieren. Kontokennungen prüfen.' };
    }
    if (accounts.some(function (acct) {
      return direct(acct, 'Ccy').some(function (c) { return txt(c) !== 'EUR'; });
    })) return { fehler: 'CAMT – Kontowährung prüfen. Nur EUR-Konten werden unterstützt.' };
    var ntrys = all(doc, 'Ntry');
    if (!ntrys.length) {
      return { fehler: 'Keine Umsätze (Ntry) gefunden — ist das eine CAMT.053-Datei?' };
    }
    var tx = [], nullzeilen = 0;
    for (var i = 0; i < ntrys.length; i++) {
      var n = ntrys[i], amounts = direct(n, 'Amt'), directions = direct(n, 'CdtDbtInd');
      var ccy = amounts[0] && amounts[0].getAttribute('Ccy'), money = txt(amounts[0]);
      var direction = txt(directions[0]), amount = Number(money.replace(',', '.'));
      var prefix = 'CAMT – Position ' + (i + 1) + '. ';
      if (amounts.length !== 1 || directions.length !== 1 || !/^(?:CRDT|DBIT)$/.test(direction) ||
          ccy !== 'EUR' || !/^\d+(?:[,.]\d{1,2})?$/.test(money) ||
          !Number.isSafeInteger(Math.round(amount * 100)))
        return { fehler: prefix + 'Richtung, EUR und Betrag des Umsatzes prüfen.' };
      if (amount === 0) { nullzeilen++; continue; }
      var status = direct(n, 'Sts');
      if (status.length > 1 || (status.length && txt(status[0]) !== 'BOOK'))
        return { fehler: prefix + 'Nur gebuchte Umsätze (BOOK) übernehmen. Keine Zeilen übernommen.' };
      var date = bookingDate(n);
      if (!date) return { fehler: prefix + 'Buchungsdatum oder Wertstellung prüfen.' };
      var incoming = direction === 'CRDT', name = partner(n, incoming);
      var row = { datum: date, betrag: amount, eingang: incoming,
        zweck: all(n, 'Ustrd').map(txt).join(' '), partner: name };
      // Frühere Importe verwendeten unabhängig von der Richtung das erste Nm.
      var old = txt(first(n, 'Nm'));
      if (old !== name) row.fruehererPartner = old;
      tx.push(row);
    }
    if (!tx.length) return { fehler: 'Der Auszug enthält nur Umsätze über 0,00 € — nichts zu buchen.' };
    return { tx: tx, uebersprungen: nullzeilen };
  }

  /* Broker-Import: Interactive-Brokers-Flex-XML. Liefert Trades und Cash-
   * Transaktionen als [{ datum, betrag, eingang, zweck, partner, kontoHint }]. */
  function parseIbkrFlex(xmlText) {
    var doc;
    try { doc = new DOMParser().parseFromString(String(xmlText), 'application/xml'); }
    catch (e) { return { fehler: 'Die Datei ist kein gültiges XML.' }; }
    if (!doc || doc.getElementsByTagName('parsererror').length) {
      return { fehler: 'Die Datei ist kein gültiges XML.' };
    }
    function attr(el, name) { return el && el.getAttribute ? (el.getAttribute(name) || '') : ''; }
    function tagAll(name) {
      var out = [], els = doc.getElementsByTagName('*'), i;
      for (i = 0; i < els.length; i++) if (els[i].localName === name) out.push(els[i]);
      return out;
    }
    var trades = tagAll('Trade'), cashRows = tagAll('CashTransaction');
    var ids = tagAll('FlexStatement').concat(trades, cashRows).map(function (row) {
      return attr(row, 'accountId').trim();
    }).filter(Boolean);
    if (new Set(ids).size > 1)
      return { fehler: 'IBKR – Berichte je Konto getrennt importieren. Mehrere Kontokennungen gefunden.' };
    var tx = [], error = '', skipped = 0;
    function cash(e, field) {
      var s = attr(e, field).trim(), currency = attr(e, 'currency');
      if (currency && currency !== 'EUR') {
        error = 'Fremdwährung erkannt. EUR-Auszug verwenden.';
        return 0;
      }
      // Flex liefert auch nachgestellte Nullen. Echte Centbruchteile nicht
      // je Umsatz stillschweigend runden und damit die Auszugssumme ändern.
      if (!/^[+-]?\d+(?:\.\d{1,2}0*)?$/.test(s) || !Number.isSafeInteger(Math.round(Number(s) * 100))) {
        error = 'Centgenauen EUR-Betrag für ' + field + ' prüfen.';
        return 0;
      }
      var amount = Number(s);
      if (amount === 0) skipped++;
      return amount;
    }
    function flexDate(value) {
      // Tages- und Monatsfelder nie mit den ersten Ziffern der Uhrzeit ergänzen.
      var match = /^(\d{4})(-?)(\d\d)\2(\d\d)(?:[;, T]?(?:[01]\d|2[0-3])(:?)[0-5]\d\5[0-5]\d)?$/.exec(value.trim());
      var date = match && match[1] + '-' + match[3] + '-' + match[4];
      if (!date || !isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
        error = 'Datum oder Uhrzeit prüfen. In Flex das Datumsformat yyyyMMdd oder yyyy-MM-dd wählen.';
        return '';
      }
      return date;
    }
    trades.forEach(function (t) {
      var netCash = cash(t,'netCash');
      if (!netCash) return;
      var bs = (attr(t, 'buySell') || '').toUpperCase();
      tx.push({ datum: flexDate(attr(t, 'tradeDate') || attr(t, 'dateTime')),
        betrag: Math.abs(netCash), eingang: netCash > 0,
        zweck: (bs || 'Trade') + ' ' + attr(t, 'quantity') + ' ' + attr(t, 'symbol'),
        partner: attr(t, 'symbol'), kontoHint: '1510' });
    });
    cashRows.forEach(function (c) {
      var amount = cash(c,'amount');
      if (!amount) return;
      var typ = attr(c, 'type');
      var hint = /dividend/i.test(typ) ? '7010'
        // Zinsen richtungsabhängig: Habenzins = Ertrag 7100, Schuldzins
        // (z. B. IBKR "Broker Interest Paid", amount < 0) = Aufwand 7300.
        : /interest/i.test(typ) ? (amount > 0 ? '7100' : '7300')
        // Quellensteuer = anrechenbare ausländische Quellensteuer (7639), NICHT
        // Körperschaftsteuer-Aufwand (7600).
        : /withhold|tax/i.test(typ) ? '7639' : '6300';
      tx.push({ datum: flexDate(attr(c, 'dateTime') || attr(c, 'settleDate') || attr(c, 'reportDate')),
        betrag: Math.abs(amount), eingang: amount > 0,
        zweck: typ + ' ' + attr(c, 'description'),
        partner: attr(c, 'symbol') || typ, kontoHint: hint });
    });
    if (error) return { fehler: 'IBKR – ' + error + ' Keine Zeilen übernommen.' };
    if (!tx.length && skipped) return { fehler: 'Der Auszug enthält nur Umsätze über 0,00 € — nichts zu buchen.' };
    if (!tx.length) {
      return { fehler: 'Keine Trades oder Cash-Transaktionen gefunden — ist das ein ' +
        'Interactive-Brokers-Flex-Bericht?' };
    }
    return { tx: tx, uebersprungen: skipped };
  }

  /* Mini-XML-Tag-Finder: namespace-toleranter Zugriff auf das erste Vorkommen
   * (bzw. alle Vorkommen) eines Elements mit gegebenem local name. Reicht für
   * die wohlbekannten Strukturen von XRechnung/ZUGFeRD — kein vollwertiger
   * XML-Parser. Im Browser könnten wir DOMParser nutzen; dieselbe Implementation
   * läuft aber auch in Node, was Tests erlaubt. */
  function _rxName(n) { return String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function _xmlOpen(n) {
    return new RegExp('<(?:[A-Za-z_][\\w.\\-]*:)?' + _rxName(n) + '(?:\\s[^>]*)?(\\/?)>', 'g');
  }
  function _xmlClose(n) {
    return new RegExp('</(?:[A-Za-z_][\\w.\\-]*:)?' + _rxName(n) + '\\s*>', 'g');
  }
  function _xmlUnesc(s) {
    return String(s == null ? '' : s)
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#([0-9]+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); })
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  /* Liefert den Inner-Text (ohne Kind-Tags zu rendern) des ersten Tags mit
   * diesem local name oder null, wenn nicht gefunden. Self-Closing → ''. */
  function xmlInner(text, name) {
    if (!text) return null;
    var open = _xmlOpen(name); var m = open.exec(text);
    if (!m) return null;
    if (m[1] === '/') return '';
    var start = open.lastIndex;
    var close = _xmlClose(name); close.lastIndex = start;
    var c = close.exec(text); if (!c) return null;
    return text.slice(start, c.index);
  }
  /* Liefert nur den Textknoten (keine Sub-Tags) des ersten Tags. */
  function xmlText(text, name) {
    var inner = xmlInner(text, name);
    if (inner == null) return null;
    return _xmlUnesc(inner.replace(/<[^>]*>/g, '')).trim();
  }
  /* Liefert alle Inner-Strings (mit Sub-Tags) gleichnamiger Tags. Nicht für
   * gleichnamig verschachtelte Elemente gedacht (im Schema von XRechnung/
   * ZUGFeRD nicht relevant). */
  function xmlInnerAll(text, name) {
    var out = [];
    if (!text) return out;
    var openRe = _xmlOpen(name), closeRe = _xmlClose(name);
    var m;
    while ((m = openRe.exec(text))) {
      if (m[1] === '/') { out.push(''); continue; }
      var start = openRe.lastIndex;
      closeRe.lastIndex = start;
      var c = closeRe.exec(text);
      if (!c) break;
      out.push(text.slice(start, c.index));
      openRe.lastIndex = c.index + c[0].length;
    }
    return out;
  }
  /* Attribut eines Tags lesen (erstes Vorkommen, attributname namespace-neutral). */
  function xmlAttr(text, tagName, attrName) {
    if (!text) return null;
    var n = _rxName(tagName);
    var re = new RegExp('<(?:[A-Za-z_][\\w.\\-]*:)?' + n + '\\s[^>]*>', '');
    var m = re.exec(text); if (!m) return null;
    var a = new RegExp('(?:[A-Za-z_][\\w.\\-]*:)?' + _rxName(attrName) +
      '\\s*=\\s*"([^"]*)"').exec(m[0]);
    return a ? _xmlUnesc(a[1]) : null;
  }
  function _z(s) { return parseFloat(String(s == null ? '' : s).replace(',', '.')) || 0; }

  /* Profil-URN → Klartext-Label. Deckt die in Deutschland praktisch relevanten
   * Profile von ZUGFeRD/Factur-X (MINIMUM, BASIC WL, BASIC, EN 16931, EXTENDED)
   * und XRechnung (CIUS) in den geläufigen Versionen ab. Unbekannte Werte werden
   * unverändert durchgereicht, damit der Nutzer die Rohangabe noch sieht. */
  function _profilLabel(urn) {
    if (!urn) return '';
    var u = String(urn);
    if (/:xrechnung_3/i.test(u))                  return 'XRechnung 3.x (CIUS EN 16931)';
    if (/:xrechnung_2/i.test(u))                  return 'XRechnung 2.x (CIUS EN 16931)';
    if (/urn:cen\.eu:en16931:2017$/i.test(u))     return 'EN 16931';
    if (/factur-x\.eu:1p0:minimum/i.test(u))      return 'ZUGFeRD/Factur-X MINIMUM';
    if (/factur-x\.eu:1p0:basicwl/i.test(u))      return 'ZUGFeRD/Factur-X BASIC WL';
    if (/factur-x\.eu:1p0:basic/i.test(u))        return 'ZUGFeRD/Factur-X BASIC';
    if (/factur-x\.eu:1p0:en16931/i.test(u))      return 'ZUGFeRD/Factur-X EN 16931 (COMFORT)';
    if (/factur-x\.eu:1p0:extended/i.test(u))     return 'ZUGFeRD/Factur-X EXTENDED';
    if (/zugferd\.de:1p0:extended/i.test(u))      return 'ZUGFeRD 1.0 EXTENDED';
    if (/zugferd\.de:1p0:comfort/i.test(u))       return 'ZUGFeRD 1.0 COMFORT';
    if (/zugferd\.de:1p0:basic/i.test(u))         return 'ZUGFeRD 1.0 BASIC';
    return u;
  }

  /* Positionen aus CII (IncludedSupplyChainTradeLineItem) extrahieren. */
  function _ciiPositionen(xml) {
    var items = xmlInnerAll(xml, 'IncludedSupplyChainTradeLineItem');
    return items.map(function (li) {
      var produkt = xmlInner(li, 'SpecifiedTradeProduct') || '';
      var liefer = xmlInner(li, 'SpecifiedLineTradeDelivery') || '';
      var verein = xmlInner(li, 'SpecifiedLineTradeAgreement') || '';
      var settle = xmlInner(li, 'SpecifiedLineTradeSettlement') || '';
      var preisB = xmlInner(verein, 'NetPriceProductTradePrice') || '';
      var tax    = xmlInner(settle, 'ApplicableTradeTax') || '';
      var summ   = xmlInner(settle, 'SpecifiedTradeSettlementLineMonetarySummation') || '';
      return {
        bezeichnung: xmlText(produkt, 'Name') || '',
        menge:       _z(xmlText(liefer, 'BilledQuantity')),
        einheit:     xmlAttr(liefer, 'BilledQuantity', 'unitCode') || '',
        einzelpreis: _z(xmlText(preisB, 'ChargeAmount')),
        netto:       _z(xmlText(summ, 'LineTotalAmount')),
        ustSatz:     _z(xmlText(tax, 'RateApplicablePercent'))
      };
    });
  }

  /* Positionen aus UBL (cac:InvoiceLine bzw. CreditNoteLine) extrahieren. */
  function _ublPositionen(xml) {
    var items = xmlInnerAll(xml, 'InvoiceLine');
    if (!items.length) items = xmlInnerAll(xml, 'CreditNoteLine');
    return items.map(function (li) {
      var item = xmlInner(li, 'Item') || '';
      var preisB = xmlInner(li, 'Price') || '';
      var taxCat = xmlInner(item, 'ClassifiedTaxCategory') || '';
      return {
        bezeichnung: xmlText(item, 'Name') || '',
        menge:       _z(xmlText(li, 'InvoicedQuantity') || xmlText(li, 'CreditedQuantity')),
        einheit:     xmlAttr(li, 'InvoicedQuantity', 'unitCode') ||
                     xmlAttr(li, 'CreditedQuantity', 'unitCode') || '',
        einzelpreis: _z(xmlText(preisB, 'PriceAmount')),
        netto:       _z(xmlText(li, 'LineExtensionAmount')),
        ustSatz:     _z(xmlText(taxCat, 'Percent'))
      };
    });
  }

  /* Plausi-Checks: Brutto = Netto + USt (1 ct Toleranz), Summe Positionen ≈ Netto,
   * Pflichtfelder vorhanden. Liefert ein Array von Warntexten (ohne Buchungs-
   * verhinderung) — der Nutzer entscheidet, ob er trotzdem übernimmt. */
  function _plausi(r) {
    var w = [];
    if (!r.nummer)      w.push('Rechnungsnummer fehlt (§ 14 Abs. 4 Nr. 4 UStG).');
    if (!r.datum)       w.push('Rechnungsdatum fehlt (§ 14 Abs. 4 Nr. 3 UStG).');
    if (!r.verkaeufer)  w.push('Verkäufer/Rechnungssteller fehlt.');
    if (!r.netto && !r.brutto) w.push('Weder Netto- noch Bruttobetrag gefunden.');
    if (r.netto && r.brutto && Math.abs(r.brutto - r.netto - r.ust) > 0.01) {
      w.push('Brutto (' + r.brutto.toFixed(2) + ') ≠ Netto + USt (' +
        (r.netto + r.ust).toFixed(2) + ').');
    }
    if (r.positionen && r.positionen.length) {
      var sumPos = 0;
      for (var i = 0; i < r.positionen.length; i++) sumPos += r.positionen[i].netto || 0;
      if (sumPos && r.netto && Math.abs(sumPos - r.netto) > 0.02) {
        w.push('Summe der Positionen (' + sumPos.toFixed(2) +
          ') weicht vom Rechnungs-Nettobetrag (' + r.netto.toFixed(2) + ') ab.');
      }
    }
    return w;
  }

  /* E-Rechnung (XRechnung / ZUGFeRD): parst die XML einer Eingangsrechnung in
   * den Syntaxen CII (CrossIndustryInvoice) und UBL (Invoice). Liefert
   * { rechnung: { nummer, datum, verkaeufer, netto, ust, brutto, profil,
   *               positionen: [...], warnungen: [...] } }. */
  function parseERechnung(xmlText_) {
    var xml = String(xmlText_ == null ? '' : xmlText_);
    if (!/<[^>]+>/.test(xml)) {
      return { fehler: 'Die Datei ist kein gültiges XML.' };
    }
    /* Wurzelnamen lesen — entscheidet, ob CII (CrossIndustryInvoice) oder UBL
     * (Invoice/CreditNote). */
    var rootMatch = /<(?:[A-Za-z_][\w.\-]*:)?([A-Za-z_][\w.\-]*)\b/.exec(
      xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, ''));
    var rootName = rootMatch ? rootMatch[1] : '';
    var cii = /CrossIndustryInvoice/i.test(rootName);
    var r = {};
    if (cii) {
      var exch = xmlInner(xml, 'ExchangedDocument') || '';
      var ctx  = xmlInner(xml, 'ExchangedDocumentContext') || '';
      var guideline = xmlInner(ctx, 'GuidelineSpecifiedDocumentContextParameter') || '';
      var sellerParty = xmlInner(xml, 'SellerTradeParty') || '';
      r.nummer     = xmlText(exch, 'ID') || '';
      r.datum      = isoDat(xmlText(exch, 'DateTimeString') || '');
      r.netto      = _z(xmlText(xml, 'TaxBasisTotalAmount'));
      r.ust        = _z(xmlText(xml, 'TaxTotalAmount'));
      r.brutto     = _z(xmlText(xml, 'GrandTotalAmount'));
      r.zahlbetrag = xmlText(xml, 'DuePayableAmount') ? _z(xmlText(xml, 'DuePayableAmount')) : null;
      r.vorauszahlung = _z(xmlText(xml, 'TotalPrepaidAmount'));
      r.verkaeufer = xmlText(sellerParty, 'Name') || '';
      r.profil     = _profilLabel(xmlText(guideline, 'ID'));
      r.positionen = _ciiPositionen(xml);
      r.typCode    = xmlText(exch, 'TypeCode') || '';
      r.waehrung   = xmlText(xml, 'InvoiceCurrencyCode') || '';
      var hts = xmlInner(xml, 'ApplicableHeaderTradeSettlement') || '';
      r.steuern = xmlInnerAll(hts, 'ApplicableTradeTax').map(function (t) {
        return { kategorie: xmlText(t, 'CategoryCode') || '', satz: _z(xmlText(t, 'RateApplicablePercent')),
          basis: _z(xmlText(t, 'BasisAmount')), steuer: _z(xmlText(t, 'CalculatedAmount')) };
      });
      r.kategorien = xmlInnerAll(xml, 'CategoryCode').map(function (c) { return _xmlUnesc(c).trim(); });
    } else {
      var invInner = xmlInner(xml, 'Invoice') || xmlInner(xml, 'CreditNote') || xml;
      var supplier = xmlInner(invInner, 'AccountingSupplierParty') || '';
      var supParty = xmlInner(supplier, 'Party') || supplier;
      var legalEnt = xmlInner(supParty, 'PartyLegalEntity') || '';
      var partyName = xmlInner(supParty, 'PartyName') || '';
      r.nummer     = xmlText(invInner, 'ID') || '';
      r.datum      = isoDat(xmlText(invInner, 'IssueDate') || '');
      var legalMon = xmlInner(invInner, 'LegalMonetaryTotal') || '';
      r.netto      = _z(xmlText(legalMon, 'TaxExclusiveAmount'));
      r.ust        = _z(xmlText(xml, 'TaxAmount'));
      /* Rechnungsbetrag = TaxInclusiveAmount (BT-112). PayableAmount (BT-115)
       * ist der Zahlbetrag nach Vorauszahlungen (BT-113) und Rundung. */
      r.brutto     = _z(xmlText(legalMon, 'TaxInclusiveAmount')) ||
                     _z(xmlText(legalMon, 'PayableAmount'));
      r.zahlbetrag = xmlText(legalMon, 'PayableAmount') ? _z(xmlText(legalMon, 'PayableAmount')) : null;
      r.vorauszahlung = _z(xmlText(legalMon, 'PrepaidAmount'));
      r.verkaeufer = xmlText(legalEnt, 'RegistrationName') ||
                     xmlText(partyName, 'Name') || '';
      r.profil     = _profilLabel(xmlText(invInner, 'CustomizationID'));
      r.positionen = _ublPositionen(xml);
      r.typCode    = xmlText(invInner, 'InvoiceTypeCode') || xmlText(invInner, 'CreditNoteTypeCode') || '';
      r.waehrung   = xmlText(invInner, 'DocumentCurrencyCode') || '';
      r.steuern = xmlInnerAll(invInner, 'TaxSubtotal').map(function (t) {
        var cat = xmlInner(t, 'TaxCategory') || '';
        return { kategorie: xmlText(cat, 'ID') || '', satz: _z(xmlText(cat, 'Percent')),
          basis: _z(xmlText(t, 'TaxableAmount')), steuer: _z(xmlText(t, 'TaxAmount')) };
      });
      r.kategorien = xmlInnerAll(xml, 'TaxCategory').concat(xmlInnerAll(xml, 'ClassifiedTaxCategory'))
        .map(function (c) { return xmlText(c, 'ID') || ''; });
    }
    /* Gutschrift (UBL CreditNote bzw. Typcode 381/396): Buchung wird umgekehrt. */
    r.gutschrift = /^CreditNote$/i.test(rootName) || /^(?:381|396|81|83|261|262|296|308|532)$/.test(r.typCode);
    r.kategorien = r.kategorien.filter(Boolean).map(function (k) { return k.toUpperCase(); })
      .filter(function (k, i, a) { return a.indexOf(k) === i; });
    r.reverseCharge = r.kategorien.indexOf('AE') >= 0;
    if (r.waehrung && r.waehrung.toUpperCase() !== 'EUR') {
      return { fehler: 'Rechnungswährung ' + r.waehrung + ' wird nicht unterstützt — nur EUR-Rechnungen ' +
        'können übernommen werden.' };
    }
    if (r.kategorien.some(function (k) { return /^(?:K|L|M|B)$/.test(k); })) {
      return { fehler: 'Steuerkategorie ' + r.kategorien.join(', ') + ' (innergemeinschaftlicher Erwerb bzw. ' +
        'Sonderregel) wird beim Import nicht unterstützt — bitte manuell buchen.' };
    }
    if (r.reverseCharge && (r.kategorien.length > 1 || _z(r.ust) > 0.005)) {
      return { fehler: 'Rechnung mischt Reverse Charge (AE) mit anderen Steuerkategorien — bitte manuell ' +
        'buchen.' };
    }
    if (!r.brutto && !r.netto) {
      return { fehler: 'Keine Rechnungsbeträge gefunden — ist das eine E-Rechnung ' +
        '(XRechnung- oder ZUGFeRD-XML)?' };
    }
    if (r.brutto < 0 || r.netto < 0 || r.ust < 0) {
      return { fehler: 'Negative Rechnungsbeträge werden nicht unterstützt — eine Korrektur bitte als ' +
        'Gutschrift (CreditNote bzw. Typcode 381) einlesen oder manuell buchen.' };
    }
    if (!r.netto && r.brutto) r.netto = Math.round((r.brutto - r.ust) * 100) / 100;
    if (!r.brutto && r.netto) r.brutto = Math.round((r.netto + r.ust) * 100) / 100;
    r.warnungen = _plausi(r);
    return { rechnung: r };
  }

  /* ZUGFeRD-PDF/A-3 → eingebettete XML extrahieren, dann an parseERechnung
   * weiterreichen. Erwartet Uint8Array/Buffer/ArrayBuffer und liefert ein
   * Promise (Entpacken läuft im Browser über DecompressionStream → async). */
  function parseERechnungPdf(buffer) {
    var Pdfa3;
    if (typeof module !== 'undefined' && module.exports) {
      try { Pdfa3 = require('./pdfa3.js'); } catch (e) { Pdfa3 = null; }
    } else { Pdfa3 = (typeof self !== 'undefined' ? self : this).Pdfa3; }
    if (!Pdfa3) {
      return Promise.resolve({ fehler: 'PDF-Anhangs-Extraktor (pdfa3.js) nicht geladen.' });
    }
    return Pdfa3.extractAttachments(buffer).then(function (res) {
      if (res.fehler && !(res.attachments && res.attachments.length)) {
        return { fehler: res.fehler };
      }
      /* Vorrangig nach den ZUGFeRD/Factur-X/XRechnung-Standarddateinamen,
       * sonst irgendeine XML-Datei nehmen. */
      var pref = /^(factur-x\.xml|zugferd-invoice\.xml|xrechnung\.xml)$/i;
      var pick = null, anyXml = null, i;
      for (i = 0; i < res.attachments.length; i++) {
        var a = res.attachments[i];
        if (pref.test(a.name)) { pick = a; break; }
        if (/\.xml$/i.test(a.name) && !anyXml) anyXml = a;
      }
      pick = pick || anyXml;
      if (!pick) {
        return { fehler: 'In der PDF wurde keine eingebettete E-Rechnungs-XML gefunden.' };
      }
      return parseERechnung(pick.text);
    });
  }

  function _c(x) { return Math.round(Number(x) * 100); }
  var _VST = { 7: '1401', 19: '1406' }, _UST = { 7: '3801', 19: '3806' };

  /* Buchungssätze für eine eingelesene Eingangsrechnung.
   *   opt.konto             Aufwandskonto (Soll) für den Nettobetrag
   *   opt.kleinunternehmer  § 19 UStG: kein Vorsteuerabzug, Steuer ist Aufwand
   * Liefert { buchungen: [{ soll, haben, betrag, text }], hinweise } oder
   * { fehler }. Gutschriften werden umgekehrt gebucht, Reverse Charge (AE)
   * mit 19 % auf 1407/3837 (UStVA Kz 46/47 bzw. 84/85). */
  function eRechnungBuchungen(r, opt) {
    opt = opt || {};
    if (r.typCode && !/^(?:380|381|396)$/.test(r.typCode))
      return { fehler: 'Belegtyp ' + r.typCode + ' gesondert prüfen und manuell buchen. Anzahlungen, Rechnungskorrekturen und Abrechnung durch den Leistungsempfänger erfordern eine eigene Zuordnung.' };
    var konto = String(opt.konto || '6300'), klein = !!opt.kleinunternehmer;
    var nr = r.nummer || '', basis = 'Eingangsrechnung ' + (r.verkaeufer ? r.verkaeufer + ' ' : '') + nr;
    if (r.gutschrift) basis = 'Gutschrift ' + (r.verkaeufer ? r.verkaeufer + ' ' : '') + nr;
    var out = [], hinweise = [];
    function add(soll, haben, cent, text) {
      if (cent > 0) out.push({ soll: soll, haben: haben, betrag: cent / 100, text: text.slice(0, 90) });
    }
    var netto = _c(r.netto), ust = _c(r.ust), brutto = _c(r.brutto);
    /* Gebucht wird immer der Rechnungsbetrag, nicht der Zahlbetrag: Eine
     * Vorauszahlung mindert den Aufwand nicht, sie ist gegen 3300 auszugleichen. */
    if (r.zahlbetrag != null && Math.abs(_c(r.zahlbetrag) - brutto) > 1) {
      hinweise.push('Der Zahlbetrag (' + (_c(r.zahlbetrag) / 100).toFixed(2).replace('.', ',') +
        ' €) weicht vom Rechnungsbetrag (' + (brutto / 100).toFixed(2).replace('.', ',') + ' €) ab' +
        (_c(r.vorauszahlung) > 0 ? ' (Vorauszahlung ' + (_c(r.vorauszahlung) / 100).toFixed(2).replace('.', ',') +
        ' €)' : '') + '. Gebucht wird der volle Rechnungsbetrag auf 3300 — eine bereits geleistete ' +
        'Anzahlung gegen 3300 ausgleichen, damit sie nicht doppelt als Aufwand erscheint.');
    }
    if (r.reverseCharge) {
      var rc = Math.round(netto * 19 / 100);
      hinweise.push('Reverse Charge (§ 13b UStG): 19 % Steuer ' + (rc / 100).toFixed(2).replace('.', ',') +
        ' € auf 3837 angenommen. In der UStVA Kz 46/47 bzw. bei Drittland/Bauleistung Kz 84/85 prüfen.');
      add(konto, '3300', netto, basis);
      if (klein) {
        hinweise.push('Kleinunternehmer (§ 19 UStG): Die § 13b-Steuer ist geschuldet, aber nicht als ' +
          'Vorsteuer abziehbar — sie wird als Aufwand gebucht.');
        add(konto, '3837', rc, 'Steuer § 13b ' + nr);
      } else add('1407', '3837', rc, 'Steuer § 13b ' + nr);
    } else if (klein) {
      hinweise.push('Kleinunternehmer (§ 19 UStG): kein Vorsteuerabzug — der Bruttobetrag wird als ' +
        'Aufwand gebucht.');
      add(konto, '3300', brutto || netto + ust, basis);
    } else {
      add(konto, '3300', netto, basis);
      if (ust > 0) {
        /* Vorsteuer je Steuersatz; ohne Aufschlüsselung nach den Positionssätzen. */
        var teile = (r.steuern || []).filter(function (t) { return _c(t.steuer) > 0; });
        if (!teile.length) {
          var saetze = (r.positionen || []).map(function (p) { return p.ustSatz; })
            .filter(function (x) { return x > 0; });
          var satz = saetze.length && saetze.every(function (x) { return x === saetze[0]; }) ? saetze[0] : 19;
          teile = [{ satz: satz, steuer: r.ust }];
        }
        var summe = teile.reduce(function (a, t) { return a + _c(t.steuer); }, 0);
        if (Math.abs(summe - ust) > 1) return { fehler: 'Steueraufschlüsselung (' + (summe / 100).toFixed(2) +
          ') passt nicht zur Umsatzsteuer der Rechnung (' + (ust / 100).toFixed(2) + ').' };
        var rest = ust;
        for (var i = 0; i < teile.length; i++) {
          var vk = _VST[Math.round(teile[i].satz * 100) / 100];
          if (!vk) return { fehler: 'Steuersatz ' + teile[i].satz + ' % wird beim Import nicht unterstützt — ' +
            'bitte manuell buchen.' };
          var teil = i === teile.length - 1 ? rest : _c(teile[i].steuer);   // Rundungsrest auf den letzten Satz
          rest -= teil;
          add(vk, '3300', teil, 'Vorsteuer ' + satzText(teile[i].satz) + ' ' + nr);
        }
      }
    }
    if (r.gutschrift) {
      hinweise.push('Gutschrift: Aufwand und Vorsteuer werden gemindert (Buchung umgekehrt).');
      out.forEach(function (b) { var s = b.soll; b.soll = b.haben; b.haben = s; });
    }
    return { buchungen: out, hinweise: hinweise };
  }
  // Standard-Eingangsrechnung ohne Anzahlung. Leistungs- und Vorsteuerzeitraum
  // getrennt abbilden, die Verbindlichkeit entsteht dabei in voller Höhe.
  function eingangsZeilen(r, opt) {
    var satz = eRechnungBuchungen(r, opt);
    if (satz.fehler) return satz;
    if (r.reverseCharge) {
      if (!opt.euDienst || r.gutschrift || r.ust || _c(r.vorauszahlung) > 0 || !gueltig(opt.leistung) || !gueltig(r.datum))
        return { fehler: 'Nur bestätigte EU-Dienstleistungen mit 19 % nach § 13b Abs. 1 UStG und Leistungsdatum automatisch buchen. Andere Fälle manuell prüfen.' };
      return { buchungen: satz.buchungen.map(function(b) {
        var zeile = Object.assign({}, b, { datum: opt.leistung, leistungsdatum: opt.leistung, rechnungsdatum: r.datum });
        if (b.haben === '3837') zeile.euNetto = _c(r.netto) / 100;
        return zeile;
      }) };
    }
    if (r.gutschrift) {
      if (!gueltig(opt.berichtigung)) return { fehler: 'Zeitpunkt der Entgeltänderung für die Berichtigung prüfen (§ 17 UStG).' };
      return { buchungen: satz.buchungen.map(function(b) {
        return Object.assign({}, b, { datum: opt.berichtigung, rechnungsdatum: r.datum });
      }) };
    }
    if (opt.kleinunternehmer || !r.ust)
      return { buchungen: satz.buchungen.map(function(b) { return Object.assign({}, b, { datum: r.datum }); }) };
    function gueltig(d) {
      return /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
    }
    var leistung = opt.leistung, zugang = opt.zugang;
    if (!gueltig(leistung) || !gueltig(zugang) || !gueltig(r.datum) || zugang < r.datum)
      return { fehler: 'Leistungsdatum und erstmaligen Rechnungseingang prüfen. Der Eingang darf nicht vor der Rechnung liegen.' };
    if (_c(r.vorauszahlung) > 0 || ['1434','1406','1401'].indexOf(opt.konto) >= 0)
      return { fehler: 'Anzahlungen und Sonderfälle der Vorsteuer gesondert prüfen und manuell buchen.' };
    var abzug = leistung > zugang ? leistung : zugang;
    var buchungen = [];
    satz.buchungen.forEach(function (b) {
      var vorsteuer = b.soll === '1401' || b.soll === '1406';
      var daten = { leistungsdatum: leistung, rechnungseingang: zugang, rechnungsdatum: r.datum };
      if (vorsteuer && leistung.slice(0,7) !== abzug.slice(0,7)) {
        buchungen.push(Object.assign({}, b, daten, {datum: leistung, soll: '1434', text: ('Vorsteuer später abziehbar ' + (r.nummer || '')).slice(0,90)}));
        buchungen.push(Object.assign({}, b, daten, {datum: abzug, haben: '1434'}));
      } else buchungen.push(Object.assign({}, b, daten, { datum: vorsteuer ? abzug : leistung }));
    });
    return { buchungen: buchungen };
  }
  function satzText(satz) { return String(satz).replace('.', ',') + ' %'; }

  /* Buchungssätze für einen Bankumsatz. satz (0/7/19) teilt den Betrag brutto
   * in Netto auf dem Gegenkonto und USt (Eingang, 3801/3806) bzw. Vorsteuer
   * (Ausgang, 1401/1406). Kleinunternehmer: kein Split. */
  function bankBuchungen(t, opt) {
    opt = opt || {};
    var bank = String(opt.bankKonto || '1800'), konto = String(opt.konto || '');
    var satz = opt.kleinunternehmer ? 0 : Number(opt.satz) || 0;
    var text = ((t.partner ? t.partner + ' — ' : '') + (t.zweck || 'Umsatz')).slice(0, 90);
    var brutto = _c(t.betrag), st = 0, stKonto = null;
    if (satz) {
      stKonto = (t.eingang ? _UST : _VST)[satz];
      if (!stKonto) throw Error('Steuersatz ' + satz + ' % wird nicht unterstützt.');
      var unpassend = bankSteuerFehler(konto, t.eingang, satz);
      if (unpassend) throw Error(unpassend);
      st = Math.round(brutto * satz / (100 + satz));
    }
    function satzFuer(gegen, cent, txt) {
      return { soll: t.eingang ? bank : gegen, haben: t.eingang ? gegen : bank, betrag: cent / 100, text: txt };
    }
    var out = [satzFuer(konto, brutto - st, text)];
    if (st > 0) out.push(satzFuer(stKonto, st, ((t.eingang ? 'USt ' : 'Vorsteuer ') + satz + ' % · ' + text).slice(0, 90)));
    return out;
  }

  /* Darf ein Bankumsatz auf diesem Gegenkonto mit satz (7/19) geteilt werden?
   * Liefert '' oder den Grund der Ablehnung.
   *   Eingang: nur Erlöskonten, die die UStVA demselben Satz zuordnet — sonst
   *            fehlte die Steuer in der Voranmeldung oder würde falsch gemeldet.
   *            Insbesondere nicht auf Forderungen: Die Zahlung gleicht die
   *            Forderung brutto aus, die Steuer ist mit der Rechnung gebucht.
   *   Ausgang: nur Aufwand, Anlagevermögen und Vorräte/geleistete Anzahlungen;
   *            nicht auf Verbindlichkeiten, Forderungen, Geld- oder Steuerkonten. */
  function bankSteuerFehler(konto, eingang, satz) {
    if (!(Number(satz) > 0)) return '';
    var nr = String(konto || '');
    var k = SKR04 && SKR04.kontoFinden ? SKR04.kontoFinden(nr) : null;
    var basis = k && k.vorlage ? String(k.vorlage) : nr;
    var vorlage = basis !== nr ? SKR04.kontoFinden(basis) : k;
    var art = vorlage || k || {};
    var name = nr + (k && k.name ? ' (' + k.name + ')' : '');
    if (eingang) {
      var liste = Ustva ? (Number(satz) === 19 ? Ustva.ERLOES_19 : Ustva.ERLOES_7) : [];
      if (liste.indexOf(basis) >= 0) return '';
      return /^B\.(?:II|IV)$/.test(art.pos || '') || /^P\.C/.test(art.pos || '')
        ? 'Auf dem Konto ' + name + ' wird ein Zahlungseingang brutto ausgeglichen — die Umsatzsteuer ist ' +
          'bereits mit der Rechnung gebucht. Bitte „ohne“ USt-Satz wählen.'
        : 'Der USt-Satz ' + satz + ' % passt nicht zum Gegenkonto ' + name + ': Die Umsatzsteuer-' +
          'Voranmeldung ordnet nur Erlöskonten mit ' + satz + ' % (z. B. ' + (Number(satz) === 19 ? '4400' : '4300') +
          ') diesem Satz zu. Bitte ein passendes Erlöskonto oder „ohne“ wählen.';
    }
    if (art.seite === 'AUFWAND' || /^(?:A\.|B\.I(?:\.|$))/.test(art.pos || '')) return '';
    return 'Auf dem Konto ' + name + ' wird keine Vorsteuer abgespalten — eine Zahlung an Lieferanten, ' +
      'auf Geld-, Steuer- oder Forderungskonten gleicht den Bruttobetrag aus. Bitte „ohne“ USt-Satz wählen ' +
      'oder ein Aufwandskonto.';
  }

  /* Schlägt aus dem Verwendungszweck ein SKR04-Gegenkonto vor (halbautomatisch).
   * userRegeln (optional): [{ muster, konto }] - nutzerdefinierte Regeln. Sie
   * werden VOR den eingebauten Regeln geprüft (Teilstring-Treffer, Groß-/Klein-
   * schreibung wird ignoriert) und haben damit Vorrang. */
  function bankKontoVorschlag(text, eingang, userRegeln) {
    var t = String(text || ''), tl = t.toLowerCase();
    if (userRegeln && userRegeln.length) {
      for (var u = 0; u < userRegeln.length; u++) {
        var r = userRegeln[u] || {};
        var muster = String(r.muster || '').trim().toLowerCase();
        if (muster && r.konto && tl.indexOf(muster) >= 0) return r.konto;
      }
    }
    /* Spezifische Steuerarten VOR der allgemeinen Finanzamt-Regel und vor
     * „Lohn“: „Finanzamt Körperschaftsteuer“ ist KSt-Aufwand, „Lohnsteuer“
     * eine Verbindlichkeit und kein Gehalt. */
    var regeln = [
      [/gewerbesteuer/i, '7610'], [/koerperschaftsteuer|körperschaftsteuer/i, '7600'],
      [/solidaritätszuschlag|solidaritaetszuschlag|\bsoli\b/i, '7608'],
      [/lohnsteuer|kirchensteuer|lohnst\b/i, '3730'],
      [/miete|pacht/i, '6310'], [/telekom|vodafone|\bo2\b|mobilfunk|internet|telefon|1&1/i, '6805'],
      [/hosting|server|domain|cloud|aws|hetzner/i, '6300'], [/versicherung/i, '6400'],
      [/gehalt|lohn/i, '6020'], [/sozialvers|krankenkasse|aok|tk\b/i, '6110'],
      [/finanzamt|umsatzsteuer|ust\b/i, '3700'], [/reise|hotel|bahn|flug/i, '6650'],
      [/anwalt|notar|steuerberat|beratung/i, '6825'], [/zins/i, eingang ? '7100' : '7300'],
      [/büro|buero|papier/i, '6815']
    ];
    for (var i = 0; i < regeln.length; i++) if (regeln[i][0].test(t)) return regeln[i][1];
    /* Unbekannter Eingang: meist die Zahlung einer Ausgangsrechnung, deren
     * Erlös und USt schon gebucht sind → Forderung 1200 ausgleichen. Wer einen
     * Erlös direkt bucht, wählt 4400 und den USt-Satz in der Vorschau. */
    return eingang ? '1200' : '6300';
  }

  return { parseCamt: parseCamt, parseIbkrFlex: parseIbkrFlex, bankSteuerFehler: bankSteuerFehler,
           parseERechnung: parseERechnung,
           parseERechnungPdf: parseERechnungPdf,
           bankKontoVorschlag: bankKontoVorschlag,
           eingangsZeilen: eingangsZeilen, eRechnungBuchungen: eRechnungBuchungen,
           bankBuchungen: bankBuchungen,
           isoDat: isoDat };
});
