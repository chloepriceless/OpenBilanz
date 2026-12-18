# Verfahrensdokumentation für OpenBilanz 3

**Arbeitsvorlage für den Betrieb.** Fülle die Felder je Unternehmen und Betriebsart aus. Beschreibe den tatsächlich ausgeführten Ablauf. Nenne bei jeder Kontrolle die verantwortliche Person, die Vertretung, den Zeitpunkt, den Nachweis und das Vorgehen bei Abweichungen. Markiere entfallende Schritte mit einer Begründung. Archiviere jede freigegebene Fassung zusammen mit den für sie gültigen Arbeitsanweisungen.

Im Kapitalgesellschaftsprofil können Inhaber unter **Jahresakten → Verfahrensdokumentation** die betrieblichen Angaben pflegen, drucken und frühere Feldstände als JSON sichern. Für andere Profile diese Vorlage und die Vorversionen getrennt führen. Die Versionsaufzeichnung beginnt mit der Einführung der jeweiligen Funktion. Hinterlege hier keine Zugangsschlüssel, Zertifikate oder Passwörter. Bewahre die für eine Wiederherstellung erforderlichen Geheimnisse getrennt auf.

## 1. Unternehmen und Geltung

| Angabe | Eintrag des Betriebs |
| --- | --- |
| Firma, Rechtsform, Standort, Mandant, Geschäftsjahr und Arbeitsbereich | [eintragen] |
| Buchführung, Kontenrahmen, Umsatzsteuerverfahren und genutzte Module | [eintragen] |
| Gültig ab, Verfahrensversion, Programmstand und Fundstelle der Vorversion | [eintragen] |
| Zuständige Personen für Eingang, Buchung, Freigabe, Abschluss, Aufbewahrung, IT und Prüfung | [eintragen] |
| Dienstleister, Kanzlei, Aufgaben, Verträge und verfügbare Daten | [eintragen] |
| Freigabe durch, Datum, Nachweis und nächste Überprüfung | [eintragen] |

Beschreibe, welche Bücher und Nebenaufzeichnungen in welchem System geführt werden. Erfasse auch vorgelagerte Prozesse wie Warenwirtschaft, Kasse, Lohn, Bank, E-Mail, Rechnungseingang, Rechnungsausgang und Dokumentenarchiv. Weise je Geschäftsvorfall das führende System aus. Halte Lücken, manuelle Übergaben und zusätzliche Aufzeichnungen fest.

## 2. Arbeitsanweisung für Belege und Buchungen

