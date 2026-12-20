# OpenBilanz 3 · Handbuch

[← Schnellstart](README.md) · [App öffnen](https://openbilanz.de/app/) · [Installation und MCP](BETRIEB.md)

| Bereich | Direkt zum Thema |
| --- | --- |
| Einrichten | [Eigene Firma](#eigene-firma) · [Kontakte und Artikel](#kontakte-und-artikel) · [Entwürfe](#entwurf-fortsetzen) |
| Verkaufen | [Angebot und Rechnung](#vom-angebot-zur-rechnung) · [Warenkorb](#warenkorb-importieren) · [Zahlungen](#zahlungen-und-mahnwesen) |
| Kalkulieren | [Material](#materialpreise) · [Arbeitszeit und Anfahrt](#arbeitszeit-und-anfahrt) |
| Betrieb | [Aufträge](#aufträge) · [Einkauf und Lager](#einkauf-und-lager) · [Planung und EÜR](#planung-und-eür) |
| Buchhaltung | [Jahresakten](#jahresakten) · [Bank und Belege](#bank-und-belege) · [Monatsabschluss](#monatsabschluss) · [Kanzlei und Jahreswechsel](#kanzlei-und-jahreswechsel) · [GoBD-Prüfungsexport](#gobd-prüfungsexport) |
| Hilfe | [Finanzfragen](#finanzfragen) · [Sicherung](BETRIEB.md#sicherung-und-migration) · [Fehlerbericht](#fehlerbericht) · [Funktionsgrenzen](#funktionsgrenzen) |

## Eigene Firma

Mit [einem Beispieljahr](https://openbilanz.de/app/?beispiel) oder [drei verknüpften Beispieljahren](https://openbilanz.de/app/?demo) kannst du die Jahresakten getrennt von deinen eigenen Daten ausprobieren. **Beispiel beenden** führt zur App zurück. Beim Neuladen beginnt die Übung von vorn.

Die App beginnt beim ersten Start mit der fiktiven Hafenblick GmbH. Gespeicherte Änderungen an der Beispielfirma gehen beim Neuladen verloren. Wähle **Eigene Firma öffnen**, um eine eigene Firma mit Kalenderjahr anzulegen oder eine [Sicherung als Kopie zu importieren](BETRIEB.md#sicherung-und-migration).

Unter **Arbeitsbereich → Profil für neuen Arbeitsbereich** die Option **Einzelunternehmen / selbstständig** auswählen und den vollständigen Namen oder Geschäftsnamen eintragen. Im laufenden Arbeitsbereich können Inhaber das Profil über den Namen links oben ändern. Die Umstellung verändert weder Buchungen noch ausgestellte Dokumente. Der Jahreswechsel übernimmt das Profil.

Bestehende Arbeitsbereiche starten mit dem bisherigen Profil für Kapitalgesellschaften. Im Einzelprofil werden Steuermodell und automatische Steuerfristen deaktiviert. Das gilt auch für MCP. Eigene Aufgaben, Zahlungstermine und Mahnungen bleiben verfügbar. Der Kontenrahmen und die Journalbilanz sind unverändert. Unter Betrieb steht die EÜR-Arbeitsübersicht zur Verfügung. Eine persönliche Einkommensteuerberechnung und Steuererklärung sind nicht enthalten.

- **Firmen** zeigt die Geschäftsjahre als getrennte Arbeitsbereiche mit Bankbestand, Entwürfen und offenen Vorgängen. Suche, Jahresfilter und Favoriten helfen beim Wechsel. Lokale Daten sind über das Browserprofil zugänglich. Im Serverbetrieb enthält die Firmenliste nur ausdrücklich freigegebene Arbeitsbereiche. V3 speichert Favoriten je Zugang und Arbeitsbereich in diesem Browser. Setze Favoriten nach einem Schlüsselwechsel oder dem Umstieg von namensgebundenen Favoriten erneut.
- **Übersicht → Anpassen** bietet die Vorlagen Standard, Geschäftsführung und Buchhaltung. Drei Kennzahlen lassen sich auswählen und tauschen. Verlauf, Liquiditätsvorschau, Journal, Aufgaben und Termine lassen sich einzeln einblenden. Die Einstellungen gelten im aktuellen Browser je Arbeitsbereich und Zugang. Zwei Serverzugänge mit gleichem Anzeigenamen haben eigene Einstellungen. Nach einem Wechsel des Zugangsschlüssels oder beim ersten Wechsel von namensgebundenen Einstellungen kann die Standardansicht erscheinen. Die Vorschau schätzt sechs Monatsendstände auf Basis von Bankbestand, offenen Rechnungen und monatlichen Verträgen.

Mit **Strg + K** oder **⌘ + K** suchst du nach Seiten und Buchungen. Auf dem Smartphone öffnest du das Menü links oben.

## Kontakte und Artikel

- **Kontakte** bündelt Kunden und Lieferanten, Adressen und offene Beträge pro Geschäftspartner. Über **Posten erfassen** übernimmst du den Kontakt in einen Entwurf. Die Beträge beruhen auf verknüpften Posten. Bestehende Namen werden nicht automatisch zugeordnet. Archivierte Kontakte bleiben mit früheren Posten verknüpft.

- **Kontakte → CSV importieren** liest CSV und TSV mit Überschriften, auch aus Windows-1252. Die Spalten lassen sich manuell zuordnen. Eine Vorlage steht zum Download bereit. Der Import zeigt Fehler je Zeile, überspringt vorhandene Namen und wählt mögliche E-Mail-Dubletten ab. Gemeinsame E-Mail-Adressen kannst du nach Prüfung freigeben. Maximal 500 Kontakte pro Datei, 1 MB.
- **Rechnungen → Artikel → Artikel importieren** übernimmt ausgewählte Positionen aus Warenkörben oder Lieferantenrechnungen in den Artikelstamm. Prüfe Nettopreis, Marge oder Aufschlag sowie Verkaufssteuersatz. Bei 0 % Aufschlag ist der Verkaufspreis gleich dem Einkaufspreis. Die Vorschau zeigt fehlende und doppelte Artikelnummern. Bereits existierende Artikel bleiben unverändert. Neue Artikel starten mit der Vorgabemenge 1. Der interne Einkaufspreis wird bei Verwendung in Angeboten oder Aufträgen als Kostenvorgabe übernommen.
- **Rechnungen → Nummernkreise** setzt Kürzel, Startwert und Mindeststellenzahl für Angebote, Aufträge, Bestätigungen, Lieferscheine und Rechnungen. Der Vorschlag berücksichtigt das Geschäftsjahr und die höchste vorhandene Nummer desselben Formats. Bei Rechnungen zählen auch nummerierte Ausgangsentwürfe. Abweichende manuelle Nummern bleiben möglich. Der Vorschlag ist keine Reservierung.

Für wiederkehrende Leistungen lassen sich Vorlagen mit Platzhaltern wie `Montage in {{Ort}}` speichern. Ersetze die Platzhalter vor dem Speichern der Rechnung.

## Vom Angebot zur Rechnung

1. **Angebot erstellen.** Öffne **Rechnungen → Angebote → Angebot erstellen**. Wähle einen Kunden oder trage den Namen frei ein. Prüfe Anschrift, Nummer, Betreff und Gültigkeit.
2. **Positionen ergänzen.** Kombiniere Artikel, Vorlagen und Freitext. Ein [Warenkorb](#warenkorb-importieren) liefert Material. Ergänze bei Bedarf [Arbeitszeit und Anfahrt](#arbeitszeit-und-anfahrt). Unter **Details** änderst du Einheit, Artikelnummer, Rabatt und Kalkulation. Die Artikelstammdaten bleiben erhalten.
3. **Angebot speichern.** Richte unter **Rechnungen → Briefpapier** die Firmendaten ein. Lade das Angebots-PDF und prüfe es vor dem Versand.
4. **Angebot auswählen.** Klicke beim Angebot auf **In Rechnung übernehmen**. Alternativ öffnest du **Neu → Rechnung**. Im Feld **Geschäftspartner** suchst du nach Name, Ort oder E-Mail. Klicke in **Leistung oder Referenz**, um Angebote des Kunden nach Nummer oder Betreff zu finden.
5. **Übernahme prüfen.** Das Angebot bleibt unverändert. Prüfe Positionen, Fälligkeit und Rechnungsnummer. Waren bereits Positionen oder ein Betrag eingetragen, bestätige den Austausch. Mit **Vorherige Eingaben wiederherstellen** kommst du vor dem Speichern zur ursprünglichen Fassung zurück.
6. **Entwurf einreichen.** Wähle **Rechnungsentwurf anlegen**. Nach der Freigabe im **Posteingang** kannst du die Rechnung ausstellen.

**Ohne Angebot** wählst du bei **Neu → Rechnung** eine Forderung oder Verbindlichkeit. Trage einen freien Leistungstext und entweder einen Gesamtbetrag oder einzelne Positionen ein. **Zur Prüfung vorlegen** legt einen Entwurf an. Der Versand erfolgt separat.

**Angebot fehlt in der Liste?** Prüfe, ob du eine Forderung, den passenden Kunden und Freigaberechte hast. Abgelehnte oder bereits abgerechnete Angebote sowie Angebote mit zugehörigem Auftrag erscheinen hier nicht. Einen bestehenden Auftrag rechnest du unter [Aufträge](#aufträge) ab.

### Dokumente und Versand

- **Rechnungen → Angebote → Status und Wiedervorlage** dokumentiert Versand, Annahme oder Ablehnung mit Datum und interner Notiz. Fällige Wiedervorlagen erscheinen in der Übersicht und unter Aufgaben. Der Eintrag führt zur gefilterten Angebotsliste. Vor der Weiterverarbeitung abgelehnte Angebote wieder öffnen. Die Annahme wird manuell erfasst, es gibt kein öffentliches Kundenportal.

- **Rechnungen → Briefpapier** speichert Firmendaten, Logo und Akzentfarbe. Bei einer freigegebenen, unbezahlten Forderung öffnet **Rechnungs-PDF erstellen** die Eingabe für Nummer, Anschrift und Leistungsdatum. Bei einem Pauschalbetrag ist der Steuersatz erforderlich. Prüfe die Vorschau vor **Ausstellen und PDF laden**. Die Ausstellung fixiert die Rechnungsdaten. Bei erneutem Download wird das PDF aus diesen Angaben neu erzeugt. Bewahre die ausgegebene Datei separat auf. Die Vorschau zeigt auch die geplante Journalbuchung. Die Ausstellung verschickt keine E-Mail. Der UBL-Export bleibt ein separat zu prüfender Entwurf.

- **E-Mail vorbereiten** erzeugt zu einem Angebot, einer Auftragsbestätigung, einem Lieferschein oder einer ausgestellten Rechnung eine EML-Datei mit PDF-Anhang. Die Übernahme als editierbarer Entwurf hängt vom Mailprogramm ab. Der Download verschickt keine Nachricht und ändert den Angebotsstatus nicht.
- **Rechnungs-PDF erstellen → Überweisungs-QR-Code** hinterlegt optional die Überweisungsdaten mit einer deutschen IBAN im [EPC-Format](https://www.europeanpaymentscouncil.eu/document-library/guidance-documents/quick-response-code-guidelines-enable-data-capture-initiation?documents_id=607). Die Software prüft Format und Prüfsumme, nicht die Kontoinhaberschaft. Vor Freigabe Name, IBAN, Betrag und Verwendungszweck abgleichen. Der Code enthält den ursprünglichen Gesamtbetrag und bleibt nach Teilzahlungen unverändert. Bei einem offenen Restbetrag deshalb die Zahlungsdaten separat prüfen. Es gibt keine automatische Abbuchung.

### Ausgangsrechnung ins Journal übernehmen

Bei Kapitalgesellschaften mit Sollversteuerung bucht **Ausstellen und PDF laden** die Forderung auf 1200. Entwurf, Freigabe des offenen Postens, Vorschau und spätere Downloads verändern das Journal nicht.

1. Prüfe in der PDF-Vorschau Datum, Soll, Haben und Betrag jeder Zeile. Eine Rechnung über 119 € mit 19 % ergibt 100 € von 1200 an 4400 und 19 € von 1200 an 3806. Für 7 % gelten 4300 und 3801. Die Steuer wird je Satz einmal gerundet.
2. Buche den Zahlungseingang von **1800 an 1200** und ordne ihn der Rechnung zu. Bei eindeutiger Rechnungsnummer im Verwendungszweck und passendem Betrag schlägt die Bankmaske 1200 vor. Auch Teilzahlungen verringern die Forderung. Eine erneute Erlösbuchung würde den Umsatz verdoppeln.
3. Bei Skonto bis 10 % der Rechnung mindert der Ausgleich die Forderung um den Restbetrag. Bei 19 % oder 7 % werden Erlösschmälerung und Steuer getrennt korrigiert. Bei gemischten Steuersätzen erfolgt die Aufteilung nach den Bruttosummen je Satz. Bei neuen Ausgleichen verteilt OpenBilanz übrig gebliebene Cent nach den größten Bruchteilen. Bei Gleichstand erhält der höhere Steuersatz den zusätzlichen Cent. Bereits gebuchte Ausgleiche bleiben unverändert. Für Rechnungen der verbundenen Jahresakte übernimmt OpenBilanz die belegte Aufteilung auch beim Vortrag. Alte Vorträge ohne Aufteilung anhand der Ursprungsrechnung prüfen. Bei mehreren Sätzen ohne aufgeschlüsselte Quelle die Berichtigung gesondert erfassen. Bei Eingangsskonto und Vorsteuerabzug mindert der Ausgleich auch die Vorsteuer. Ohne Vorsteuerabzug als Kleinunternehmer wird der volle Nachlass vom Aufwand abgezogen. Bei älteren Bruttobuchungen prüfe die Steuerkonten und das Ergebnis vor dem Abschluss. Korrigiere Abweichungen durch Storno und Neuzuordnung und bewahre den früheren Nachweis auf. Beim Lösen der Zahlung entstehen Gegenbuchungen für diese Korrektur. Die Bankbuchung bleibt bestehen. Bei mehreren Erlöskonten für 0 % muss die Aufteilung gesondert geprüft werden.
4. Über **Rechnung stornieren** erzeugst du für eine unbezahlte Rechnung die Gegenbuchungen zum Stornodatum. Löse zuvor etwaige Zahlungszuordnungen und prüfe eine Erstattung separat. Die Originalbuchungen bleiben stehen. Einzelne Rechnungszeilen lassen sich im Journal nicht stornieren.

**Datum und Steuerart.** Bei Leistung und Rechnung im selben Monat gilt das Rechnungsdatum. Bei späterer Ausstellung im selben Jahr gilt grundsätzlich das Leistungsdatum gemäß [§ 13 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html). Für innergemeinschaftliche Lieferungen zählt das Rechnungsdatum, spätestens das Ende des Folgemonats der Lieferung. Gesperrte Buchungsmonate verhindern die automatische Buchung. Prüfe bei rückwirkender Erfassung bereits abgegebene Voranmeldungen.

**Sonderfälle.** Bei Steuerbefreiung, Reverse Charge und nicht im Inland steuerbaren Leistungen wählst du das Erlöskonto in der Maske. Der Nullsteuersatz nach § 12 Abs. 3 läuft über 4290 und Kennzahl 87. Für Kleinunternehmer verwendet die automatische Buchung ab 2026 Konto 4184. Die bisherige Zuordnung von 4185 bleibt für Altbestände erhalten. Grundlage sind der [DATEV-Kontenrahmen SKR04](https://www.datev.de/web/de/shop/produkt-details/kontenrahmen-datev-skr-04-11175) und die [Vordrucke zur Voranmeldung 2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/2025-12-29-vordruckmuster-USt-voranmeldung-2026.pdf?__blob=publicationFile&v=7).

**EU-Rechnungen.** Bei Reverse Charge wählst du auch ohne Journalbuchung zwischen Inland und einer sonstigen EU-Leistung. Für Warenlieferungen verwendet V3 die Kundenanschrift als Lieferanschrift. Weicht das Ziel ab, prüfe den Fall gesondert. Nordirland (XI) zählt bei Waren zum Gemeinschaftsgebiet. Das Format der USt-IdNr. allein belegt weder ihre Gültigkeit noch die Warenbewegung. Prüfe Bestätigung, Nachweise und Zusammenfassende Meldung. Vervollständige vor der Ausstellung das Briefpapier einschließlich Fußzeile. In den Jahresakten kommen Sitz, Registerdaten und Geschäftsführung aus den Stammdaten. Bereits ausgestellte Belege bleiben unverändert.

**Ohne Journalbuchung ausstellen** ist für bereits manuell gebuchte Rechnungen und Fälle wie Vorausrechnungen, jahresübergreifende Leistungen oder abweichende Steuersätze vorgesehen. Im Einzelprofil mit EÜR und bei Istversteuerung außerhalb der Kleinunternehmerregelung erfolgt die Ausstellung automatisch ohne Journalbuchung. Prüfe die Buchung separat. Bei diesen Rechnungen erzeugt auch das Storno keine Journalzeilen.

## Entwurf fortsetzen

Wechsle direkt über das linke Menü zu Kontakten oder anderen Seiten. **Rechnung fortsetzen** und **Angebot fortsetzen** bringen dich zu deinen Eingaben zurück. **Zurück** führt zur Übersicht. Erst das erfolgreiche Speichern oder **Entwurf verwerfen** mit Bestätigung entfernt den Zwischenstand.

| Was bleibt erhalten? | Gültigkeit |
| --- | --- |
| Kopfdaten und übernommene Positionen | Getrennt nach Arbeitsbereich, Benutzer, Rolle und Jahr |
| Lokaler Zwischenstand | Im selben Browser-Tab auch beim Neuladen, sofern der Sitzungsspeicher verfügbar ist |
| Zwischenstand im Serverbetrieb | Im Arbeitsspeicher bis zum Neuladen |
| Importvorschau und Originaldatei | Zum Behalten der Positionen vor dem Seitenwechsel **Auswahl übernehmen** wählen. Die Datei selbst wird hier nicht abgelegt. |

Ein eingereichter Entwurf steht im **Posteingang**. Die Links zum Fortsetzen betreffen nur die laufende Eingabe.

## Warenkorb importieren

Für DATANORM, GAEB und IDS Connect öffne **Lieferanten vergleichen**. [Anleitung mit Beispieldateien und Preisvergleich](EINKAUF.md)

1. Öffne den gespeicherten Warenkorb im Shop, aktualisiere die Preise und exportiere ihn.
2. Öffne in der Rechnung oder im Angebot **Warenkorb oder Rechnung importieren**. Wähle eine Datei oder unter **Aus OpenBilanz** eine vollständig bezahlte Eingangsrechnung mit Einzelpositionen aus dem aktuellen Jahr oder ein PDF aus dem Belegarchiv.
3. Wähle nur die benötigten Positionen aus. Prüfe Nettopreis, Preiseinheit, Umsatzsteuer und [Marge oder Aufschlag](#materialpreise).
4. Klicke auf **Auswahl übernehmen**. Kontrolliere die Bezeichnungen und Artikelnummern. Lieferanten-Artikelnummern stehen später auf der Rechnung, sofern du sie nicht entfernst.

**Für einen neuen Preisstand** nutze **Nur Preise aktualisieren**. Prüfe den Lieferanten. Artikelnummer und Einheit müssen eindeutig übereinstimmen. Mengen, Steuersätze und Texte bleiben erhalten. Erneutes Hinzufügen kann Positionen verdoppeln.

| Quelle | Was lässt sich übernehmen? |
| --- | --- |
| [CSV](examples/carts/warenkorb.csv), TSV, [Excel](examples/carts/material.xlsx) | Kopfzeile mit zuordenbaren Spalten. XLSX mit einem Blatt und festen Werten. Bei unklarer Preisüberschrift die Nettopreise bestätigen. |
| Webshop und Beschaffung | [SAP OCI](examples/carts/oci.txt), [cXML PunchOut](examples/carts/punchout.cxml), [Peppol Punch Out](examples/carts/peppol.xml), [UBL Order](examples/carts/bestellung.xml) |
| E-Rechnung | [UBL](examples/carts/rechnung.xml) und [CII](examples/carts/zugferd.xml) für Rechnungen des Typs 380 in EUR. Bei PDF muss genau eine passende Rechnungs-XML enthalten sein. |
| PDF mit Texttabelle | Die unten beschriebenen Layouts von GC Online Plus und Weinmann & Schanz. Gescannte Tabellen lassen sich hier nicht als Positionen übernehmen. |

Die [Beispieldateien](examples/carts) zeigen die Importfelder. Die Anwendung liest die Dateien im Browser. Sie meldet sich weder im Shop an noch prüft sie einen Zahlungsstatus anhand der Datei. Die Übernahme verbucht keine zweite Ausgabe.

**Grenzen.** Bis zu 100 Positionen, 1 MB je Textdatei und 5 MB je PDF. Für PDF-Tabellen gelten höchstens 16 Seiten. Mengen können bis zu drei Nachkommastellen haben. In Tabellenexporten Tausendertrennzeichen weglassen. Fehlende Einheiten gelten als Stück, fehlende Währungen als EUR. Zu- oder Abschläge einer Rechnungsposition fließen über den Nettowert ein. Berücksichtige Versand und Rabatte auf Dokumentebene separat.

### GC Online Plus

Unter **Warenkorb oder Rechnung importieren** kannst du Warenkorb-PDFs von GC Online Plus mit Texttabelle öffnen. Der Import übernimmt Artikelnummer, mehrzeilige Beschreibung, Menge, Einheit und Nettopreis. Er prüft Menge × Nettopreis gegen den Nettowert jeder Position sowie die Summe gegen den Netto-Gesamtwert. Listenpreise, Lieferadressen und Lagerkennzeichen bleiben außen vor.

Der Warenkorb enthält keinen Umsatzsteuersatz. Gib ihn bei Bedarf unter **USt für Auswahl (%)** ein. Ohne eigene Kalkulation sind 0 % Aufschlag vorbelegt. Die Vorschau zeigt die Einkaufssumme der ausgewählten Positionen vor der Verkaufskalkulation.

### Weinmann & Schanz

Unter **Warenkorb oder Rechnung importieren** liest OpenBilanz auch die getesteten PDF-Tabellen von Weinmann & Schanz für Bestelleingangsbestätigungen und Rechnungen mit Textschicht (bis 16 Seiten). Der Import prüft die rabattierten Positionssummen gegen Netto, Umsatzsteuer und Endbetrag. Für die Übernahme ohne Aufschlag sind bis zu vier Nachkommastellen beim Einzelpreis möglich. Für denselben Auftrag nur eines der beiden Dokumente übernehmen. Der Import legt Positionen an und erfasst keine Zahlung.

Der Import liest `SKU`, `QTY`, `TITLE` und `SINGLE_PRICE` automatisch. Die optionale Spalte `TOTAL_PRICE` dient zur Kontrolle der Positionssumme. Bei Abweichungen zeigt der Import die betroffene Zeile. Die Auswahl zeigt den Gesamtpreis vor Kalkulation. Die Kommissionsfelder bleiben unberücksichtigt.

Da `SINGLE_PRICE` keine Steuerangabe enthält, vor der Übernahme prüfen und bestätigen, dass der Export Nettopreise enthält. Ohne gespeicherte Kalkulation steht der Aufschlag danach auf 0 %. Eigene Margen und Warengruppen greifen wie bisher. Die USt für den Verkauf separat festlegen. Unter **Spalten zuordnen** können Preise auch abgewählt werden.

## Materialpreise

Unter **Rechnungen → Kalkulation** kann eine Person mit Freigaberecht die Vorgaben des Betriebs speichern. Diese gelten für neue Positionen und werden beim Jahreswechsel übernommen. Der Wechsel der Vorgaben verändert keine bestehenden Angebote oder Rechnungen.

Wähle die Kalkulationsart und einen Prozentsatz. Bei 80 € Einkaufspreis netto ergeben sich folgende Verkaufspreise.

| Methode | Rechnung | Verkauf netto |
| --- | --- | --- |
| 20 % Marge vom Verkaufspreis | 80 € ÷ (1 − 0,20) | 100 € |
| 20 % Aufschlag auf den Einkaufspreis | 80 € × (1 + 0,20) | 96 € |

Die Marge muss unter 100 % liegen. Ein leerer Prozentsatz lässt den Preis offen. Mit 0 % übernimmst du den Nettopreis. Beim Warenkorbimport in Angebote und Kundenrechnungen lässt sich die gespeicherte Vorgabe vor der Übernahme anpassen. Bei Artikeln und freien Positionen öffnet **Verkaufspreis kalkulieren** die Einzelkalkulation. Erst die Bestätigung setzt den Verkaufspreis. Der Beispielpreis, die Marge und der Einkaufspreis stehen nicht auf dem Kundendokument.

Bei einer Preiseinheit von 100 Metern und einem Einkaufspreis von 240 € kostet ein Meter 2,40 €. Mit 25 % Aufschlag beträgt der Verkaufspreis 3 € pro Meter.

### Kundenrabatte und Warengruppen

- **Rechnungen → Kalkulation → Gruppe hinzufügen** speichert bis zu 50 Gruppen mit eigener Marge oder eigenem Aufschlag. Auf Wunsch ein Artikelpräfix eintragen, beispielsweise `V-` für Ventile. Unter **Artikel** lassen sich Gruppen ausdrücklich zuweisen. Der Import prüft zuerst die Artikelnummer im aktiven Stamm, dann das längste passende Präfix. Fehlt ein Treffer, gilt die allgemeine Vorgabe. Die Gruppe lässt sich für jede Importzeile ändern. Prüfe bei verschiedenen Lieferanten insbesondere gleichlautende Artikelnummern. Bereits gespeicherte Verkaufspreise im Stamm bleiben bestehen.
- **Kontakte → Bearbeiten → Kundenrabatt** erlaubt bis zu 99,99 %. Der Rabatt gilt für neue Material- und Freitextpositionen in Angeboten und Kundenrechnungen. Arbeitszeit lässt sich einbeziehen. Anfahrten und Eingangsrechnungen bleiben ausgenommen. Ein Pauschalbetrag ohne Einzelpositionen wird nicht rabattiert.
- Der Preis pro Einheit vor dem Rabatt und der berechnete Preis nach Rabatt werden getrennt gespeichert. Beispiel mit 16,80 € Einkauf, 30 % Marge und 10 % Kundenrabatt ergibt 24 € vor Rabatt und 21,60 € netto danach. Der Rabatt mindert die tatsächlich erzielte Marge. Bei der Übernahme in die Rechnung bleiben die angebotenen Konditionen erhalten. **Vorgabe nutzen** wendet die aktuelle Kontaktvorgabe an. Über das Feld **Rabatt (%)** kannst du sie je Position ändern. Das PDF nennt den berücksichtigten Prozentsatz und zeigt den reduzierten Einzelpreis.

## Arbeitszeit und Anfahrt

Über **Arbeitszeit hinzufügen** pro Tätigkeit die Stunden als Dezimalzahl, Stundensatz, Umsatzsteuer und optional den Arbeitstag eingeben. 2 Stunden 30 Minuten sind 2,5 Stunden. Bei zeitabhängiger Gerätemiete **Als Arbeitszeit ausweisen** abwählen. Die Zusammenfassung zeigt Stunden, Arbeitslohn netto und die übrigen Positionen netto. Das PDF führt die Tätigkeiten einzeln auf.

**Anfahrt hinzufügen** übernimmt die gespeicherten Werte und den optionalen Steuersatz in eine eigene Position. Gib die Strecke in Kilometern und die Fahrzeit in Minuten jeweils für eine Richtung an. Für eine Pauschale genügt der Grundpreis. Die Berechnung verwendet Nettowerte.

1. Bei Hin- und Rückfahrt verdoppeln sich Strecke und Dauer. Freikilometer werden einmal je Einsatz abgezogen. Die verbleibenden Kilometer werden mit dem Kilometerpreis multipliziert.
2. Fahrzeit in Stunden × Personen × Stundensatz ergibt den Zeitanteil. Die Personenzahl beeinflusst nur diesen Teil. Strecke und Zeit werden je Einsatz separat auf Cent gerundet.
3. Grundpreis, Kilometeranteil und Zeitanteil werden addiert und bei Bedarf auf den Mindestpreis angehoben. Anschließend kommen Nebenkosten wie Maut und Parken hinzu.
4. Der Preis pro Einsatz wird mit der Anzahl der Einsätze multipliziert. Für unterschiedliche Anfahrten eigene Positionen anlegen. Fahrzeit wird separat von den Arbeitsstunden vor Ort berechnet.

Beispiel mit 25 km einfacher Strecke, Rückfahrt, 10 Freikilometern und 0,75 €/km ergibt 30 € für die Strecke. Zweimal 30 Minuten mit zwei Personen zu je 45 €/Std. ergeben 90 €. Mit 12 € Grundpreis und 4 € Parken kostet die Anfahrt **136 € netto je Einsatz**. Das Kunden-PDF zeigt Anzahl, Einzelpreis und Betrag der Anfahrt. Die interne Aufteilung bleibt im Arbeitsbereich. Strecke und Fahrzeit kannst du selbst eingeben oder nach Prüfung aus der Entfernungsschätzung übernehmen.

### Strecke und Fahrzeit

**Anfahrt hinzufügen → Strecke und Fahrzeit ermitteln** übernimmt die Start-PLZ vom Briefpapier sowie das Ziel vom Kontakt oder aus dem Angebot. Eine abweichende Baustellen-PLZ kann für die Schätzung eingetragen werden. **Aus PLZ schätzen** verwendet nur lokal verfügbare deutsche Postleitzahldaten. Die Luftlinie zwischen den rechnerischen Mittelpunkten wird mit dem Umwegfaktor multipliziert und durch die Geschwindigkeit geteilt. Die veränderbaren Startwerte 1,25 und 50 km/h sind Annahmen. Die Schätzung berücksichtigt weder das Straßennetz noch den Verkehr. Bei gleicher PLZ oder nicht plausibler Entfernung die Werte manuell eintragen. Prüfe den Vorschlag vor der Übernahme. Die Hin- und Rückfahrt wird erst im nächsten Rechenschritt berücksichtigt.

[Datenquelle und optionale Straßenroute einrichten](BETRIEB.md#streckenberechnung)

## Aufträge

Die Auftragsverwaltung ist für Einzelunternehmen und Kapitalgesellschaften verfügbar. Im Mehrbenutzerbetrieb können Personen mit Freigaberecht oder Eigentümerrolle Aufträge und Leistungen bearbeiten. Wer den Arbeitsbereich nur lesen darf, sieht auch interne Kosten und Zeiten. Interne Angaben gehören deshalb nur in einen dafür vorgesehenen Arbeitsbereich.

### Zeit erfassen

Unter **Aufträge → Leistungen** kannst du die Stempeluhr starten oder Zeiten nachträglich eintragen. Im laufenden Geschäftsjahr bleibt die Uhr auch beim Schließen der App gespeichert. Im Beispielmodus gehen Änderungen beim Neuladen verloren. Unter **Zeit prüfen** lassen sich gestoppte Zeiten korrigieren. Erst **Arbeitszeit speichern** legt die Leistung an. Vor der Schlussabrechnung und dem Jahreswechsel alle offenen Stempelzeiten übernehmen oder verwerfen.

| Situation | Vorgehen |
| --- | --- |
| Erst Werkstatt, dann zum Kunden | Unter **Wechseln** den nächsten Auftrag oder eine neue Tätigkeit wählen. Der alte Abschnitt endet in derselben Minute, in der der nächste beginnt. Bei einer Fahrzeit prüfen, ob sie bereits in der Anfahrt enthalten ist. |
| Mehrere Pausen | Die Uhr jeweils pausieren und fortsetzen. Alternativ die gesamte Pausendauer oder die einzelnen Zeiträume in Reihenfolge eintragen. Beim Stoppen während einer Pause zählt die Pause bis zum Ende. Die Zeit einer anderen Tätigkeit über **Wechseln** abgrenzen. |
| Nachteinsatz | Die Uhr teilt den Einsatz beim nächsten Schritt am Folgetag um Mitternacht. Bei manueller Erfassung unter **Schichtende → Am Folgetag** Pausen und Rechnungszeit pro Tag prüfen. Beide Tage bekommen eigene Positionen. Mit **Nur bis Mitternacht** lässt sich ein vergessener Stopp korrigieren. |
| Jahreswechsel oder länger vergessene Uhr | Bei einem Wechsel des Geschäftsjahrs oder mehr als einem Kalendertag Abstand endet die Uhr am Starttag um 24 Uhr. Ende korrigieren und fehlende Zeit im jeweiligen Jahr ergänzen. |
| Zeitumstellung | Maßgeblich ist die lokale Gerätezeit in ganzen Minuten. Am Umstellungstag die Korrektur um eine Stunde nur wählen, wenn der Einsatz den Wechsel umfasst. Bei einer Pause über den Wechsel die tatsächliche Pausendauer in Minuten eintragen. Die wiederholte Stunde im Herbst ist nicht eindeutig. |
| Gleiche Schicht für mehrere Personen | In **Zeit erfassen** weitere Personen hinzufügen. Zeiten, Pausen, Sätze und Notizen gelten für alle ausgewählten Personen. Bei Überschneidungen wird der gesamte Vorgang zurückgehalten. Bei unterschiedlichen Sätzen getrennt erfassen. |
| Interne Schulung oder Nacharbeit | **Nur intern erfassen** aktivieren. Der Verkaufspreis entfällt. Den Kostensatz für die Nachkalkulation ergänzen. |
| Kulanz oder vereinbarte Mindestdauer | Unter **Abweichende Rechnungszeit** die vereinbarten Minuten pro Person und Tag angeben. Bei 45 Minuten Einsatz und 30 berechneten Minuten zeigt der Nachweis 45 Minuten und die Rechnung 0,5 Stunden. Die Kosten beruhen auf 45 Minuten. |

Unter **Stundenübersicht** nach Person, Zeitart, Zeitraum und Abrechnungsstatus filtern und die Tagessummen je Person aufklappen. Die interne CSV enthält auch Pausenzeiten und Rechnungsminuten. Für den Kunden unter **Auftrag → Stunden** die PDF-Vorschau prüfen. Der Nachweis enthält die tatsächlichen Zeiten der berechenbaren Schichten, auch bereits abgerechnete. Interne Berichte, Preise und Personenkürzel werden weggelassen. Der Tätigkeitstext ist sichtbar. Pauschale Stundenpositionen ohne Beginn und Ende erscheinen nur in der Leistungsliste.

### Zeitkonten und Urlaub

Unter **Aufträge → Zeitkonten öffnen → Zeitkonto anlegen** pro Person ein eindeutiges Kürzel wie bei der Stempeluhr wählen. Alle gespeicherten Schichten mit diesem Kürzel zählen im ausgewählten Geschäftsjahr, auch interne Arbeit. Die Großschreibung ist egal. Zwei Personen mit demselben Namen brauchen unterschiedliche Kürzel. Alle mit Lesezugriff auf die Firma sehen die Zeitkonten einschließlich Abwesenheiten. Für vertrauliche Gründe die neutrale Kategorie **Bezahlt frei** verwenden. Die interne CSV enthält die Abwesenheitsart. Der Kundennachweis enthält keine Zeitkontodaten.

1. Eintrittsdatum, Anfangssaldo in Minuten und optional verfügbaren Jahresurlaub einschließlich Rest eintragen. Das Wochenmodell erwartet die tägliche Nettozeit, etwa **7:30** für siebeneinhalb Stunden. Bei unterjährigen Änderungen **Modellwechsel hinzufügen** wählen. Das Folgemodell gilt ab dem neuen Startdatum. Ein letzter Tag beendet ein Modell ausdrücklich, etwa beim Austritt.
2. Unter **Abwesenheit eintragen** einen Tag, einen durchgehenden Zeitraum oder einen einzelnen halben Tag wählen. Urlaub, Krankheit und bezahlte Freistellung schreiben höchstens die fehlende Sollzeit gut. Halbe Tage werden auf ganze Minuten gerundet. Bei gleichzeitiger Arbeit den Hinweis in den Tageswerten prüfen und bei Bedarf den Urlaub korrigieren. Überschneidende Abwesenheiten zuerst unter **Modelle und Abwesenheiten** entfernen und dann die getrennten Zeiträume anlegen.
3. **Feiertag eintragen** gilt für alle Konten der Firma. Feiertage und planfreie Tage verbrauchen keinen Urlaub. Ein Feiertag schreibt die volle Sollzeit gut. Geleistete Arbeit kommt zusätzlich dazu. Bei unterschiedlichen regionalen Feiertagen einzelne Personen über **Bezahlt frei** erfassen.
4. **Freizeitausgleich** baut Guthaben ab. **Unbezahlt frei** verringert die Sollzeit. Bei acht Stunden Soll und vier Stunden Arbeit ergibt ein halber Tag Freizeitausgleich vier Minusstunden, ein halber Tag Urlaub einen ausgeglichenen Tag.
5. Die Auswertung zählt bis einschließlich Stichtag. Für den Stand abgeschlossener Tage gestern wählen. Das Konto rechnet Übertrag plus Nettoarbeit plus Gutschrift abzüglich Soll. Die Urlaubsplanung zählt auch künftige Einträge des Jahres. Offene Stempelzeiten zuerst als Schichten speichern. Den Stand vor einem Jahreswechsel exportieren. Nur unbefristete Wochenmodelle laufen im Folgejahr weiter. Geprüfte Anfangssalden, Urlaub und Feiertage separat eintragen.

### Auftrag bearbeiten

1. **Aufträge und Baustellen.** Unter **Aufträge → Auftrag anlegen** einen Kunden auswählen oder manuell eingeben. Alternativ unter **Rechnungen → Angebote → Als Auftrag übernehmen** starten. Einsatzort, Zieltermin, Stundensätze, Planerlös und Plankosten sind anpassbar. Die Baustelle kann von der Rechnungsadresse abweichen. Ein zugeordnetes Angebot wird über den Auftrag abgerechnet.
2. **Arbeitszeit.** Über **Zeit erfassen** Person, Datum, Beginn, Ende, Pause und Tätigkeit eintragen. Zeiträume derselben Person dürfen sich auch über Aufträge hinweg nicht überschneiden. Die vereinbarte Rechnungszeit wird je Position auf drei Nachkommastellen in Stunden gerundet. Für den internen Stundensatz zählt jede erfasste Minute. Interne Zeiten fließen nur in die Kosten ein. Auf dem Kundenbeleg stehen die berechneten Stunden, Tätigkeit und Datum.
3. **Materialverbrauch und Fahrten.** Unter **Leistungen** Artikel, Vorlagen, Freitext, Warenkorb oder bezahlte Eingangsrechnung übernehmen. Nur eingesetzte Mengen und tatsächlich erbrachte Leistungen speichern. Der Import übernimmt bestätigte Einkaufspreise je Einheit auf Cent gerundet. **Aus Angebot übernehmen** lässt dich Positionen anpassen oder vor der Übernahme entfernen. Schon übernommene Angebotspositionen werden ausgeblendet. Zusätzliche Mengen separat erfassen. Für die Anfahrt kann der Einsatzort als Ziel dienen. Materialerfassung führt kein Lager und löst keine Bestellung aus.
4. **Abschläge und Restrechnung.** Über **Auftrag abrechnen** den Leistungsstand beschreiben und für den Abschlag die vollständig erbrachten Positionen auswählen. Teilmengen vorher getrennt erfassen. Ein Entwurf reserviert die Positionen bis zur Freigabe oder Ablehnung im Posteingang. Nach der Freigabe über **Abrechnung → Rechnung öffnen** zuerst die Rechnung ausstellen und danach Zahlungen zuordnen. Die Restrechnung ist nach Ausgleich der Abschläge möglich. Sie enthält nur die übrigen Positionen. Ohne Abschläge ist eine Gesamtrechnung möglich. Sind alle Positionen bereits über Abschläge berechnet, den Auftrag auf **Fertig** setzen. Die Abrechnung unterstützt weder freie prozentuale Vorauszahlungen noch eine kumulierte Endrechnung. Für Abschläge und Restrechnungen gibt es einen PDF-Beleg, keinen UBL-Export.
5. **Nachkalkulation.** Vergleiche Planwerte mit den gespeicherten Leistungen und Kosten. Der Deckungsbeitrag ist der Nettoverkaufswert aller berechenbaren Leistungen einschließlich noch nicht abgerechneter Positionen abzüglich der erfassten Kosten. Fehlende Kosten bleiben offen. Trage 0 nur für tatsächlich kostenlose Positionen ein. **Interne CSV** exportiert Einzelwerte, Personen, Zeiten und Rechnungszuordnung. Die Datei enthält vertrauliche Angaben. Das Journal ändert sich durch die Nachkalkulation nicht.

Im Beispiel ergeben Material für 87,30 €, Arbeitszeit für 150 € und Anfahrt für 136 € einen Leistungswert von 373,30 € netto. Bei 212,80 € erfassten Kosten bleiben 160,50 € Deckungsbeitrag. Mit 19 % USt entfallen 103,89 € brutto auf die Abschlagsrechnung für das Material und 340,34 € brutto auf die Restrechnung für Arbeit und Fahrt.

- **Aufträge → Dokumente** erstellt eine Auftragsbestätigung aus dem verknüpften Angebot oder den aktuell berechenbaren Leistungen eines Auftrags ohne Angebot. Prüfe vor dem Ausstellen Preise, Anschrift und Hinweistext. Im Auftrag bleibt der ausgestellte Stand mit Briefpapier gespeichert.
- **Lieferscheine** stammen aus erfassten Materialpositionen. Für eine Teillieferung die tatsächliche Menge eintragen, mit 0 eine Position auslassen. Beim nächsten Lieferschein stehen die Restmengen bereit. Bereits gelieferte Positionen lassen sich nicht entfernen oder überschreiben. Der Lieferschein enthält keine Preisspalten und hat Platz für eine Unterschrift. Er führt keine Bestandsbuchung aus. Interne Positionen, Arbeitszeiten und Anfahrten bleiben ausgenommen. Freitexte und Fußzeile vor der Ausgabe auf vertrauliche Angaben prüfen.

## Einkauf und Lager

- **Lager** führt Zu- und Abgänge mit Datum, Grund und drei Nachkommastellen. Bei passender Artikelnummer und Einheit lassen sich Auftragspositionen einmalig entnehmen. Preisbasis der Bestandsübersicht ist der aktuell hinterlegte Einkaufspreis. Korrekturen als Gegenbewegung erfassen. Der Jahreswechsel übernimmt Bestand und Mindestmengen. Es erfolgt keine automatische Journalbuchung.

1. Unter **Kontakte** einen Lieferanten und unter **Rechnungen → Artikel** Lagerartikel mit Artikelnummer und Einheit anlegen. Unter **Betrieb → Lager** den Mindestbestand setzen.
2. **Betrieb → Einkauf** zeigt den Nachbestellbedarf. Bei zwölf Metern Mindestbestand, zwei Metern im Lager und sechs offenen Metern schlägt OpenBilanz vier Meter vor. Auch MCP liefert über `list_articles` die Mengen in der jeweiligen Verkaufseinheit unter `stock.quantity`, `stock.minimum`, `stock.ordered` und `stock.reorder`. Einkaufspreise bleiben in dieser Abfrage ausgeblendet.
3. Vorschläge einzeln oder gesammelt übernehmen, einen Lieferanten wählen und die Mengen und Nettopreise anpassen. Bis zu 100 Positionen je Bestellung sind möglich. Die Bestellnummer ist im Arbeitsbereich eindeutig. Gespeicherte Bestellungen lassen sich als CSV exportieren. Der Lieferant erhält keine automatische Bestellung.
4. Zum Wareneingang Lieferdatum und Lieferscheinnummer angeben. Bei Teillieferungen nur die eingegangenen Mengen eintragen. Das Lager wird sofort aktualisiert. Pro Bestellung kann jede Lieferscheinnummer einmal erfasst werden. Restmengen lassen sich mit Begründung stornieren. Überfällige Liefertermine können separat gefiltert werden. Der Jahreswechsel übernimmt offene Bestellungen mit dem bisherigen Lieferstand. Eingangsrechnung und Zahlung separat erfassen.
5. Unter **Betrieb → Lager → Inventur starten** die Istmengen von bis zu 100 Artikeln eintragen. Eine leere Eingabe überspringt den Artikel, null bedeutet leerer Bestand. Auch ausgefüllte Zeilen außerhalb des aktiven Filters werden übernommen. Zähltag und Vermerk dokumentieren die Differenzen. Der Zähltag darf je Artikel frühestens auf die letzte Bewegung fallen. Spätere Korrekturen als neue Bewegung oder Zählung erfassen.

## Zahlungen und Mahnwesen

- **Rechnungen** zeigt Forderungen, Verbindlichkeiten und Fälligkeiten. Filter helfen bei der Suche nach Nummern, Geschäftspartnern und Zahlungsstatus. Bei der Erfassung stehen der Gesamtbetrag oder bis zu 100 Positionen zur Wahl. Mengen und Prozentangaben sind ganzzahlig. Nettopreise werden in Cent gespeichert. Die Summe wird je Steuersatz gerundet. Vergebene Ausgangsnummern und doppelte Eingangsnummern beim selben Geschäftspartner werden abgewiesen.
- **Zahlung zuordnen** verbraucht eine freie Journalbuchung auf einem der Bankkonten 1800, 1810, 1820, 1830, 1840 oder 1850 vollständig. Kleinere Beträge verringern den offenen Posten. Die letzte Zuordnung kann wieder gelöst werden. Vorschau, Erinnerungen und Liquiditätsplanung verwenden den Restbetrag. Der UBL-Entwurf steht bei unbezahlten Ausgangsrechnungen zur Verfügung. Er enthält die volle Rechnungssumme. Das XML wurde mit Beispieldaten getestet, eine externe Formatprüfung steht aus.

- **Rechnungsserien** übernehmen eine freigegebene Forderung als Vorlage für monatliche, vierteljährliche oder jährliche Entwürfe. Du wählst die Termine und gibst die Entwürfe einzeln frei. Serien lassen sich pausieren.
- **Mahnwesen** zeigt Restbeträge, Zahlungserinnerung, zwei Mahnstufen und Wiedervorlage. Den Versand nach dem tatsächlichen Versenden manuell vermerken. Mahnungen werden nicht automatisch versendet.
- **Kontakte** zeigt offene und überfällige Beträge mit direktem Sprung zum Posten. **Automationen** verbindet Textbedingungen mit UND oder ODER. Ausschlüsse gelten in beiden Fällen.

## Bank und Belege

Bei **Neu → Buchung** kannst du zusätzlich **Belegdatum** und **Externe Belegnummer** erfassen. Übernimm Datum und Kennzeichen vom Original. Das Belegdatum darf aus einem früheren Jahr stammen. Der Buchungstag bestimmt die Journalperiode. Der Prüfungsexport zeigt die externe Nummer als `Belegreferenz` getrennt von der numerischen Belegnummer der Jahresakten, der internen Buchungskennung und der Belegdatei. Prüfe bei einer Steueraufteilung beide Zeilen. Eine eingegebene Nummer ersetzt die Aufbewahrung des Originals nicht.

### Bruttozahlung aufteilen

1. Öffne unter **Bank** einen Umsatz mit **Buchung vorschlagen** oder wähle **Neu → Buchung**. Gib den vollen Zahlbetrag ein. Die einfache Eingabe und der automatische Kontoauszugsabgleich verwenden Bank 1800. In der Soll/Haben-Ansicht und in den Jahresakten kannst du weitere Bankkonten wählen. Die Übersicht summiert Bank 1800, 1810, 1820, 1830, 1840 und 1850. Transfers zwischen diesen Konten ändern den Gesamtbestand nicht.
2. Prüfe, ob die Rechnung bereits im Journal steht. Eine Zahlung auf eine bestehende Forderung oder Verbindlichkeit gleicht den offenen Betrag aus. Auf 1200 und 3300 wird keine zweite Steuer gebucht.
3. Bei direkten Erlösen wähle **4400 · 19 %** oder **4300 · 7 %**. Bei Konto 4000 fragt die Maske nach der Behandlung. OpenBilanz ordnet das Konto wie bisher in der Voranmeldung den Umsätzen mit 19 % zu. Bei Ausgaben wähle die abziehbare Vorsteuer ausdrücklich und prüfe sie am Beleg. Für Kleinunternehmer entfällt die Aufteilung. Eine Zahlung mit mehreren Steuersätzen lässt sich hier nicht automatisch aufteilen.
4. Vergleiche Netto und Steuer mit dem Beleg. Bei einem Bankentwurf aus einer Regel oder einem Lernvorschlag ist die Auswahl im **Posteingang** möglich. Dort gibst du die Buchung frei.

Beispiel mit 119 € Eingang auf 4400 und 19 % Umsatzsteuer. Im Journal stehen 100 € von 1800 an 4400 und 19 € von 1800 an 3806. Bankabgleich, Belegsuche und Zahlungsausgleich verwenden zusammen 119 €. Zum Stornieren öffne die Nettozeile. Beide Zeilen werden gemeinsam gegengebucht. Frühere Bruttobuchungen bleiben unverändert.

Unter **SKR04-Konten und Buchungshilfe** kannst du nach Kontonummer, Name oder Erklärtext suchen und das Konto direkt übernehmen. Die fest zugeordneten Steuersätze und Steuerkonten orientieren sich am [DATEV-SKR04 2026](https://www.datev.de/dnlexom/v2/content/files/st63581360395_de.pdf). Prüfe die Voraussetzungen für den [Vorsteuerabzug](https://www.gesetze-im-internet.de/ustg_1980/__15.html) im Einzelfall.

### Beim Wechsel aus V2

**Vom lokalen V2-Server wechseln.** Wähle **V2-Datei öffnen → Datenordner des lokalen V2-Servers öffnen**. Verwende eine vollständige Kopie des Ordners `data`, die du bei gestopptem V2-Server erstellt hast. Die Vorschau zeigt Firmen und Abschlüsse zur Kontrolle. Zum Übernehmen wähle **Als V3-Jahresakten übernehmen**. Hinweise zu älteren Verzeichnisstrukturen stehen in der [Betriebsanleitung](BETRIEB.md#sicherung-und-migration).

**Den gesamten Bestand weiterführen.** Wähle **V2-Datei öffnen → Datei öffnen → Als V3-Jahresakten übernehmen**. Du kannst im ursprünglichen Browserprofil auch **V2-Daten aus diesem Browser lesen** wählen. V3 legt eine eigene lokale Kopie an. In einem Tresor wählst du beim Einlesen der Sicherung den Eintrag **Jahresakten**. Alle Mandanten im selben Bestand haben denselben Zugriffskreis. Übernimm sie nur gemeinsam, wenn dieser Zugriff gewünscht ist.

Öffne **Alle Jahresakten** und vergleiche Mandanten, Zeiträume, Kontensalden, Rechnungsnummern und Anlagen mit der Quelle. Prüfe bei festgeschriebenen Buchungen auch die Prüfkette. Sichere den neuen Arbeitsbereich als OB3 und bewahre die ursprüngliche Datei auf. Die Kopien werden unabhängig voneinander fortgeführt.

**Festgestellte Abschlüsse.** Ein übernommener Abschluss mit dem Status `FESTGESTELLT` ist schreibgeschützt. Das gilt auch für Buchungen und Stornos im verbundenen Journal. Du kannst den DATEV-Stapel weiterhin herunterladen. Der Download ändert den gespeicherten Exportzeitpunkt im Abschluss nicht.

**Ein Kalenderjahr ins V3-Journal übernehmen.** Wähle unter **Arbeitsbereich → Sicherung einlesen** den einzelnen Abschluss. Damit stehen auch Aufträge, Bankabgleich und Freigabe zur Verfügung. Benötigst du die früheren Abschlussmasken, öffne **Jahresakten** im neu angelegten Arbeitsbereich.

**Ausgangsrechnungen im Journal prüfen.** Bei der Übernahme aus V2 und beim Öffnen früherer V3-Bestände erfolgen keine nachträglichen Rechnungsbuchungen. V2 hat beim Festschreiben bereits Forderung, Erlös und gegebenenfalls Umsatzsteuer gebucht. Prüfe das ursprüngliche Journal und gleiche die übernommene Forderung über 1200 aus. Das V2-Original bleibt maßgeblich. Eine frühere V3-Rechnung kann auch ohne Journalbuchung vorliegen.

Bei einer neuen Übernahme bleiben Kontierungsregeln in ihrer bisherigen Reihenfolge auf Bankumsätze beschränkt. Kann eine Regel nicht übernommen werden, nennt die Vorschau ihre Nummer. Die übrigen Regeln starten dann pausiert. Prüfe sie unter **Automationen**. Eindeutige V2-Buchungspaare aus CAMT, MT940 und IBKR für diese Bankkonten werden für den Bruttoabgleich verknüpft. Die Beträge und das Original bleiben erhalten. Bereits vorhandene V3-Arbeitsbereiche werden dadurch nicht nachträglich geändert.

### Import und Abgleich

- Journal mit Filtern, Sortierung, konfigurierbaren Spalten und CSV-Export. Einfache Eingabe für Bankbewegungen und Eingabe per Soll/Haben.
- Bankimport in EUR als CSV, CAMT.053, MT940 oder IBKR Flex. Bei gleicher Referenz, gleichem Datum, Betrag und Zahlungsrichtung übernimmt V3 den Umsatz einmal. Ohne Referenz zählt zusätzlich der Buchungstext. Enthält eine Datei mehrere identische Zeilen ohne Referenz, bleibt ihre Anzahl beim ersten Import erhalten. Nutze für getrennte Zahlungen möglichst unterschiedliche Referenzen.
- **Vor der Freigabe** im Posteingang die Bankumsätze aufklappen. Die Vorschau zeigt Referenzen und kennzeichnet neue Zeilen, bereits vorhandene Umsätze und wiederholte Referenzen. Vergleiche die erwartete Anzahl und die Beträge mit dem Kontoauszug. Ist dieselbe Referenz für unterschiedliche Zahlungen vergeben, kläre die Zuordnung vor der Freigabe. Der Monatsfilter begrenzt nur die Ansicht. Eine Freigabe gilt für den gesamten Auszug. Vollständig vorhandene oder beschädigte Entwürfe kannst du ablehnen.
- **Bank-CSV** braucht die Kopfzeile `Datum;Text;Betrag` oder `Datum;Text;Betrag;Referenz`. Jede Datenzeile muss genauso viele Felder enthalten. Leer gelassene Referenzen brauchen das letzte Semikolon. Schreib jede Zahlung in eine Zeile. Schließe Texte mit Semikolon in doppelte Anführungszeichen ein und verdopple Anführungszeichen innerhalb des Textes. So ergibt `2026-03-04;"Halle ""West""; März";-1.234,56;0001` eine Ausgabe von 1.234,56 € mit Referenz 0001.
- **Zeichensatz prüfen.** Für CSV und MT940 verwendet der Import eine vorhandene UTF-Kennung, sonst UTF-8 und bei ungültigen UTF-8-Bytes Windows-1252. Wenn möglich als UTF-8 exportieren. Bei XML muss der Zeichensatz zur Deklaration passen. Enthält eine frühere Referenz oder ein früherer Buchungstext das Ersatzzeichen `�`, vergleiche die betroffenen Beträge im Originalauszug mit dem Journal. Gleichlautende beschädigte Referenzen können unterschiedliche Zahlungen verdecken. Beim erneuten Import meldet V3 mögliche Treffer anhand von Datum, Betrag und Richtung. Bestätige erst nach dem Abgleich und übernimm nur fehlende Zeilen. Brich beschädigte Entwürfe ab und importiere die geprüfte Datei erneut.
- **Je Konto eine Datei verwenden.** Die Vorschau der Jahresakte hat ein gemeinsames Zielkonto. V3 stoppt CAMT-, MT940- und IBKR-Dateien bei unterschiedlichen erkennbaren Kontokennungen. Prüfe das Konto selbst, besonders bei fehlenden oder maskierten Kennungen. Mehrere Monate desselben erkennbaren Kontos dürfen in eine Datei.
- Für **IBKR Flex** das Datumsformat `yyyyMMdd` oder `yyyy-MM-dd` und bei Bedarf die Uhrzeit `HHmmss` oder `HH:mm:ss` wählen. Nachgestellte Nullen sind zulässig. Enthält ein Umsatz Centbruchteile, prüfe die Abrechnung und gleiche die Beträge mit dem Kontoauszug ab. Die Datei wird in diesem Fall vollständig zurückgewiesen, damit Rundungen einzelner Zeilen die Gesamtsumme nicht verändern.
- **CAMT.053** setzt EUR am Buchungsbetrag voraus. Eine ausdrücklich abweichende Kontowährung stoppt die Übernahme. Ist ein Umsatz in Euro gebucht und enthält zusätzlich einen Originalbetrag in anderer Währung, verwendet V3 den gebuchten Eurobetrag.
- Bei CAMT.053 gilt der Kalendertag der Bank, auch wenn sie eine Uhrzeit angibt. Fehlt das Buchungsdatum, verwendet V3 die Wertstellung. Ein ausdrücklich von BOOK abweichender Umsatzstatus stoppt den Import. Prüfe Sammelbuchungen und die Gegenkonten vor der Übernahme. Meldet V3 einen möglichen früheren Import mit abweichendem Partnernamen, vergleiche Datum, Betrag und Verwendungszweck mit den gespeicherten Umsätzen. Grenze den Zeitraum danach auf fehlende Umsätze ein.
- **[Belege → Rechnungseingang](RECHNUNGSEINGANG.md)** übernimmt EML-Anhänge, PDF, JPEG, PNG und XML-Rechnungen bis 1 MB. Prüfe das Original und reiche den offenen Betrag als Verbindlichkeit ein. IMAP und ein vorhandenes Paperless-ngx lassen sich unabhängig voneinander anbinden.
- Belege als PDF, JPEG oder PNG bis 5 MB je Datei. OCR für JPEG und PNG erfolgt im Browser. SHA-256, Zuordnung und Originaldatei werden mit dem Arbeitsbereich gespeichert.

- **Automationen → Regel erstellen** verbindet Zahlungsrichtung, Text, Betragsgrenzen und Gegenkonto. Der Probelauf zeigt Treffer und Überschneidungen im gesamten Bankimport. Neue oder bearbeitete Regeln gehen zur Freigabe in den Posteingang. Berechtigte Personen können die Priorität ändern und Regeln pausieren. Regeln für eine bestimmte Zahlungsrichtung gelten ausschließlich für Bankumsätze. Bestehende Buchungen bleiben unverändert.
- **Belege** bietet Volltextsuche, Status- und Dateifilter, PDF-Seitennavigation, Zoom und Sprünge zur Buchung. Bis zu zehn Dateien mit insgesamt 5 MB lassen sich gemeinsam hochladen. Ein Fehler oder eine doppelte Datei stoppt die gesamte Auswahl. Über **Journal → Buchungsdetails → Zum Belegarchiv** kannst du einen Nachweis direkt für die gewählte Buchung hochladen und verknüpfen.

- **Belege → Hochladen** liest bei aktivierter Erkennung im Browser die ersten acht Textseiten einer PDF. Für eine erste Seite ohne Text und für JPEG- oder PNG-Bilder wird lokale OCR verwendet. Eindeutige Datumsangaben, ausdrücklich bezeichnete Gesamtbeträge und passende Kontierungsregeln helfen beim Ausfüllen des Entwurfs. Bitte Datum, Währung, Preis und Konten prüfen. Bei Serverbetrieb werden Datei und erkannter Suchtext im Arbeitsbereich gespeichert. Die Suchhilfe umfasst höchstens 20.000 Zeichen. **Text erkennen** im Formular für eine vorhandene Eingangsrechnung wirkt nur in diesem Formular.

- **Vollständigen Belegtext prüfen** öffnet im Belegarchiv die Kontrolle gegen das Original. Prüfe jede Seite, ergänze fehlenden Text oder lade die vollständige UTF-8-Textdatei. Mit Freigaberecht speicherst du über **Geprüfte Fassung sichern** eine neue Fassung. Bis zu 1.000.000 Zeichen sind möglich. Jede bestätigte Fassung bleibt mit Zeitpunkt, Bearbeiter und Prüfsumme erhalten. Die Suche findet auch die jüngste Fassung. Bei einfachen Bild- und PDF-Belegen nutzen neue Vorschläge den zuletzt bestätigten Text. Bei mehr als 20.000 Zeichen entfällt die Auswertung dieses Volltexts für Vorschläge. Ausgelesene strukturierte Rechnungsdaten haben Vorrang. Prüfe Buchungsvorschläge weiterhin am Original. Kontrolliere bereits angelegte Entwürfe nach einer Korrektur von Hand. Bewahre umfangreichere oder extern verifizierte OCR-Daten mit Belegbezug im Herkunftssystem oder im gesonderten Archiv auf.

- **Belege → Belege zum Journal zuordnen** zeigt freie Belege, für die genau eine Buchung mit gleichem Datum und Betrag gefunden wurde. Wähle die passenden Paare aus und öffne bei Bedarf die Originaldatei. Pro Durchlauf kannst du mit Freigaberecht bis zu 100 Nachweise ergänzen. Das ist auch nach Festschreibung möglich. Buchungswerte und Prüfsumme bleiben unverändert.
- **Bank → Bankentwürfe mit Beleg** verbindet ausgehende Umsätze mit Belegen. Bei identischem Betrag, eindeutiger Rechnungsnummer im Verwendungszweck und Zahlung am Belegtag oder bis zu 30 Tage später im gleichen Geschäftsjahr kann die App die Daten zusammenführen. Für die Stapelauswahl muss zusätzlich ein Konto aus einer Regel oder früheren Buchungen vorliegen. Gleicher Tag und Betrag allein ergeben nur einen Hinweis für die Einzelprüfung. Die Suche prüft die Eindeutigkeit vor dem Filtern über alle Monate. Bei konkurrierenden Treffern bitte manuell abgleichen.
- **Posteingang** zeigt den verknüpften Nachweis direkt beim Buchungsvorschlag. Die Freigabe erstellt die Buchung und verbindet sie mit Beleg und Bankumsatz. Die Ablehnung gibt die Zuordnung wieder frei. Kontrolliere besonders Steuern, Konten, Zahlungsrichtung und den erkannten Belegtext. Die Mustererkennung kann Angaben übersehen oder falsch lesen.

- **Bank → Abgleich prüfen** vergleicht Datum, Betrag und Richtung. Nur beidseitig eindeutige Treffer ohne laufenden Buchungsentwurf werden zur gemeinsamen Bestätigung vorgeschlagen. Die Übernahme prüft die Auswahl erneut und erstellt keine Buchungen. Nachträgliche Verknüpfungen lassen sich im offenen Monat lösen. Ein beim Buchen verknüpfter Bankumsatz bleibt gebunden.

- **Lernvorschläge** bündelt Konten aus eindeutiger Buchungshistorie und eigenen Regeln. Einzelne Umsätze lassen sich ausblenden und wieder einblenden. Bei historischen Treffern kann eine begrenzte feste Regel zur Freigabe vorgelegt werden. Bis zu 100 markierte Treffer werden beim Speichern erneut geprüft und als Entwürfe im Posteingang abgelegt.

## Planung und EÜR

Unter **Verzeichnis → Währungsrechner** kannst du eine Forderung oder Verbindlichkeit zum Stichtag prüfen. Gib den Fremdwährungsbetrag, den Kurs in Euro je Einheit, den Buchwert in Euro und die Restlaufzeit ein. Die Vorschau zeigt Stichtagswert, Wertänderung und GuV-Wirkung. Sie erzeugt keine Buchung. Die vereinfachte Berechnung nach [§ 256a HGB](https://www.gesetze-im-internet.de/hgb/__256a.html) berücksichtigt keine früheren Wertänderungen.

- **Überblick** zeigt den Bankbestand, die rechnerische Liquidität nach Ausgleich aller offenen Posten, GuV und Umsatzrendite. Der Auftragsbestand umfasst angenommene Angebote ohne Folgeauftrag und aktive Aufträge. Pro Auftrag zählt der höhere Betrag aus Budget und erfassten abrechenbaren Leistungen abzüglich freigegebener Rechnungen, mindestens null. Fehlende Kosten werden markiert. MCP liefert die Kennzahlen über `get_dashboard` unter `indicators` in Cent bzw. Prozent.
- **EÜR** ist eine Arbeitsübersicht für [§ 4 Abs. 3 EStG](https://www.gesetze-im-internet.de/estg/__4.html). Sie nutzt Buchungen gegen die sechs Bankkonten und Kasse 1600 sowie gebuchte AfA. Transfers und Eröffnungsbuchungen bleiben außen vor. Ein Storno wirkt im Monat der Gegenbuchung mit umgekehrtem Vorzeichen in der Zuordnung des Originals. Gegenkonten ohne eindeutige Zuordnung stehen auf „Prüfen“. Die Auswahl Einnahme, Ausgabe oder Neutral betrifft nur diese Auswertung. Der CSV-Export enthält den ganzen gewählten Zeitraum mit vorzeichenbehafteten Beträgen. Sonderfälle wie Jahreswechsel, private Anteile und Umsatzsteuer sind zu prüfen. Keine amtliche Anlage EÜR oder ELSTER-Übermittlung.
- **Kleinunternehmer** unter EÜR ist eine ausdrückliche Einstellung des Inhabers. Die Umsatzwerte werden manuell erfasst, die Hinweise orientieren sich am Regelfall nach [§ 19 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html). Gründungsjahr, maßgeblichen Gesamtumsatz und Anwendbarkeit gesondert klären. Der Status ist unabhängig vom Firmenprofil. Neue Ausgangspositionen werden ohne Umsatzsteuer erstellt. Der PDF-Beleg hält den Status und den Befreiungshinweis fest, siehe [§ 34a UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__34a.html). Vorhandene Positionen und Serien mit abweichenden Sätzen vor Verwendung prüfen. Der allgemeine UBL-Entwurf ist für diese Rechnungen gesperrt.

- **Fahrtenbuch** erfasst Person, Fahrzeug, Kilometerstände, Strecke, Zweck, Auftrag und Beleg. Für geschäftliche Fahrten werden der selbst gewählte Kilometersatz und Auslagen addiert. Die Liste zeigt Kilometerlücken, verhindert Überschneidungen und bewahrt Stornogründe auf. CSV pro Fahrzeug oder für das Jahr. Interne Aufzeichnung ohne automatische steuerliche Anerkennung oder Übernahme in die EÜR.

- **Finanzplanung** vergleicht sechs Monate mit der Basisplanung. Quote und Verzug betreffen offene Forderungen. Zusatzeinnahmen, Mehrkosten, eine Einmalausgabe und ein Mindestbestand lassen sich je Szenario festlegen. Beim Öffnen berechnet die Anwendung die Werte mit den aktuellen Daten neu. Beim Jahreswechsel werden Kontakte, Briefpapier und die Ausstellungsdaten offener Rechnungen übernommen. Szenarien bleiben im Ursprungsjahr.

- Journalbilanz, vereinfachtes Steuermodell, Monatssperren, sechsmonatige Liquiditätsvorschau sowie Verzeichnis für Verträge, Darlehen, Depotwerte und Beteiligungen. Die Verzeichniswerte verändern das Journal nicht.
- Eigene Berichte als JSON-Vorlagen. Ein Beispiel ist [Miete](examples/miete.json). Die Auswertung liest die gefilterten Buchungen und zeigt Soll, Haben und Saldo. Erweiterungen enthalten keine ausführbaren Skripte. Bei Serverbetrieb speichert der Browser Vorlagen je Zugang und Arbeitsbereich. Ältere gemeinsame Vorlagen lassen sich keinem Zugang sicher zuordnen und werden daher nicht automatisch eingeblendet. Exportiere benötigte Vorlagen vor dem Wechsel als JSON und lade sie mit dem gewünschten Zugang wieder ein. Titel und Textfilter können vertrauliche Angaben enthalten. Nutze auf gemeinsam verwendeten Geräten getrennte Browserprofile.

- **Anlagen** erkennt mögliche Zugänge auf den Konten 0100, 0135, 0400, 0440, 0500, 0520, 0540 und 0650. In der Demo die Studioausstattung wählen und eine Nutzungsdauer in Monaten eintragen. Der lineare Plan verteilt den vollständigen Betrag ab dem Anschaffungsmonat mit kumulierter Rundung. Der Vorschlag zum 31.12. des Anschaffungsjahrs erscheint zur Freigabe im Posteingang. Manuelle AfA vorab abgleichen. Planwerte der Folgejahre werden nicht automatisch gebucht.

### Aufgaben und Automationen

- **Aufgaben** kombiniert offene Vorgänge mit eigenen Aufgaben, Fälligkeiten und einer Liste erledigter Aufgaben. Die berechneten Termine sind Orientierungshilfen. Eigene Aufgaben sehen alle Nutzer des Arbeitsbereichs.
- **Automationen → Serie anlegen** plant monatliche, quartalsweise oder jährliche Buchungen. Der gewählte Kalendertag bleibt maßgeblich, in kürzeren Monaten gilt der Monatsletzte. Fällige Termine sind vorausgewählt. Ähnliche Sätze mit abweichendem Buchungstext bleiben zur Einzelprüfung offen. Bereits erzeugte Entwürfe bleiben beim Pausieren erhalten. Ohne Auswahl und Freigabe wird nichts gebucht.

## Monatsabschluss

- **Abschluss → Monate → Geführt prüfen** führt durch Entwürfe, Bank, Belege, Journal und Abschluss. Über **Prüfung fortsetzen** kommst du zum aktuellen Schritt zurück. Beim Wechsel der Firma oder des Monats endet die Führung. Die Prüfliste aktualisiert sich nach jeder Änderung. Die Anleitung selbst ändert keine Buchungen oder Sperren.

- **Abschluss → Monate → Monatsanalyse** schlägt den nächsten Schritt vor und zeigt den Nettozahlungsfluss auf dem Bankkonto im Vergleich zum Vormonat. Gleiche Buchungen nach Datum, Betrag, Konten und normalisiertem Text werden gruppiert. Stornos und Eröffnungsbuchungen bleiben beim Dublettenvergleich außen vor. Diese Hinweise sperren den Monat nicht. Ein optionales Sprachmodell kann die Kennzahlen nach Vorschau und Bestätigung erklären. Die lokale Analyse funktioniert ohne Modell.

1. **Abschluss** zeigt alle Monate. Offene Bankumsätze und Entwürfe führen zu den passenden Listen. Bei einem monatsübergreifenden Bankentwurf gilt die Freigabe für die gesamte Datei. Fehlende Belege bleiben als Hinweis sichtbar.
2. **Vorläufig sperren** blockiert neue Buchungen und Bankimporte. Inhaber können die Sperre lösen. **Festschreiben** erfordert einen abgelaufenen Monat mit Buchungen, gültige Konten, erledigte Bankzuordnungen und abgeschlossene Buchungs- und Bankentwürfe. Im Dezember sind auch ausstehende oder abweichende Abschreibungen zu klären. Der Inhaber bestätigt die Festschreibung separat. Die Anwendung kann sie anschließend nicht aufheben.
3. **Prüfnachweis** speichert eine JSON-Datei mit den geschützten Monatsdaten. Bewahre sie zeitnah getrennt, vertraulich und gegen nachträgliche Änderungen geschützt auf. **Gespeicherten Nachweis vergleichen** prüft sie gegen den Arbeitsbereich. Der [Prüfumfang](#gobd-prüfungsexport) hängt vom Format ab. Die Datei enthält weder die eigentlichen Belegdateien noch eine externe Signatur.
4. **Journal → Buchungsdetails → Buchung stornieren** erzeugt eine Gegenbuchung mit Datum und Begründung. Wähle einen offenen Monat im selben Geschäftsjahr und ein Datum ab dem Originaltag. Bei Steueraufteilung die Nettobuchung auswählen. Ein zugeordneter Bankumsatz wird bei zulässigem Storno wieder frei und muss neu abgestimmt werden. Sperre, Festschreibung, Anlagenzugang oder zugeordnete Zahlung können ein direktes Storno verhindern. Bei Rechnungen die Stornofunktion der Rechnung verwenden. Zahlungsfluss, Journal und DATEV zeigen die Bewegungen jeweils im Buchungsmonat.
5. **DATEV-Export** erzeugt für den gewählten Monat einen EXTF-Buchungsstapel in UTF-8. OpenBilanz 3 verwendet den bisherigen Exportkern, begrenzt Texte auf 60 Zeichen und enthält keine Belegdateien. Ein Import in der Kanzleisoftware wurde noch nicht geprüft.

## GoBD-Prüfungsexport

**Kanzlei → GoBD-Prüfungsexport → Prüfungspaket herunterladen** erstellt ein ZIP für eine Firma und ein Geschäftsjahr. Die Funktion steht der Inhaberrolle zur Verfügung. Die Monatsauswahl des Kanzleipakets und der monatliche Kanzleizugang bleiben davon unabhängig.

1. Öffne das angeforderte Geschäftsjahr. Prüfe nicht zugeordnete Bankumsätze, Entwürfe, Buchungen ohne eigene Datei, offene Festschreibungen und im Einzelprofil die Zuordnungen der EÜR. Mit **Belege prüfen** kommst du ins Archiv.
2. Verknüpfte Originaldateien aus Buchungen, freigegebenen Verbindlichkeiten und Geschäftsfahrten sind automatisch enthalten. Weitere Dateien kannst du einzeln oder zusammen auswählen. Auch bei mehreren Buchungen wird ein Beleg nur einmal gespeichert.
3. Lade das ZIP herunter, entpacke es vollständig und öffne `Belegverzeichnis.html`. Klicke den Dateinamen neben einer Buchung an. Prüfe den Inhalt vor der Weitergabe. Das ZIP enthält personenbezogene Daten im Klartext, auch beim Export aus dem Tresor. Verwende einen geschützten Übertragungsweg.
4. Für weitere Geschäftsjahre wiederhole die Schritte im jeweiligen Arbeitsbereich. Wenn nur ein Monat oder ein Teil der Daten angefordert wurde, gib kein ungeprüftes Jahrespaket weiter.

| Bestandteil | Inhalt |
| --- | --- |
| `Belege/` und `Belege.csv` | Unveränderte PDFs, JPEGs, PNGs und Rechnungs-XML mit überliefertem Quelldateinamen, Ablagenamen, Beleg-ID, relativem Pfad und SHA-256. Bei älteren oder fehlenden Quellnamen steht unter Originalname der gespeicherte Ablagename. Die generierten Dateinamen verhindern Kollisionen. |
| `Belegtexte/` und `Belegtexte.csv` | Alle ausdrücklich bestätigten Volltextfassungen jedes ausgewählten Belegs mit Revision, Zeitpunkt, Bearbeiter und Prüfsumme. |
| `Kontierungsregeln.csv` | Auf ausdrückliche Auswahl alle Kontierungsvorschläge mit Vorrang, Bedingungen und Betragsgrenzen sowie der verfügbare Verlauf in `Aenderungen.csv`. Suchtexte und frühere Fassungen vor der Weitergabe prüfen. |
| `Monatsstatus.csv` | Anzahl der Buchungen, vorläufige Sperre und Festschreibung je Monat. Gesperrt im Journal bezeichnet die einzelne Zeile. |
| `E-Rechnungen/` | Gespeicherte XML-Dateien ausgestellter Rechnungen und Stornos. Für neu archivierte Jahresaktenrechnungen weist `Rechnungsdateien.csv` die verfügbaren UBL- und CII-Ausgaben derselben Rechnung aus. Tatsächliche Versanddatei, Hybrid-PDF und Versandnachweis gesondert sichern. Über `RechnungID` in `Journal.csv` und `Rechnungen.csv` findest du OriginalXML, StornoXML und Stornonummer. |
| `Rechnungskopien/` | Neu gerenderte PDFs aus dem gespeicherten Stand ausgestellter Rechnungen. Nicht im Paket enthaltene Originale gesondert bereithalten. |
| `index.xml` und `OpenBilanz.dtd` | Tabellenbeschreibung mit Feldtypen und Verknüpfungen nach dem GDPdU-Beschreibungsstandard. Die lokale DTD beschreibt das verwendete Teilprofil. Kein bestätigter IDEA-Import. |
| CSV-Tabellen | Journal einschließlich Stornos, Kontensummen, zugeordnete Bankumsätze, Anlagen, geschäftliche Fahrten, Rechnungen, Positionen mit exakten Arbeitsminuten, Zahlungen, Ausgleiche, Einstellungen, erfasste Voranmeldungen, Bestellungen, Lagerbewegungen sowie ausgewählte Stammdaten und Änderungen. `VorgangID` verbindet Teilbuchungen. `BuchungID` identifiziert die einzelne Zeile. Nur vorhandene Tabellen werden ausgegeben. |
| `EUER.csv` und `EUERSummen.csv` | Im Einzelprofil die [EÜR-Arbeitsübersicht](#planung-und-eür) mit Einzelzuordnungen und Summen. Ungeklärte Fälle bleiben außerhalb des Ergebnisses. |
| `Nachweise/` und `Manifest.json` | Vorhandene Festschreibungsnachweise sowie Prüfsummen aller übrigen Paketdateien. Ein fehlender verknüpfter Beleg oder eine abweichende Dateiprüfsumme stoppt den Export. |

**Übernommene Belege.** Liegen nur Name und SHA-256-Wert vor, lade das aufbewahrte Original unter **Belege** hoch. Stimmen die Prüfsummen überein, kann OpenBilanz die Datei der Buchung zuordnen. Fehlt das Original, bleibt ein Hinweis im Journal. Ein Dateiname allein belegt keine Übereinstimmung. Bewahre auch die importierten Kontoauszüge und sonstigen Quelldateien getrennt auf.

**Festschreibung.** Die Monatsnachweise verketten das Journal mit dem vorherigen Nachweis. Ab Format 3 beziehen sie zusätzliche Steuerfelder und den bisherigen Protokollstand ein. Format 4 schützt zusätzlich die Ausstellungsdaten für Rechnungskopien und Stornos. Format 5 bindet auch die Bankumsätze und ihre Buchungsbezüge sowie die zugehörigen Ausstellungsdaten der Jahresakte ein. Ältere Nachweise behalten ihren ursprünglichen Prüfumfang. Wer Daten und Prüfsummen gemeinsam austauschen kann, könnte einen älteren oder neu berechneten Stand einspielen. Vergleiche nach jeder Wiederherstellung die neuesten separat gesicherten Monatsnachweise und den letzten protokollierten Arbeitsstand.

**Änderungen.** Die OB3-Sicherung enthält die V3-Historie. Änderungen über Jahresakten und Buchungs-API dokumentieren bei den betroffenen Journalzeilen vorherigen und neuen Stand, Revision, Zeitpunkt und Bearbeiter. Die Übersicht der Jahresakten bietet den Buchungsverlauf je Mandant als JSON an. Wähle dort für den **Abschlussverlauf** einen Abschluss aus. Die JSON-Datei dokumentiert dessen Kopfdaten, Importe und direkt gespeicherte Werte, unter anderem Bilanz, GuV, Kapital, Steuerangaben, gespeicherte E-Bilanz-Angaben einschließlich Überleitungen, den letzten DATEV-Exportstand und den Anhang, soweit Änderungen seit Einführung der jeweiligen Aufzeichnung vorliegen. Auch bereits entfernte Entwürfe können enthalten sein. Der separate Verlauf kann vertrauliche Informationen enthalten. Prüfe den Umfang vor der Weitergabe. Die direkten Eingaben und Anhangtexte werden nicht automatisch dem Journalpaket beigefügt. Die OB3-Historie erfasst auch Änderungen an Registerdaten und der Wirtschafts-Identifikationsnummer. Frühere Absender-, Register- und Steuerangaben des Briefpapiers bleiben als eigener Verlauf in der OB3-Sicherung. Die Verfahrensdokumentation hat einen eigenen Verlauf. Die OBZ-Datei enthält die Jahresakten ohne die V3-Historie. Ältere Änderungen vor Einführung der jeweiligen Aufzeichnung lassen sich daraus nicht nachträglich rekonstruieren.

**Prüfumfang.** Im Paket enthalten `Protokoll.csv`, `Buchungsverlauf.csv` und `Aenderungen.csv` die zur Auswahl gehörenden Auszüge, soweit vorhanden. Vertraulich behandeln, auch frühere Feldstände können personenbezogene Daten enthalten. Entwürfe, unzugeordnete Bankzeilen, private Fahrten, unbestätigte Suchtexte und die Verfahrensdokumentation bleiben außerhalb des Pakets. Ergänze angeforderte Originale, verifizierte OCR-Daten, Verfahrensversionen und Daten aus Vorsystemen. Prüfe Summen, Originale, Verknüpfungen und die tatsächliche Einlesbarkeit in der Zielsoftware. Die [Arbeitsvorlage zur Verfahrensdokumentation](VERFAHRENSDOKUMENTATION.md) beschreibt den Kontrolllauf. Die [Hinweise des BMF zur Datenüberlassung](https://ao.bundesfinanzministerium.de/ao/2026/Anhaenge/BMF-Schreiben-und-gleichlautende-Laendererlasse/Anhang-33/anlage.html) erläutern die Strukturinformationen.

## Kanzlei und Jahreswechsel

- **Kanzlei** erstellt ein unverschlüsseltes ZIP für einen Monat oder das ganze Jahr. Es enthält Journal, Soll- und Habensummen pro Konto, Belegindex, vorhandene Festschreibungsnachweise und ein Manifest mit SHA-256-Prüfsummen. Belegdateien und EXTF-Stapel je gebuchtem Monat sind optional. Der Belegindex verweist über die Beleg-ID auf das Journal. Enthaltene Belegdateien werden vor dem Export geprüft. Nur über einen geschützten Kanal weitergeben. Ein Paket kann auch noch offene Monate enthalten.

- **Abschluss → Jahresabschluss** bündelt acht Prüfungen. Die einzelnen Schritte führen in den jeweiligen Arbeitsbereich. Der JSON-Bericht enthält Jahressummen in Cent, Monatsstände und Prüfsummen. Eine offene Rechnung kann zum Stichtag berechtigt sein. Die Hinweise sind Arbeitshilfen und lösen keine automatische Festschreibung aus.

- **Abschluss → Jahresabschluss → Folgejahr vorbereiten** zeigt die Eröffnungssätze gegen 9000 und den Ergebnisvortrag auf 2970 oder 2978. Die Übernahme prüft Salden, Konten und Bilanzsummen. Prüfe offene Vorgänge vor der Übernahme. Das Folgejahr ist eine eigenständige Momentaufnahme. Änderungen am Vorjahr werden nicht synchronisiert.
- **Abschluss → Jahresabschluss → Saldenvortrag abgleichen** steht nach der Übernahme im Folgejahr beim Jahreswechsel zur Verfügung. Wähle eine aktuelle Sicherung des Vorjahres als OB3 oder V3-JSON. Das Programm prüft Firma, Profil, Jahr, Mindeststand und einen bei der Eröffnung vermerkten Monatsabschluss. Bei neuen Eröffnungen mit vorhandenem Vorjahresprotokoll prüft V3 zusätzlich, ob der Änderungsverlauf bis zum Eröffnungsstand übereinstimmt. Fehlt der Vergleichswert, prüfe die Zuordnung bei gleichnamigen Firmen besonders sorgfältig. Der Browser vergleicht lokal die Salden gegen Konto 9000 mit einer neu berechneten Eröffnung. Die Differenz ist der neu berechnete Saldo abzüglich des vorgetragenen Saldos. Im JSON-Bericht stehen Centbeträge mit positivem Soll und negativem Haben. Bewahre ihn geschützt auf. V3 vergleicht außerdem für jede bei Eröffnung protokollierte oder im gewählten Vorjahr offene Rechnung die offenen Beträge. Diese sind je Zahlungsrichtung positiv. Spätere Zahlungen im Folgejahr bleiben außen vor. Fehlen die ursprünglichen Posten im Protokoll, weist V3 auf den manuellen Abgleich hin. Der Bericht kann Rechnungsnummern und interne Kennungen enthalten. Der Vergleich ändert keine Buchungen und umfasst keine Anlagenstammdaten. Wiederhole ihn nach weiteren Änderungen mit einer neuen Sicherung.
- Offene Posten behalten die ursprünglichen Rechnungsbeträge und bereits geleistete Zahlungen. Laufende Anlagen behalten ihre ursprüngliche Nutzungsdauer. Vollständig abgeschriebene Anlagen bleiben bis zum tatsächlichen Abgang im Brutto-Anlagenspiegel. Ist der Buchwert bereits zu Jahresbeginn null, kannst du unter **Anlagen** das Abgangsdatum mit Grund und Beleg erfassen. Buche einen etwaigen Verkaufserlös und die zugehörige Steuer gesondert. Auch offene Aufgaben, Regeln, fortgeführte Serien und laufende Verzeichnispositionen werden kopiert. Bankumsätze, Originaldateien und Entwürfe bleiben im Vorjahr. Vorträge erscheinen im neuen Journal und werden aus Bankabgleich und Zahlungsfluss herausgehalten.

Beim Jahreswechsel übernimmt V3 für die verbundene Kapitalgesellschaft die Größenklasse des Vorjahres als Ausgangswert. Prüfe sie für das neue Geschäftsjahr unter **Jahresakten → Bilanz & GuV**.

Beim Jahreswechsel werden offene Aufträge samt zugehörigem Angebot übernommen. Ausgeglichene Abschläge bleiben als Referenz erhalten. Offene Rechnungen werden wie bisher vorgetragen. Ungeprüfte Entwürfe bleiben im Vorjahr, daher vor dem Wechsel den Posteingang prüfen und anschließend nur im neuen Jahr weiterarbeiten.

Beim Jahreswechsel übernimmt der neue Arbeitsbereich die noch gültigen Angebote ohne verknüpfte Rechnung oder Entwurf. Bitte vor der Aktualisierung sichern. Sicherungen aus Alpha 10 erfordern mindestens diese Version.

[Folgejahr auf dem Server anlegen](BETRIEB.md#jahreswechsel) · [Kanzleizugang einrichten](BETRIEB.md#kanzleizugang)

## Finanzfragen

**Auswerten** funktioniert ohne Schlüssel und offline. Die vorgeschlagene Frage prüft den Monatsabschluss. Du kannst sie ersetzen, direkt mit der Eingabetaste auswerten oder über die Schaltflächen Umsatz, Ergebnis und offene Rechnungen aufrufen. Die Auswertung verwendet die Daten des geöffneten Arbeitsbereichs. Sie ändert keine Buchungen. Der Frageverlauf endet beim Verlassen der Seite.

- „Wie viel Umsatz gab es Jan 2026?“ zeigt im Geschäftsjahr 2026 die Summe der Buchungen auf Umsatzkonten für Januar, einschließlich Gegenbuchungen. Ungebuchte Rechnungen sind darin nicht enthalten. „Januar“, „Jan.“, „01/2026“ und „2026-01“ sind gleichwertig.
- Ein Monat in der Frage hat Vorrang. Umsatz und Ergebnis ohne Monatsangabe beziehen sich auf das Geschäftsjahr. Für die Monatsprüfung, Belege, Zahlungsfluss und Bankabgleich gilt sonst die Monatsauswahl.
- Bei Fragen zu mehreren Monaten oder einem anderen Geschäftsjahr hilft die App beim Eingrenzen. Sie erkennt Themen anhand von Stichwörtern und Beispielfragen.

**Eigene KI verbinden** ist optional. Wähle in der Web-App deinen Anbieter und hinterlege deine Modell-ID und deinen eigenen API-Schlüssel. „Mit Sprachmodell erklären“ zeigt die Kennzahlen zur Prüfung. Erst „Jetzt an das Modell senden“ beauftragt den Anbieter. Unter „Verbindung verwalten“ kannst du die Verbindung entfernen.

[Anbieter und Schlüssel](BETRIEB.md#sprachmodell) · [MCP-Werkzeuge](BETRIEB.md#mcp-und-api)

## Verschlüsselter Tresor

Unter **Arbeitsbereich** kannst du den [lokalen Tresor](https://openbilanz.de/app/?tresor) öffnen. Er hat einen getrennten Speicher. Sichere den Wiederherstellungsschlüssel und exportiere regelmäßig eine OB3-Datei. Der [Leitfaden zu Hosting und Desktop](HOSTING.md) erklärt Freigaben, Gerätewechsel und Grenzen des Pilotbetriebs.

## Fehlerbericht

Öffne **Arbeitsbereich → Fehlerbericht erstellen**. Wähle Bereich, Aktion und Fehlerbild. Wenn möglich, wiederhole den Vorgang in der Beispielfirma mit fiktiven Daten. Die Vorschau zeigt die vollständige Textdatei. Prüfe sie, lade sie herunter und teile sie bei Bedarf selbst. Veröffentliche keine echten Belege, Zugangsschlüssel, Bildschirmfotos oder Sicherungen in einem GitHub-Issue.

## Jahresakten

Im Profil für Kapitalgesellschaften öffnest du als Inhaberin oder Inhaber **Jahresakten**. **Alle Jahresakten** zeigt die Übersicht. Oben in der Seitenleiste wählst du Mandant und Abschluss. Über das Plus kannst du weitere Mandanten, Eröffnungsbilanzen und Jahresabschlüsse anlegen. Ein abweichendes Wirtschaftsjahr führst du in einer eigenen Akte.

| Aufgabe | Wo du sie findest |
| --- | --- |
| Buchen und korrigieren | **Buchhaltung** mit Journal, Umbuchungen, Salden, Konten und Vorlagen. Offene Zeilen lassen sich bearbeiten. Festgeschriebene Zeilen lassen sich über Stornos korrigieren. |
| Daten übernehmen | **Buchhaltung → Import** mit DATEV-Vorschau, Prüfung auf Duplikate, CAMT, MT940, IBKR und Eingangsrechnungen. Prüfe Zielbankkonto, Gegenkonto, Richtung und Steueraufteilung. |
| Rechnungen schreiben | **Kunden** für Adressen und Nummernkreis. **Ausgangsrechnungen** für Entwürfe, Festschreibung, Stornorechnungen, UBL, CII und ZUGFeRD. |
| Abschließen | **Bilanz und GuV** für Direkteingabe und Vorjahresvergleich, **Anlagenverzeichnis** für AfA, Abgang und Teilwert. Übernimm aktuelle Salden vor dem Export. |
| Auswerten | **BWA**, **Steuern**, **Umsatzsteuer**, **Kapitalertragsteuer** sowie **Fristen und Pflichten**. Die verbundene Jahresakte nutzt dieselbe UStVA-Berechnung wie das Journal. Die festgesetzte Sondervorauszahlung erscheint im Dezember unter Kennzahl 39. Freie Zeiträume dienen der Auswertung. Manuelle Ergänzungen gelten nur für diese Ansicht. |
| Ausgeben | **E-Bilanz**, **Offenlegung** und **Druckansicht** mit ausfüllbarem Abschluss-PDF und Steuerberaterpaket. Unter **Buchhaltung → Export** findest du Journal und GDPdU. |
| Dokumentieren und nachschlagen | **Verfahrensdokumentation**, **Gesellschafterbeschlüsse**, **Buchungshilfe**, **Glossar** und **Währungsrechner**. |

**So hängen die Daten zusammen.** In einem regulären Firmenjahr verwendet der verbundene Abschluss dasselbe Journal wie die V3-Buchhaltung. Jede bestätigte Buchung in den Jahresakten wirkt direkt im Journal. Erfasse sie nur einmal. Geschlossene Monate und Verknüpfungen bleiben geschützt. Bei Bankimporten mit getrennten Zeilen für Netto und Steuer erfasst das V3-Journal beide Beträge als eine Zahlung. Zum Stornieren die Nettozeile im V3-Journal öffnen. Wenn der Ausgangsmonat gesperrt ist, wähle ein erlaubtes Datum in einem offenen Folgemonat. Ausgangsrechnungen korrigierst du über die Stornorechnung in der Ansicht, in der du sie erstellt hast. Weitere Abschlüsse führen jeweils eigene Buchungen.

Bei einer vollständigen Übernahme bleibt der Bestand mit allen Firmen und Jahren zusammen. In diesem Arbeitsbereich stehen **Jahresakten** und **Protokoll** zur Verfügung. Lege Folgejahre direkt in den Jahresakten an. Für den Wechsel zum separaten V3-Kalenderjahr exportiere eine OBZ und importiere den gewünschten Abschluss als neue Kopie. Wähle vor dem Weiterbuchen, welche Kopie du künftig führst.

**Sicherung.** Wenn der Browser die direkte Dateiauswahl unterstützt, schreibt V3 nach bestätigten Änderungen in den Jahresakten automatisch in die gewählte OBZ-Datei. Diese Auswahl endet beim Verlassen der Jahresakten oder Neuladen. Bei einem normalen Download musst du erneut sichern. Eine OBZ enthält die Jahresakten einschließlich der dort gespeicherten Belegverweise. Originalbelege musst du aufbewahren. Für den gesamten Arbeitsbereich einschließlich der im V3-Belegarchiv abgelegten Dateien nutze die verschlüsselte OB3-Sicherung. [Sicherung und Migration](BETRIEB.md#sicherung-und-migration)

### Buchungsoptionen der Jahresakten

In der lokalen Webanwendung und im Tresor findest du **Optionen für Jahresakten in diesem Browser** vor dem Öffnen der Akte. Die Auswahl gilt auf diesem Gerät für alle lokalen Arbeitsbereiche dieser Website. Beim [privaten Server](BETRIEB.md#jahresakten-konfigurieren) legt die Serverkonfiguration die Funktionen fest.

- **Beträge** kannst du als 1234,56 oder 1.234,56 eingeben. 1234.56 ist ebenfalls möglich. Bei einer neuen Eingabe wie 1.234 fragt V3 nach einer eindeutigen Schreibweise. Gib für eintausendzweihundertvierunddreißig Euro 1234 oder 1.234,00 ein. In bestehenden Jahresakten bleibt der deutsche Tausenderpunkt gültig.
- **Buchung suchen und in Buchungsmaske kopieren** sucht nach allen eingegebenen Textteilen in den Jahresabschlüssen des aktiven Mandanten. Die neuesten zehn Treffer stehen chronologisch untereinander. Kopieren setzt den Tag der Vorlage in Monat und Kalenderjahr des letzten Erfassungsdatums. Fehlt es, gilt die letzte gespeicherte Buchung im Geschäftsjahr oder der Januar des Stichtagsjahres. Ein zu hoher Tag wird zum Monatsletzten. Prüfe das Datum und speichere mit **Buchung hinzufügen**. Belegdatei, Belegnummer, Position, Festschreibung und Stornobezug werden nicht kopiert.
- **Wiederkehrende Vorlagen** zählen erst mit dem Speichern der neuen Buchung als ausgeführt. Maßgeblich ist das Buchungsdatum. Du kannst die Vorlage vor dem Speichern abwählen. Beim Ersetzen einer Eingabe werden nach Bestätigung auch die Belegangaben und die ausgewählte Datei aus dem Entwurf entfernt.
- **Bei gleichzeitiger Bearbeitung** kannst du eine abgelehnte Änderung zunächst als unverschlüsselte JSON-Datei sichern. Bewahre sie geschützt auf. Mit **Gespeicherten Stand laden** verwerfen die Jahresakten nach Bestätigung die lokale Änderung und lesen den aktuellen Stand. Vergleiche beide Fassungen, bevor du die Änderung erneut erfasst.
- **Konten und Vorlagen** erlaubt eigene Konten und alternative Namen je Mandant. Lösche den alternativen Namen, um wieder den ursprünglichen Namen anzuzeigen. Im verbundenen V3-Journal benötigen neue Konten vierstellige Nummern. Auch der DATEV-Export unterstützt eigene Sachkonten nur mit vier Stellen. Bei einer Kollision mit einer neuen SKR04-Nummer gilt die gespeicherte Zuordnung des eigenen Kontos. Nach der ersten Buchung kannst du nur noch dessen Namen ändern. Das Ausblenden der Vorlagen erhält die gespeicherten Wiederholungen.
- **Import** bietet eine Zeichensatzauswahl für DATEV. Die Automatik berücksichtigt eine vorhandene Dateikennung (BOM) für UTF-8 oder UTF-16. Ohne Kennung prüft sie auf gültiges UTF-8 und verwendet sonst Windows-1252. ISO-8859-1 wird wie Windows-1252 gelesen. Widerspricht die Auswahl der Dateikennung oder ist die Spalte für den BU-Schlüssel mehrdeutig oder unlesbar, bricht der Import ab. Bei falschen Umlauten den Zeichensatz wechseln und die erneuerte Vorschau prüfen. **Importierte Daten verwerfen** entfernt die Auswahl und Vorschau auch bei Bank-, Broker- und Eingangsrechnungsdateien. Frühere Buchungen bleiben bestehen.
- **Belegnummer und Belegposition** sind optional. Erlaubt sind Ziffernfolgen einschließlich führender Nullen oder leere Felder. Bei aktiver Nummer nutzt DATEV das Belegfeld 1 mit bis zu 36 Ziffern. Bei aktiver Position wird ein Text wie `12. Miete` als Position `12` und Text `Miete` eingelesen. Beim Export dürfen Präfix und Text zusammen höchstens 60 Zeichen haben. Die Jahresakte warnt bei zu langen Belegangaben beim Speichern, in der DATEV-Vorschau und vor dem Festschreiben offener Buchungen. Bestätigst du die Speicherung, bleibt die vollständige Nummer erhalten. Bei langen Texten ohne Position fragt die Anwendung bei aktivierter Positionsfunktion vor dem Kürzen der DATEV-Kopie nach.
- **Buchungen-Export** berücksichtigt aktive Belegfelder in CSV, JSON, Journal- und Sachkonten-PDF sowie im Steuerberaterpaket der Jahresakte. Im verbundenen Journal gelten diese Schalter für die Inhaberrolle auch beim DATEV-Monatsstapel und beim selbst erstellten Kanzleipaket. Ein separater Monatsabruf durch die Kanzlei erhält keine zusätzlichen Spalten. Die Belegnummer der Jahresakte ist unabhängig von der frei eingegebenen externen Belegreferenz.
- **DATEV-Nachimport** vergleicht Datum, Betrag und beide Konten mit dem Journal. Sind auf beiden Seiten Belegnummern angegeben, unterscheidet V3 diese und bei gleicher Nummer auch vorhandene Positionen. Fehlt auf einer Seite eine Angabe, bleibt die Vorauswahl vorsichtig. Prüfe neue und abgewählte Zeilen vor der Übernahme.
- **Prüfungsexporte** enthalten gespeicherte Belegnummern und Positionen auch bei ausgeblendeten Feldern. Das gilt für den GDPdU-Auszug der Jahresakte und den GoBD-Prüfungsexport. Bewahre die Dateien geschützt auf. Die Felder bleiben auch in Sicherungen und der Prüfkette erhalten.
- **Wiederholte DATEV-Ausgabe** vergleicht den fertigen Stapel ohne seinen Erstellungszeitpunkt. Für die Datei selbst wird weiterhin der vollständige Prüfwert gespeichert. Bei älteren Ausgaben kann die Grundlage für den Inhaltsvergleich fehlen.
- **Journal als PDF** und **Sachkonten als PDF** bieten Zeitraum, offene oder festgeschriebene Buchungen, Ausrichtung und Seitenränder. Im Sachkonto ergibt sich der Anfangssaldo aus früheren Buchungen desselben Abschlusses einschließlich gebuchter Vorträge. Manuelle Bilanzwerte fließen dort nicht ein. Separate Umsatzsteuerspalten bleiben ohne Werte, wenn die Steuer als eigener Satz vorliegt. Die PDF-Schrift unterstützt WinAnsi. Bei nicht darstellbaren Zeichen bricht der Export mit einem Hinweis ab.
- **Alle löschbaren Buchungen löschen** ist standardmäßig ausgeschaltet. Sichere den Bestand vorher. Nach Bestätigung entfernt V3 alle einzeln löschbaren Zeilen des aktiven Abschlusses, auch außerhalb eines Journalfilters. Festgeschriebene und über das V3-Journal geschützte Zeilen bleiben bestehen. Die Anzahl wird protokolliert. Übernimm die Salden anschließend bei Bedarf erneut.

### Umsatzsteuer und Ergebnisverwendung

**Voranmeldung abgleichen.** Vergleiche die Werte unter **Umsatzsteuer** mit [Mein ELSTER](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_ustva_2026). Bemessungsgrundlagen werden in vollen Euro übernommen, Steuerbeträge mit Cent. Bei Abweichungen zeigt V3 zu Kz 83 den Buchhaltungswert und die Vergleichsrechnung mit vollen Euro. Prüfe den tatsächlichen Betrag in ELSTER. Übernimm nach dem Versand bei Bedarf die Kz 83 aus deinem Übermittlungsprotokoll in **Abgabe festhalten**. Gib einen Überschuss mit Minuszeichen ein. Ein leeres Feld bedeutet, dass kein Betrag aus dem Protokoll erfasst wurde. Der Prüfungsexport enthält diesen gesonderten Wert in `Meldungen.csv` und die Buchhaltungswerte vor Rundung in `Voranmeldungen.csv`. Bewahre das Originalprotokoll getrennt auf.

**Eingangsrechnungen.** Beim Import einer regulären E-Rechnung mit Vorsteuer gibst du das Leistungsdatum und den erstmaligen Erhalt der ordnungsgemäßen Rechnung an. Bei einer Leistung am 31. Januar und Eingang am 5. Februar erfasst V3 den Aufwand im Januar und stellt die Vorsteuer auf 1434 zurück. Im Februar bucht V3 sie auf 1401 oder 1406 um und berücksichtigt sie in Kennzahl 66. Ergänze sie dort kein zweites Mal. Prüfe Anzahlungen, Abrechnung durch den Leistungsempfänger, teilweise abziehbare Vorsteuer und jahresübergreifende Buchungen gesondert. Für eine Entgeltminderung gib das Datum der Änderung an.

**Reverse Charge beim Bezug.** Bestätige nur EU-Dienstleistungen nach [§ 13b Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html) mit 19 % und den im Formular genannten Voraussetzungen. V3 bucht sie im Leistungsmonat. Der Import speichert den Nettobetrag für Kennzahl 46. Für ältere Buchungen ohne diese Angabe schätzt V3 die Grundlage aus der gebuchten Steuer. Gleiche die vollen Euro mit den Originalrechnungen ab. Prüfe andere Fälle, insbesondere Bauleistungen und Drittland, gesondert.

**Fristen.** Im verbundenen Journal gelten die hinterlegte Voranmeldungsperiode und Dauerfristverlängerung auch in den Jahresakten. Erfasste Abgaben werden berücksichtigt. Bei offenen Altterminen prüfe, ob die Abgabe nur noch nicht in V3 dokumentiert ist. Ohne Konfiguration oder bei eigenständigen Jahresakten ist die Monatsannahme zu überprüfen.

**Steuerschätzung.** Verwende für die einfache Grundstückskürzung ab 2025 die als Betriebsausgabe erfasste Grundsteuer. Bestätige bei übernommenen Zahlungswerten den Aufwand erneut, gegebenenfalls mit null. Prüfe den tatsächlichen Hebesatz der Gemeinde. Ohne Eingabe schätzt V3 mit 400 %. Für die gGmbH ist eine gesonderte Beurteilung der steuerpflichtigen Tätigkeiten erforderlich.

**Ergebnisverwendung.** Gleiche die Bilanz mit den Buchungen ab und kontrolliere den Gewinn- oder Verlustvortrag unter P.A.IV. Bei der UG bestätige den Verlustvortrag als positiven Betrag oder null und gib die gesamte Einstellung für dieses Jahr an. Prüfe Kapitalerhalt, Satzung und weitere Ausschüttungssperren im Einzelfall. Der Kapitalertragsteuer-Assistent dient dem Regelfall ohne Kirchensteuer. Prüfe den steuerlichen Zuflusstag und fasse gleichzeitig fällige Ausschüttungen vor der Abrundung der abzuführenden Kapitalertragsteuer zusammen.

## Jahresabschluss und E-Bilanz

Für GmbH, gGmbH und UG öffnest du **Abschluss → E-Bilanz**. Bei einer übernommenen Sicherung wählst du zwischen dem Originalabschluss und dem aktuellen V3-Journal. Das V3-Journal verwendet das Kalenderjahr und das Gesamtkostenverfahren. Bei einem übernommenen Rumpfgeschäftsjahr berücksichtigt es den späteren Beginn. Prüfe Größenklasse, Firma, Rechtsform, Adresse und Anhang. Deine Exportangaben gelten nur für diese Ansicht.

1. Vergleiche Aktiva und Passiva, GuV und Kontensalden. Der Kontennachweis gibt Salden als Soll minus Haben aus. Bei Abweichungen zwischen gespeichertem Abschluss und zugrunde liegendem Journal ist der Export gesperrt.
2. Lade das ausfüllbare Abschluss-PDF herunter. Für den E-Bilanz-Export ergänze den Firmensitz mit Straße, PLZ und Ort sowie die 13-stellige Steuernummer. Nur bei einer Eröffnungsbilanz ohne zugeteilte Steuernummer kannst du die vierstellige Bundesfinanzamtsnummer einsetzen. V3 prüft Format und Prüfziffer mit [validate-steuernummer](https://github.com/getcouped/validate-steuernummer) und gleicht die Empfängernummer mit einem lokal geprüften Auszug aus dem [GemFA-Verzeichnis](https://www.bzst.de/DE/Service/Behoerdenwegweiser/Finanzamtsuche/finanzamtsuche.html) vom 16.12.2026 ab. Die tatsächliche Zuteilung und aktuelle Zuständigkeit prüfst du selbst.
3. Das unverschlüsselte ZIP enthält PDF, XBRL, E-Bilanz-XML, Hinweise und bei vorhandenen Salden eine CSV. Bei Direkteingabe trägst du die Kontensalden selbst ein. Es wird keine Härtefallerklärung erzeugt.

**Taxonomie wählen.** Für einen Geschäftsjahresbeginn 2025 bietet die App [6.9](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2025-06-10-ebilanz-taxonomien-6-9.html) an. Für 2026 ist 6.9 voreingestellt, [6.10](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2026-06-08-ebilanz-taxonomien-6-10.html) ist wählbar. Für 2027 ist 6.10 vorgesehen. Andere Jahre lassen sich als PDF ausgeben. Die lokale Prüfung deckt ausgewählte Regeln der Kerntaxonomie ab. Auch der Status **Endgültig** ist eine Angabe des Erstellers. Eine vollständige fachliche Prüfung, die amtliche ERiC-Prüfung und die Übermittlung stehen noch aus.

**Steuerliche Angaben zum Einzelabschluss.** Im Journal gelten die Angaben für die aktuelle Ansicht. Unter **Jahresakten → E-Bilanz** übernimmst du sie mit **Angaben speichern und prüfen** in den Abschluss.

- Die optionale Wirtschafts-Identifikationsnummer besteht hier aus `DE`, neun Ziffern, Bindestrich und fünfstelligem Unterscheidungsmerkmal ab `00001`. Verwende ausschließlich die zugeteilte Nummer. Sie ersetzt die Steuernummer nicht.
- Bei der Eröffnung trägst du das Ende des ersten Wirtschaftsjahres ein. Bestände und Bilanzwerte beziehen sich auf den Eröffnungsstichtag. Prüfe den Anlagenspiegel zu diesem Datum. Für eine Eröffnung ohne GuV entfallen der Betriebsvermögensvergleich und die laufenden Wertänderungen.
- Bei der gGmbH bleibt der eingetragene Name erhalten. Im Rechtsformfeld der E-Bilanz wird GmbH verwendet. Prüfe steuerpflichtige wirtschaftliche Geschäftsbetriebe gesondert. Der Einzelentwurf enthält keine gesonderte Gewinnermittlung für diese Fälle.
- Auch **Vorläufig** erfordert beim XML- und ZIP-Export Kontennachweise, Anlagenspiegel und bei angekündigter GuV den Betriebsvermögensvergleich. Bei fehlenden Angaben kannst du die als Prüfdatei gekennzeichnete XBRL-Instanz lokal untersuchen. Ohne Empfängerdaten kann sie eine Platzhalternummer enthalten. Verwende sie ausschließlich zur lokalen Prüfung.

- Prüfe Berichtsstatus, Überarbeitung, Unternehmensgegenstand und Anschrift. Der Entwurf geht von einem Einzelabschluss vor Ergebnisverwendung aus. Wähle die Einheitsbilanz nur bei tatsächlich übereinstimmenden Ansätzen und die Steuerbilanz nur für entsprechende gebuchte Werte.
- Für die Direkteingabe erfasse je Zeile ein vierstelliges Konto und den Saldo in Euro, etwa `1800;25000,00` und `2900;-25000,00`. Soll ist positiv, Haben negativ. Die Summe muss null sein und die Salden müssen zum Abschluss passen. Im XML richtet sich das Vorzeichen nach der Zielposition.
- Bei einer Handelsbilanz mit Überleitung erfasse laufende Wertänderungen als Bilanzposition, GuV-Position und Differenz aus Steuerwert minus Handelswert. Bei Untergliederung folgen das zugehörige GuV-Konto und bei Bedarf das Bilanzkonto. Das Beispiel `P.B.3;gkv.8;100;6310` setzt voraus, dass die Wertänderung von 100 Euro tatsächlich den Mietaufwand auf Konto 6310 betrifft. Ein leeres viertes Feld lässt das GuV-Konto aus. Für Umbuchungen, abweichende Anlagenwerte oder Vortragskorrekturen reicht dieses Verfahren nicht aus.
- Trage für den Betriebsvermögensvergleich Vorjahreswert, Kapitalanpassung, Ausschüttungen bzw. Entnahmen und Einlagen ein, auch bei null. Gleiche das berechnete Ergebnis mit dem steuerlichen Jahresergebnis ab.
- Prüfe den Brutto-Anlagenspiegel aus dem Verzeichnis gegen die Anlagenbewegungen und Bilanzwerte. Bestätige fehlende Anlagen nur, wenn während des gesamten Jahres weder Bestand noch Bewegungen vorlagen. Prüfe Auffangpositionen und fehlende Untergliederungen. Ein mit `xsi:nil` ausgewiesenes Feld enthält keinen Zahlenwert.

Auch unter **Jahresakten → E-Bilanz** gilt die Auswahl nach Geschäftsjahresbeginn. Aus dem Journal erzeugt V3 Kontennachweise als XBRL-Daten. Seit Wirtschaftsjahresbeginn 2025 verlangt [§ 5b EStG](https://www.gesetze-im-internet.de/estg/__5b.html) in Verbindung mit [§ 52 Abs. 11 EStG](https://www.gesetze-im-internet.de/estg/__52.html) grundsätzlich unverdichtete Kontennachweise. Die lokale Strukturprüfung kann mit einer Prüfdatei ohne echte Steuernummer laufen. Prüfe vor der Abgabe alle Pflichtangaben und die [Freigabeschritte](BETRIEB.md#externe-prüfung-und-freigabe). Die Steuerdatei enthält vertrauliche Daten und gehört nicht ins Unternehmensregister.

**Vorjahr und Fristen.** Verknüpfe in den Jahresakten im Editor den unmittelbar vorausgehenden Jahresabschluss. Druckansicht, PDF, Steuerberaterpaket und Offenlegung berücksichtigen dann die Vergleichswerte. Bei einem Wechsel des GuV-Verfahrens die GuV manuell vergleichbar machen und Abweichungen erläutern ([§ 265 Abs. 2 HGB](https://www.gesetze-im-internet.de/hgb/__265.html)). Prüfe die Größenklasse über die maßgeblichen Stichtage. Die automatische Einschätzung betrachtet nur ein Geschäftsjahr. Für die Aufstellung gelten grundsätzlich drei Monate, bei kleinen Gesellschaften bis zu sechs Monate, wenn es dem ordnungsgemäßen Geschäftsgang entspricht ([§ 264 HGB](https://www.gesetze-im-internet.de/hgb/__264.html)). Der Gesellschafterbeschluss über Feststellung und Ergebnisverwendung ist in den ersten acht Monaten des Folgegeschäftsjahrs zu fassen, bei kleinen Gesellschaften in den ersten elf ([§ 42a GmbHG](https://www.gesetze-im-internet.de/gmbhg/__42a.html)).

**Direkt arbeiten.** Unter [V2-Datei öffnen](https://openbilanz.de/app/?open=v2) kannst du auch eine neue Eröffnungsbilanz oder einen Jahresabschluss anlegen. Bearbeite Positionen in einem Entwurf und übernimm die Änderungen. Vor dem Schließen die verschlüsselte OBZ herunterladen. Ein bestehendes Journal bleibt in dieser Ansicht schreibgeschützt. [Hinweise zur Übernahme](BETRIEB.md#sicherung-und-migration)

## Funktionsgrenzen

Die lokale Arelle-Prüfung in den Jahresakten benötigt das [optionale Paket](BETRIEB.md#lokale-taxonomieprüfung). Die VIES-Abfrage für Kunden setzt eine Verbindung mit dem privaten Server und eine Bestätigung pro Abfrage voraus. Die eingebettete XML der Hybrid-PDF lässt sich wieder einlesen. Die vollständige PDF/A-3-Konformität ist extern ungeprüft. Im Verzeichnis gibt es noch keine Depot-Losrechnung oder automatische Bewertung. Die gespeicherten Zustände werden als Ganzes mit Versionsvergleich geschrieben. Das ist für kleine Testdatenbestände ausgelegt.

Bankabruf und Versand erfordern einen [eigens konfigurierten Server](BETRIEB.md#bank-und-e-mail). Der Qonto-Abruf erfolgt auf Anforderung. Der [Rechnungseingang](RECHNUNGSEINGANG.md) unterstützt auch manuelle Importe direkt im Browser sowie einen lokalen Abrufdienst für gehostete Tresore.

Eine unabhängige Sicherheitsprüfung, die fachliche Abnahme und Wiederherstellungstests unter realistischen Lasten stehen aus.

[↑ Zum Inhaltsverzeichnis](#openbilanz-3--handbuch) · [Zurück zum Schnellstart](README.md)

### Zeit und Baustellenbericht

Bei einer neuen Arbeitszeit im aktuellen Jahr übernehmen **Beginn jetzt** und **Ende jetzt** die lokale Gerätezeit. Datum, Pause und Tätigkeit prüfen, den internen Baustellenbericht ergänzen und vor dem Schließen speichern. Der Bericht steht bei der Leistung und erscheint nicht auf der Kundenrechnung. Bei einem Tageswechsel getrennte Einträge anlegen.

### Automatischer Abgleich

Unter **Bank** zeigt der automatische Abgleich eindeutige Treffer für die aktuelle Auswahl. Für direkte Zuordnungen müssen zusätzlich zum Betrag die Richtung, das Datum und der normalisierte Buchungstext passen. Die zweite Gruppe setzt Beleg, Rechnungsnummer, Betrag und Kontierungsregel voraus. Daraus entstehen Entwürfe zur Prüfung. Es werden nur die angezeigten Treffer nach Bestätigung verarbeitet. Unklare Treffer bleiben offen.

Der DATEV-Export liest den erzeugten Stapel zur Kontrolle von Anzahl, Konten, Betrag und Belegdatum wieder ein. Der Prüfungsexport öffnet sein ZIP und prüft das Manifest und die Dateiprüfsummen vor dem Download. Diese internen Kontrollen ersetzen keine fachliche Prüfung oder einen Importtest in der Zielsoftware.
