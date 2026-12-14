# OpenBilanz 2 · Funktionsstand

[← Projektübersicht](../README.md) · [Handbuch](openbilanz-2.md) · [Offene Prüfungen](../BACKLOG.md)

✅ Im Betrieb getestet　 🟡 Implementiert, Praxistest oder externe Prüfung noch offen

Die Markierungen geben den bisherigen Teststand des Projekts wieder. Sie sagen nichts über die fachliche Richtigkeit eines konkreten Abschlusses aus.

[Bilanz und Abschluss](#bilanz-und-abschluss) · [Buchhaltung und Bank](#buchhaltung-und-bank) · [Rechnungen](#rechnungen) · [Auswertungen und Steuern](#auswertungen-und-steuern) · [Export und Nachweise](#export-und-nachweise) · [Vermögensverwaltung](#vermögensverwaltung) · [Bedienung und Vorlagen](#bedienung-und-vorlagen)

## Bilanz und Abschluss

| Stand | Funktion |
| --- | --- |
| ✅ | **Eröffnungsbilanz** erstellen (§ 242 Abs. 1 HGB) |
| ✅ | **Jahresabschluss** mit Bilanz, GuV und Anhang |
| ✅ | Teilweise eingezahltes Stammkapital — Nettomethode (§ 272 Abs. 1 HGB) |
| ✅ | Automatische **Größenklassen-Einstufung** (§ 267 / § 267a HGB) |
| ✅ | Live-Prüfung der **Bilanzgleichung** und Plausibilitätshinweise |
| ✅ | **Druckansicht** (Bilanz in Kontoform, GuV, Anhang) → als PDF speicherbar |
| ✅ | **E-Bilanz**: XBRL nach Taxonomie 6.9, im ELSTER-`EBilanz`-Container |
| 🟡 | **Kontennachweise** zur E-Bilanz (§ 5b EStG i. d. F. JStG 2024) |
| ✅ | **Validierung** der E-Bilanz gegen die amtliche Taxonomie (Arelle) |
| ✅ | Vorjahresspalte (§ 265 Abs. 2 HGB) |
| ✅ | **Erweiterte Plausibilitätsprüfungen** — Eigenkapitalquote, Steuerrückstellung, Abschreibung/Anlagevermögen, Beteiligungserträge, Vorjahresabweichung |
| ✅ | **Geführter Erfassungs-Assistent** — schrittweise Eröffnungsbilanz statt großem Formular |
| 🟡 | **Vorjahresvergleich (Δ-Diff-Tabelle)** — Aktiva/Passiva/GuV-Positionen mit Vorjahr, Aktuell, Δ in EUR und %, Trend-Pfeil. live im JA-Editor |
| 🟡 | **Abschluss-Checkliste** — Anfangsbestände, AfA, Steuerrückstellung, RAP, Festschreibung, Bilanz ausgeglichen mit OK/offen/info-Ampel im JA-Editor |
| 🟡 | **Offenlegung** beim Unternehmensregister (§ 325 HGB) |

## Buchhaltung und Bank

| Stand | Funktion |
| --- | --- |
| ✅ | **Buchhaltung** mit Kontenrahmen SKR04 (Buchungsjournal, Saldenliste) |
| ✅ | **Eröffnungsbuchungen** — Saldenvortrag ins neue Jahr (Eröffnungsbilanzkonto 9000) |
| ✅ | **GoBD-Festschreibung** — unveränderliche Buchungen, Storno, Änderungsprotokoll |
| ✅ | **Bankimport** — Kontoauszüge im Format CAMT.053 (ISO 20022) |
| ✅ | **Buchungshilfe** — erklärte Standardfälle mit konkreten SKR04-Buchungssätzen |
| 🟡 | **Bankimport MT940** — Kontoauszüge im SWIFT-Format MT940 |
| 🟡 | **Broker-Import** — Interactive-Brokers-Flex-Berichte (Trades, Dividenden) |
| ✅ | **Kontierungsregeln (Bankimport)** — nutzerpflegbare Regeln Suchbegriff → Gegenkonto |
| 🟡 | **Nebenkosten des Geldverkehrs** — eigenes Konto SKR04 6855 (Bank-, Depot-, Ordergebühren) statt Sammelposten 6300 |
| 🟡 | **Buchungsvorlagen** — häufige Geschäftsvorfälle als Template (Name, Text, Soll, Haben, optionaler Default-Betrag) |
| 🟡 | **Wiederkehrende Buchungen** — Vorlagen mit Takt (monatlich/quartalsweise/jährlich), Fälligkeits-Hinweisbox in der Buchhaltung |
| 🟡 | **Autocomplete für Buchungstext** — lernt aus dem eigenen Journal, schlägt Soll- und Haben-Konto beim Tippen vor |
| 🟡 | **Buchungs-Plausi pro Zeile** — vor dem Aufnehmen ins Journal: Pflichtfelder, Soll≠Haben, Aufwand/Aufwand, Datum im GJ, EBK 9000 nur in Eröffnungsbuchungen |
| 🟡 | **Tastatur-Workflow Buchungsmaske** — Enter springt zum nächsten Feld, Shift+Enter bucht sofort, Esc leert Betrag und Text |
| 🟡 | **Saldenliste mit Trend-Sparkline** — pro Konto SVG-Polyline der Monatssalden über das Geschäftsjahr |
| 🟡 | **Beleg-Hash an Buchungen** — optionales Datei-Input speichert SHA-256, Name und Größe. die Datei bleibt beim Nutzer, der Hash dient als Verifikation bei späterer Prüfung |

## Rechnungen

| Stand | Funktion |
| --- | --- |
| 🟡 | **E-Rechnung empfangen** mit XRechnung, ZUGFeRD oder Factur-X. XML in CII oder UBL einlesen, Summen und Pflichtfelder prüfen und Eingangsrechnung übernehmen. |
| 🟡 | **Ausgangsrechnungen schreiben** mit Kundenstamm, Nummernkreis, Steuerfällen, Pflichtfeldprüfung und Buchungsvorschlag. [Details](../E-RECHNUNG.md) |
| 🟡 | **XRechnung erzeugen** in UBL und CII mit KoSIT-Kennung und SEPA-Zahlungsdaten. Der interne Parser kann den Export wieder einlesen. |
| 🟡 | **ZUGFeRD-Hybrid-PDF** mit eingebetteter Factur-X-XML. Einmalig `tools/setup-pdf-lib.sh` ausführen. Die externe Prüfung mit Mustang steht aus. |
| 🟡 | **USt-IdNr.-Prüfung** offline, im lokalen Servermodus zusätzlich per VIES auf Anfrage. |
| 🟡 | **E-Rechnungs-Dedup** — SHA-256 jeder eingelesenen XRechnung/ZUGFeRD-Datei. bei Wiedereinlesen Warnung mit Verweis auf die ursprüngliche Buchung |

## Auswertungen und Steuern

| Stand | Funktion |
| --- | --- |
| 🟡 | **Steuerschätzung**: KSt (jahresabhängiger Satz), Soli, GewSt — § 8b KStG, § 9 GewStG |
| 🟡 | **Anlagenverzeichnis & AfA** — linear/degressiv, Anlagenspiegel (§ 284 Abs. 3) |
| 🟡 | **UStVA-Aufbereitung** — Umsatzsteuer-Voranmeldung aus den SKR04-Konten |
| 🟡 | **Steuer-Sonderfälle** — § 8b Abs. 7 (Handelsbestand), Verlustvortrag (§ 10d/§ 10a), GewSt-Hinzurechnungen § 8, verdeckte Gewinnausschüttung |
| 🟡 | **UStVA-Sonderfälle** — Soll-/Ist-Versteuerung, Kleinunternehmer § 19, Reverse-Charge § 13b, steuerfreie Umsätze § 4 |
| 🟡 | **BWA** — betriebswirtschaftliche Auswertung mit Kennzahlen |
| 🟡 | **Kapitalertragsteuer-Assistent** — 25 % KapSt + Soli auf Ausschüttungen |
| ✅ | **Anlagenabgänge & Teilwertabschreibungen** — Abgangsbuchungen, außerplanmäßige AfA, Abgangsspalte im Anlagenspiegel |
| 🟡 | **Fristen-Dashboard mit Ampel** — Aufstellung, Offenlegung, Aufbewahrung pro Abschluss + UStVA-10.. rot/gelb/grün im Fristen-Reiter und Drohende-Fristen-Box auf der Startseite |
| 🟡 | **BWA-Kommentar** — Freitext zur Erläuterung der BWA pro Jahresabschluss |

## Export und Nachweise

| Stand | Funktion |
| --- | --- |
| 🟡 | **DATEV-Export** — Buchungsstapel im EXTF-Format für den Steuerberater |
| 🟡 | **DATEV-Import** — EXTF-Buchungsstapel einlesen |
| 🟡 | **GoBD-Verfahrensdokumentation** — geführter Fragebogen → Dokument |
| 🟡 | **Journal-Export** — Buchungsjournal maschinenlesbar als CSV und JSON |
| 🟡 | **GDPdU-Export** — Datenträgerüberlassung (Z3) für die Betriebsprüfung |
| 🟡 | **Prüfkette** — SHA-256-Verkettung festgeschriebener Buchungen, Integritätsprüfung |
| ✅ | **Änderungsprotokoll der Unternehmensdaten** — Audit-Trail mit Zeitstempel für die Stammdaten |
| 🟡 | **Steuerberater-Paket** als ZIP mit Bilanz, GuV, Anhang, Saldenliste, Journal, DATEV-Stapel und Manifest. |
| 🟡 | **DATEV-Export-Diff** — Hash der letzten Ausgabe gemerkt, beim erneuten Export Hinweis „identisch" oder Anzahl-Differenz |

## Vermögensverwaltung

| Stand | Funktion |
| --- | --- |
| ✅ | **Vermögensverwaltende GmbH**: Finanzanlagen, Beteiligungen, Mieterträge |
| ✅ | **GmbH-Untertypen**: Immobilien-, Trading-, Hybrid-GmbH mit Steuerhinweisen |
| ✅ | **Wertpapier-Buchhaltung Trading-GmbH** — Buchungshilfe Kauf/Verkauf, Verlustkonto 6905 (SKR04) |
| ✅ | **Anrechenbare ausländische Quellensteuer** — Anrechnung auf die Körperschaftsteuer (§ 26 KStG) |
| 🟡 | **Strenges Niederstwertprinzip (§ 253 Abs. 4 HGB)** — Plausi-Erinnerung bei Wertpapieren des Umlaufvermögens am Stichtag |
| 🟡 | **Stillhaltergeschäfte & Optionsprämien** — Buchungshilfe inkl. Drohverlustrückstellung (§ 249 Abs. 1 HGB) |
| ✅ | **Währungsrechner** für kurz- und langfristige Forderungen und Verbindlichkeiten |
| 🟡 | **Termingeschäfte (Futures/CFD)** — Buchungshilfe Variation-Margin-Workflow + § 15 Abs. 4 EStG-Hinweis |

## Bedienung und Vorlagen

| Stand | Funktion |
| --- | --- |
| ✅ | **Gesellschafterbeschlüsse** — Generator (Feststellung, Ergebnisverwendung, …) |
| ✅ | Test-Suite (`npm test`) |
| 🟡 | **Demo-Portal** — Beispiel-GmbH (3 Geschäftsjahre) per Deeplink laden, ohne eigene Daten ausprobieren |
| ✅ | **Glossar** — durchsuchbare Erklärung der HGB-, Steuer- und E-Bilanz-Begriffe, mit Tooltips |
| 🟡 | **Befehlssuche (Cmd/Ctrl+K)** — Fuzzy-Sprungleiste zu Reitern, Abschlüssen, SKR04-Konten und Glossarbegriffen |
| 🟡 | **Health-Check Startseite** — Stammdaten-Vollständigkeit, Abschluss-Stand und Backup-Alter (Website-Modus) als Status-Banner |
| 🟡 | **Mausrad in Betragsfeldern** — Scroll = ±1, Shift = ±10, Alt = ±0,1, Ctrl/Cmd = ±100 (nur im fokussierten Feld) |
| ✅ | **Optionale Kurztour** zu Erfassungswegen, Festschreiben und Suche |