1. **Eingang sichern.** Vermerke Eingangszeit, Quelle, Bearbeiter und eindeutiges Ablagekennzeichen. Sichere digitale Originale im Eingangsformat. Halte bei einer E-Rechnung den strukturierten Teil maschinell auswertbar. Bewahre ergänzende steuerlich erhebliche Inhalte, etwa aus der Bildkomponente einer hybriden Rechnung oder aus einer E-Mail, ebenfalls auf. Die gemeinsame Aufbewahrung der empfangenen Datei und relevanter Anlagen vereinfacht diesen Nachweis. Bewahre verifizierte oder korrigierte OCR-Daten mit auf. Die Suchhilfe mit höchstens 20.000 Zeichen kann unvollständig sein. Über **Vollständigen Belegtext prüfen** lassen sich im Belegarchiv bestätigte Volltextfassungen bis 1.000.000 Zeichen je Fassung aufbewahren. Sichere längere Volltexte mit Belegbezug getrennt. Ein Ausdruck, ein Suchtext oder ein Hash ersetzt die Quelldatei nicht.
2. **Papier erfassen.** Bestimme befugte Personen, Geräte, Zeitpunkt, Auflösung, Farbbedarf, Seitenkontrolle und Fehlerverfahren. Prüfe Lesbarkeit und Vollständigkeit vor der Freigabe. Ergänzungen am Papier erneut erfassen und zuordnen. Entscheide über eine Vernichtung erst nach Prüfung der Originalpflichten, Beweisinteressen und dokumentierten Freigabe.
3. **Zeitnah aufzeichnen.** Erfasse Geschäftsvorfälle möglichst bei Entstehung. Halte Kasseneinnahmen und Kassenausgaben täglich fest. Die GoBD sehen bei unbaren Vorgängen eine Erfassung innerhalb von zehn Tagen als unbedenklich an. Lege für periodische Buchungen die zeitnahe Grundaufzeichnung, Sicherung gegen Verlust, Zuordnung und Vollständigkeitskontrolle nach Randziffer 50 konkret fest. Prüfe Sonderpflichten für das eingesetzte Kassensystem gesondert. Ein offener Entwurf belegt keine abgeschlossene Buchung.
4. **Prüfen und buchen.** Stimme Geschäftspartner, Inhalt, Datum, Nummer, Betrag, Leistung, Kontierung, Steuer und Zahlung mit den Originalen ab. Halte Dubletten und Nummernlücken zur Klärung fest. Dokumentiere begründete Eigenbelege und fehlende Fremdbelege. Ordne Datei und Buchung über die gespeicherten Schlüssel zu. Prüfe den Hash einer nachgereichten Datei gegen den vorhandenen Belegvermerk. Eine technische Übereinstimmung allein bestätigt keine sachliche Richtigkeit.
5. **Importe abstimmen.** Bewahre Datei und gegebenenfalls Bankauszug mit Kontrollsummen getrennt auf. Protokolliere Dateiname, Hash, Quelle, Zeitraum, Format, Feldzuordnung, erkannte, übernommene, verworfene und doppelte Zeilen. Vergleiche Anfangsbestand, Zu- und Abgänge, Endbestand sowie offene Umsätze mit der Quelle. Entscheide über uneindeutige Referenzen manuell. Bei Sammelzahlungen und Teilbeträgen die Verteilung dokumentieren.
6. **Rechnungen ausstellen.** Prüfe den Nummernkreis, Empfänger, Leistungszeitpunkt, Steuersätze, Erlöskonten und Forderung. Lege die tatsächlich ausgegebene Datei einschließlich einer etwaigen Hybrid-PDF und den Versandnachweis zum Vorgang. Gespeicherte UBL- und CII-Varianten können dieselbe Rechnung darstellen. Kennzeichne den versandten Stand. Spätere PDF-Kopien sind als solche zu behandeln.
7. **Ausgleich kontrollieren.** Gleiche Bankbuchung, offenen Posten und ggf. Teilzahlungen ab. Prüfe bei Skonto jede Steuergruppe und die Berichtigung im zutreffenden Zeitraum. Halte ursprüngliche Rechnung, etwaige Stornorechnung, neue Buchung, Begründung und Rückzahlung miteinander verknüpft. Prüfe Auswirkungen auf bereits abgegebene Erklärungen und dokumentiere die Entscheidung.
8. **Abschließen.** Kläre offene Entwürfe, unzugeordnete Umsätze, fehlende Belege und Hinweise vor der Festschreibung. Vergleiche Journal, Kontensummen, offene Posten, Anlagevermögen, Lager, Steueraufzeichnungen und Abschluss. Unterscheide eine aufhebbare Monatssperre von der endgültigen Festschreibung. Sichere jeden Monatsnachweis sofort in einer getrennt verwalteten, gegen Änderungen geschützten Ablage. Berichtigungen nach Festschreibung erfolgen über nachvollziehbare Gegenbuchungen. Halte eine notwendige Korrektur über die Jahresgrenze gesondert fest.
9. **Jahr wechseln.** Sichere den freigegebenen Vorjahresstand. Vergleiche Schluss- und Eröffnungssalden, Ergebnisvortrag, offene Posten, Vorzahlungen, Steuergruppen und Anlagen. Prüfe spätere Vorjahresänderungen auf Auswirkungen auf den bereits erzeugten Vortrag. Bewahre die Nachweise beider Geschäftsjahre auf.

