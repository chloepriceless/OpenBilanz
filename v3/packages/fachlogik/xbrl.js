/* ===========================================================================
 * xbrl.js  -  Erzeugung der E-Bilanz als XBRL-Instanz
 * ---------------------------------------------------------------------------
 * Erzeugt aus einem Abschluss die E-Bilanz nach der amtlichen
 * E-Bilanz-Kerntaxonomien 6.9 und 6.10 (§ 5b EStG). Zwei Ausgabeformen:
 *
 *   erzeugeXBRL(u,a)    -> reine XBRL-Instanz <xbrli:xbrl> (zum Validieren,
 *                          z. B. mit Arelle gegen die amtliche Taxonomie)
 *   erzeugeEBilanz(u,a) -> XBRL eingebettet in den ELSTER-Container <EBilanz>
 *                          (Namespace rzf.fin-nrw.de/.../2016) - dies ist die
 *                          Form, die eine ERiC-fähige Software uebermittelt.
 *
 * Laeuft als UMD-Modul in Node (require) UND im Browser (<script>). Im Browser
 * stammen Taxonomie/Berechnung aus den zuvor geladenen <script>-Globals.
 *
 * Hinweise zur Übermittlung:
 *  - Mein ELSTER bietet KEIN E-Bilanz-Formular und keinen XBRL-Upload.
 *  - Die Übermittlung ans Finanzamt erfolgt technisch über ERiC
 *    (ELSTER Rich Client). Diese Datei erzeugt die Nutzdaten.
 *  - Vor Echtuebermittlung mit einem XBRL-Validator (Arelle) gegen die
 *    jeweilige amtliche Taxonomie prüfen.
 * ========================================================================= */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./taxonomie.js'), require('./berechnung.js'),
      require('./skr04.js'), require('./version.js'), require('./positionen.js'),
      require('./kontenabschluss.js'));
  } else {
    root.Xbrl = factory(root.Taxonomie, root.Berechnung, root.SKR04, root.Version,
      root.Positionen, root.Abschluss);
  }
})(typeof self !== 'undefined' ? self : this, function (Standard, Berechnung, SKR04, Version,
                                                      Positionen, Abschluss) {
  'use strict';

  var EBILANZ_NS = 'http://rzf.fin-nrw.de/RMS/EBilanz/2016/XMLSchema';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function betrag(n) { return (Math.round(Number(n) * 100) / 100).toFixed(2); }
  function nurZiffern(s) { return String(s || '').replace(/[^0-9]/g, ''); }
  function ohneTrenn(iso) { return String(iso || '').replace(/-/g, ''); }

  /* Kontennachweis: gruppiert die SKR04-Kontensalden eines Abschlusses nach
   * HGB-Bilanz-/GuV-Position. Grundlage sind die erfassten Buchungssätze;
   * ohne Buchhaltung (Direkteingabe) ist das Ergebnis leer.
   * eigeneKonten (optional, Unternehmensdaten.eigeneKonten): eigene Konten,
   * die nicht per SKR04.setEigene() registriert sind (Server), folgen ihrer
   * Vorlage — Ausweis und USt-Verrechnung wie im Browser.
   * Rückgabe: [{ position, label, konten: [{ nr, name, saldo }] }]. */
  function kontennachweis(abschluss, eigeneKonten) {
    var bu = (abschluss && abschluss.buchungen) || [];
    if (!bu.length || !SKR04) return [];
    var s = {};
    bu.forEach(function (b) {
      if (!b) return;
      if (b.soll)  { s[b.soll]  = s[b.soll]  || { soll: 0, haben: 0 }; s[b.soll].soll  += Berechnung.buchungsbetrag(b.betrag); }
      if (b.haben) { s[b.haben] = s[b.haben] || { soll: 0, haben: 0 }; s[b.haben].haben += Berechnung.buchungsbetrag(b.betrag); }
    });
    var grp = {};
    // Umsatzsteuer-/Vorsteuerkonten stehen dort, wo ihr verrechneter Saldo steht.
    var ust = Abschluss && Abschluss.ustNetto ? Abschluss.ustNetto(s, eigeneKonten) : undefined;
    var finde = eigeneKonten && SKR04.kontoFinderMit ? SKR04.kontoFinderMit(eigeneKonten) : SKR04.kontoFinden;
    Object.keys(s).forEach(function (nr) {
      var k = finde(nr);
      if (!k) return;                                  // z. B. EBK 9000 -> kein Ausweis
      var saldo = Math.round((s[nr].soll - s[nr].haben) * 100) / 100;
      if (Math.abs(saldo) < 0.005) return;
      // Bilanzkonten unter dem Posten, unter dem sie nach Umgliederung stehen
      // (z. B. Bank im Haben -> Verbindlichkeiten gegenüber Kreditinstituten).
      var aw = Abschluss && Abschluss.ausweis ? Abschluss.ausweis(k, saldo, ust) : null;
      var pos = (aw && aw.pos) || k.pos || k.kat || 'sonstige';
      (grp[pos] = grp[pos] || []).push({ nr: nr, name: k.name, saldo: saldo });
    });
    return Object.keys(grp).sort().map(function (pos) {
      return { position: pos, konten: grp[pos].sort(function (a, b) {
        return a.nr < b.nr ? -1 : (a.nr > b.nr ? 1 : 0); }) };
    });
  }

  /* Baut die reine XBRL-Instanz (<xbrli:xbrl> ... </xbrli:xbrl>).
   * Rueckgabe: { zeilen: [String], warnungen: [String], stichtag: 'YYYY-MM-DD' } */
  function xbrlInstanz(unternehmen, abschluss, options) {
    var Taxonomie = options ? Standard.forVersion(options.taxonomy) : Standard;
    var warn = [];
    var u = unternehmen || {};
    var r = Berechnung.berechne(abschluss);
    var istEB = abschluss.art === 'EROEFFNUNGSBILANZ';
    var reported = Object.create(null);
    var numeric = Object.create(null);
    var fiscal = options && options.fiscal;
    var assets = (options && options.assets) || [];
    var kn = options ? [] : kontennachweis(abschluss, u.eigeneKonten);

    var stichtag = abschluss.stichtag || u.gruendungsdatum || '';
    var gjVon = abschluss.gjVon || stichtag;
    var gjBis = abschluss.gjBis || stichtag;

    var steuernr = nurZiffern(u.steuernummer);
    var officeOnly = istEB && !steuernr && fiscal && fiscal.form.office;
    if (!steuernr && !officeOnly) {
      steuernr = '00000000000';
      warn.push('Keine Steuernummer hinterlegt - im context steht ein Platzhalter. ' +
                'Vor der Übermittlung die 13-stellige Steuernummer eintragen.');
    } else if (steuernr && steuernr.length !== 13) {
      warn.push('Die Steuernummer hat ' + steuernr.length + ' Ziffern. Die E-Bilanz erwartet ' +
                'das bundeseinheitliche 13-stellige ELSTER-Format.');
    }
    if (!stichtag) warn.push('Kein Bilanzstichtag gesetzt.');
    // Bilanz-/GuV-Werte entstehen per „Salden übernehmen" und veralten mit jeder
    // späteren Buchung. Veraltete Werte widersprechen dem Kontennachweis.
    if (!options && Abschluss && Abschluss.werteAbgleich) {
      var abg = Abschluss.werteAbgleich(abschluss, u.eigeneKonten);
      if (!abg.aktuell) {
        warn.push('Die Bilanz- und GuV-Werte stimmen nicht mit den Kontensalden der Buchungen ' +
          'überein (' + abg.abweichungen.length + ' Abweichung(en), z. B. ' +
          Abschluss.abweichungText(abg.abweichungen[0]) + '). Vor der Übermittlung in der ' +
          'Buchhaltung „Salden übernehmen".');
      }
    }

    var pre = Taxonomie.NS;
    var L = [];
    L.push('  <xbrli:xbrl' +
      ' xmlns:xbrli="' + pre.xbrli + '"' +
      ' xmlns:link="' + pre.link + '"' +
      ' xmlns:xlink="' + pre.xlink + '"' +
      ' xmlns:iso4217="' + pre.iso4217 + '"' +
      ' xmlns:xsi="' + pre.xsi + '"' +
      ' xmlns:de-gcd="' + pre['de-gcd'] + '"' +
      ' xmlns:de-gaap-ci="' + pre['de-gaap-ci'] + '">');

    /* Das MicroBilG-Einstiegsschema bindet nur die Rechen-/Darstellungsregeln der
     * verkürzten Kleinst-GuV (ismi.*) ein, nicht die reguläre GuV (is.*). Es
     * richtet sich daher nach dem GuV-Format, nicht nach der Größenklasse:
     * eine Kleinst-GmbH mit Gesamtkostenverfahren nutzt das reguläre Schema. */
    var microSchema = istEB ? abschluss.groessenklasse === 'KLEINST'
                            : abschluss.guvVerfahren === 'KLEINST';
    var gaapSchema = microSchema ? Taxonomie.SCHEMA.gaapMicro : Taxonomie.SCHEMA.gaap;
    L.push('    <link:schemaRef xlink:type="simple" xlink:href="' + esc(Taxonomie.SCHEMA.gcd) + '"/>');
    L.push('    <link:schemaRef xlink:type="simple" xlink:href="' + esc(gaapSchema) + '"/>');

    // BF4 identifies the office, not the company. Use the same company and
    // registered office throughout the instance when ST13 is not assigned.
    var scheme = officeOnly ? 'urn:openbilanz:firmensitz' : 'http://www.rzf-nrw.de/Steuernummer';
    var identity = officeOnly ? [u.name, u.strasse, fiscal.form.house, u.plz, u.ort].filter(Boolean).join(' ') : steuernr;
    function kontext(id, periodeXML, scenario) {
      L.push('    <xbrli:context id="' + id + '">');
      L.push('      <xbrli:entity><xbrli:identifier scheme="' + scheme + '">' +
             esc(identity) + '</xbrli:identifier></xbrli:entity>');
      L.push('      <xbrli:period>' + periodeXML + '</xbrli:period>');
      if (scenario) L.push('      <xbrli:scenario>' + scenario + '</xbrli:scenario>');
      L.push('    </xbrli:context>');
    }
    kontext('I', '<xbrli:instant>' + esc(stichtag) + '</xbrli:instant>');
    kontext('D', '<xbrli:startDate>' + esc(gjVon) + '</xbrli:startDate>' +
                 '<xbrli:endDate>' + esc(gjBis) + '</xbrli:endDate>');
    assets.forEach(function (column, index) {
      function member(dim, code) {
        return '<xbrldi:explicitMember xmlns:xbrldi="http://xbrl.org/2006/xbrldi" dimension="de-gaap-ci:' +
          dim + '">de-gaap-ci:' + esc(code) + '</xbrldi:explicitMember>';
      }
      kontext('BAL' + index, '<xbrli:startDate>' + esc(gjVon) + '</xbrli:startDate>' +
        '<xbrli:endDate>' + esc(gjBis) + '</xbrli:endDate>',
        member('dim_changes.nt.ass.gross', column.tag) +
        member('dim_taxTrans', fiscal.form.basis === 'HGBM' ? 'dim_comBal' : 'dim_taxBal'));
    });
    L.push('    <xbrli:unit id="EUR"><xbrli:measure>iso4217:EUR</xbrli:measure></xbrli:unit>');

    /* --- GCD-Modul: Stammdaten --- */
    function gcd(name, ctx, wert) {
      if (wert == null || wert === '') return;
      L.push('    <de-gcd:' + name + ' contextRef="' + ctx + '">' + esc(wert) + '</de-gcd:' + name + '>');
    }
    L.push('    <!-- GCD-Modul: Stammdaten -->');
    gcd('genInfo.company.id.name', 'D', u.name);
    gcd('genInfo.company.id.location.street', 'D', u.strasse);
    gcd('genInfo.company.id.location.zipCode', 'D', u.plz);
    gcd('genInfo.company.id.location.city', 'D', u.ort);
    gcd('genInfo.report.period.balSheetClosingDate', 'D', stichtag);
    gcd('genInfo.report.period.fiscalYearBegin', 'D', gjVon);
    gcd('genInfo.report.period.fiscalYearEnd', 'D', gjBis);
    gcd('genInfo.doc.id.generationDate', 'D', new Date().toISOString().slice(0, 10));
    if (options) {
      // Only emit codes from the fixed taxonomy, never element names from the input file.
      function nil(name) {
        L.push('      <de-gcd:' + name + ' contextRef="D" xsi:nil="true"/>');
      }
      function choice(parent, child, codes, required) {
        var prefix = parent + '.' + (child ? child + '.' : '');
        L.push('    <de-gcd:' + parent + '>');
        // B.14.1: the element itself selects the option. A NIL fact is not a selection.
        codes.forEach(function (code) {
          L.push('      <de-gcd:' + prefix + code + ' contextRef="D"/>');
        });
        (required || []).forEach(function (code) {
          if (codes.indexOf(code) === -1) nil(prefix + code);
        });
        L.push('    </de-gcd:' + parent + '>');
      }
      var parts = istEB ? ['EB'] : ['B', abschluss.guvVerfahren === 'KLEINST' ? 'GuVMicroBilG' : 'GuV'];
      if (options.balances.length) parts.push('KS');
      if (assets.length) parts.push('BAL');
      if (fiscal) {
        if (fiscal.changes.length) parts.push('STU');
        if (Object.keys(fiscal.bvv).length) parts.push('BVV');
        var idPrefix = 'genInfo.company.id.idNo.type.companyId.';
        var hasNumber = /^(?!0{13})[0-9]{13}$/.test(steuernr);
        L.push('    <de-gcd:genInfo.company.id.idNo>');
        if (hasNumber) gcd(idPrefix + 'ST13', 'D', steuernr);
        else nil(idPrefix + 'ST13');
        nil(idPrefix + 'STID');
        if (u.wirtschaftsidnr) gcd(idPrefix + 'STWID', 'D', u.wirtschaftsidnr);
        else nil(idPrefix + 'STWID');
        if (hasNumber) gcd(idPrefix + 'BF4', 'D', steuernr.slice(0, 4));
        else if (officeOnly) gcd(idPrefix + 'BF4', 'D', fiscal.form.office);
        else nil(idPrefix + 'BF4');
        L.push('    </de-gcd:genInfo.company.id.idNo>');
        // A.10.1: missing mandatory tuple data must be reported at field level.
        var holder = 'genInfo.company.id.shareholder';
        L.push('    <de-gcd:' + holder + '>');
        ['name', 'id', 'taxnumber', 'taxid', 'WID'].forEach(function (key) { nil(holder + '.' + key); });
        L.push('      <de-gcd:' + holder + '.legalStatus xsi:nil="true"/>');
        L.push('      <de-gcd:' + holder + '.ShareDivideKey>');
        nil(holder + '.ShareDivideKey.numerator');
        nil(holder + '.ShareDivideKey.denominator');
        L.push('      </de-gcd:' + holder + '.ShareDivideKey>');
        L.push('    </de-gcd:' + holder + '>');
        gcd('genInfo.company.id.location.houseNo', 'D', fiscal.form.house);
        gcd('genInfo.company.id.location.country', 'D', fiscal.form.country);
        if (!fiscal.form.country) L.push('    <de-gcd:genInfo.company.id.location.country contextRef="D" xsi:nil="true"/>');
        if (!fiscal.form.business) L.push('    <de-gcd:genInfo.company.id.business contextRef="D" xsi:nil="true"/>');
        gcd('genInfo.company.id.business', 'D', fiscal.form.business);
        choice('genInfo.report.id.specialAccountingStandard', '', ['K']);
        choice('genInfo.report.id.reportStatus', 'reportStatus', [fiscal.form.status]);
        choice('genInfo.report.id.revisionStatus', 'revisionStatus', [fiscal.form.revision]);
        choice('genInfo.report.id.consolidationRange', 'consolidationRange', ['EA']);
        // The supported balance sheet always reports annual income separately (P.A.V).
        gcd('genInfo.report.id.incomeStatementendswithBalProfit', 'D', 'false');
        choice('genInfo.company.id.incomeClassification', '', ['trade']);
        if (!fiscal.form.house) L.push('    <de-gcd:genInfo.company.id.location.houseNo contextRef="D" xsi:nil="true"/>');
        ['domesticBranchOfForeignCompany', 'entityWithTaxablePurposeBusiness'].forEach(function (name) {
          L.push('    <de-gcd:genInfo.company.id.' + name + ' xsi:nil="true"/>');
        });
        ['balSheetClosingDatePreviousYear','fiscalPreviousYearBegin','fiscalPreviousYearEnd'].forEach(function (name) {
          L.push('    <de-gcd:genInfo.report.period.' + name + ' contextRef="D" xsi:nil="true"/>');
        });
      }
      choice('genInfo.report.id.reportElement', 'reportElements', parts,
             ['B', 'BVV', 'EB', 'GuV', 'BAL', 'EV', 'STU', 'KS']);
      // Separate item in 6.9 only. Never assert a reason on behalf of the company.
      if (Taxonomie.VERSION === '6.9')
        nil('genInfo.report.id.reportElement.reportElements.transmissionNotYetPossible');
      choice('genInfo.report.id.statementType', 'statementType', [istEB ? 'EB' : 'E']);
      choice('genInfo.report.id.accountingStandard', 'accountingStandard', [fiscal ? fiscal.form.basis : 'HGBM']);
      // In both fiscal reference linkbases the label gGMBH is explicitly
      // excluded from filing. Preserve the registered name in company.id.name.
      var legal = { UG: 'UG', GmbH: 'GMBH', gGmbH: 'GMBH' };
      if (Object.hasOwn(legal, options.legal))
        choice('genInfo.company.id.legalStatus', 'legalStatus', [legal[options.legal]]);
      // Pflichtangabe GuV-Format: zulässig sind nur GKV und UKV (de-gcd-Guidance).
      // Die Kleinst-GuV (§ 275 Abs. 5 HGB) ist ein verkürztes Gesamtkostenverfahren.
      if (!istEB)
        choice('genInfo.report.id.incomeStatementFormat', 'incomeStatementFormat',
               [abschluss.guvVerfahren === 'UKV' ? 'UKV' : 'GKV']);
      else L.push('    <de-gcd:genInfo.report.id.incomeStatementFormat xsi:nil="true"/>');
      // No automatic hardship declaration. Account balances are real XBRL tuples.
      var accounts = options.balances.slice();
      if (fiscal && Taxonomie.VERSION === '6.10' && accounts.length) {
        // B.12.1: calculated leaf facts have no independent ledger account.
        if (!istEB && r.guv.jahresergebnis)
          accounts.push({tag: Taxonomie.bilanzElement('P.A.V'), amount: r.guv.jahresergebnis, calculated: true});
        if (r.bilanz.fehlbetrag > 0) {
          accounts.push({tag: Taxonomie.bilanzElement('F'), amount: r.bilanz.fehlbetrag, calculated: true});
          accounts.push({tag: Taxonomie.KAPITAL.fehlbetragPassiv, amount: r.bilanz.fehlbetrag, calculated: true});
        }
      }
      accounts.forEach(function (row) {
        var prefix = 'detailedInformation.accountbalances.';
        L.push('    <de-gaap-ci:detailedInformation.accountBalances>');
        function field(suffix, value) {
          var name = 'de-gaap-ci:' + prefix + suffix;
          if (value == null) return L.push('      <' + name + ' contextRef="D" xsi:nil="true"/>');
          L.push('      <' + name + ' contextRef="D">' + esc(value) + '</' + name + '>');
        }
        field('positionName', 'de-gaap-ci:' + row.tag);
        field('accountNumber', row.nr);
        field('accountDescription', row.name);
        fakt(prefix + 'amount', 'D', row.amount);
        if (Taxonomie.VERSION === '6.10') field('notPossible', row.calculated ? 'true' : 'false');
        L.push('    </de-gaap-ci:detailedInformation.accountBalances>');
      });
    } else {
      warn.push('GCD-Auswahlfelder (Rechtsform, Bilanzart, GuV-Format, Rechnungslegungs' +
                'standard) sind je nach ERiC-/Taxonomie-Version als Auswahlwerte zu ergaenzen.');
      if (!istEB) {
        // Elementname laut de-gcd-2025-04-01.xsd (Issue #4): ...reportElement.reportElements...
        gcd('genInfo.report.id.reportElement.reportElements.transmissionNotYetPossible', 'D',
          kn.length
            ? 'Zu den werthaltigen Positionen liegen unverdichtete Kontennachweise vor. ' +
              'Sie sind dieser Datei als Kontensalden-Aufstellung beigefügt; eine ' +
              'taxonomiekonforme Einzelfeld-Übermittlung der Kontennachweise erfolgt mit ' +
              'dieser Programmversion noch nicht.'
            : 'Der Abschluss wurde ohne kontengenaue Buchführung erstellt (Direkteingabe ' +
              'der Bilanz-/GuV-Positionen); unverdichtete Kontennachweise liegen nicht vor.');
        warn.push('Kontennachweis-Pflicht (§ 5b EStG i. d. F. JStG 2024): das Härtefall-Feld ' +
          '"transmissionNotYetPossible" wurde mit einer Erläuterung gesetzt.');
      }

    }

    /* --- GAAP-Modul: Bilanz (Stichtagswerte, context I) --- */
    function fakt(elem, ctx, wert) {
      if (fiscal && (ctx === 'I' || ctx === 'D')) {
        if (fiscal.form.basis !== 'HGBM' && options.forbidden.indexOf(elem) !== -1) return;
        if (Object.hasOwn(options.detail, elem)) wert = options.detail[elem];
        // B.14.2.3: zeroes generated by the position tree have no source
        // amount. Keep real zero balances, calculated totals and explicit inputs.
        if (wert === 0 && /^(bs|is|ismi)\./.test(elem) && !options.valued.has(elem))
          wert = null;
        reported[elem] = true;
        if (wert != null && isFinite(Number(wert))) numeric[elem] = true;
      }
      if (wert == null || isNaN(Number(wert))) {
        // NIL-Fakt ohne decimals/precision (XBRL 2.1 § 4.6.3)
        L.push('    <de-gaap-ci:' + elem + ' contextRef="' + ctx +
               '" unitRef="EUR" xsi:nil="true"/>');
      } else {
        L.push('    <de-gaap-ci:' + elem + ' contextRef="' + ctx +
               '" unitRef="EUR" decimals="2">' + betrag(wert) + '</de-gaap-ci:' + elem + '>');
      }
    }
    L.push('    <!-- GAAP-Modul: Bilanz -->');
    var emit = {};
    function bilanzFakt(posId, wert) {
      var el = Taxonomie.bilanzElement(posId);
      if (!el || emit['B:' + el]) return;
      emit['B:' + el] = true;
      fakt(el, 'I', wert);
    }
    /* Rechenregeln der Taxonomie: Ein Oberposten muss der Summe seiner gemeldeten
     * Unterposten entsprechen. Ist der Wert direkt auf dem Oberposten erfasst
     * (Buchhaltungsmodus bucht auf römische Ebene), wären die Unterposten 0 und
     * Arelle meldete calcInconsistency. Solche Unterposten gehen samt Teilbaum
     * als NIL hinaus - NIL-Fakten zählen in der Summenprüfung nicht mit
     * (XBRL 2.1 § 5.2.5.2), Mussfelder bleiben trotzdem übermittelt. */
    var offen = r.bilanz.eingefordertesKapitalOffen || 0;
    var nil = {};
    function markiereNil(knoten) {
      (knoten.kinder || []).forEach(function (k) { nil[k.id] = true; markiereNil(k); });
    }
    function pruefeSummen(knoten, werte) {
      knoten.forEach(function (k) {
        if (!k.kinder || !k.kinder.length || nil[k.id]) return pruefeSummen(k.kinder || [], werte);
        var s = 0;
        k.kinder.forEach(function (c) { if (Taxonomie.bilanzElement(c.id)) s += werte[c.id] || 0; });
        // § 272 Abs. 1 S. 3 HGB: eingeforderte offene Einlagen stecken in B.II und
        // werden als eigener Summand (receiv.other.unpaidCapital) gemeldet.
        if (k.id === 'B.II') s += offen;
        if (Math.abs((werte[k.id] || 0) - s) >= 0.005) {
          markiereNil(k);
          if (k.id === 'B.II') nil.UNPAID = true;
        }
        pruefeSummen(k.kinder, werte);
      });
    }
    pruefeSummen(Positionen.AKTIVA, r.bilanz.aktiva);
    pruefeSummen(Positionen.PASSIVA, r.bilanz.passiva);
    function bilanzWert(id, werte) { return nil[id] ? null : werte[id]; }

    /* § 268 Abs. 3 HGB: Ist das Eigenkapital negativ, steht der Fehlbetrag auf der
     * Aktivseite (bs.ass.deficitNotCoveredByCapital, Summand von bs.ass). Die
     * Rechenregel der Taxonomie (calculation-balanceSheet) führt auf der
     * Passivseite den gleichen Betrag als Summanden von bs.eqLiab.equity
     * (bs.eqLiab.equity.deficitNotCoveredByCapital). Damit ist das ausgewiesene
     * Eigenkapital 0 und bs.eqLiab = Passivsumme der Bilanz. */
    var fehlbetrag = r.bilanz.fehlbetrag || 0;
    var passivaX = {};
    Object.keys(r.bilanz.passiva).forEach(function (id) { passivaX[id] = r.bilanz.passiva[id]; });
    if (fehlbetrag > 0) passivaX['P.A'] = Berechnung.cent((passivaX['P.A'] || 0) + fehlbetrag);

    bilanzFakt('AKTIVA_SUMME', r.bilanz.summeAktiva);
    bilanzFakt('PASSIVA_SUMME', r.bilanz.summePassiva);
    Object.keys(r.bilanz.aktiva).forEach(function (id) {
      bilanzFakt(id, bilanzWert(id, r.bilanz.aktiva));
    });
    Object.keys(passivaX).forEach(function (id) {
      bilanzFakt(id, bilanzWert(id, passivaX));
    });
    if (fehlbetrag > 0) fakt(Taxonomie.KAPITAL.fehlbetragPassiv, 'I', nil['P.A'] ? null : fehlbetrag);
    if (offen > 0) fakt(Taxonomie.KAPITAL.eingefordertOffen, 'I', nil.UNPAID ? null : offen);

    var kap = r.bilanz.kapital;
    /* Rechenregel: bs.eqLiab.equity.subscribed = subscribed.corp (Nennbetrag)
     * - subscribed.unpaidCap (nicht eingeforderte ausstehende Einlagen). Ohne
     * den Nennbetrag wäre das gezeichnete Kapital nur -unpaidCap (calcInconsistency). */
    fakt(Taxonomie.KAPITAL.gezeichnet, 'I', kap.gezeichnet);
    fakt(Taxonomie.KAPITAL.eingefordertesKapital, 'I', kap.eingefordertesKapital);
    if (kap.nichtEingefordert > 0 || (fiscal && options.valued.has(Taxonomie.KAPITAL.nichtEingefordert)))
      fakt(Taxonomie.KAPITAL.nichtEingefordert, 'I', kap.nichtEingefordert);

    /* --- GAAP-Modul: GuV (Zeitraumwerte, context D) --- */
    if (!istEB && r.guv.schema) {
      L.push('    <!-- GAAP-Modul: Gewinn- und Verlustrechnung -->');
      var emitG = {};
      Taxonomie.guvFakten(r.guv.verfahren, r.guv.schema, r.guv.werte).forEach(function (f) {
        if (emitG[f.el]) return;
        emitG[f.el] = true;
        fakt(f.el, 'D', f.wert);
      });
    }

    /* --- Kontennachweis (unverdichtete Kontensalden, § 5b EStG / JStG 2024) --- */
    if (kn.length) {
      L.push('    <!-- Kontennachweis: unverdichtete Kontensalden nach SKR04, je');
      L.push('         werthaltiger HGB-Position die zugrunde liegenden Konten. -->');
      kn.forEach(function (g) {
        L.push('    <!-- Position ' + g.position + ' -->');
        g.konten.forEach(function (k) {
          L.push('    <!-- Konto ' + k.nr + ' ' +
            esc(k.name).replace(/--+/g, '-') + ' = ' + betrag(k.saldo) + ' EUR -->');
        });
      });
    }

    if (fiscal) {
      Object.keys(options.detail).forEach(function (key) {
        if (!reported[key]) fakt(key, key.indexOf('bs.') === 0 ? 'I' : 'D', options.detail[key]);
      });
      if (fiscal.form.status === 'E') options.mandatory.forEach(function (key) {
        if (!reported[key]) fakt(key, key.indexOf('bs.') === 0 ? 'I' : 'D', null);
      });
      // Follow each edge once, even for nested NIL positions (B.14.10).
      var pending = Object.keys(reported);
      for (var j = 0; j < pending.length; j++) {
        (options.parents.get(pending[j]) || []).forEach(function (parent) {
          if (reported[parent]) return;
          fakt(parent, parent.indexOf('bs.') === 0 ? 'I' : 'D', null);
          if (reported[parent]) pending.push(parent);
        });
      }
      accounts.forEach(function (row) {
        if (!numeric[row.tag])
          throw new Error('Kontennachweis ohne werthaltige Position: ' + row.tag);
      });
      Object.keys(fiscal.bvv).forEach(function (key) { fakt(key, 'D', fiscal.bvv[key]); });
      assets.forEach(function (column, index) {
        Object.keys(column.values).forEach(function (key) {
          fakt(key, 'BAL' + index, column.values[key]);
        });
      });
      if (fiscal.transfers.length) {
        var prefix = 'hbst.transfer.';
        function adjustment(side, tag, amount) {
          var name = prefix + side;
          L.push('    <de-gaap-ci:' + name + '>');
          L.push('      <de-gaap-ci:' + name + '.name contextRef="D">de-gaap-ci:' +
            esc(tag) + '</de-gaap-ci:' + name + '.name>');
          fakt(name + '.changeValueActualPeriod', 'D', amount);
          L.push('    </de-gaap-ci:' + name + '>');
        }
        L.push('    <de-gaap-ci:hbst.transfer>');
        L.push('    <de-gaap-ci:hbst.transfer.kind><de-gaap-ci:hbst.transfer.kind.changeValue contextRef="D"/></de-gaap-ci:hbst.transfer.kind>');
        // The tuple is an xs:sequence. Account details can be added after the
        // income totals and must still follow their own balance-sheet side.
        ['bsAss', 'bsEqLiab', 'isChangeNetIncome'].forEach(function (side) {
          fiscal.transfers.forEach(function (row) {
            if (row.side === side) adjustment(side, row.tag, row.value);
          });
        });
        L.push('    </de-gaap-ci:hbst.transfer>');
      }
    }
    L.push('  </xbrli:xbrl>');
    return { zeilen: L, warnungen: warn, stichtag: stichtag, taxonomy: Taxonomie };
  }

  /* Reine XBRL-Instanz (standalone, validierbar). */
  function erzeugeXBRL(unternehmen, abschluss, options) {
    var inst = xbrlInstanz(unternehmen, abschluss, options);
    var xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!-- E-Bilanz XBRL-Instanz, Kerntaxonomie ' + inst.taxonomy.VERSION +
      ' (Stand ' + inst.taxonomy.STAND + ')\n' +
      '     erzeugt mit ' + (options ? 'OpenBilanz v' + String(options.version).replace(/[^0-9.]/g, '') + ' Entwurf' : Version.signatur()) + ' am ' +
      new Date().toISOString().slice(0, 10) + ' -->\n' +
      inst.zeilen.map(function (line) { return line.replace(/^  /, ''); }).join('\n');
    return { xml: xml, warnungen: inst.warnungen };
  }

  /* XBRL eingebettet in den ELSTER-EBilanz-Container (Übermittlungsform). */
  function erzeugeEBilanz(unternehmen, abschluss, options) {
    var inst = xbrlInstanz(unternehmen, abschluss, options);
    var xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!-- E-Bilanz im ELSTER-EBilanz-Container, Kerntaxonomie ' + inst.taxonomy.VERSION + '\n' +
      '     erzeugt mit ' + (options ? 'OpenBilanz v' + String(options.version).replace(/[^0-9.]/g, '') + ' Entwurf' : Version.signatur()) + ' am ' +
      new Date().toISOString().slice(0, 10) + (options ? ' - Keine Übermittlung.' : ' - Übermittlung über ERiC.') + ' -->\n' +
      '<EBilanz xmlns="' + EBILANZ_NS + '" version="000002">\n' +
      '  <stichtag>' + esc(ohneTrenn(inst.stichtag)) + '</stichtag>\n' +
      inst.zeilen.join('\n') + '\n' +
      '</EBilanz>\n';
    return { xml: xml, warnungen: inst.warnungen };
  }

  return { erzeugeXBRL: erzeugeXBRL, erzeugeEBilanz: erzeugeEBilanz,
           kontennachweis: kontennachweis };
});
