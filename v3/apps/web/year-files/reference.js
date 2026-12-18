/* ===========================================================================
 * BUCHUNGSHILFE  -  erklaerte Standardfaelle mit konkreten Buchungssaetzen
 * ========================================================================= */

/* Faktisches Zuordnungs-Label eines SKR04-Kontos (Bilanzseite/-posten bzw.
 * GuV-Kategorie) — genutzt vom Glossar UND der Konten-Suche der Buchungshilfe. */
function kontoZuordnungLabel(k) {
  if (k.seite === 'EBK') return 'Eröffnungsbilanzkonto (Verrechnungskonto)';
  if (k.seite === 'AKTIV' || k.seite === 'PASSIV') {
    return 'Bilanz ' + (k.seite === 'AKTIV' ? 'Aktiva' : 'Passiva') +
      (k.pos ? ' · Posten ' + k.pos : '') + ' (§ 266 HGB)';
  }
  var kat = SKR04.KAT_GUV[k.kat];
  return 'GuV · ' + (kat && kat.label ? kat.label : k.kat) + ' (§ 275 HGB)';
}

/* Treffer-HTML der SKR04-Konten-Suche (Glossar-Logik aus skr04-glossar.js). */
function kontenSucheHtml(q, max) {
  var hatGlossar = typeof SKR04Glossar !== 'undefined';
  if (!hatGlossar) return '';
  var res = SKR04Glossar.suche(SKR04.alleKonten(), q, max);
  if (!res.treffer.length) {
    return '<div class="karte-hint" style="margin-top:8px">Kein Konto gefunden — ' +
      'Suche nach Nummer (z. B. 4338), Name oder Stichwort (z. B. „Miete“).</div>';
  }
  var h = '<div class="karte-hint" style="margin-top:8px">' + res.gesamt +
    ' Konto/Konten gefunden' + (res.gesamt > res.treffer.length
      ? ' — die ersten ' + res.treffer.length + ' angezeigt, Suche verfeinern' : '') +
    '</div>';
  res.treffer.forEach(function (k) {
    var erkl = SKR04Glossar.erklaerung(k.nr);
    h += '<div style="margin-top:9px"><b class="mono">' + esc(k.nr) + '</b> &nbsp;<b>' +
      esc(k.name) + '</b>' +
      '<div class="karte-hint">' + esc(kontoZuordnungLabel(k)) +
      (erkl ? '<br>' + esc(erkl) : '') + '</div></div>';
  });
  return h;
}