| Prüfschritt | Kennung oder Ablageort | Soll / Ist | Abweichung und Maßnahme | Kontrolliert und freigegeben durch, am |
| --- | --- | --- | --- | --- |
| Original → Journal → Konto → Steuerposition → Abschluss | [eintragen] | [eintragen] | [eintragen] | [eintragen] |
| Abschluss oder Steuerposition → Konto → Buchung → Original | [eintragen] | [eintragen] | [eintragen] | [eintragen] |
| Storno, Neuverbuchung, Zahlung und Folgemonat | [eintragen] | [eintragen] | [eintragen] | [eintragen] |
| UStVA einschließlich Berichtigung, Buchhaltungswerte, gesondert erfasste Kz 83 und Originalprotokoll | [eintragen] | [eintragen] | [eintragen] | [eintragen] |
| E-Bilanz mit Taxonomieversion, Kontennachweisen, Anlagenspiegel, ggf. Überleitung und Betriebsvermögensvergleich | [eintragen] | [eintragen] | [eintragen] | [eintragen] |

Dokumentiere, wer die Werte mit der eingesetzten Abgabesoftware abgeglichen hat, wie Abweichungen geklärt wurden und wo freigegebener Datensatz, amtliche Prüfprotokolle und Übermittlungsnachweis liegen. Eine lokale Prüfdatei, ein Softwaretest mit synthetischen Beispielen und ein manuell erfasster Abgabevermerk belegen keinen Versand.

## 3. Technische Systembeschreibung

Zeichne den Datenfluss vom Eingang bis zur Löschung. Führe für jede Schnittstelle und jedes Archiv einen Eintrag. Notiere auch kundenspezifische Konten, Parameter, Automatisierungsregeln, Vorlagen und deren Gültigkeit. Erhalte die zum Verständnis benötigten Programmstände und Zuordnungstabellen.

| System, Version und Speicherort | Eingabe, Ausgabe und Schnittstelle | Verknüpfung und Transformation | Prüfung, Fehlerbehandlung und Nachweis |
| --- | --- | --- | --- |
| [Vorsystem] | [Format und Übergabe] | [Felder und Schlüssel] | [eintragen] |
| [OpenBilanz, Betriebsart] | [Import, API, Benutzeroberfläche] | [Kontierung, Rundung, Zeitbezug] | [eintragen] |
| [Archiv, Meldesystem, Kanzlei] | [Daten und Protokolle] | [Kennzeichen und Verweis] | [eintragen] |

### Speicher und Nachweisgrenzen

