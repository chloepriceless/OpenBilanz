# OpenBilanz 2 · Handbuch

[← Projektübersicht](../README.md) · [Anwendung öffnen](https://openbilanz.de/v2/) · [Mit Beispieldaten testen](https://openbilanz.de/v2/?beispiel) · [Funktionsstand](funktionen.md)

| Du möchtest … | Hier geht es weiter |
| --- | --- |
| loslegen | [Erste Bilanz](#erste-bilanz) · [Lokaler Start](#lokal-starten) · [Sicherung](#sicherung) |
| laufend buchen | [Bank und Journal](#bank-und-journal) · [Anlagen](#anlagen-und-steuern) · [E-Rechnung](../E-RECHNUNG.md) |
| das Jahr abschließen | [Jahresabschluss](#jahresabschluss) · [E-Bilanz](#e-bilanz) · [Vermögensverwaltung](#vermögensverwaltende-gmbh) |
| das Projekt prüfen | [Tests](#tests) · [Projektstruktur](#projektstruktur) · [Quellen](#verwandte-projekte) · [Haftung](#haftungsausschluss) |

## Erste Bilanz

1. **Ausprobieren.** Öffne die [Hafenblick GmbH](https://openbilanz.de/v2/?beispiel). Das Beispiel läuft im Arbeitsspeicher. Beim Neuladen beginnt es von vorn. **Beispiel beenden** führt zu den eigenen Daten zurück.
2. **Einrichten.** Wähle **Unternehmen einrichten**. Trage Firma, Gründungsdatum, Stammkapital, Steuernummer und Tätigkeit ein. Die optionale Kurztour zeigt dir die wichtigsten Bereiche.
3. **Eröffnungsbilanz erstellen.** Trage Kapital und Bilanzposten direkt ein. Prüfe, ob die angezeigte Differenz zwischen Aktiva und Passiva null ist.
4. **Ausgeben.** Öffne die Druckansicht und wähle im Browser **Drucken → Als PDF speichern**. Für den elektronischen Export siehe [E-Bilanz](#e-bilanz).
5. **Sichern.** Erstelle eine [Sicherung](#sicherung), bevor du den Browser oder das Gerät wechselst.

Mit **Strg + K** oder **⌘ + K** findest du Seiten, Konten und Glossarbegriffe. Auf dem Smartphone öffnet der Knopf links oben das Menü.

## Lokal starten

Du kannst die [Webanwendung](https://openbilanz.de/v2/) ohne Installation nutzen. Hier entscheidet das Browserprofil, welche Daten du siehst. Wenn du stattdessen JSON-Dateien auf der Festplatte verwalten möchtest, starte den lokalen Server im Projektstamm. Dafür genügt Node.js ab Version 18.

```sh
git clone https://github.com/chloepriceless/OpenBilanz.git
cd OpenBilanz
node server.js
```

Öffne [localhost:3000](http://localhost:3000). Alternativ startet `./start.sh` den Dienst.

> **Der lokale Server hat keine Anmeldung.** Belasse die Bindung an `127.0.0.1`. Wer den Server erreichen kann, kann die Daten lesen und ändern. [Hinweise zum Netzwerkbetrieb](../SECURITY.md#netzwerk-betrieb-host0000)

<details>
<summary>Website mit Browserspeicher lokal testen</summary>

```sh
python3 tools/serve-website.py
```

Das Skript stellt den Ordner `public/` unter [https://localhost:8000](https://localhost:8000) bereit und erzeugt beim ersten Start ein lokales Entwicklungszertifikat. Für die statische Website genügt der Inhalt von `public/`, nachdem `npm run sync` die gemeinsamen Module in `public/shared/` erzeugt hat.

</details>

## Sicherung

| Betriebsart | Speicherort | Sicherung |
| --- | --- | --- |
| Website | IndexedDB des Browserprofils | **Sichern** exportiert eine `.obz`-Datei, optional mit Passwort. |
| Lokaler Node-Server | JSON-Dateien im Ordner `data/` | Sichere das gesamte Verzeichnis getrennt vom Projekt. |

**Vor dem Wiederherstellen im Browser** zuerst den aktuellen Stand sichern. **Backup öffnen** ersetzt nach Bestätigung alle Mandanten. Das Zurücksetzen unter **Unternehmensdaten** betrifft nur den aktiven Mandanten. Dateiauswahl und Passwort für direktes Speichern gelten bis zum Neuladen.

<details>
<summary>Dateien des lokalen Servers</summary>

```text
data/mandanten.json                              Mandantenverzeichnis
data/mandanten/<mandant>/unternehmen.json         Stammdaten
data/mandanten/<mandant>/abschluesse/<id>.json    Einzelner Abschluss
```

Der Ordner `data/` ist in `.gitignore` ausgenommen. Lasse vertrauliche Buchhaltungsdaten außerhalb des öffentlichen Repositorys. Für eine nachvollziehbare Aufbewahrung bist du selbst verantwortlich.

</details>

[Dateiformate im Detail](../DATENFORMATE.md) · [Sicherung als Kopie in Version 3 öffnen](../v3/BETRIEB.md#sicherung-und-migration)

## Bank und Journal

1. Gehe auf der Startseite zu **Offene Buchungen → Journal**. Ein Klick auf einen Balken im Monatsdiagramm öffnet den gewählten Monat.
2. Erfasse Buchungen manuell oder importiere einen [Bankauszug](../DATENFORMATE.md#5-bankdaten-import). Bei CAMT.053 schlägt OpenBilanz aus dem Verwendungszweck ein SKR04-Konto vor. Prüfe jede Zeile vor der Übernahme.
3. Suche nach Text, Konto, Betrag, Datum oder Belegname. Kombiniere bei Bedarf mehrere Begriffe mit Monat und Status. **Alle Abschlüsse anzeigen** setzt die Auswahl zurück.
4. Prüfe die Summen- und Saldenliste. **Salden in Bilanz/GuV übernehmen** überträgt die Kontensalden in die HGB-Positionen.

> **Festschreiben betrifft alle offenen Buchungen.** Filter ändern die Anzeige. Salden und Exporte umfassen ebenfalls das gesamte Journal.

Offene Buchungen lassen sich bearbeiten. Eine festgeschriebene Buchung korrigierst du über eine Gegenbuchung mit vertauschtem Soll und Haben. Das Änderungsprotokoll hält Änderungen, Festschreibungen und Stornos fest. Konten und Betrag eines Stornos bleiben an die ursprüngliche Buchung gebunden.

Bei einem Speicherfehler kannst du erneut speichern, zurück zur Bearbeitung gehen oder eine unverschlüsselte JSON-Kopie des aktuellen Abschlusses herunterladen. Für alle Mandanten brauchst du die [vollständige Sicherung](#sicherung).

**Buchungshilfe** zeigt SKR04-Beispiele zu Gründung, Abschreibung, Betriebsmitteln, Einnahmen und Ausgaben. Der Währungsrechner zeigt den Stichtagswert und den Effekt auf die GuV. Du gibst den Kurs selbst ein.

## Anlagen und Steuern

- **Anlagenverzeichnis** zeigt lineare und degressive Abschreibungen, den Verlauf je Anlage und den Anlagenspiegel. Du kannst die jährlichen AfA-Buchungen in den Jahresabschluss übernehmen.
- **Umsatzsteuer** bereitet die Kennzahlen 81, 86, 66 und 83 aus den SKR04-Konten des gewählten Zeitraums auf. Die Abgabe erfolgt separat über ELSTER.
- **Fristen & Pflichten** zeigt auch verstrichene Termine. Der tatsächliche Abgabestatus und individuelle Verlängerungen sind der Anwendung nicht bekannt.

## Jahresabschluss

| Ausgangslage | Vorgehen |
| --- | --- |
| Die Abschlusswerte stehen fest. | Bilanzposten direkt erfassen, GuV und Anhang ergänzen. |
| Du führst das Journal in OpenBilanz. | Über **Anfangsbestände** den Vorjahresabschluss oder die Eröffnungsbilanz wählen. Das Programm übernimmt den Kapitalblock und erzeugt den Saldenvortrag gegen Konto 9000. Anschließend die [Salden übernehmen](#bank-und-journal). |

Prüfe Bilanz, GuV, Anhang und die Hinweise der Abschluss-Checkliste. Die Steuerschätzung dient zur Orientierung.

- **Kanzlei** · Über **Buchhaltung** exportierst du einen [DATEV-Buchungsstapel](../DATENFORMATE.md#3-datev-buchungsstapel-extf) im EXTF-Format. Das Steuerberater-Paket bündelt weitere Unterlagen.
- **Offenlegung** · Der gleichnamige Reiter bereitet die Unterlagen als PDF und XBRL vor. Prüfe Umfang und Frist vor der Einreichung.
- **Gesellschafterbeschlüsse** · Vorlagen für Feststellung, Ergebnisverwendung, ausstehende Einlagen und weitere Beschlüsse übernehmen verfügbare Abschlusswerte. Prüfe die Muster anhand des Gesellschaftsvertrags und der geltenden Formvorgaben.

## E-Bilanz

OpenBilanz erzeugt XBRL für die Kerntaxonomie 6.9 mit den Modulen GCD und GAAP im ELSTER-`EBilanz`-Container. Prüfe die passende Taxonomie für dein Geschäftsjahr.

Für die lokale Validierung mit Arelle führst du im Projektstamm die folgenden Befehle aus. Ersetze den Dateipfad durch deinen Export.

```sh
python3 -m pip install arelle-release
./tools/setup-taxonomie.sh
node lib/validate.js /pfad/zur/bilanz.xbrl
```

Du kannst die Prüfung auch in der E-Bilanz-Ansicht starten. Für den Versand brauchst du eine ERiC-fähige Lösung oder die Unterstützung deiner Kanzlei. Der Export allein übermittelt nichts an das Finanzamt.

## Vermögensverwaltende GmbH

Der Kontenrahmen enthält unter anderem Grundstücke, Beteiligungen und Wertpapiere. Die GuV berücksichtigt Beteiligungserträge, Zinsen und Abschreibungen auf Finanzanlagen. Für Immobilien-, Trading- und Hybrid-GmbHs gibt es eigene Hinweise. Prüfe insbesondere Beteiligungsquoten, Streubesitz, Grundstückskürzung und die Bewertung von Wertpapieren fachlich.

<details>
<summary>Rechtsgrundlagen der im Projekt abgebildeten Themen</summary>

Die Übersicht hilft bei der Zuordnung zu den Funktionen. Sie ist keine Prüfung des aktuellen Rechtsstands.

- **§ 242 HGB** — Pflicht zu Eröffnungsbilanz und Jahresabschluss.
- **§ 266 HGB** — Gliederung der Bilanz; verkürzte Formen für kleine und
  Kleinstkapitalgesellschaften.
- **§ 275 HGB** — GuV (Gesamt-/Umsatzkostenverfahren, verkürzt für Kleinst).
- **§ 272 Abs. 1 HGB** — Nettomethode bei nicht voll eingezahltem Stammkapital.
- **§ 267 / § 267a HGB** — Größenklassen (Schwellenwerte seit 17.04.2024).
- **§ 268 Abs. 3 HGB** — nicht durch Eigenkapital gedeckter Fehlbetrag.
- **§§ 284–288, § 264 Abs. 1 S. 5 HGB** — Anhang bzw. Angaben unter der Bilanz.
- **§ 325 / § 326 HGB** — Offenlegung beim Unternehmensregister, 12-Monats-Frist.
- **§ 5 / § 7 GmbHG** — Mindeststammkapital, Mindesteinzahlung 12.500 €.
- **§ 5b EStG** — E-Bilanz-Pflicht, auch für die Eröffnungsbilanz.
- **§ 8b KStG, § 9 GewStG** — Besonderheiten der vermögensverwaltenden GmbH.

Weitere Hinweise findest du unter **Fristen & Pflichten**.

</details>

## Tests

```bash
npm ci            # Testabhängigkeiten
npm test          # Rechenkern, SKR04, Taxonomie, XBRL, Steuer, UStVA, Import-Parser
```

Der optionale Browsertest verwendet eine temporäre Datenablage und ein
frisches Chromium-Profil. Mit lokal bereitgestellten Pyodide-, Wheel- und
Taxonomiedateien prüft er zusätzlich den Arelle-Worker.

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
npm run test:browser
```

## Projektstruktur

<details>
<summary>Quellcode, Berechnungen und Hilfsskripte</summary>

```
server.js                     Zero-Dependency-Webserver (nur Selbst-Hosting)
start.sh                      Startskript
lib/store.js                  Persistenz JSON-Dateien (Selbst-Hosting)
lib/validate.js               Validierung gegen die Taxonomie via Arelle (Selbst-Hosting)
public/index.html, app.js     Oberfläche
public/arbeitsbereich.js      Startseite, Monatsdiagramm und Währungsrechner
public/ui/                    Navigation, Editor, Buchhaltung, Faktura, Ausgabe und Beispielmodus
v3/packages/fachlogik/        Quelle der mit OpenBilanz 3 geteilten Module
tools/sync-fachlogik.js       erzeugt daraus Kopien in public/shared/ (beim Start automatisch)
public/shared/journal.js      Kurzinfos und Suche in Buchungen
public/styles.css             Gestaltung inkl. Druck-Layout
public/manifest.webmanifest   PWA-Manifest (Website-Modus)
public/sw.js                  Service Worker, offline-fähig (Website-Modus)
public/shared/positionen.js   HGB-Gliederung Bilanz/GuV (§§ 266, 275)
public/shared/berechnung.js   Rechenkern (Summen, Bilanzgleichung, Größenklasse)
public/shared/taxonomie.js    Mapping HGB-Position → E-Bilanz-Taxonomie 6.9
public/shared/skr04.js        Kontenrahmen SKR04 inkl. vv-GmbH-Konten
public/shared/steuer.js       Steuerschätzung KSt / Soli / GewSt
public/shared/ustva.js        UStVA-Kennzahlen inkl. Soll-/Ist und Sonderfälle
public/shared/xbrl.js         E-Bilanz-XBRL und EBilanz-Container
public/shared/store-idb.js    Browser-Persistenz via IndexedDB (Website-Modus)
public/shared/store-adapter.js  Speicheradapter für beide Betriebsarten
public/shared/obz.js          .obz-Sicherung: packen, optional verschlüsseln
public/shared/fileio.js       Datei-Export/-Import (File System Access API)
public/shared/mt940.js        Parser für MT940-Bankauszüge (SWIFT)
public/shared/datev.js        Parser für DATEV-EXTF-Buchungsstapel
public/shared/journalexport.js  Buchungsjournal als CSV / JSON
public/shared/gdpdu.js        GDPdU-Datenträgerüberlassung (Z3)
public/shared/pruefkette.js   SHA-256-Hash-Verkettung festgeschriebener Buchungen
public/shared/validate-browser.js  E-Bilanz-Konsistenzprüfung im Browser
public/pyodide-worker.js      Arelle-Validierung im Browser (experimentell)
tests/run.js                  Test-Suite
tools/setup-taxonomie.sh      lädt das amtliche Taxonomie-Paket
tools/setup-pyodide.sh        lädt Pyodide + Arelle (experimentell)
tools/serve-website.py        lokaler HTTPS-Server für die Website-Variante
```

</details>

## Verwandte Projekte

- [laroche/trading-gmbh](https://github.com/laroche/trading-gmbh) — gemeinfreies
  (CC0) Handbuch zur Gründung und zum Betrieb einer vermögensverwaltenden bzw.
  Trading-GmbH; gute fachliche Ergänzung zum vv-GmbH-Teil von OpenBilanz.
- [quambene/taxel](https://github.com/quambene/taxel) — Werkzeug, das eine
  E-Bilanz aus CSV erzeugt, validiert und über ERiC ans Finanzamt übermittelt
  (Rust, AGPL-3.0).
- [scka-de/german-accounting](https://github.com/scka-de/german-accounting) —
  maschinenlesbarer SKR03-/SKR04-Kontenrahmen als JSON (MIT).
- [esteuer.de](https://www.esteuer.de/) — amtliche Quelle der
  E-Bilanz-Kerntaxonomie (XBRL-Schemas, Änderungsnachweise).
- [Arelle](https://arelle.org) — der XBRL-Validator, gegen den OpenBilanz die
  erzeugte E-Bilanz prüft.

## Haftungsausschluss

OpenBilanz ist ein freies Hilfsmittel zur Vorbereitung von Eröffnungsbilanz, Jahresabschluss und E-Bilanz.

- Die Software wird **„wie besehen“, ohne jede Gewähr** bereitgestellt. Es wird
  **keine Gewähr für Richtigkeit, Vollständigkeit oder Aktualität** der
  Berechnungen, der HGB-Gliederung, der Größenklassen-Einstufung, der
  Steuerschätzung oder der erzeugten E-Bilanz übernommen.
- OpenBilanz ist **keine Steuer-, Rechts- oder Buchführungsberatung** und
  ersetzt diese nicht. Bewertungsfragen (Abschreibungen, Rückstellungen,
  Sacheinlagen, latente Steuern) und Zweifelsfälle gehören in fachkundige Hand.
- Die Nutzung erfolgt **auf eigenes Risiko und in eigener Verantwortung**.
  Jeder Abschluss und jede E-Bilanz ist **vor der Verwendung — insbesondere vor
  Abgabe an das Finanzamt oder der Offenlegung — durch eine fachkundige Person
  (z. B. Steuerberater) zu prüfen**.
- Es wird **keine Haftung** für unmittelbare oder mittelbare Schäden
  übernommen, die aus der Nutzung entstehen — etwa Steuernachzahlungen, Zinsen,
  Verspätungszuschläge oder Ordnungsgeld.
- Verantwortlich für die Richtigkeit der Rechnungslegung und die fristgerechte
  Abgabe bleibt allein die **Geschäftsführung**.

Mit der Nutzung von OpenBilanz erkennst du diesen Haftungsausschluss an.

[↑ Zum Handbuchanfang](#openbilanz-2--handbuch) · [Zur Projektübersicht](../README.md)