function renderHilfe(m) {
  /* Kontonummer in den Buchungssatz-Tabellen anklickbar machen (nur reine
   * Nummern; Platzhalter wie "Sachkonto" bleiben Text). */
  function kontoZelle(s) {
    return /^\d{3,6}$/.test(String(s))
      ? '<span class="konto-klick" data-konto="' + s +
        '" title="Konto nachschlagen">' + s + '</span>'
      : esc(String(s));
  }
  /* Karte mit erklaerendem Text und optionaler Buchungssatz-Tabelle.
   * saetze: Array von [Soll-Konto, Haben-Konto, Geschaeftsvorfall]. */
  function fall(titel, text, saetze) {
    var h = '<div class="karte"><h2>' + titel + '</h2>';
    if (text) h += '<div class="karte-hint" style="margin-bottom:10px">' + text + '</div>';
    if (saetze && saetze.length) {
      h += '<table class="liste"><thead><tr><th>Soll</th><th>Haben</th>' +
        '<th>Geschäftsvorfall</th></tr></thead><tbody>';
      saetze.forEach(function (s) {
        h += '<tr><td class="mono">' + kontoZelle(s[0]) + '</td><td class="mono">' +
          kontoZelle(s[1]) + '</td><td>' + s[2] + '</td></tr>';
      });
      h += '</tbody></table>';
    }
    return h + '</div>';
  }

  var html = '<div class="kopf"><h1>Buchungshilfe &amp; Standardfälle</h1>' +
    '<p>Wie typische Geschäftsvorfälle einer GmbH gebucht werden — mit konkreten ' +
    'Buchungssätzen nach dem Kontenrahmen SKR04.</p></div>';

  html += '<div class="box box-info"><b>Grundprinzip</b>Jede Buchung hat ein Soll- und ' +
    'ein Haben-Konto und denselben Betrag auf beiden Seiten. In der Buchhaltung erzeugt ' +
    '„Salden in Bilanz/GuV übernehmen“ aus den Kontensalden automatisch Bilanz und GuV. ' +
    'Eine HGB-Bilanzposition (z. B. „Sachanlagen“) bündelt dabei mehrere Konten.</div>';

  /* Konten-Glossar direkt in der Buchungshilfe: jede Kontonummer in den
   * Beispielen ist anklickbar, zusätzlich freie Suche über den ganzen SKR04. */
  html += '<div class="karte" id="hilfeKontoKarte"><h2>Konto nachschlagen</h2>' +
    '<div class="karte-hint">Jede <span class="konto-klick">Kontonummer</span> in den ' +
    'Beispielen unten ist anklickbar — oder hier direkt suchen: Nummer, Name oder ' +
    'Stichwort; durchsucht den gesamten SKR04 samt Konten-Erklärungen.</div>' +
    feldWrap('Suche', 'z. B. 4338, „Verkaufsprovisionen“ oder „Miete“',
      '<input id="hilfeKontoSuche" placeholder="Konto-Nr., Name oder Stichwort">') +
    '<div id="hilfeKontoTreffer"></div></div>';

  html += fall('1. GmbH-Gründung &amp; Eröffnungsbilanz',
    'Die <b>Eröffnungsbilanz</b> wird direkt erfasst — sie hat kein Buchungsjournal. ' +
    'Standardfall: 25.000 € Stammkapital gezeichnet, 12.500 € auf die Bank eingezahlt, ' +
    'die zweite Hälfte noch ausstehend und nicht eingefordert. Im Kapitalblock: ' +
    '<i>Gezeichnetes Kapital</i> 25.000, <i>davon eingezahlt</i> 12.500, <i>davon ' +
    'eingefordert, aber unbezahlt</i> 0. Unter Aktiva <i>B.IV Kassenbestand/Bank</i> ' +
    '12.500. Die nicht eingeforderten 12.500 € werden offen vom gezeichneten Kapital ' +
    'abgesetzt (Nettomethode, § 272 Abs. 1 HGB) — die Bilanzsumme beträgt 12.500 €.',
    null);

  html += fall('2. Eröffnungsbuchungen — Saldenvortrag ins neue Jahr',
    'Eine Jahresabschluss-Buchhaltung beginnt nicht bei null: die Bestände der ' +
    'Eröffnungsbilanz (bzw. des Vorjahres) werden zu Jahresbeginn als Eröffnungs' +
    'buchungen gegen das Eröffnungsbilanzkonto <b>9000</b> übernommen. In der ' +
    'Buchhaltung macht das die Karte „Anfangsbestände“ automatisch — inklusive ' +
    'Vorjahresergebnis (auf 2970/2978) und nicht eingeforderter ausstehender ' +
    'Einlagen (auf 2910). Nach vollständigem Vortrag geht das Konto 9000 auf ' +
    'null auf. Schema:',
    [['Sachkonto', '9000', 'jeder Aktiv-Bestand (Bank, Anlagen, Forderungen …)'],
     ['9000', 'Sachkonto', 'jeder Passiv-Bestand (Verbindlichkeiten, Rückstellungen …)'],
     ['9000', '2900', 'gezeichnetes Kapital (Nennbetrag) ins neue Jahr'],
     ['2910', '9000', 'nicht eingeforderte ausstehende Einlagen (§ 272 Abs. 1 HGB)'],
     ['9000', '2970', 'Jahresüberschuss des Vorjahres als Gewinnvortrag'],
     ['2978', '9000', 'Jahresfehlbetrag des Vorjahres als Verlustvortrag'],
     ['1800', '9000', 'Beispiel: Bankguthaben 12.500 € ins neue Jahr']]);

  html += fall('3. Anlagevermögen &amp; Abschreibung',
    'Anlagegüter werden beim Kauf aktiviert und über die Nutzungsdauer abgeschrieben ' +
    '(AfA). Geringwertige Wirtschaftsgüter (GWG) dürfen sofort abgeschrieben werden.',
    [['0650', '1800', 'Büroeinrichtung gekauft, per Bank bezahlt'],
     ['0440', '1800', 'Maschine gekauft, per Bank bezahlt'],
     ['0670', '1800', 'geringwertiges Wirtschaftsgut (GWG) gekauft'],
     ['6260', '0670', 'GWG sofort abgeschrieben'],
     ['6220', '0650', 'jährliche Abschreibung (AfA) auf die Büroeinrichtung'],
     ['6221', '0240', 'jährliche Abschreibung auf ein Gebäude']]);

  html += '<div class="box box-info"><b>Aktivieren oder sofort als Aufwand?</b>' +
    'Anschaffungen über 800 € netto werden als Anlagevermögen aktiviert und über die ' +
    'Nutzungsdauer abgeschrieben. Bis 800 € netto sind es geringwertige Wirtschaftsgüter ' +
    '(GWG) und dürfen sofort abgeschrieben werden. Für Computerhardware und Software ' +
    'lässt die Finanzverwaltung eine Nutzungsdauer von einem Jahr zu (BMF-Schreiben vom ' +
    '22.02.2022) — wirtschaftlich also ebenfalls Sofortabschreibung. Laufende Kosten ' +
    '(Mobilfunk, Hosting, Abos) sind dagegen immer sofort Aufwand.</div>';

  html += fall('4. Digitale Betriebsmittel &amp; IT-Kosten',
    'Hardware, Software, Websites und laufende IT-Dienste — die häufigsten Fälle einer ' +
    'modernen GmbH. Der vereinfachte Kontenrahmen hat kein eigenes „EDV-Kosten“-Konto; ' +
    'laufende IT-Kosten laufen daher über „Telefon und Internet“ (6805) bzw. „sonstige ' +
    'betriebliche Aufwendungen“ (6300).',
    [['0650', '1800', 'PC, Mac oder Notebook gekauft (über 800 € netto, aktiviert)'],
     ['6220', '0650', 'Computer-Hardware abgeschrieben (Nutzungsdauer 1 Jahr möglich)'],
     ['0670', '1800', 'Smartphone/Handy bis 800 € netto gekauft (GWG)'],
     ['6260', '0670', 'GWG (Handy) sofort abgeschrieben'],
     ['0135', '1800', 'Software / Lizenz gekauft (aktiviert)'],
     ['6200', '0135', 'gekaufte Software abgeschrieben'],
     ['0135', '1800', 'Website von einer Agentur erstellen lassen (aktiviert)'],
     ['6200', '0135', 'Website abgeschrieben (Nutzungsdauer i. d. R. 3 Jahre)'],
     ['6805', '1800', 'Mobilfunk-/Telefonrechnung (laufend)'],
     ['6805', '1800', 'Internetanschluss (laufend)'],
     ['6300', '1800', 'Server-/Hosting-Gebühr (laufend)'],
     ['6300', '1800', 'Domain-Jahresgebühr (laufend)'],
     ['6300', '1800', 'Software-Abo / SaaS / Cloud-Dienst (laufend)'],
     ['6300', '3300', 'IT-Dienstleistung auf Rechnung (z. B. Programmierung)']]);

  html += fall('5. Laufende Einnahmen und Ausgaben',
    'Typische Geschäftsvorfälle des Jahres. Wird eine Rechnung nicht sofort bezahlt, ' +
    'läuft die Gegenbuchung über eine Forderung (1200) bzw. Verbindlichkeit (3300).',
    [['1800', '4400', 'Umsatzerlös erhalten — Nettobetrag (19 % USt)'],
     ['1800', '3806', 'darauf entfallende Umsatzsteuer 19 %'],
     ['1200', '4400', 'Leistung auf Rechnung erbracht (noch offen)'],
     ['1800', '1200', 'Kundenrechnung wird später bezahlt'],
     ['6310', '1800', 'Miete für Geschäftsräume gezahlt'],
     ['6020', '1800', 'Gehälter gezahlt'],
     ['6110', '1800', 'Sozialversicherungsbeiträge gezahlt'],
     ['6400', '1800', 'Versicherungsbeitrag gezahlt'],
     ['6825', '1800', 'Rechts- und Beratungskosten (Anwalt, Steuerberater)'],
     ['6650', '1800', 'Reisekosten gezahlt'],
     ['6855', '1800', 'Bankgebühren, Kontoführung, Depotgebühren (Nebenkosten Geldverkehr)'],
     ['6300', '3300', 'Lieferantenrechnung erhalten (noch offen)'],
     ['3300', '1800', 'Lieferantenrechnung bezahlt'],
     ['1800', '7100', 'Zinsen von der Bank erhalten'],
     ['7600', '1800', 'Körperschaftsteuer-Vorauszahlung ans Finanzamt']]);

  html += '<div class="box box-info"><b>Umsatzsteuer</b>Das Buchungsformular hat ein ' +
    'Soll- und ein Haben-Konto. Eine Rechnung mit Umsatzsteuer wird daher in zwei ' +
    'Buchungen erfasst: Nettoerlös auf das Erlöskonto (4400/4300), die Umsatzsteuer ' +
    'getrennt auf das USt-Konto (3806/3801). Bei Eingangsrechnungen analog mit ' +
    'Vorsteuer (1406/1401).</div>';

  html += '<div class="box box-info"><b>Wertpapiere: Umlauf- oder Anlagevermögen?</b>' +
    'Wertpapiere, die eine GmbH kurzfristig handelt, gehören ins <b>Umlaufvermögen</b> ' +
    '(Konto 1510, Bilanzposten B.III). Dort gilt das strenge Niederstwertprinzip ' +
    '(§ 253 Abs. 4 HGB): Sinkt der Kurs zum Bilanzstichtag unter die Anschaffungskosten, ' +
    'ist zwingend abzuschreiben. Dauerhaft gehaltene Beteiligungen sind dagegen ' +
    '<b>Finanzanlagen</b> (Konto 0820, Bilanzposten A.III). Die steuerliche Behandlung ' +
    'von Veräußerungsgewinnen und Dividenden (§ 8b KStG) bildet die Steuerschätzung ab.</div>';

  html += fall('6. Wertpapiergeschäfte (Trading- / vermögensverwaltende GmbH)',
    'Kauf, Verkauf und Bewertung von Wertpapieren des Umlaufvermögens. Gewinn oder ' +
    'Verlust eines Verkaufs ist die Differenz zwischen Verkaufserlös und Buchwert — er ' +
    'wird über ein eigenes Ertrags- (4906) bzw. Aufwandskonto (6905) erfasst. Ein ' +
    'Verkauf wird in zwei Buchungen abgebildet: zuerst der Erlös bis zur Höhe des ' +
    'Buchwerts, dann getrennt der realisierte Gewinn bzw. Verlust.',
    [['1510', '1800', 'Wertpapiere gekauft — Anschaffungskosten inkl. Spesen, per Bank bezahlt'],
     ['1800', '1510', 'Wertpapiere verkauft — Erlös bis zur Höhe des Buchwerts'],
     ['1800', '4906', 'realisierter Kursgewinn — Verkaufserlös über dem Buchwert'],
     ['6905', '1510', 'realisierter Kursverlust — Buchwert über dem Verkaufserlös'],
     ['7210', '1510', 'Abwertung zum Stichtag — Kurswert unter Anschaffungskosten (§ 253 Abs. 4 HGB)'],
     ['1800', '7000', 'Dividende / Beteiligungsertrag gutgeschrieben'],
     ['1800', '7100', 'Zinserträge (Anleihen, Tages- oder Festgeld)'],
     ['6855', '1800', 'Depot-, Order- oder sonstige Bankgebühren (Nebenkosten Geldverkehr)']]);

  html += fall('6a. Stillhaltergeschäfte und Optionsprämien',
    'Beim Stillhaltergeschäft (Verkauf einer Option) vereinnahmt die GmbH die Prämie ' +
    'sofort. Realisiert wird das Ergebnis erst bei Ausübung, Glattstellung oder Verfall ' +
    '— bis dahin ist ein <b>schwebendes Geschäft</b> entstanden. Droht am Bilanzstichtag ' +
    'ein Verlust (innerer Wert der Option übersteigt die vereinnahmte Prämie), ist eine ' +
    '<b>Drohverlustrückstellung</b> nach § 249 Abs. 1 HGB zu bilden (Standardkonto ' +
    'SKR04: 3070 Sonstige Rückstellungen). Steuerlich relevant: § 15 Abs. 4 Satz 3 EStG ' +
    'beschränkt Verluste aus Stillhaltergeschäften nur auf Termingeschäfte — für ' +
    'Optionsprämien gilt die volle Verrechnung. Praxis-Tipp: Vereinnahmte Prämien und ' +
    'Glattstellungsverluste in eigenen Unterkonten zu 4830/6300 führen (Eigene-Konten-' +
    'Verwaltung in den Stammdaten), damit der Steuerberater sie sofort findet.',
    [['1800', '4830', 'Optionsprämie als Stillhalter vereinnahmt (per Bank, Sonst. betr. Erträge)'],
     ['6300', '1800', 'Glattstellung mit Verlust — Differenz Prämie ./. Rückkaufpreis'],
     ['1800', '6300', 'Verfall der Option zugunsten des Stillhalters — Storno der Aufwandsbuchung entfällt; die Prämie bleibt Ertrag'],
     ['6300', '3070', 'Drohverlustrückstellung am Stichtag (§ 249 Abs. 1 HGB, sonstige Rückstellungen)'],
     ['3070', '6300', 'Auflösung der Drohverlustrückstellung im Folgejahr bei Glattstellung']]);

  html += fall('6b. Fremdwährung und Stichtagsbewertung (§ 256a HGB)',
    'Fremdwährungsbestände (USD-Depot, GBP-Forderung, CHF-Darlehen) werden am ' +
    'Bilanzstichtag bewertet — und zwar abhängig von der <b>Restlaufzeit</b>:<br>' +
    '<b>≤ 1 Jahr (§ 256a Satz 2 HGB):</b> zwingend zum Devisenkassamittelkurs am ' +
    'Stichtag — auch nach oben. Realisations- und Imparitätsprinzip sind hier ' +
    'außer Kraft.<br>' +
    '<b>> 1 Jahr:</b> es gelten die allgemeinen Bewertungsprinzipien — Vermögen ' +
    'nach Niederstwertprinzip (nur abwerten), Schulden nach Höchstwertprinzip ' +
    '(nur aufwerten).<br>' +
    'Der eingebaute Helper rechnet das korrekt vor; die Buchung erfolgt manuell ' +
    'als Sammelbuchung am Stichtag. Optionsprämien aus Fremdwährungsdepots ' +
    'durchlaufen separat den Stillhalter-Workflow (Abschnitt 6a).',
    [['1800', '4830', 'kurzfristige Forderung: Aufwertung am Stichtag (Sonst. betr. Ertrag)'],
     ['6300', '1800', 'kurzfristige Forderung: Abwertung am Stichtag (Sonst. betr. Aufwand)'],
     ['6300', '1510', 'langfristige Wertpapiere: Abwertung Niederstwert (§ 253 HGB)'],
     ['6300', '3150', 'langfristige Verbindlichkeit: Aufwertung Höchstwert (§ 252 HGB)']]);

  html += '<div class="box box-info"><b>Praxis</b>Für Erträge und Aufwendungen ' +
    'aus Währungsumrechnung sind im DATEV-SKR04 üblicherweise eigene Unterkonten ' +
    'angelegt (z. B. „4838 Erträge aus Währungsumrechnung" und „6886 Aufwendungen ' +
    'aus Währungsumrechnung"). OpenBilanz nutzt die Sammelposten 4830 / 6300 — bei ' +
    'Bedarf in <b>Stammdaten → Eigene Konten</b> ein passendes Unterkonto anlegen ' +
    'und in den Buchungen verwenden.</div>';

  html += fall('6c. Termingeschäfte (Futures, CFDs)',
    'Termingeschäfte werden über die laufende Variation Margin abgerechnet — der ' +
    'Broker bucht Tag für Tag Gewinne und Verluste gegen das Margin-Konto. Bilanz' +
    'wirksam wird das Ergebnis erst bei <b>Glattstellung</b>; bis dahin entsteht ' +
    'ein schwebendes Geschäft. Bei einer Trading-GmbH läuft die laufende Variation ' +
    'Margin über ein eigenes <b>Verrechnungskonto</b> (Vorschlag: 1361 als ' +
    'Sonstige Vermögensgegenstände); beim Stichtag wird der offene Saldo ' +
    'analysiert und ggf. eine Drohverlustrückstellung (3070, vgl. 6a) gebildet.<br>' +
    '<b>Steuerlich wichtig:</b> § 15 Abs. 4 Satz 3 EStG beschränkt Verluste aus ' +
    'Termingeschäften — sie sind nur mit gleichartigen Gewinnen verrechenbar. Die ' +
    'Steuerschätzung in OpenBilanz bildet diese Beschränkung nicht automatisch ab; ' +
    'ein Hinweis im Anhang ist empfehlenswert.',
    [['1361', '1800', 'Margin-Einzahlung an den Broker'],
     ['1361', '4906', 'tägliche Variation Margin: realisierter Gewinn'],
     ['6905', '1361', 'tägliche Variation Margin: realisierter Verlust'],
     ['1800', '1361', 'Margin-Rückzahlung bei Glattstellung der Position'],
     ['6300', '3070', 'Drohverlustrückstellung am Stichtag (offener Verlust droht)']]);

  html += fall('6d. Bitcoin-Mining — eigener Strom &amp; Strom vom Gesellschafter',
    'Mining durch eine GmbH ist stets gewerblich; geminte Coins sind Betriebs' +
    'vermögen und gehen zum <b>Marktkurs im Zugangszeitpunkt</b> als Betriebs' +
    'einnahme zu (BMF-Schreiben vom 06.03.2025 zu Kryptowerten; Tageskurs eines ' +
    'marktgängigen Kursportals dokumentieren). Den Bestand am besten auf einem ' +
    'eigenen Unterkonto zu 1300 „Sonstige Vermögensgegenstände“ führen ' +
    '(Stammdaten → Eigene Konten); handelsrechtlich ist auch ein vorsichtigerer ' +
    'Ansatz zu Herstellungskosten vertretbar — im Zweifel fachlichen Rat einholen.<br>' +
    '<b>Umsatzsteuer:</b> Block-Rewards und Transaktionsgebühren sind mangels ' +
    'identifizierbarem Leistungsempfänger <b>nicht steuerbar</b> (BMF vom ' +
    '27.02.2018); der spätere Umtausch in Euro ist steuerfrei nach § 4 Nr. 8 ' +
    'Buchst. b UStG (EuGH „Hedqvist“). Folge: Vorsteuer aus Strom und Hardware ' +
    'ist beim reinen Mining regelmäßig <b>nicht abziehbar</b> (§ 15 UStG).<br>' +
    '<b>Eigener Strom</b> (z. B. aus der eigenen PV-Anlage, Abschnitt 6e): kein ' +
    'gesonderter Buchungssatz — die Kosten stecken bereits in AfA und Betriebs' +
    'kosten der Anlage; einen „Innenumsatz“ gibt es nicht.<br>' +
    '<b>Strom von einer Privatperson</b> (typisch: das Rig steht beim Gesell' +
    'schafter): nur mit <b>im Voraus</b> geschlossener, schriftlicher und fremd' +
    'üblicher Vereinbarung — kWh-genau per Zwischenzähler, marktüblicher Preis. ' +
    'Beim beherrschenden Gesellschafter gilt das Rückwirkungsverbot; ohne saubere ' +
    'Abrechnung droht eine verdeckte Gewinnausschüttung (§ 8 Abs. 3 KStG). Die ' +
    'Privatperson rechnet ohne USt-Ausweis ab (i. d. R. Kleinunternehmer, § 19 ' +
    'UStG); wer nachhaltig gegen Entgelt liefert, wird selbst Unternehmer im ' +
    'Sinne des UStG.<br>' +
    '<b>Keine Haltefrist-Steuerfreiheit:</b> die 1-Jahres-Frist des § 23 EStG ' +
    'gilt nur für Privatpersonen — bei der GmbH unterliegen alle Veräußerungs' +
    'gewinne voll der KSt und GewSt.',
    [['0400', '1800', 'Mining-Hardware gekauft (aktiviert; AfA über die Nutzungsdauer)'],
     ['6220', '0400', 'AfA Mining-Hardware (1-Jahres-Regel für Computerhardware nicht gesichert — vgl. Abschnitt 4)'],
     ['1300', '4830', 'geminte Coins zum Tageskurs des Zugangs (Ertrag, nicht umsatzsteuerbar)'],
     ['6325', '3500', 'Stromabrechnung des Gesellschafters (Zwischenzähler, fremdüblicher Preis)'],
     ['3500', '1800', 'Stromabrechnung an den Gesellschafter ausgezahlt'],
     ['1800', '1300', 'Coins verkauft — Erlös bis zur Höhe des Buchwerts (steuerfrei § 4 Nr. 8b UStG)'],
     ['1800', '4906', 'Kursgewinn über dem Buchwert beim Verkauf'],
     ['6905', '1300', 'Kursverlust unter dem Buchwert beim Verkauf'],
     ['6300', '1300', 'Abwertung zum Stichtag (strenges Niederstwertprinzip, § 253 Abs. 4 HGB)']]);

  html += fall('6e. Stromverkauf &amp; PV-Einspeisung',
    'Liefert die GmbH Strom — Einspeisung ins Netz, Verkauf an Mieter oder ' +
    'Dritte —, ist das eine gewöhnliche Lieferung zu <b>19 % USt</b>. Der ' +
    'Nullsteuersatz des § 12 Abs. 3 UStG gilt nur für Kauf und Installation der ' +
    'PV-<i>Anlage</i>, nicht für den gelieferten Strom. Die EEG-Einspeise' +
    'vergütung des Netzbetreibers ist Entgelt (19 % bei Regelbesteuerung) und ' +
    'kommt meist als Gutschrift; die <b>Marktprämie</b> aus der Direktvermarktung ' +
    'ist dagegen ein echter, nicht steuerbarer Zuschuss (BMF vom 31.03.2025).<br>' +
    '<b>Eigenverbrauch</b> durch die GmbH selbst (z. B. fürs Mining, Abschnitt ' +
    '6d): kein Buchungssatz, kein Leistungsaustausch.<br>' +
    '<b>Stromsteuer:</b> Anlagen bis 2 MW mit Verbrauch/Lieferung im räumlichen ' +
    'Zusammenhang sind regelmäßig befreit (§ 9 Abs. 1 Nr. 3 StromStG). An die ' +
    'Registrierung im Marktstammdatenregister denken.<br>' +
    '<b>Gewerbesteuer:</b> bei einer Immobilien-GmbH mit erweiterter Grundstücks' +
    'kürzung ist Stromlieferung aus erneuerbaren Energien/Ladestationen nur bis ' +
    '<b>20 %</b> der Einnahmen unschädlich (§ 9 Nr. 1 Satz 3 Buchst. b GewStG) — ' +
    'darüber geht die Kürzung komplett verloren.',
    [['0400', '1800', 'PV-Anlage angeschafft (aktiviert; Lieferung/Installation 0 % USt, § 12 Abs. 3 UStG)'],
     ['6220', '0400', 'AfA PV-Anlage (Nutzungsdauer 20 Jahre)'],
     ['1200', '4400', 'Stromlieferung/Einspeisung abgerechnet — Nettobetrag (19 % USt)'],
     ['1200', '3806', 'Umsatzsteuer 19 % auf die Stromlieferung'],
     ['1800', '1200', 'Gutschrift des Netzbetreibers geht auf der Bank ein'],
     ['1800', '4830', 'Marktprämie aus Direktvermarktung (echter Zuschuss, nicht steuerbar)']]);

  html += fall('6f. Vermietung an andere Unternehmen — Herstellung &amp; laufender Betrieb',
    '<b>Objekt selbst errichten:</b> die Kosten der Erstellung sind keine ' +
    'sofortigen Betriebsausgaben, sondern <b>Herstellungskosten</b> (§ 255 ' +
    'Abs. 2 HGB) — Pflicht sind Einzelkosten (Material, Fertigung) plus ' +
    'angemessene Gemeinkosten, Wahlrechte bestehen für allgemeine Verwaltungs' +
    'kosten und Bauzeitzinsen (§ 255 Abs. 3 HGB); steuerlich sind die Wahl-' +
    'Gemeinkosten einzubeziehen (R 6.3 EStR). Während der Bauphase alles auf ' +
    '0700 „Anlagen im Bau“ sammeln — <b>vor Fertigstellung gibt es keine AfA</b>. ' +
    'Arbeiten eigene Mitarbeiter mit, neutralisiert das Konto 4820 „Andere ' +
    'aktivierte Eigenleistungen“ den Personalaufwand: er bleibt in der GuV ' +
    'stehen, der Gegenwert wandert ins Anlagevermögen. Mit Fertigstellung auf ' +
    '0240 „Geschäftsbauten“ umbuchen (bewegliche Mietobjekte: 0400/0500); ab ' +
    'dann Gebäude-AfA 3 % linear (§ 7 Abs. 4 EStG). Spätere Instandhaltung ist ' +
    'sofort Aufwand; nachträgliche Herstellungskosten (Erweiterung, wesentliche ' +
    'Verbesserung) werden wieder aktiviert.<br>' +
    '<b>Abrechnung der Miete:</b> Grundstücks-/Gebäudevermietung ist umsatz' +
    'steuerfrei (§ 4 Nr. 12 UStG) — dann gibt es aber keinen Vorsteuerabzug aus ' +
    'den Baukosten. Bei Vermietung an Unternehmer kann zur USt <b>optiert</b> ' +
    'werden (§ 9 Abs. 1 und 2 UStG; bei Grundstücken nur, wenn der Mieter aus' +
    'schließlich vorsteuerunschädliche Umsätze ausführt): dann 19 % USt auf die ' +
    'Miete und voller Vorsteuerabzug. Vermietung <b>beweglicher</b> Sachen ' +
    '(Maschinen, Server, Fahrzeuge) fällt nicht unter § 4 Nr. 12 — immer 19 %. ' +
    'Nebenkosten-Umlagen teilen als Nebenleistung das Schicksal der Miete.<br>' +
    '<b>Gewerbesteuer:</b> die reine Immobilien-GmbH kann die erweiterte ' +
    'Grundstückskürzung nutzen (§ 9 Nr. 1 Satz 2 GewStG, siehe Glossar) — ' +
    'Vermietung beweglicher Sachen oder zu viel Stromverkauf (Abschnitt 6e) ' +
    'gefährdet sie.',
    [['0700', '3300', 'Baurechnung während der Errichtung — Anlagen im Bau (keine AfA)'],
     ['1406', '3300', 'Vorsteuer aus Baukosten — nur bei USt-Option abziehbar'],
     ['0700', '4820', 'Eigenleistungen aktiviert (eigenes Personal auf der Baustelle)'],
     ['0240', '0700', 'Fertigstellung: Umbuchung auf Geschäftsbauten — AfA beginnt'],
     ['6221', '0240', 'Gebäude-AfA 3 % linear (§ 7 Abs. 4 EStG)'],
     ['1200', '4860', 'Mietrechnung an die Mieter-Firma — ohne Option steuerfrei (§ 4 Nr. 12 UStG)'],
     ['1200', '3806', 'Umsatzsteuer 19 % auf die Miete — nur bei Option (§ 9 UStG)'],
     ['1200', '4400', 'Vermietung beweglicher Sachen (Maschine, Server) — immer 19 % USt'],
     ['1800', '1200', 'Mieteingang auf der Bank'],
     ['6345', '1800', 'laufende Instandhaltung des Mietobjekts (sofort Aufwand)']]);

  html += fall('7. Jahresabschluss abschließen',
    'Sind alle Buchungen erfasst, in der Buchhaltung „Salden in Bilanz/GuV übernehmen“ ' +
    'klicken — die Kontensalden füllen Bilanz und GuV. Anschließend „Buchungen ' +
    'festschreiben“: festgeschriebene Buchungen sind unveränderlich (GoBD), Korrekturen ' +
    'nur noch per Stornobuchung. Den passenden Gesellschafterbeschluss zur Feststellung ' +
    'erzeugt der Reiter „Gesellschafterbeschlüsse“.', null);

  html += '<h2 style="margin-top:30px">E-Rechnung — Empfang &amp; Versand</h2>';

  html += fall('8. Eingangsrechnung einlesen (XRechnung oder ZUGFeRD-PDF)',
    'In der <b>Buchhaltung</b> die Karte „E-Rechnung (XRechnung / ZUGFeRD)“ aufrufen ' +
    'und entweder eine .xml (XRechnung in UBL- oder CII-Syntax) oder eine .pdf ' +
    '(ZUGFeRD-/Factur-X-Hybrid) auswählen. OpenBilanz extrahiert bei der PDF die ' +
    'eingebettete XML aus dem PDF/A-3-Anhang, erkennt das Profil, listet die ' +
    'Positionen und prüft die Plausibilität (Brutto = Netto + USt, Summe Positionen ' +
    '= Netto, Pflichtfelder § 14 UStG vorhanden). Mit dem Knopf „Als Eingangsrechnung ' +
    'buchen“ wird der folgende Standard-Buchungssatz erzeugt — das Aufwandskonto ' +
    'kannst du vorher auswählen.',
    [['6300', '3300', 'Eingangsrechnung (Netto) gegen Verbindlichkeiten aLuL'],
     ['1406', '3300', 'enthaltene Vorsteuer 19 % auf Verbindlichkeit umgehängt']]);

  html += '<div class="box box-info"><b>Empfangs-Pflicht seit 1.1.2025</b>' +
    'Jede inlandsansässige GmbH muss eingehende B2B-Rechnungen im strukturierten ' +
    'XRechnungs- oder ZUGFeRD-Format annehmen können. Eine reine PDF ohne XML genügt ' +
    'als Eingangsrechnung im B2B-Inland nicht mehr — Lieferanten dürfen sie übergangsweise ' +
    'weiter schicken, und zwar gestaffelt: <b>alle</b> Aussteller bis 31.12.2026, danach ' +
    'nur noch Aussteller mit Vorjahresumsatz ≤ 800.000 € bis 31.12.2027. Wer darüber ' +
    'liegt, muss ab 1.1.2027 selbst E-Rechnungen versenden; bis zum jeweiligen ' +
    'Fristende gilt die alte PDF/Papier-Form als legitimer Beleg.</div>';

  html += fall('9. Kunden &amp; eigene Rechnungs-Angaben pflegen',
    'Bevor du die erste Ausgangsrechnung schreibst, einmalig im Menü <b>Stammdaten → ' +
    'Kunden</b> einrichten:<br>' +
    '<b>(a) Eigene Rechnungs-Angaben</b> — Name auf der Rechnung, Anschrift, ' +
    'Steuernummer ODER USt-IdNr. (eines davon ist § 14 UStG-Pflicht), Bankverbindung ' +
    '(IBAN landet als SEPA-PaymentMeans im XML), Registergericht und HR-Nummer. ' +
    'Felder, die leer bleiben, werden automatisch aus den Unternehmensdaten gezogen.<br>' +
    '<b>(b) Rechnungsnummernkreis</b> — das Schema (z. B. <span class="mono">RE-{JAHR}-{NR:04}</span>) ' +
    'und die nächste Nummer. Der Zähler setzt beim Jahreswechsel automatisch zurück. ' +
    'Wichtig: § 14 UStG verlangt eine einmalig vergebene Rechnungsnummer — manuell ' +
    'reinpfuschen erst, wenn du wirklich verstehst was du tust.<br>' +
    '<b>(c) Kundenliste</b> — pro Kunde Name, Anschrift, Land (ISO-2: DE/AT/FR/…), ' +
    'USt-IdNr. (Pflicht bei § 13b oder innergemeinschaftlichen Geschäften), E-Mail. ' +
    'Die USt-IdNr. wird live strukturell geprüft (für DE/AT/NL/IT auch die Prüfziffer); ' +
    'im Selbst-Hosting-Modus gibt es zusätzlich einen „Online prüfen“-Knopf, der die ' +
    'qualifizierte Bestätigung beim VIES holt und das Ergebnis archiviert.', null);

  html += fall('10. Ausgangsrechnung erstellen und versenden',
    'Im jeweiligen Abschluss-Jahr <b>Ausgangsrechnungen → + Neue Rechnung</b>. ' +
    'Kunde auswählen, Datum + Leistungsdatum setzen, Steuerlogik wählen (Regelfall, ' +
    '§ 13b Reverse-Charge, innergem. Lieferung/Leistung, § 19 Kleinunternehmer, ' +
    '§ 4 steuerfrei), Positionen erfassen (Bezeichnung, Menge, Einheit, Einzelpreis, ' +
    'USt-Satz). Die Live-Vorschau zeigt sofort Brutto und den § 14-Pflichtcheck.<br><br>' +
    'Zwei Wege:<br>' +
    '<b>Entwurf speichern</b> — bleibt editierbar, noch keine Nummer, noch keine Buchung.<br>' +
    '<b>Versenden &amp; festschreiben</b> — vergibt die nächste freie Nummer aus dem ' +
    'Nummernkreis, erzeugt den Buchungssatz (siehe unten) und markiert beides als ' +
    'GoBD-fest (Hash in der Prüfkette). Danach nur noch per Stornobuchung änderbar.<br><br>' +
    'Buchungssatz für den Regelfall:',
    [['1200', '4400', 'Forderung aus Lieferungen und Leistungen (Netto, 19 %)'],
     ['1200', '3806', 'Umsatzsteuer 19 %'],
     ['1200', '4300', 'analog für Erlöse zu 7 %'],
     ['1200', '4336', '§ 13b — Erlöse Reverse-Charge, kein USt-Ausweis']]);

  html += fall('11. XRechnung-XML herunterladen (UBL oder CII)',
    'Im Rechnungs-Editor stehen unten zwei Download-Knöpfe: <b>XRechnung-UBL</b> und ' +
    '<b>XRechnung-CII</b>. Beides sind gleichberechtigte EN-16931-Syntaxen mit der ' +
    'KoSIT-Customization-ID für XRechnung 3.x. UBL ist im deutschen Markt etwas ' +
    'häufiger; CII ist die Basis für ZUGFeRD-Hybrid-PDFs. <br><br>' +
    'Vor der ersten produktiven Nutzung: die Datei mit dem KoSIT-Validator (Apache 2.0, ' +
    'externes Java-Tool) gegenprüfen — der prüft XSD und Schematron der amtlichen ' +
    'Regeln. Solange der Knopf in OpenBilanz die XML nur erzeugt, ohne sie extern ' +
    'validiert zu haben, bleibt die README-Zeile bei 🟡.', null);

  html += fall('12. ZUGFeRD-Hybrid-PDF erzeugen (optional)',
    'Wenn dein Empfänger zusätzlich zur reinen XRechnung-XML eine PDF mit ' +
    'eingebetteter XML wünscht (ZUGFeRD / Factur-X), gibt es im Rechnungs-Editor ' +
    'den Download „ZUGFeRD-PDF“. Schrift und PDF-Bibliothek gehören zur Installation. ' +
    'Die eingebettete CII-Datei lässt sich wieder als E-Rechnung einlesen. ' +
    'Die vollständige PDF/A-3-Konformität ist nicht extern geprüft.', null);

  html += fall('13. USt-IdNr. online bei VIES prüfen',
    'Mit einem verbundenen privaten V3-Server kannst du in den Kundendaten die ' +
    'USt-IdNr. bei VIES abfragen. Die Nummer wird erst nach Bestätigung übertragen. ' +
    'Die lokale Formatprüfung funktioniert auch ohne Server.', null);

  html += '<div class="box box-warn"><b>Keine Steuer- oder Rechtsberatung</b>Diese ' +
    'Beispiele sind eine vereinfachte Orientierung. Bei Sonderfällen (Sacheinlagen, ' +
    'gemischte Nutzung, Rückstellungen, latente Steuern) im Zweifel fachlichen Rat ' +
    'einholen.</div>';

  m.innerHTML = html;

  /* Konten-Suche binden: Tippen sucht live; Klick auf eine Kontonummer in den
   * Beispielen füllt die Suche und scrollt zur Karte. */
  var inp = document.getElementById('hilfeKontoSuche');
  var out = document.getElementById('hilfeKontoTreffer');
  function zeigeKonten() {
    var q = inp.value.trim();
    out.innerHTML = q ? kontenSucheHtml(q, 25) : '';
  }
  inp.addEventListener('input', zeigeKonten);
  m.querySelectorAll('.konto-klick').forEach(function (el) {
    if (!el.dataset.konto) return;            // reiner Demo-Text in der Hint-Zeile
    el.onclick = function () {
      inp.value = el.dataset.konto;
      zeigeKonten();
      var karte = document.getElementById('hilfeKontoKarte');
      if (karte && karte.scrollIntoView) karte.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });
}

/* ===========================================================================
 * GLOSSAR  -  durchsuchbare Erklärung der HGB-, Steuer- und E-Bilanz-Begriffe
 * ========================================================================= */
var GLOSSAR = [
  { g: 'Bilanz & Jahresabschluss', t: 'Eröffnungsbilanz',
    e: 'Bestandsaufnahme von Vermögen und Schulden zu Beginn des Handelsgewerbes. Jede GmbH muss sie zur Gründung aufstellen (§ 242 Abs. 1 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Jahresabschluss',
    e: 'Bilanz, Gewinn- und Verlustrechnung und Anhang zum Ende jedes Geschäftsjahres (§ 242, § 264 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Bilanz',
    e: 'Gegenüberstellung von Vermögen (Aktiva) und Kapital/Schulden (Passiva) zum Stichtag; die Gliederung gibt § 266 HGB vor.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Gewinn- und Verlustrechnung (GuV)',
    e: 'Gegenüberstellung der Erträge und Aufwendungen eines Geschäftsjahres; sie endet mit dem Jahresüberschuss oder -fehlbetrag (§ 275 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Anhang',
    e: 'Erläuternder Teil des Jahresabschlusses mit den Bilanzierungsmethoden und gesetzlichen Pflichtangaben (§§ 284–288 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Gesamtkostenverfahren',
    e: 'GuV-Form, die alle Erträge und die nach Art gegliederten Aufwendungen einer Periode zeigt (§ 275 Abs. 2 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Umsatzkostenverfahren',
    e: 'GuV-Form, die den Umsatzerlösen die Herstellungskosten der verkauften Leistungen gegenüberstellt (§ 275 Abs. 3 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Größenklasse',
    e: 'Einstufung als Kleinst-, kleine, mittelgroße oder große Kapitalgesellschaft nach Bilanzsumme, Umsatz und Arbeitnehmerzahl (§ 267, § 267a HGB). Sie bestimmt den Umfang des Abschlusses.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Kleinstkapitalgesellschaft',
    e: 'Kleinste Größenklasse (§ 267a HGB); sie darf eine stark verkürzte Bilanz und GuV aufstellen und weitgehend auf den Anhang verzichten.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Anlagevermögen',
    e: 'Vermögensgegenstände, die dem Betrieb dauerhaft dienen — Posten A der Aktivseite (§ 266 Abs. 2 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Umlaufvermögen',
    e: 'Vermögensgegenstände, die nicht dauerhaft gehalten werden — Vorräte, Forderungen, Wertpapiere, Bank (Posten B der Aktivseite).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Gezeichnetes Kapital',
    e: 'Das im Gesellschaftsvertrag festgelegte Stammkapital der GmbH (Nennbetrag), mindestens 25.000 € (§ 272 Abs. 1 HGB, § 5 GmbHG).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Nettomethode',
    e: 'Ist das Stammkapital nicht voll eingezahlt, werden nicht eingeforderte Einlagen offen vom gezeichneten Kapital abgesetzt (§ 272 Abs. 1 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Rückstellung',
    e: 'Verbindlichkeit, die dem Grunde nach besteht, aber in Höhe oder Zeitpunkt ungewiss ist — etwa die Steuerrückstellung (§ 249 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Rechnungsabgrenzungsposten',
    e: 'Posten für Zahlungen, die einen Aufwand oder Ertrag eines anderen Geschäftsjahres betreffen (§ 250 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Nicht durch Eigenkapital gedeckter Fehlbetrag',
    e: 'Ausweis auf der Aktivseite, wenn Verluste das Eigenkapital übersteigen (§ 268 Abs. 3 HGB) — ein Warnsignal in Richtung Überschuldung.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Niederstwertprinzip',
    e: 'Vorsichtsgebot: Vermögensgegenstände sind höchstens mit den Anschaffungskosten, bei niedrigerem Wert mit diesem anzusetzen (§ 253 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Abschreibung (AfA)',
    e: 'Verteilung der Anschaffungs- oder Herstellungskosten eines Anlageguts als Aufwand über seine Nutzungsdauer.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Herstellungskosten',
    e: 'Kosten der Herstellung eines Vermögensgegenstands (§ 255 Abs. 2 HGB): Einzelkosten plus angemessene Gemeinkosten sind Pflicht, allgemeine Verwaltungskosten und Bauzeitzinsen Wahlrecht. Sie werden aktiviert und über die AfA verteilt — kein sofortiger Aufwand.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Anlagen im Bau',
    e: 'Noch nicht fertiggestellte Anlagegüter (SKR04-Konto 0700). Die Herstellungskosten werden hier gesammelt; die AfA beginnt erst mit der Fertigstellung.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Anlagenspiegel',
    e: 'Übersicht über die Entwicklung des Anlagevermögens (Zugänge, Abgänge, Abschreibungen); Pflichtangabe ab der kleinen GmbH (§ 284 Abs. 3 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Vorjahresspalte',
    e: 'Im Jahresabschluss ist zu jedem Posten der entsprechende Vorjahreswert anzugeben (§ 265 Abs. 2 HGB).' },
  { g: 'Steuern', t: 'Körperschaftsteuer (KSt)',
    e: 'Steuer der Kapitalgesellschaft auf ihren Gewinn; Satz 15 % bis 2027, danach stufenweise sinkend bis 10 % ab 2032.' },
  { g: 'Steuern', t: 'Solidaritätszuschlag',
    e: 'Zuschlag von 5,5 % auf die Körperschaftsteuer.' },
  { g: 'Steuern', t: 'Gewerbesteuer (GewSt)',
    e: 'Gemeindesteuer auf den Gewerbeertrag; Steuermesszahl 3,5 %, multipliziert mit dem Hebesatz der Gemeinde.' },
  { g: 'Steuern', t: 'Hebesatz',
    e: 'Von der Gemeinde festgelegter Prozentsatz, mit dem der Gewerbesteuer-Messbetrag multipliziert wird (z. B. 400 %).' },
  { g: 'Steuern', t: 'Zu versteuerndes Einkommen (zvE)',
    e: 'Bemessungsgrundlage der Körperschaftsteuer: der handelsrechtliche Gewinn nach den steuerlichen Korrekturen.' },
  { g: 'Steuern', t: '§ 8b KStG',
    e: 'Dividenden und Veräußerungsgewinne aus Kapitalbeteiligungen sind bei der GmbH zu 95 % steuerfrei — zentral für die vermögensverwaltende GmbH.' },
  { g: 'Steuern', t: 'Verlustvortrag',
    e: 'Verluste eines Jahres mindern den steuerpflichtigen Gewinn der Folgejahre; über 1 Mio € greift die Mindestbesteuerung (§ 10d EStG, § 10a GewStG).' },
  { g: 'Steuern', t: 'Verdeckte Gewinnausschüttung',
    e: 'Vermögensvorteil an einen Gesellschafter außerhalb eines offenen Gewinnbeschlusses; sie erhöht das zu versteuernde Einkommen (§ 8 Abs. 3 KStG).' },
  { g: 'Steuern', t: 'Kapitalertragsteuer',
    e: '25 % Abgeltungsteuer (zzgl. Solidaritätszuschlag), die die GmbH bei einer Gewinnausschüttung einbehält und ans Finanzamt abführt.' },
  { g: 'Steuern', t: 'Erweiterte Grundstückskürzung',
    e: 'Verwaltet eine GmbH ausschließlich eigenen Grundbesitz, bleibt der Grundstücksertrag praktisch gewerbesteuerfrei (§ 9 Nr. 1 Satz 2 GewStG). Unschädlich daneben: Strom aus erneuerbaren Energien/Ladestationen bis 20 % und übrige Nebeneinnahmen bis 5 % der Einnahmen (§ 9 Nr. 1 Satz 3 GewStG).' },
  { g: 'Steuern', t: 'Option zur Umsatzsteuer (§ 9 UStG)',
    e: 'Verzicht auf die Steuerfreiheit der Grundstücksvermietung (§ 4 Nr. 12 UStG): möglich nur bei Vermietung an Unternehmer, bei Grundstücken nur, wenn der Mieter ausschließlich vorsteuerunschädliche Umsätze ausführt — öffnet im Gegenzug den Vorsteuerabzug aus Bau- und laufenden Kosten.' },
  { g: 'Steuern', t: 'Kryptowerte & Mining',
    e: 'Bei einer GmbH sind geminte Coins stets Betriebsvermögen und gehen zum Marktkurs des Zugangs als Betriebseinnahme zu (BMF-Schreiben vom 06.03.2025). Block-Rewards sind nicht umsatzsteuerbar (BMF vom 27.02.2018), der Tausch in Euro ist steuerfrei (§ 4 Nr. 8b UStG).' },
  { g: 'Steuern', t: 'Anrechenbare ausländische Quellensteuer',
    e: 'Im Ausland auf Dividenden einbehaltene Steuer, die unter Voraussetzungen auf die deutsche Körperschaftsteuer angerechnet wird (§ 26 KStG).' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'E-Bilanz',
    e: 'Elektronische Übermittlung von Bilanz und GuV an das Finanzamt im XBRL-Format; Pflicht auch für die Eröffnungsbilanz (§ 5b EStG).' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'Taxonomie',
    e: 'Amtliches Gliederungsschema der E-Bilanz; die Version richtet sich nach dem Beginn des Wirtschaftsjahres. OpenBilanz unterstützt 6.9 und 6.10.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'XBRL',
    e: 'Standardisiertes XML-Format für Finanzberichte; die E-Bilanz wird als XBRL-Datei erzeugt.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'ERiC',
    e: 'ELSTER Rich Client — die amtliche Software zur Übermittlung der E-Bilanz; sie ist registrierungspflichtig und nicht frei verteilbar.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'GoBD',
    e: 'Grundsätze zur ordnungsmäßigen Führung und Aufbewahrung von Büchern in elektronischer Form — Verwaltungsvorgaben der Finanzverwaltung.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'Festschreibung',
    e: 'Buchungen werden unveränderlich gesetzt; eine Korrektur ist danach nur noch per Stornobuchung möglich (§ 146 AO, GoBD).' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'SKR04',
    e: 'Standardkontenrahmen 04 — ein nach der Abschlussgliederung geordneter Kontenrahmen; OpenBilanz nutzt ihn in der Buchhaltung.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'Umsatzsteuer-Voranmeldung (UStVA)',
    e: 'Regelmäßige Meldung der Umsatzsteuer ans Finanzamt; die Zahllast ist die Umsatzsteuer abzüglich der abziehbaren Vorsteuer.' }
];
function renderGlossar(m) {
  var html = '<div class="kopf"><h1>Glossar</h1><p>Kurz erklärt: die HGB-, Steuer- ' +
    'und E-Bilanz-Begriffe sowie die SKR04-Konten, die in OpenBilanz vorkommen.</p></div>';
  html += '<div class="karte">' + feldWrap('Suche', 'Begriff, Paragraf oder Konto (Nr./Name)',
    '<input id="glsSuche" placeholder="z. B. Rückstellung, § 266 oder 1460">') + '</div>';
  html += '<div id="glsListe"></div>';
  m.innerHTML = html;
  var inp = document.getElementById('glsSuche');

  function zeichne() {
    var q = inp.value.trim().toLowerCase();
    var gruppen = [], idx = {};
    GLOSSAR.forEach(function (x) {
      if (q && (x.t + ' ' + x.e).toLowerCase().indexOf(q) < 0) return;
      if (idx[x.g] == null) { idx[x.g] = gruppen.length; gruppen.push({ g: x.g, eintr: [] }); }
      gruppen[idx[x.g]].eintr.push(x);
    });
    var h = '';
    gruppen.forEach(function (gr) {
      h += '<div class="karte"><h2>' + esc(gr.g) + '</h2>';
      gr.eintr.forEach(function (x) {
        h += '<div style="margin-bottom:9px"><b>' + esc(x.t) + '</b>' +
          '<div class="karte-hint">' + esc(x.e) + '</div></div>';
      });
      h += '</div>';
    });
    /* Konten-Sektion: ohne Suchbegriff nur die Konten MIT eigener Erklärung
     * (übersichtlich); mit Suchbegriff ALLE Konten des vollen SKR04 durchsuchen
     * (Nr, Name, Erklärtext), Treffer gedeckelt — gemeinsame Logik
     * SKR04Glossar.suche(), genutzt auch von der Buchungshilfe. */
    var hatGlossar = typeof SKR04Glossar !== 'undefined';
    var alleK = SKR04.alleKonten();           // einmal aufbauen (läuft je Tastendruck)
    var MAX = 80;
    var res = hatGlossar ? SKR04Glossar.suche(alleK, q, MAX)
      : { treffer: [], gesamt: 0 };
    if (res.treffer.length) {
      h += '<div class="karte"><h2>SKR04-Konten</h2>' +
        '<div class="karte-hint">' + (q
          ? res.gesamt + ' Konto/Konten gefunden' + (res.gesamt > MAX ? ' — die ersten ' + MAX + ' angezeigt, Suche verfeinern' : '')
          : 'Die häufigsten Konten mit Erklärung — über die Suche ist der gesamte Kontenrahmen (' +
            alleK.length + ' Konten) durchsuchbar.') + '</div>';
      res.treffer.forEach(function (k) {
        var erkl = SKR04Glossar.erklaerung(k.nr);
        h += '<div style="margin-bottom:9px"><b class="mono">' + esc(k.nr) + '</b> &nbsp;<b>' +
          esc(k.name) + '</b>' +
          '<div class="karte-hint">' + esc(kontoZuordnungLabel(k)) +
          (erkl ? '<br>' + esc(erkl) : '') + '</div></div>';
      });
      h += '</div>';
    }
    document.getElementById('glsListe').innerHTML = h ||
      '<div class="box box-info">Kein Begriff gefunden.</div>';
  }
  inp.addEventListener('input', zeichne);
  zeichne();
}