- Der Browser und der lokale Tresor sind Einzelplatzvarianten. Dokumentiere Gerät, Benutzerprofil, Sicherungsweg und Schutz vor Löschung der Browserdaten. Der Gerätezugang bestimmt mit, wer den Datenbestand benutzen kann.
- Auf dem privaten Server gelten Rechte je Arbeitsbereich. Ein Webzugang mit Leserecht umfasst dessen gesamten abrufbaren Stand einschließlich Dateien, weiterer Jahresakten und Historie. Trenne berechtigte Personenkreise bereits bei der Einrichtung. Die sichtbare Firmen- oder Monatsauswahl begrenzt die Datenberechtigung nicht. Pflege ein Verzeichnis von Person, Zugangskennung, Rolle, Gültigkeit und Änderungen. Archiviere den Berechtigungsverlauf der verwalteten Zugänge unter **Benutzer** und ergänze externe oder statisch konfigurierte Zugänge samt Änderungen. Wiederherstellung einer Firmensicherung und Verwaltung der Serverzugänge sind getrennte Vorgänge.
- Die OB3-Sicherung umfasst den Arbeitsbereich einschließlich der erfassten Änderungshistorie. Eine OBZ-Datei dient den Jahresakten und enthält die V3-Historie nicht. Archiviere externe Originale, Systemprotokolle, Rechteverzeichnis, Konfiguration und Verfahrensversionen zusätzlich. Verschlüsselte Daten müssen während der Aufbewahrung wieder lesbar gemacht werden können.
- Prüfsummen helfen, Änderungen festzustellen. Die interne Zustandsprüfung und die verketteten Monatsnachweise bieten keine externe Signatur, verlässliche Zeitquelle oder eigenständige Langzeitablage. Ein Austausch des kompletten Bestands einschließlich aller internen Prüfwerte kann sonst unentdeckt bleiben. Trenne Zugriffsrechte für Buchhaltung, Administration und extern verwahrte Referenzen. Halte bei Einzelbetrieb die ersatzweise Kontrolle fest.
- Die Historie beginnt je Funktion mit der Aufzeichnung. Ein Importzeitpunkt kann vom ursprünglichen Buchungszeitpunkt abweichen. Erhalte Vorprotokolle und dokumentiere die angewandte Zeitzone. Ältere Monatsformate behalten ihren damaligen Umfang. Details zu Feldern und Exporten stehen im [Handbuch](HANDBUCH.md#gobd-prüfungsexport).

## 4. Betrieb und internes Kontrollsystem

Lege den konkreten Turnus und die Nachweisablage je Kontrolle fest. Dokumentiere, wie die Funktionstrennung umgesetzt ist, wer ausnahmsweise mehrere Aufgaben übernimmt und welche zusätzliche Kontrolle dies ausgleicht. Eine Rollenbezeichnung allein erzwingt kein Vier-Augen-Prinzip.

| Anlass | Kontrolle | Nachweis, Verantwortliche und tatsächlicher Turnus |
| --- | --- | --- |
| Neue oder geänderte Berechtigung, Austritt | Berechtigung genehmigen, begrenzen, testen, alte Zugänge widerrufen, Schlüsselwechsel dokumentieren | [eintragen] |
| Eingang und Buchung | Quellen vollständig, Originale gesichert, Entwürfe erledigt, Referenzen eindeutig, Kasse täglich abgeglichen | [eintragen] |
| Periodenabschluss | Banken, Belege, Nebenbücher und Steuern abstimmen, Festschreibung und externe Referenz prüfen | [eintragen] |
| Sicherung und Wiederanlauf | Getrennte Kopie erstellen, Integrität und Rücklesbarkeit testen, Ausfallzeit und möglichen Datenverlust bewerten | [eintragen] |
| Änderung oder Migration | Vorher-/Nachher-Vergleich, Negativeingaben, Rechte, Export und Rückfallplan prüfen, Freigabe festhalten | [eintragen] |
| Aufbewahrung und Fristablauf | Lesbarkeit und Auswertbarkeit kontrollieren, laufende Verfahren und Löschsperren prüfen, Löschentscheidung dokumentieren | [eintragen] |

### Wiederanlauf und Änderungen

1. Erfasse Störung, Ausfallbeginn, letzte nachgewiesene Revision, gesicherte Originale und ersatzweise geführte Aufzeichnungen. Schütze den vorgefundenen Stand und unterbinde parallele Änderungen.
2. Stelle eine Kopie in einer isolierten Umgebung her. Prüfe Entschlüsselung, Vollständigkeit, Firma, Jahr, Benutzerrechte, Originaldateien, letzte Revision und extern verwahrte Monatsnachweise. Rekonstruiere fehlende Vorgänge aus gesicherten Quellen ohne Doppelbuchung.
3. Prüfe die letzte Buchung vor dem Ausfall, den ersten nacherfassten Vorgang und eine Stichprobe in beide Richtungen. Gleiche Kontrollsummen, offene Posten und archivierte Unterlagen ab. Dokumentiere Ergebnis, Restabweichung, Wiederanlaufzeitpunkt und Freigabe.
4. Bei Migration oder Programmwechsel die alte und neue Feldbelegung, Protokolle, Zeilenzahlen, Datentypen, Schlüssel, Rundungen, Summen, Originale und maschinelle Auswertbarkeit vergleichen. Bewahre die bisherige Auswertungsmöglichkeit, solange die vollständige Übernahme und gleichwertige Auswertbarkeit nicht nachgewiesen sind. Halte Verfahren, Programmversion, Testfälle und Rückfallweg je Änderung fest.

### Aufbewahrung

Lege pro Dokumentenart Fristgrundlage, Fristbeginn, spätestes Ende, Sperrgrund, verantwortliche Person sowie Archiv und Löschprotokoll fest. Berücksichtige alle Funktionen eines Dokuments und gesonderte oder längere Fristen. Die Regelfristen betragen zehn Jahre etwa für Bücher, Inventare, Abschlüsse und erforderliche Organisationsunterlagen, acht Jahre für Buchungsbelege und regelmäßig sechs Jahre für Handels- oder Geschäftsbriefe. Der Beginn knüpft an den Ablauf des Kalenderjahres des jeweiligen gesetzlichen Ereignisses an. Prüfe Übergangsvorschriften, offene Besteuerungszeiträume und Verfahren vor jeder Löschfreigabe. Für Rechnungen auch die umsatzsteuerliche Regelung prüfen. Maßgeblich sind [§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html), [§ 257 HGB](https://www.gesetze-im-internet.de/hgb/__257.html) und [§ 14b UStG](https://www.gesetze-im-internet.de/ustg_1980/__14b.html).

## 5. Datenzugriff bei einer Außenprüfung

Kläre anhand der Anforderung, welche Unternehmen, Jahre, Geschäftsvorfälle und Vorsysteme betroffen sind. Halte die Auswahl und einen Abgleich mit den Quellen fest. Schütze nicht angeforderte Daten, insbesondere Berufsgeheimnisse und Daten anderer Mandanten. Der Betrieb muss die Abgrenzung vor der Bereitstellung prüfen.

- **Z1 – unmittelbare Einsicht.** Stelle vor Ort die geforderte Einsicht mit den vorhandenen Analysefunktionen und wirksam auf Lesen begrenzten Rechten bereit. Die GoBD schließen eine Fernabfrage der Finanzbehörde aus. Prüfe durch einen echten Testzugang, ob alle benötigten Auswertungen und ausschließlich zulässige Bestände erreichbar sind. Ein allgemeiner Webzugang kann zu weit reichen. Manche Ansichten sind dem Inhaber vorbehalten. Kläre fehlende Auswertungen mit der Prüfungsstelle und richte den erforderlichen Zugriff passend ein. Gib keine Inhaberschlüssel aus.
- **Z2 – mittelbare Auswertung.** Die zuständige Person wertet nach Vorgabe der Prüfungsstelle mit den vorhandenen Funktionen aus. Halte Filter, Zeitraum, Programmstand, Ergebnis und Kontrollsummen fest. Beziehe benötigte Vor- und Nebensysteme ein.
- **Z3 – Datenüberlassung.** Für einen regulären Arbeitsbereich mit Journal lädt der Inhaber das Jahrespaket über **Kanzlei → GoBD-Prüfungsexport**. Es umfasst das verbundene Jahr. Bei eigenständigen Jahresakten sowie weiteren, nicht verbundenen Abschlüssen liefert **Buchhaltung → Export → GDPdU** nur das jeweils gewählte Journal mit seinen Begleitdaten. Ergänze dort die getrennte Änderungshistorie, Originale, System- und Verfahrensstände und die weiteren angeforderten Aufzeichnungen. Erhalte bei der Übernahme eines einzelnen Journals die vollständigen Ursprungsbestände und deren Auswertungsmöglichkeiten. Kontrolliere Auswahl und ausgeschlossene Daten in der Vorschau und in `Hinweise.txt`. Bei einem engeren Prüfauftrag den Umfang vor der Weitergabe abstimmen. Ergänze angeforderte externe Originale, weitere Programme, Strukturinformationen und Verfahrensstände. Das ZIP enthält personenbezogene Daten im Klartext. Verwende den vereinbarten geschützten Übertragungsweg und dokumentiere Übergabe und Empfang.

### Technische Gegenprobe für den vollständigen Prüfungsexport

Das Hilfsprogramm prüft das Jahrespaket aus dem Bereich Kanzlei. Der GDPdU-Auszug einer einzelnen Jahresakte besitzt einen anderen Aufbau. Führe den folgenden Aufruf aus dem Ordner `v3` mit Python 3 auf lokalen Kopien aus. Verwende für jeden Monat einen eigenen, zum damaligen Abschluss getrennt verwahrten Nachweis. Wiederhole die Option `--reference` für alle verfügbaren Referenzen. Die Nachweise im selben ZIP sind keine unabhängigen Vergleichswerte.

```sh
python3 scripts/audit-check.py /pruefung/Pruefung.zip --require-references \
  --reference /referenzen/Januar.json \
  --reference /referenzen/Februar.json
```

Der Lauf liest das Paket ohne Entpacken. Er prüft unter anderem die Dateiliste und Hashwerte, CSV-Strukturen, Datentypen, Schlüssel, Kontensummen, Rechnungspositionen, Zahlungen, Monatsfestschreibungen und die zugehörigen Satzsperren. Bei vorhandenem Monatsstatus gleicht es auch vorläufige Sperren mit dem letzten zugehörigen Protokolleintrag ab. Bei Fehler endet er mit einem Rückgabewert ungleich null. Vergleiche die Anzahl der Referenzen mit den erwarteten Monaten. Kläre fehlende Monate und alle Hinweise einzeln. Prüfe die Buchungen anhand der Originale und ermittle unabhängig die erwarteten Summen. Der technische Abgleich erbringt keinen Nachweis über fehlende Vorgänge außerhalb des Pakets. Öffne anschließend eine Kopie des Pakets mit der vereinbarten Zielsoftware und protokolliere Version, Tabellen, Zeichenkodierung, Datums- und Zahlenformate, Beziehungen, Ergebnisse und Abweichungen.

Mit `--require-references` müssen mindestens eine Festschreibung und zu jeder Festschreibung eine separate Referenz vorliegen. Ohne die Option meldet das Hilfsprogramm fehlende Referenzen als Hinweis. Kontrolliere die erwarteten Monate unabhängig anhand des Abschlusskalenders. Ein Monat, der sowohl im Paket als auch in der Referenzliste fehlt, kann sonst unbemerkt bleiben. Der Vergleich prüft verfügbare Erfassungs- und Buchungsrevisionen, den Buchungsverlauf, Steueraufteilungen samt Storno sowie die in den Monatsnachweisen enthaltenen Quellfelder. Frühere Nachweisformate enthalten weniger Felder.

Suche bei direkten Eingaben in den Jahresakten im **Abschlussverlauf** den richtigen Mandanten und Abschluss. Gleiche die gespeicherten Bilanz-, GuV-, Kapital- und Steuerwerte mit der Berechnung oder den vorgelagerten Einzelaufzeichnungen ab. Kontrolliere Anhangänderungen und entfernte Entwürfe. Sichere die angeforderte Auswahl und die Arbeitsunterlagen separat. Prüfe den Empfängerkreis vor jeder Weitergabe.

## 6. Änderungs- und Freigabeverzeichnis

| Gültigkeit und Version | Änderung und Begründung | Archiv der Vorversion und Testnachweise | Offene Punkte und Frist | Freigabe, Datum |
| --- | --- | --- | --- | --- |
| [eintragen] | [eintragen] | [eintragen] | [eintragen] | [eintragen] |

Die [GoBD im amtlichen AO-Handbuch 2026](https://ao.bundesfinanzministerium.de/ao/2026/Anhaenge/BMF-Schreiben-und-gleichlautende-Laendererlasse/Anhang-33/inhalt.html) erläutern insbesondere Zeitnähe in Rz. 45–52, Belege und Verbuchung in Rz. 61–99, Kontrollen und Änderungsschutz in Rz. 100–112, Aufbewahrung und Migration in Rz. 113–144, Dokumentation in Rz. 145–155 sowie Datenzugriff in Rz. 156–178. Beachte zudem [§ 145 AO](https://www.gesetze-im-internet.de/ao_1977/__145.html), [§ 146 AO](https://www.gesetze-im-internet.de/ao_1977/__146.html) und die [BMF-Hinweise zur Datenüberlassung](https://ao.bundesfinanzministerium.de/ao/2026/Anhaenge/BMF-Schreiben-und-gleichlautende-Laendererlasse/Anhang-33/anlage.html). Die Vorlage ist vom Betrieb zu vervollständigen und freizugeben.
