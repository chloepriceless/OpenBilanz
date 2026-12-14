# OpenBilanz 3.0 · Alpha 18

[Browser-Vorschau](https://openbilanz.de/v3/) · [Bestehende Anwendung](https://openbilanz.de/app/)

Die Vorschau startet mit der fiktiven Hafenblick GmbH. **Neu → Buchung → Zur Prüfung vorlegen** legt einen Entwurf an. Der Posteingang zeigt auch Vorschläge von MCP-Clients. Nur berechtigte Benutzer können sie in der Oberfläche oder über die REST-API übernehmen.

## Neu in Alpha 18 · Entwürfe, Angebotsauswahl und GC Online Plus

**Neu → Rechnung** öffnet die Rechnung im Arbeitsbereich. Klicke in **Geschäftspartner**, um vorhandene Kontakte auszuwählen oder nach Name, Ort oder E-Mail zu suchen. Bei Forderungen können Berechtigte unter **Leistung oder Referenz** ein passendes Angebot nach Nummer oder Betreff suchen. Die Auswahl übernimmt den Kunden und die bearbeitbaren Positionen. Bereits abgerechnete, abgelehnte und in Aufträge überführte Angebote werden ausgeblendet. Freitext bleibt möglich. **Rechnungsentwurf anlegen** verknüpft die Rechnung mit dem Angebot im Posteingang.

Wechsle während der Eingabe über das linke Menü zu Kontakten, Artikeln oder anderen Bereichen. Über **Rechnung fortsetzen** oder **Angebot fortsetzen** kommst du zurück. Kopfdaten und übernommene Positionen werden je Arbeitsbereich, Benutzer, Rolle und Jahr getrennt zwischengespeichert. Lokal bleibt der Zwischenstand beim Neuladen im selben Tab erhalten. Im Serverbetrieb liegt er nur bis zum Neuladen im Arbeitsspeicher. Originaldateien und die noch nicht übernommene Importvorschau werden nicht gespeichert. **Entwurf verwerfen** löscht den Zwischenstand nach Bestätigung. Erfolgreich gespeicherte Dokumente werden aus dem Zwischenspeicher entfernt.

### Warenkörbe aus GC Online Plus

Unter **Warenkorb oder Rechnung importieren** kannst du Warenkorb-PDFs von GC Online Plus mit Texttabelle öffnen. Der Import übernimmt Artikelnummer, mehrzeilige Beschreibung, Menge, Einheit und Nettopreis. Er prüft Menge × Nettopreis gegen den Nettowert jeder Position sowie die Summe gegen den Netto-Gesamtwert. Listenpreise, Lieferadressen und Lagerkennzeichen bleiben außen vor.

Der Warenkorb enthält keinen Umsatzsteuersatz. Gib ihn bei Bedarf unter **USt für Auswahl (%)** ein. Ohne eigene Kalkulation sind 0 % Aufschlag vorbelegt. Die Vorschau zeigt die Einkaufssumme der ausgewählten Positionen vor der Verkaufskalkulation.

## Neu in Alpha 17 · Rechnungen, Angebote und Import von Weinmann & Schanz

**Neu → Rechnung** und **Angebote → Angebot erstellen** öffnen den Editor im Arbeitsbereich neben dem Menü. Die Materialzeilen zeigen Menge, Einzelpreis, Umsatzsteuer und Nettosumme. Unter **Details** kannst du Artikelnummer, Einheit, Rabatt und Kalkulation ändern. **Zurück** schließt den Editor.

Unter **Warenkorb oder Rechnung importieren** liest OpenBilanz auch die getesteten PDF-Tabellen von Weinmann & Schanz für Bestelleingangsbestätigungen und Rechnungen mit Textschicht (bis 16 Seiten). Der Import prüft die rabattierten Positionssummen gegen Netto, Umsatzsteuer und Endbetrag. Für die Übernahme ohne Aufschlag sind bis zu vier Nachkommastellen beim Einzelpreis möglich. Für denselben Auftrag nur eines der beiden Dokumente übernehmen. Der Import legt Positionen an und erfasst keine Zahlung.

Der Import liest `SKU`, `QTY`, `TITLE` und `SINGLE_PRICE` automatisch. Die optionale Spalte `TOTAL_PRICE` dient zur Kontrolle der Positionssumme. Bei Abweichungen zeigt der Import die betroffene Zeile. Die Auswahl zeigt den Gesamtpreis vor Kalkulation. Die Kommissionsfelder bleiben unberücksichtigt.

Da `SINGLE_PRICE` keine Steuerangabe enthält, vor der Übernahme prüfen und bestätigen, dass der Export Nettopreise enthält. Ohne gespeicherte Kalkulation steht der Aufschlag danach auf 0 %. Eigene Margen und Warengruppen greifen wie bisher. Die USt für den Verkauf separat festlegen. Unter **Spalten zuordnen** können Preise auch abgewählt werden.

## Neu in Alpha 16 · Einkauf und Inventur

1. Unter **Kontakte** einen Lieferanten und unter **Rechnungen → Artikel** Lagerartikel mit Artikelnummer und Einheit anlegen. Unter **Betrieb → Lager** den Mindestbestand setzen.
2. **Betrieb → Einkauf** zeigt den Nachbestellbedarf. Bei zwölf Metern Mindestbestand, zwei Metern im Lager und sechs offenen Metern schlägt OpenBilanz vier Meter vor. Auch MCP liefert über `list_articles` die Mengen in der jeweiligen Verkaufseinheit unter `stock.quantity`, `stock.minimum`, `stock.ordered` und `stock.reorder`. Einkaufspreise bleiben in dieser Abfrage ausgeblendet.
3. Vorschläge einzeln oder gesammelt übernehmen, einen Lieferanten wählen und die Mengen und Nettopreise anpassen. Bis zu 100 Positionen je Bestellung sind möglich. Die Bestellnummer ist im Arbeitsbereich eindeutig. Gespeicherte Bestellungen lassen sich als CSV exportieren. Der Lieferant erhält keine automatische Bestellung.
4. Zum Wareneingang Lieferdatum und Lieferscheinnummer angeben. Bei Teillieferungen nur die eingegangenen Mengen eintragen. Das Lager wird sofort aktualisiert. Pro Bestellung kann jede Lieferscheinnummer einmal erfasst werden. Restmengen lassen sich mit Begründung stornieren. Überfällige Liefertermine können separat gefiltert werden. Der Jahreswechsel übernimmt offene Bestellungen mit dem bisherigen Lieferstand. Eingangsrechnung und Zahlung separat erfassen.
5. Unter **Betrieb → Lager → Inventur starten** die Istmengen von bis zu 100 Artikeln eintragen. Eine leere Eingabe überspringt den Artikel, null bedeutet leerer Bestand. Auch ausgefüllte Zeilen außerhalb des aktiven Filters werden übernommen. Zähltag und Vermerk dokumentieren die Differenzen. Der Zähltag darf je Artikel frühestens auf die letzte Bewegung fallen. Spätere Korrekturen als neue Bewegung oder Zählung erfassen.

Bestehende Arbeitsbereiche aus Alpha 15 lassen sich direkt öffnen. Sicherungen mit Bestellungen und Inventuren benötigen Alpha 16 oder neuer.

## Neu in Alpha 15 · Betrieb

Unter **Betrieb** stehen fünf Arbeitsansichten und die Serververbindungen zur Verfügung. Die lokale Vorschau nutzt Beispieldaten. Änderungen im Beispielmodus gehen beim Neuladen verloren. Eigene Daten vor dem Wechsel sichern. Arbeitsbereiche aus Alpha 14 lassen sich direkt öffnen. Für Sicherungen mit den neuen Feldern wird Alpha 15 oder neuer benötigt.

- **Überblick** zeigt den Bankbestand, die rechnerische Liquidität nach Ausgleich aller offenen Posten, GuV und Umsatzrendite. Der Auftragsbestand umfasst angenommene Angebote ohne Folgeauftrag und aktive Aufträge. Pro Auftrag zählt der höhere Betrag aus Budget und erfassten abrechenbaren Leistungen abzüglich freigegebener Rechnungen, mindestens null. Fehlende Kosten werden markiert. MCP liefert die Kennzahlen über `get_dashboard` unter `indicators` in Cent bzw. Prozent.
- **EÜR** ist eine Arbeitsübersicht für [§ 4 Abs. 3 EStG](https://www.gesetze-im-internet.de/estg/__4.html). Sie nutzt Buchungen gegen Bank 1800 und Kasse 1600 sowie gebuchte AfA. Transfers, Eröffnung und Stornos bleiben außen vor. Gegenkonten ohne eindeutige Zuordnung stehen auf „Prüfen“. Die Auswahl Einnahme, Ausgabe oder Neutral betrifft nur diese Auswertung. Der CSV-Export enthält den ganzen gewählten Zeitraum mit vorzeichenbehafteten Beträgen. Sonderfälle wie Jahreswechsel, private Anteile und Umsatzsteuer sind zu prüfen. Keine amtliche Anlage EÜR oder ELSTER-Übermittlung.
- **Kleinunternehmer** unter EÜR ist eine ausdrückliche Einstellung des Inhabers. Die Umsatzwerte werden manuell erfasst, die Hinweise orientieren sich am Regelfall nach [§ 19 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html). Gründungsjahr, maßgeblichen Gesamtumsatz und Anwendbarkeit gesondert klären. Der Status ist unabhängig vom Firmenprofil. Neue Ausgangspositionen werden ohne Umsatzsteuer erstellt. Der PDF-Beleg hält den Status und den Befreiungshinweis fest, siehe [§ 34a UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__34a.html). Vorhandene Positionen und Serien mit abweichenden Sätzen vor Verwendung prüfen. Der allgemeine UBL-Entwurf ist für diese Rechnungen gesperrt.
- **Lager** führt Zu- und Abgänge mit Datum, Grund und drei Nachkommastellen. Bei passender Artikelnummer und Einheit lassen sich Auftragspositionen einmalig entnehmen. Preisbasis der Bestandsübersicht ist der aktuell hinterlegte Einkaufspreis. Korrekturen als Gegenbewegung erfassen. Der Jahreswechsel übernimmt Bestand und Mindestmengen. Es erfolgt keine automatische Journalbuchung.
- **Fahrtenbuch** erfasst Person, Fahrzeug, Kilometerstände, Strecke, Zweck, Auftrag und Beleg. Für geschäftliche Fahrten werden der selbst gewählte Kilometersatz und Auslagen addiert. Die Liste zeigt Kilometerlücken, verhindert Überschneidungen und bewahrt Stornogründe auf. CSV pro Fahrzeug oder für das Jahr. Interne Aufzeichnung ohne automatische steuerliche Anerkennung oder Übernahme in die EÜR.
- **Lernvorschläge** bündelt Konten aus eindeutiger Buchungshistorie und eigenen Regeln. Einzelne Umsätze lassen sich ausblenden und wieder einblenden. Bei historischen Treffern kann eine begrenzte feste Regel zur Freigabe vorgelegt werden. Bis zu 100 markierte Treffer werden beim Speichern erneut geprüft und als Entwürfe im Posteingang abgelegt.

### Serververbindungen und Freigaben

Im Servermodus unter **Betrieb → Verbindungen** als Inhaber einrichten. Für externe Dienste serverseitig `OB_CONNECT_TENANT` auf die Kennung genau eines Arbeitsbereichs setzen. Beim Jahreswechsel die Zuordnung bewusst aktualisieren. Geheimnisse ausschließlich über die Serverumgebung bereitstellen. Die Containerdefinition reicht die folgenden optionalen Variablen durch.

| Dienst | Konfiguration und Grenzen |
| --- | --- |
| [Qonto Business API](https://docs.qonto.com/api-reference/business-api/transactions-statements/transactions/list-transactions) | `OB_QONTO_ACCOUNT` ist die Kontokennung und `OB_QONTO_TOKEN` ein gültiger, extern zu erneuernder OAuth-Zugriffstoken. Abruf eines Monats in der Zeitzone Europe/Berlin, abgeschlossene Euro-Umsätze, maximal 2.000 neue Zeilen pro Entwurf. Die Transaktions-ID schützt vor wiederholtem Abruf. Bei parallelen Dateiimporten auf abweichende Referenzen achten. Keine Überweisungen. |
| Belegpostfach | `OB_IMAP_HOST`, `OB_IMAP_USER`, `OB_IMAP_PASS`, optional `OB_IMAP_FOLDER` mit Standard INBOX. TLS auf Port 993. `OB_MAIL_INTERVAL` von 5 bis 1440 aktiviert den Abruf im Minutentakt, sonst nur manuell. Eigener Ordner empfohlen. Pro Lauf werden die jüngsten 25 Nachrichten bis 7 MB gelesen, maximal 10 neue PDF-, JPEG- oder PNG-Dateianhänge bis 5 MB je Datei und insgesamt 7 MB Base64 übernommen. Bei hohem Eingang ältere Nachrichten separat prüfen. Die Nachrichten bleiben unverändert. Die Dateisignatur ersetzt keine Schadsoftwareprüfung. |
| E-Mail-Versand | `OB_SMTP_HOST`, `OB_SMTP_USER`, `OB_SMTP_PASS`, `OB_SMTP_FROM`, optional `OB_SMTP_PORT` für TLS auf 465 oder STARTTLS auf 587. Getrennte Vorlagen für Angebote und Rechnungen. Gespeicherten Text und Empfänger prüfen und den Versand ausdrücklich bestätigen. Empfänger ist die Adresse des zugehörigen aktiven Kundenkontakts. Das Protokoll dokumentiert den Auftrag und die Rückmeldung des Mailservers. Bei unklarem Status vor einem erneuten Versand den Postausgang prüfen. |

Kunden- und Kanzleilinks erfordern einen für die Empfänger erreichbaren Server mit passender `OB_ORIGIN`. Für externe Zugriffe HTTPS verwenden. Eine Adresse auf 127.0.0.1 ist nur lokal oder über einen eingerichteten Tunnel erreichbar. Die statische Vorschau stellt keinen Serverzugang bereit.

- **Kundenportal** gibt ein gespeichertes Angebot mit Briefpapier oder eine ausgestellte Rechnung als PDF frei. Bei einem offenen und gültigen Angebot kann der Empfänger mit Namensangabe annehmen oder ablehnen. Die Entscheidung erscheint im Angebotsverlauf. Der Link dient als Zugangsnachweis. Eine Identitätsprüfung oder qualifizierte elektronische Signatur ist nicht enthalten.
- **Kanzleizugang** gibt genau einen Monat mit EXTF-Stapel und auf Wunsch den verknüpften Originalbelegen frei. `DATEV-Zuordnung.csv` verbindet die laufende Buchungsnummer im Stapel mit Journal-, Beleg- und Stornoreferenz. Das ZIP enthält keine Verschlüsselung. Ändert sich der Buchungsstand des Monats, ist eine neue Freigabe erforderlich. Kein direkter DATEV-Cloudversand.

Links sind 1 bis 90 Tage gültig. Nur beim Erstellen ist der vollständige Link sichtbar. Wer ihn besitzt, kann auf die freigegebenen Inhalte zugreifen. Vertraulich übermitteln und bei Bedarf unter **Erteilte Freigaben** widerrufen. Der Server speichert den Token als SHA-256-Prüfsumme in `ob_links`, getrennt von den Buchhaltungsdaten. Freigaben vor dem Wiederherstellen eines Arbeitsbereichs widerrufen, da sie in der Serverdatenbank erhalten bleiben.

## Was bereits funktioniert

- Dashboard mit Monatsdiagramm für das Bankkonto 1800, Aufgaben und Fristen. Die Kennzahlen basieren auf dem Journal. Strg+K bzw. ⌘K sucht in Navigation und Buchungen.
- Journal mit Filtern, Sortierung, konfigurierbaren Spalten und CSV-Export. Einfache Eingabe für Bankbewegungen und Eingabe per Soll/Haben.
- Bankimport in EUR als CSV, CAMT.053, MT940 oder IBKR Flex. Gleiche Referenzen oder identische Zeilen ohne Referenz werden beim Import zusammengefasst. Echte Mehrfachumsätze benötigen unterschiedliche Referenzen. Eine Kontierungsregel schlägt ein Konto vor.
- Belege als PDF, JPEG oder PNG bis 5 MB je Datei. OCR für JPEG und PNG erfolgt im Browser. SHA-256, Zuordnung und Originaldatei werden mit dem Arbeitsbereich gespeichert.
- Forderungen und Verbindlichkeiten, Teilzahlungen, Erinnerungstext und UBL-Entwurf mit mehreren Positionen. Keine E-Mail wird automatisch verschickt.
- Journalbilanz, vereinfachtes Steuermodell, Monatssperren, sechsmonatige Liquiditätsvorschau sowie Verzeichnis für Verträge, Darlehen, Depotwerte und Beteiligungen. Die Verzeichniswerte verändern das Journal nicht.
- Eigene Berichte als JSON-Vorlagen. Ein Beispiel ist [Miete](examples/miete.json). Die Auswertung liest die gefilterten Buchungen und zeigt Soll, Haben und Saldo. Erweiterungen enthalten keine ausführbaren Skripte.

## Neu in Alpha 14 · Vom Angebot zur Zahlung

- **Kontakte → CSV importieren** liest CSV und TSV mit Überschriften, auch aus Windows-1252. Die Spalten lassen sich manuell zuordnen. Eine Vorlage steht zum Download bereit. Der Import zeigt Fehler je Zeile, überspringt vorhandene Namen und wählt mögliche E-Mail-Dubletten ab. Gemeinsame E-Mail-Adressen kannst du nach Prüfung freigeben. Maximal 500 Kontakte pro Datei, 1 MB.
- **Rechnungen → Artikel → Artikel importieren** übernimmt ausgewählte Positionen aus Warenkörben oder Lieferantenrechnungen in den Artikelstamm. Prüfe Nettopreis, Marge oder Aufschlag sowie Verkaufssteuersatz. Bei 0 % Aufschlag ist der Verkaufspreis gleich dem Einkaufspreis. Die Vorschau zeigt fehlende und doppelte Artikelnummern. Bereits existierende Artikel bleiben unverändert. Neue Artikel starten mit der Vorgabemenge 1. Der interne Einkaufspreis wird bei Verwendung in Angeboten oder Aufträgen als Kostenvorgabe übernommen.
- **Rechnungen → Nummernkreise** setzt Kürzel, Startwert und Mindeststellenzahl für Angebote, Aufträge, Bestätigungen, Lieferscheine und Rechnungen. Der Vorschlag berücksichtigt das Geschäftsjahr und die höchste vorhandene Nummer desselben Formats. Bei Rechnungen zählen auch nummerierte Ausgangsentwürfe. Abweichende manuelle Nummern bleiben möglich. Der Vorschlag ist keine Reservierung.
- **Rechnungen → Angebote → Status und Wiedervorlage** dokumentiert Versand, Annahme oder Ablehnung mit Datum und interner Notiz. Fällige Wiedervorlagen erscheinen in der Übersicht und unter Aufgaben. Der Eintrag führt zur gefilterten Angebotsliste. Vor der Weiterverarbeitung abgelehnte Angebote wieder öffnen. Die Annahme wird manuell erfasst, es gibt kein öffentliches Kundenportal.
- **Aufträge → Dokumente** erstellt eine Auftragsbestätigung aus dem verknüpften Angebot oder den aktuell berechenbaren Leistungen eines Auftrags ohne Angebot. Prüfe vor dem Ausstellen Preise, Anschrift und Hinweistext. Im Auftrag bleibt der ausgestellte Stand mit Briefpapier gespeichert.
- **Lieferscheine** stammen aus erfassten Materialpositionen. Für eine Teillieferung die tatsächliche Menge eintragen, mit 0 eine Position auslassen. Beim nächsten Lieferschein stehen die Restmengen bereit. Bereits gelieferte Positionen lassen sich nicht entfernen oder überschreiben. Der Lieferschein enthält keine Preisspalten und hat Platz für eine Unterschrift. Er führt keine Bestandsbuchung aus. Interne Positionen, Arbeitszeiten und Anfahrten bleiben ausgenommen. Freitexte und Fußzeile vor der Ausgabe auf vertrauliche Angaben prüfen.
- **E-Mail vorbereiten** erzeugt zu einem Angebot, einer Auftragsbestätigung, einem Lieferschein oder einer ausgestellten Rechnung eine EML-Datei mit PDF-Anhang. Die Übernahme als editierbarer Entwurf hängt vom Mailprogramm ab. Der Download verschickt keine Nachricht und ändert den Angebotsstatus nicht.
- **Rechnungs-PDF erstellen → Überweisungs-QR-Code** hinterlegt optional die Überweisungsdaten mit einer deutschen IBAN im [EPC-Format](https://www.europeanpaymentscouncil.eu/document-library/guidance-documents/quick-response-code-guidelines-enable-data-capture-initiation?documents_id=607). Die Software prüft Format und Prüfsumme, nicht die Kontoinhaberschaft. Vor Freigabe Name, IBAN, Betrag und Verwendungszweck abgleichen. Der Code enthält den ursprünglichen Gesamtbetrag und bleibt nach Teilzahlungen unverändert. Bei einem offenen Restbetrag deshalb die Zahlungsdaten separat prüfen. Es gibt keine automatische Abbuchung.

Über **MCP** zeigt `list_quotes` den Status, die Wiedervorlage und die Summen jedes Angebots in Cent. `list_jobs` liefert zusätzlich die Anzahl der Bestätigungen und Lieferscheine. Anschriften, Gesprächsnotizen und einzelne Einkaufspreise werden in diesen Abfragen nicht ausgegeben. Die genannten Importe und Dokumentaktionen benötigen in der Oberfläche Freigaberechte oder die Eigentümerrolle.

Sicherung vor dem Update erstellen. Daten aus Alpha 13 lassen sich direkt öffnen. Für Sicherungen mit den neuen Feldern Alpha 14 oder neuer verwenden. Beim Jahreswechsel werden Dokumente mit den zugehörigen offenen Aufträgen übernommen. Angenommene, noch nicht umgewandelte Angebote und offene Angebote mit Wiedervorlage im Folgejahr bleiben verfügbar.

## Neu in Alpha 13 · Aufträge

Die Auftragsverwaltung ist für Einzelunternehmen und Kapitalgesellschaften verfügbar. Im Mehrbenutzerbetrieb können Personen mit Freigaberecht oder Eigentümerrolle Aufträge und Leistungen bearbeiten. Wer den Arbeitsbereich nur lesen darf, sieht auch interne Kosten und Zeiten. Interne Angaben gehören deshalb nur in einen dafür vorgesehenen Arbeitsbereich.

1. **Aufträge und Baustellen.** Unter **Aufträge → Auftrag anlegen** einen Kunden auswählen oder manuell eingeben. Alternativ unter **Rechnungen → Angebote → Als Auftrag übernehmen** starten. Einsatzort, Zieltermin, Stundensätze, Planerlös und Plankosten sind anpassbar. Die Baustelle kann von der Rechnungsadresse abweichen. Ein zugeordnetes Angebot wird über den Auftrag abgerechnet.
2. **Arbeitszeit.** Über **Zeit erfassen** Person, Datum, Beginn, Ende, Pause und Tätigkeit eintragen. Zeiträume derselben Person dürfen sich auch über Aufträge hinweg nicht überschneiden. Beginn und Ende liegen am selben Tag. Die Dauer abzüglich Pause wird für die Rechnung auf drei Nachkommastellen in Stunden gerundet. Für den internen Stundensatz zählt jede erfasste Minute. Interne Zeiten fließen nur in die Kosten ein. Auf dem Kundenbeleg stehen die berechneten Stunden, Tätigkeit und Datum.
3. **Materialverbrauch und Fahrten.** Unter **Leistungen** Artikel, Vorlagen, Freitext, Warenkorb oder bezahlte Eingangsrechnung übernehmen. Nur eingesetzte Mengen und tatsächlich erbrachte Leistungen speichern. Der Import übernimmt bestätigte Einkaufspreise je Einheit auf Cent gerundet. **Aus Angebot übernehmen** lässt dich Positionen anpassen oder vor der Übernahme entfernen. Schon übernommene Angebotspositionen werden ausgeblendet. Zusätzliche Mengen separat erfassen. Für die Anfahrt kann der Einsatzort als Ziel dienen. Materialerfassung führt kein Lager und löst keine Bestellung aus.
4. **Abschläge und Restrechnung.** Über **Auftrag abrechnen** den Leistungsstand beschreiben und für den Abschlag die vollständig erbrachten Positionen auswählen. Teilmengen vorher getrennt erfassen. Ein Entwurf reserviert die Positionen bis zur Freigabe oder Ablehnung im Posteingang. Nach der Freigabe über **Abrechnung → Rechnung öffnen** zuerst die Rechnung ausstellen und danach Zahlungen zuordnen. Die Restrechnung ist nach Ausgleich der Abschläge möglich. Sie enthält nur die übrigen Positionen. Ohne Abschläge ist eine Gesamtrechnung möglich. Sind alle Positionen bereits über Abschläge berechnet, den Auftrag auf **Fertig** setzen. Die Abrechnung unterstützt weder freie prozentuale Vorauszahlungen noch eine kumulierte Endrechnung. Für Abschläge und Restrechnungen gibt es einen PDF-Beleg, keinen UBL-Export.
5. **Nachkalkulation.** Vergleiche Planwerte mit den gespeicherten Leistungen und Kosten. Der Deckungsbeitrag ist der Nettoverkaufswert aller berechenbaren Leistungen einschließlich noch nicht abgerechneter Positionen abzüglich der erfassten Kosten. Fehlende Kosten bleiben offen. Trage 0 nur für tatsächlich kostenlose Positionen ein. **Interne CSV** exportiert Einzelwerte, Personen, Zeiten und Rechnungszuordnung. Die Datei enthält vertrauliche Angaben. Das Journal ändert sich durch die Nachkalkulation nicht.

Im Beispiel ergeben Material für 87,30 €, Arbeitszeit für 150 € und Anfahrt für 136 € einen Leistungswert von 373,30 € netto. Bei 212,80 € erfassten Kosten bleiben 160,50 € Deckungsbeitrag. Mit 19 % USt entfallen 103,89 € brutto auf die Abschlagsrechnung für das Material und 340,34 € brutto auf die Restrechnung für Arbeit und Fahrt.

**MCP** liefert mit `list_jobs` eine paginierte Übersicht einschließlich geplanter Werte, Zeit in Minuten und Deckungsbeitrag. Beträge sind in Cent. `net`, `unbilled` und `billed` sind Nettowerte, `paid` und `outstanding` Bruttowerte. Namen der Mitarbeitenden, Einsatzadressen und Notizen werden dabei weggelassen. Die Abfrage hat keine Schreibrechte.

Vor dem Update sichern. Bestehende Sicherungen starten mit einer leeren Auftragsliste. Neue Sicherungen mit Aufträgen oder Angebotskosten benötigen Alpha 13 oder neuer. Beim Jahreswechsel werden offene Aufträge samt zugehörigem Angebot übernommen. Ausgeglichene Abschläge bleiben als Referenz erhalten. Offene Rechnungen werden wie bisher vorgetragen. Ungeprüfte Entwürfe bleiben im Vorjahr, daher vor dem Wechsel den Posteingang prüfen und anschließend nur im neuen Jahr weiterarbeiten.

## Neu in Alpha 12

### Kundenrabatte und Warengruppen

- **Rechnungen → Kalkulation → Gruppe hinzufügen** speichert bis zu 50 Gruppen mit eigener Marge oder eigenem Aufschlag. Auf Wunsch ein Artikelpräfix eintragen, beispielsweise `V-` für Ventile. Unter **Artikel** lassen sich Gruppen ausdrücklich zuweisen. Der Import prüft zuerst die Artikelnummer im aktiven Stamm, dann das längste passende Präfix. Fehlt ein Treffer, gilt die allgemeine Vorgabe. Die Gruppe lässt sich für jede Importzeile ändern. Prüfe bei verschiedenen Lieferanten insbesondere gleichlautende Artikelnummern. Bereits gespeicherte Verkaufspreise im Stamm bleiben bestehen.
- **Kontakte → Bearbeiten → Kundenrabatt** erlaubt bis zu 99,99 %. Der Rabatt gilt für neue Material- und Freitextpositionen in Angeboten und Kundenrechnungen. Arbeitszeit lässt sich einbeziehen. Anfahrten und Eingangsrechnungen bleiben ausgenommen. Ein Pauschalbetrag ohne Einzelpositionen wird nicht rabattiert.
- Der Preis pro Einheit vor dem Rabatt und der berechnete Preis nach Rabatt werden getrennt gespeichert. Beispiel mit 16,80 € Einkauf, 30 % Marge und 10 % Kundenrabatt ergibt 24 € vor Rabatt und 21,60 € netto danach. Der Rabatt mindert die tatsächlich erzielte Marge. Bei der Übernahme in die Rechnung bleiben die angebotenen Konditionen erhalten. **Vorgabe nutzen** wendet die aktuelle Kontaktvorgabe an. Über das Feld **Rabatt (%)** kannst du sie je Position ändern. Das PDF nennt den berücksichtigten Prozentsatz und zeigt den reduzierten Einzelpreis.

### Strecke und Fahrzeit

**Anfahrt hinzufügen → Strecke und Fahrzeit ermitteln** übernimmt die Start-PLZ vom Briefpapier sowie das Ziel vom Kontakt oder aus dem Angebot. Eine abweichende Baustellen-PLZ kann für die Schätzung eingetragen werden. **Aus PLZ schätzen** verwendet nur lokal verfügbare deutsche Postleitzahldaten. Die Luftlinie zwischen den rechnerischen Mittelpunkten wird mit dem Umwegfaktor multipliziert und durch die Geschwindigkeit geteilt. Die veränderbaren Startwerte 1,25 und 50 km/h sind Annahmen. Die Schätzung berücksichtigt weder das Straßennetz noch den Verkehr. Bei gleicher PLZ oder nicht plausibler Entfernung die Werte manuell eintragen. Prüfe den Vorschlag vor der Übernahme. Die Hin- und Rückfahrt wird erst im nächsten Rechenschritt berücksichtigt.

Die Datei `packages/invoices/de-postcodes.tsv` enthält je PLZ gemittelte und gerundete Ortskoordinaten aus [GeoNames Deutschland](https://download.geonames.org/export/zip/DE.zip) unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Mit `node scripts/postcodes.mjs /pfad/DE.zip` lassen sie sich neu erzeugen.

### Optionale Straßenroute auf dem privaten Server

Die Funktion ist standardmäßig deaktiviert. Für einen freigegebenen Mandanten können Administratoren auf dem privaten Server `OB_GRAPHHOPPER_KEY` und `OB_GRAPHHOPPER_TENANT` setzen und den Dienst neu starten. Der Schlüssel bleibt auf dem Server. Der angemeldete Benutzer braucht mindestens Entwurfsrechte. Vor jeder Anfrage zeigt die Oberfläche beide Anschriften an. Nur nach Bestätigung übermittelt der Server sie an [GraphHopper zur Geokodierung](https://docs.graphhopper.com/openapi/geocoding/getgeocode) und fragt mit den Koordinaten die [Pkw-Route](https://docs.graphhopper.com/openapi/routing/getroute) ab. Die Funktion ist auf deutsche Anschriften beschränkt. Startadresse ist das Briefpapier, Ziel der aktuelle Kontakt oder die Angebotsanschrift. Gefundene Adressen und Strecke vor der Übernahme kontrollieren. Für reine Browser-Arbeitsbereiche steht die lokale Schätzung zur Verfügung.

Neue Sicherungen mit Konditionen erfordern Alpha 12 oder neuer. Vor der Aktualisierung sichern.

## Neu in Alpha 11

Unter **Rechnungen → Kalkulation** kann eine Person mit Freigaberecht die Vorgaben des Betriebs speichern. Diese gelten für neue Positionen und werden beim Jahreswechsel übernommen. Der Wechsel der Vorgaben verändert keine bestehenden Angebote oder Rechnungen.

### Material

Wähle die Kalkulationsart und einen Prozentsatz. Bei 80 € Einkaufspreis netto ergeben sich folgende Verkaufspreise.

| Methode | Rechnung | Verkauf netto |
| --- | --- | --- |
| 20 % Marge vom Verkaufspreis | 80 € ÷ (1 − 0,20) | 100 € |
| 20 % Aufschlag auf den Einkaufspreis | 80 € × (1 + 0,20) | 96 € |

Die Marge muss unter 100 % liegen. Ein leerer Prozentsatz lässt den Preis offen. Mit 0 % übernimmst du den Nettopreis. Beim Warenkorbimport in Angebote und Kundenrechnungen lässt sich die gespeicherte Vorgabe vor der Übernahme anpassen. Bei Artikeln und freien Positionen öffnet **Verkaufspreis kalkulieren** die Einzelkalkulation. Erst die Bestätigung setzt den Verkaufspreis. Der Beispielpreis, die Marge und der Einkaufspreis stehen nicht auf dem Kundendokument.

### Anfahrt

**Anfahrt hinzufügen** übernimmt die gespeicherten Werte und den optionalen Steuersatz in eine eigene Position. Gib die Strecke in Kilometern und die Fahrzeit in Minuten jeweils für eine Richtung an. Für eine Pauschale genügt der Grundpreis. Die Berechnung verwendet Nettowerte.

1. Bei Hin- und Rückfahrt verdoppeln sich Strecke und Dauer. Freikilometer werden einmal je Einsatz abgezogen. Die verbleibenden Kilometer werden mit dem Kilometerpreis multipliziert.
2. Fahrzeit in Stunden × Personen × Stundensatz ergibt den Zeitanteil. Die Personenzahl beeinflusst nur diesen Teil. Strecke und Zeit werden je Einsatz separat auf Cent gerundet.
3. Grundpreis, Kilometeranteil und Zeitanteil werden addiert und bei Bedarf auf den Mindestpreis angehoben. Anschließend kommen Nebenkosten wie Maut und Parken hinzu.
4. Der Preis pro Einsatz wird mit der Anzahl der Einsätze multipliziert. Für unterschiedliche Anfahrten eigene Positionen anlegen. Fahrzeit wird separat von den Arbeitsstunden vor Ort berechnet.

Beispiel mit 25 km einfacher Strecke, Rückfahrt, 10 Freikilometern und 0,75 €/km ergibt 30 € für die Strecke. Zweimal 30 Minuten mit zwei Personen zu je 45 €/Std. ergeben 90 €. Mit 12 € Grundpreis und 4 € Parken kostet die Anfahrt **136 € netto je Einsatz**. Das Kunden-PDF zeigt Anzahl, Einzelpreis und Betrag der Anfahrt. Die interne Aufteilung bleibt im Arbeitsbereich. Strecke und Fahrzeit kannst du selbst eingeben oder nach Prüfung aus der Entfernungsschätzung übernehmen.

Vor dem Update sichern. Sicherungen mit Kalkulationsvorgaben oder Anfahrtspositionen benötigen mindestens Alpha 11.

## Neu in Alpha 10

### Einzelunternehmen und Selbstständige

Unter **Arbeitsbereich → Profil für neuen Arbeitsbereich** die Option **Einzelunternehmen / selbstständig** auswählen und den vollständigen Namen oder Geschäftsnamen eintragen. Im laufenden Arbeitsbereich können Inhaber das Profil über den Namen links oben ändern. Die Umstellung verändert weder Buchungen noch ausgestellte Dokumente. Der Jahreswechsel übernimmt das Profil.

Bestehende Arbeitsbereiche starten mit dem bisherigen Profil für Kapitalgesellschaften. Im Einzelprofil werden Steuermodell und automatische Steuerfristen deaktiviert. Das gilt auch für MCP. Eigene Aufgaben, Zahlungstermine und Mahnungen bleiben verfügbar. Der Kontenrahmen und die Journalbilanz sind unverändert. Unter Betrieb steht die EÜR-Arbeitsübersicht zur Verfügung. Eine persönliche Einkommensteuerberechnung und Steuererklärung sind nicht enthalten. Die Serververwaltung unterstützt beispielsweise `node dist/server/manage.mjs create werkstatt "Lena Muster" 2026 solo`.

### Vom Warenkorb zum Angebot und zur Rechnung

1. Im Webshop den gespeicherten Warenkorb öffnen, Preise aktualisieren und die Datei exportieren. Der Lieferant muss keinen direkten Zugang zu OpenBilanz haben.
2. **Rechnungen → Angebote → Angebot erstellen** öffnen. Unter **Warenkorb oder Rechnung importieren** das Material auswählen. Dieselbe Auswahl gibt es direkt beim Erfassen einer Rechnung.
3. CSV, TSV und einfache Excel-Dateien (.xlsx mit einem Tabellenblatt, Kopfzeile und festen Werten) erlauben die Zuordnung eigener Spalten. [Excel-Beispiel](examples/carts/material.xlsx). Enthält die Preisüberschrift keinen eindeutigen Hinweis auf netto, vor der Kalkulation die Nettopreise bestätigen. Bruttopreise werden nicht umgerechnet. Bei einem zweiten Export können bereits eingefügte Artikel mit **Nur Preise aktualisieren** neu kalkuliert werden. Lieferant selbst prüfen. Artikelnummer und Einheit müssen eindeutig übereinstimmen. Mengen, Steuersätze und Texte bleiben dabei erhalten.
4. Über **Arbeitszeit hinzufügen** pro Tätigkeit die Stunden als Dezimalzahl, Stundensatz, Umsatzsteuer und optional den Arbeitstag eingeben. 2 Stunden 30 Minuten sind 2,5 Stunden. Bei zeitabhängiger Gerätemiete **Als Arbeitszeit ausweisen** abwählen. Die Zusammenfassung zeigt Stunden, Arbeitslohn netto und die übrigen Positionen netto. Das PDF führt die Tätigkeiten einzeln auf.
5. Angebot speichern, Briefpapier einrichten und **Angebots-PDF laden**. Vor dem Versand prüfen. Für Änderungen lässt sich das Angebot mit neuer Nummer kopieren. **In Rechnung übernehmen** öffnet die Positionen zum Anpassen an den tatsächlichen Aufwand. Das Angebot bleibt erhalten. Der Rechnungsentwurf geht zur Prüfung und sperrt eine zweite Übernahme. Bei Ablehnung ist die Übernahme wieder möglich. Es gibt keinen automatischen Versand.

Beim Jahreswechsel übernimmt der neue Arbeitsbereich die noch gültigen Angebote ohne verknüpfte Rechnung oder Entwurf. Bitte vor der Aktualisierung sichern. Sicherungen aus Alpha 10 erfordern mindestens diese Version.

## Neu in Alpha 9

### Material und Leistungen für eine Kundenrechnung zusammenstellen

1. Unter **Rechnungen → Artikel** legst du Artikel mit Nummer, Einheit, Nettopreis und Steuersatz an. Für wiederkehrende Leistungen kannst du Vorlagen mit offenen Feldern oder Platzhaltern wie `Montage in {{Ort}}` speichern.
2. Unter **Rechnungen → Posten → Posten erfassen** wählst du Forderung und Kunde. Mit **Warenkorb oder Rechnung importieren** öffnest du die Vorschau. Unter **Aus OpenBilanz** erscheinen bereits vollständig bezahlte Eingangsrechnungen mit Einzelpositionen im aktuellen Geschäftsjahr und PDFs aus dem Belegarchiv, sofern vorhanden. Alternativ eine Datei auswählen.
3. Positionen für diesen Auftrag auswählen. Ein leerer Aufschlag lässt den Verkaufspreis offen. Mit 0 übernimmst du den Nettopreis und mit 25 berechnest du 25 % Aufschlag. Bei 240 € je 100 Meter ergibt das 3 € pro Meter. Prüfe Nettopreis, Preiseinheit, Währung und Umsatzsteuer für den Verkauf.
4. Übernimm die Auswahl und passe Menge, Text, Artikelnummer und Preis an. Lieferanten-Artikelnummern sind auf der Rechnung sichtbar, solange du sie stehen lässt. Die Kalkulation und der Zahlungsstatus des Lieferanten werden nicht mitkopiert. Du kannst Artikel, Vorlagen und freie Einzelpositionen mischen, duplizieren und sortieren. Änderungen an einer Position lassen den Artikelstamm unverändert.
5. Alle Platzhalter ersetzen, Summen kontrollieren und **Zur Prüfung vorlegen**. Nach Freigabe kannst du die Rechnung mit dem eingerichteten Briefpapier ausstellen. Die Übernahme verbucht keine zweite Ausgabe. Mehrfach übernommene Positionen werden nicht automatisch erkannt.

**Dateien** werden im Browser gelesen. Unterstützt sind CSV und TSV mit Kopfzeile und anpassbaren Spalten, SAP-OCI-Formulardaten, cXML PunchOut, Peppol Punch Out, UBL Order, UBL- und CII-Rechnungen (Typ 380, EUR) sowie PDFs mit genau einer passenden Rechnungs-XML, etwa ZUGFeRD, und die oben genannten PDF-Tabellen von Weinmann & Schanz und GC Online Plus. [Beispiele](examples/carts) enthalten die für den Import relevanten Felder und sind keine vollständigen Rechnungen. Es gibt keine automatische Anmeldung beim Lieferanten, keine Zahlungsprüfung anhand von Dateien und keine Positionserkennung aus Scans.

Maximal 100 Positionen, 1 MB pro Textdatei und 5 MB pro PDF. Mengen mit bis zu drei Nachkommastellen ohne Tausendertrennzeichen. Fehlende Einheiten gelten als Stück, fehlende Währungen in Warenkörben als EUR. Bei Zu- oder Abschlägen auf einer Rechnungsposition wird deren Nettosumme auf die Menge verteilt. Versand und Nachlässe auf Dokumentebene bei der Kalkulation separat berücksichtigen. Verkaufspreise werden auf Cent je Einheit gerundet.

### Weitere Funktionen

- **Rechnungsserien** übernehmen eine freigegebene Forderung als Vorlage für monatliche, vierteljährliche oder jährliche Entwürfe. Du wählst die Termine und gibst die Entwürfe einzeln frei. Serien lassen sich pausieren.
- **Mahnwesen** zeigt Restbeträge, Zahlungserinnerung, zwei Mahnstufen und Wiedervorlage. Den Versand nach dem tatsächlichen Versenden manuell vermerken. Mahnungen werden nicht automatisch versendet.
- **Kontakte** zeigt offene und überfällige Beträge mit direktem Sprung zum Posten. **Automationen** verbindet Textbedingungen mit UND oder ODER. Ausschlüsse gelten in beiden Fällen.
- **MCP** kann mit `list_articles`, `list_invoice_series` und `list_partner_balances` Artikel und Vorlagen, Serientermine und Partnersalden lesen. Für `create_invoice_draft` die passenden Felder der Vorlage ergänzen und nur die Rechnungspositionen übergeben.
- Vor dem Aktualisieren sichern. Alte Sicherungen erhalten leere Listen für Artikel und Rechnungsserien. Für neue Sicherungen Alpha 9 oder neuer verwenden.

## Neu in Alpha 8

- **Belege → Belege zum Journal zuordnen** zeigt freie Belege, für die genau eine Buchung mit gleichem Datum und Betrag gefunden wurde. Wähle die passenden Paare aus und öffne bei Bedarf die Originaldatei. Pro Durchlauf kannst du mit Freigaberecht bis zu 100 Nachweise ergänzen. Das ist auch nach Festschreibung möglich. Buchungswerte und Prüfsumme bleiben unverändert.
- **Bank → Bankentwürfe mit Beleg** verbindet ausgehende Umsätze mit Belegen. Bei identischem Betrag, eindeutiger Rechnungsnummer im Verwendungszweck und Zahlung am Belegtag oder bis zu 30 Tage später im gleichen Geschäftsjahr kann die App die Daten zusammenführen. Für die Stapelauswahl muss zusätzlich ein Konto aus einer Regel oder früheren Buchungen vorliegen. Gleicher Tag und Betrag allein ergeben nur einen Hinweis für die Einzelprüfung. Die Suche prüft die Eindeutigkeit vor dem Filtern über alle Monate. Bei konkurrierenden Treffern bitte manuell abgleichen.
- **Posteingang** zeigt den verknüpften Nachweis direkt beim Buchungsvorschlag. Die Freigabe erstellt die Buchung und verbindet sie mit Beleg und Bankumsatz. Die Ablehnung gibt die Zuordnung wieder frei. Kontrolliere besonders Steuern, Konten, Zahlungsrichtung und den erkannten Belegtext. Die Mustererkennung kann Angaben übersehen oder falsch lesen.
- **Abschluss → Monate → Monatsanalyse** schlägt den nächsten Schritt vor und zeigt den Nettozahlungsfluss auf dem Bankkonto im Vergleich zum Vormonat. Gleiche Buchungen nach Datum, Betrag, Konten und normalisiertem Text werden gruppiert. Stornos und Eröffnungsbuchungen bleiben beim Dublettenvergleich außen vor. Diese Hinweise sperren den Monat nicht. Ein optionales Sprachmodell kann die Kennzahlen nach Vorschau und Bestätigung erklären. Die lokale Analyse funktioniert ohne Modell.
- **MCP** liefert bei `check_closing` mit Monatsangabe unter `review` eine priorisierte Liste (`tasks`), mögliche Doppelbuchungen als Gruppen von IDs (`duplicates`) und die Kennzahlen (`facts`). `ask_finance` nutzt für die Abschlussfrage dieselbe Berechnung. `suggest_documents` liefert die erkannte Rechnungsnummer als `reference`. `suggest_bank_matches` enthält unter `receipt` Beleg-ID, Belegdatum, Tagesabstand und gegebenenfalls die passende Rechnungsnummer. Diese Werkzeuge lesen ausschließlich. Für die Stapelprüfung in der Oberfläche prüft der Server die Auswahl erneut.

## Neu in Alpha 7

- **Kontakte** bündelt Kunden und Lieferanten, Adressen und offene Beträge pro Geschäftspartner. Über **Posten erfassen** übernimmst du den Kontakt in einen Entwurf. Die Beträge beruhen auf verknüpften Posten. Bestehende Namen werden nicht automatisch zugeordnet. Archivierte Kontakte bleiben mit früheren Posten verknüpft.
- **Rechnungen → Briefpapier** speichert Firmendaten, Logo und Akzentfarbe. Bei einer freigegebenen, unbezahlten Forderung öffnet **Rechnungs-PDF erstellen** die Eingabe für Nummer, Anschrift und Leistungsdatum. Bei einem Pauschalbetrag ist der Steuersatz erforderlich. Prüfe die Vorschau vor **Ausstellen und PDF laden**. Die Ausstellung fixiert die Rechnungsdaten. Bei erneutem Download wird das PDF aus diesen Angaben neu erzeugt. Bewahre die ausgegebene Datei separat auf. Der Vorgang verschickt keine E-Mail und löst keine Buchung aus. Der UBL-Export bleibt ein separat zu prüfender Entwurf.
- **Finanzplanung** vergleicht sechs Monate mit der Basisplanung. Quote und Verzug betreffen offene Forderungen. Zusatzeinnahmen, Mehrkosten, eine Einmalausgabe und ein Mindestbestand lassen sich je Szenario festlegen. Beim Öffnen berechnet die Anwendung die Werte mit den aktuellen Daten neu. Beim Jahreswechsel werden Kontakte, Briefpapier und die Ausstellungsdaten offener Rechnungen übernommen. Szenarien bleiben im Ursprungsjahr.
- **Benutzer** erlaubt Inhabern auf dem privaten Server, pro Arbeitsbereich weitere Web- oder MCP-Schlüssel anzulegen, zeitlich zu begrenzen, Rollen zu ändern und Zugänge zu widerrufen. Den Schlüssel einmalig kopieren und geschützt aufbewahren. Web-Zugänge erlauben Lesen einschließlich Sicherungen, Entwürfe oder Freigabe. Für MCP stehen Lesen und Entwürfe zur Auswahl. Bei externer OAuth-Konfiguration werden MCP-Zugänge dort verwaltet. Inhaber und statisch konfigurierte Konten bleiben in der Serverkonfiguration.
- **Integrationen** zeigt nach dem Verbinden mit dem privaten Server den MCP-Endpunkt und verlinkt für Inhaber die Benutzerverwaltung. Verwende für deinen Client den Endpunkt mit einem eigenen MCP-Schlüssel als Bearer-Token. Über `list_contacts` erhältst du ID, Name und Art aktiver Kontakte. Verwende ID als `contactId` und Name als `customer` bei `create_invoice_draft`. Mit `list_scenarios` vergleichst du die gespeicherten Varianten. Beide Listen unterstützen `offset` und `limit`.

Die Serverdatenbank speichert für zusätzliche Zugänge nur Schlüsselprüfwerte und Zugangsangaben. Diese Tabelle ist von den Firmensicherungen getrennt. Eine Wiederherstellung in einen bestehenden Arbeitsbereich lässt dessen Zugänge bestehen. Ein Widerruf greift bei der nächsten Anfrage. Bereits heruntergeladene Daten bleiben beim Empfänger. Vor dem Update sichern. Für neue Firmensicherungen wird mindestens Alpha 7 benötigt.

## Neu in Alpha 6

- **KI-Assistent** beantwortet Fragen zu Abschluss, Belegen, Bank, Rechnungen, Zahlungsfluss, Planung und Ergebnis. Die lokale Klassifikation vergleicht Zeichenfolgen aus drei Buchstaben mit deutschen Beispielfragen. Bei unsicherer Zuordnung bittet der Assistent um eine genauere Frage. Die Zahlen werden aus den Daten der geöffneten Firma berechnet. Zeitraum und Quelle stehen bei der Antwort. Ein ausgeschriebener Monat hat Vorrang vor der Monatsauswahl. Umsatz und Ergebnis gelten ohne Monatsnamen für das Geschäftsjahr. Die Planung nutzt sechs Monate ab dem aktuellen Monat oder dem Dezember des ausgewählten abweichenden Jahres. Der Frageverlauf wird beim Verlassen der Seite verworfen.
- **MCP** stellt mit `ask_finance` dieselbe Auswertung bereit. Beispiel für die Argumente ist `{"question":"Was fehlt für den Monatsabschluss?","month":2}`. Die Antwort kann bis zu fünf Geschäftspartner oder Buchungstexte enthalten. Das Werkzeug darf nur lesen und ruft selbst kein Sprachmodell auf. Beachte die Datenverarbeitung durch deinen MCP-Client.
- **Automationen → Regel erstellen** verbindet Zahlungsrichtung, Text, Betragsgrenzen und Gegenkonto. Der Probelauf zeigt Treffer und Überschneidungen im gesamten Bankimport. Neue oder bearbeitete Regeln gehen zur Freigabe in den Posteingang. Berechtigte Personen können die Priorität ändern und Regeln pausieren. Regeln für eine bestimmte Zahlungsrichtung gelten ausschließlich für Bankumsätze. Bestehende Buchungen bleiben unverändert.
- **Belege** bietet Volltextsuche, Status- und Dateifilter, PDF-Seitennavigation, Zoom und Sprünge zur Buchung. Bis zu zehn Dateien mit insgesamt 5 MB lassen sich gemeinsam hochladen. Ein Fehler oder eine doppelte Datei stoppt die gesamte Auswahl. Über **Journal → Buchungsdetails → Zum Belegarchiv** kannst du einen Nachweis direkt für die gewählte Buchung hochladen und verknüpfen.
- **Abschluss → Monate → Geführt prüfen** führt durch Entwürfe, Bank, Belege, Journal und Abschluss. Über **Prüfung fortsetzen** kommst du zum aktuellen Schritt zurück. Beim Wechsel der Firma oder des Monats endet die Führung. Die Prüfliste aktualisiert sich nach jeder Änderung. Die Anleitung selbst ändert keine Buchungen oder Sperren.

### Optionales Sprachmodell für den privaten Server

Ohne Konfiguration funktioniert die lokale Analyse auch offline. Für eine zusätzliche Erklärung kann die Administration einen eigenen Dienst für genau einen Mandanten konfigurieren. Die folgenden Variablen werden beim Serverstart gelesen und sind auch in Docker Compose vorgesehen.

| Variable | Wert |
| --- | --- |
| `OB_AI_TENANT` | Kennung des freigegebenen Mandanten |
| `OB_AI_URL` | Vollständiger HTTPS-Endpunkt für Chat Completions, lokal auch HTTP über Loopback |
| `OB_AI_MODEL` | Modellbezeichnung des eigenen Dienstes |
| `OB_AI_TOKEN` | Optionaler Bearer-Schlüssel, nur auf dem Server |

Über **Mit Sprachmodell erklären** öffnest du die Vorschau. Erst nach Bestätigung sendet der Browser die Frage und die angezeigte Vorschau an den eigenen OpenBilanz-Server. Er prüft Mandant, Ziel, Revision und die aktuell berechneten Zahlen. An den konfigurierten Dienst gehen nur Modellname, Erklärungsanweisung, Berichtstitel, Zeitraum und aggregierte Kennzahlen. Fragetext, Einzeldaten, Belege und Firmennamen bleiben bei OpenBilanz. Der Dienst muss JSON mit `model` und `messages` annehmen und Klartext in `choices[0].message.content` liefern. Die Erklärung ist unverbindlich und hat keine Schreibrechte. Alle Webzugänge der freigegebenen Firma können den Dienst nach Bestätigung aufrufen. Vorab Kosten und Umgang des Anbieters mit den Daten klären.

Sicherungen mit erweiterten Regeln benötigen mindestens Alpha 6. Vor dem Update eine Sicherung anlegen.

## Neu in Alpha 5

- **Firmen** zeigt die Geschäftsjahre als getrennte Arbeitsbereiche mit Bankbestand, Entwürfen und offenen Vorgängen. Suche, Jahresfilter und Favoriten helfen beim Wechsel. Lokale Daten sind über das Browserprofil zugänglich. Im Serverbetrieb enthält die Firmenliste nur ausdrücklich freigegebene Arbeitsbereiche.
- **Übersicht → Anpassen** bietet die Vorlagen Standard, Geschäftsführung und Buchhaltung. Drei Kennzahlen lassen sich auswählen und tauschen. Verlauf, Liquiditätsvorschau, Journal, Aufgaben und Termine lassen sich einzeln einblenden. Die Einstellungen gelten im aktuellen Browser je Arbeitsbereich und Benutzername. Die Vorschau schätzt sechs Monatsendstände auf Basis von Bankbestand, offenen Rechnungen und monatlichen Verträgen.
- **Bank → Buchung vorschlagen** berücksichtigt zuerst die eigenen Regeln. Ohne passende Textregel vergleicht OpenBilanz frühere Buchungen desselben Geschäftsjahrs nach Zahlungsrichtung und Text, ohne Satzzeichen und alleinstehende Zahlen. Verknüpfte Banktexte haben Vorrang. Mindestens zwei frühere Buchungstage müssen dasselbe bekannte Gegenkonto ergeben. Stornos und Eröffnungssätze bleiben außen vor. Ein überschrittenes Regellimit blockiert das Lernen für diesen Umsatz. Eine Kontierung muss geprüft und freigegeben werden.
- **MCP** liefert in `suggest_bank_matches` bei offenen Umsätzen ohne Zuordnungskandidaten gegebenenfalls `proposal` mit Konto, Soll und Haben sowie dem Regeltext (`rule`) oder der Anzahl früherer Buchungen (`history`). Der Aufruf liest nur. Das Werkzeug bleibt an eine Firma gebunden.
- **Kanzlei** erstellt ein unverschlüsseltes ZIP für einen Monat oder das ganze Jahr. Es enthält Journal, Soll- und Habensummen pro Konto, Belegindex, vorhandene Festschreibungsnachweise und ein Manifest mit SHA-256-Prüfsummen. Belegdateien und EXTF-Stapel je gebuchtem Monat sind optional. Der Belegindex verweist über die Beleg-ID auf das Journal. Enthaltene Belegdateien werden vor dem Export geprüft. Nur über einen geschützten Kanal weitergeben. Ein Paket kann auch noch offene Monate enthalten.

### Serverzugänge einrichten

Für mehrere Firmen im bestehenden Eintrag in `OB_USERS` das optionale Feld `"workspaces":[{"tenant":"zweite-gmbh-2026","role":"read"}]` ergänzen. Die Firma muss bereits angelegt sein. Jede Firma darf nur einmal in diesem Zugang vorkommen. `GET /api/workspaces` liefert die verfügbaren Firmen und Rollen. Bei `GET /api/state` und `POST /api/actions` wählt der Header `X-OpenBilanz-Tenant` die Firma. Ohne Header gilt die Hauptfirma. Das SDK sendet bei ausgewählter Firma zusätzlich `tenant` im Schreibauftrag. Abweichungen werden abgelehnt. Die Auswahl im Browser wechselt keine MCP-Verbindung. Für jeden MCP-Mandanten einen eigenen Schlüssel verwenden.

Für den eingeschränkten Kanzleiabruf einen **separaten** Zugang in `OB_USERS` mit einem eigenen zufällig erzeugten Schlüssel konfigurieren. Den Platzhalter ersetzen und den Server mit der aktualisierten Konfiguration neu starten.

```json
{"name":"Kanzlei","tenant":"zweite-gmbh-2026","role":"advisor","token":"<neuer Schlüssel>","advisorPeriods":["2026-02","2026-03"]}
```

Dieser Schlüssel erlaubt nur `GET /api/advisor/2026-02` und `GET /api/advisor/2026-03` mit Bearer-Authentifizierung. Jede Anfrage liefert ein neues Monatspaket ohne Originaldateien oder DATEV-Stapel. Die Freigabe gilt bis zur Änderung der Konfiguration und umfasst spätere Buchungen dieser Monate. Für einen unveränderlichen Stand das erzeugte Paket separat archivieren. Zum Entziehen des Zugangs den gesamten Eintrag entfernen. Die eigenständige Rolle `advisor` verlangt mindestens eine Monatsfreigabe. Zusätzliche Felder wie `workspaces` oder `mcpOnly` sind für diese Rolle gesperrt.

## Neu in Alpha 4

- **Aufgaben** kombiniert offene Vorgänge mit eigenen Aufgaben, Fälligkeiten und einer Liste erledigter Aufgaben. Die berechneten Termine sind Orientierungshilfen. Eigene Aufgaben sehen alle Nutzer des Arbeitsbereichs.
- **Automationen → Serie anlegen** plant monatliche, quartalsweise oder jährliche Buchungen. Der gewählte Kalendertag bleibt maßgeblich, in kürzeren Monaten gilt der Monatsletzte. Fällige Termine sind vorausgewählt. Ähnliche Sätze mit abweichendem Buchungstext bleiben zur Einzelprüfung offen. Bereits erzeugte Entwürfe bleiben beim Pausieren erhalten. Ohne Auswahl und Freigabe wird nichts gebucht.
- **Belege → Hochladen** liest bei aktivierter Erkennung im Browser die ersten acht Textseiten einer PDF. Für eine erste Seite ohne Text und für JPEG- oder PNG-Bilder wird lokale OCR verwendet. Eindeutige Datumsangaben, ausdrücklich bezeichnete Gesamtbeträge und passende Kontierungsregeln helfen beim Ausfüllen des Entwurfs. Bitte Datum, Währung, Preis und Konten prüfen. Bei Serverbetrieb werden Datei und erkannter Text im Arbeitsbereich gespeichert.
- **Abschluss → Jahresabschluss → Folgejahr vorbereiten** zeigt die Eröffnungssätze gegen 9000 und den Ergebnisvortrag auf 2970 oder 2978. Die Übernahme prüft Salden, Konten und Bilanzsummen. Prüfe offene Vorgänge vor der Übernahme. Das Folgejahr ist eine eigenständige Momentaufnahme. Änderungen am Vorjahr werden nicht synchronisiert.
- Offene Posten behalten die ursprünglichen Rechnungsbeträge und bereits geleistete Zahlungen. Laufende Anlagen behalten ihre ursprüngliche Nutzungsdauer. Auch offene Aufgaben, Regeln, fortgeführte Serien und laufende Verzeichnispositionen werden kopiert. Bankumsätze, Originaldateien und Entwürfe bleiben im Vorjahr. Vorträge erscheinen im neuen Journal und werden aus Bankabgleich und Zahlungsfluss herausgehalten.

Im Browser wird für den Jahreswechsel ein eigener lokaler Arbeitsbereich angelegt. Im Beispielmodus ist der Wechsel flüchtig. Bei Serverbetrieb kann die Inhaberrolle das Folgejahr als V3-JSON herunterladen. Die Datei enthält vertrauliche Daten im Klartext. Alternativ kann die Administration den Wechsel direkt im Server-Speicher durchführen. Der erste Aufruf zeigt die Vorschau. Beim zweiten Aufruf die angezeigte Revision anstelle der Beispielzahl 42 verwenden. Ein bereits belegtes Ziel oder ein veralteter Quellstand bricht den Vorgang ab.

```sh
pnpm run manage rollover firma-2026
pnpm run manage rollover firma-2026 firma-2027 42
```

Der neue Mandant benötigt einen eigenen Zugriff in der Serverkonfiguration. Der Wechsel ändert keine Berechtigungen.

## Weitere Arbeitsabläufe

- **Rechnungen** zeigt Forderungen, Verbindlichkeiten und Fälligkeiten. Filter helfen bei der Suche nach Nummern, Geschäftspartnern und Zahlungsstatus. Bei der Erfassung stehen der Gesamtbetrag oder bis zu 100 Positionen zur Wahl. Mengen und Prozentangaben sind ganzzahlig. Nettopreise werden in Cent gespeichert. Die Summe wird je Steuersatz gerundet. Vergebene Ausgangsnummern und doppelte Eingangsnummern beim selben Geschäftspartner werden abgewiesen.
- **Zahlung zuordnen** verbraucht eine freie Journalbuchung auf dem Bankkonto 1800 vollständig. Kleinere Beträge verringern den offenen Posten. Die letzte Zuordnung kann wieder gelöst werden. Vorschau, Erinnerungen und Liquiditätsplanung verwenden den Restbetrag. Der UBL-Entwurf steht bei unbezahlten Ausgangsrechnungen zur Verfügung. Er enthält die volle Rechnungssumme. Das XML wurde mit Beispieldaten getestet, eine externe Formatprüfung steht aus.
- **Bank → Abgleich prüfen** vergleicht Datum, Betrag und Richtung. Nur beidseitig eindeutige Treffer ohne laufenden Buchungsentwurf werden zur gemeinsamen Bestätigung vorgeschlagen. Die Übernahme prüft die Auswahl erneut und erstellt keine Buchungen. Nachträgliche Verknüpfungen lassen sich im offenen Monat lösen. Ein beim Buchen verknüpfter Bankumsatz bleibt gebunden.
- **Anlagen** erkennt mögliche Zugänge auf den Konten 0100, 0135, 0400, 0440, 0500, 0520, 0540 und 0650. In der Demo die Studioausstattung wählen und eine Nutzungsdauer in Monaten eintragen. Der lineare Plan verteilt den vollständigen Betrag ab dem Anschaffungsmonat mit kumulierter Rundung. Der Vorschlag zum 31.12. des Anschaffungsjahrs erscheint zur Freigabe im Posteingang. Manuelle AfA vorab abgleichen. Planwerte der Folgejahre werden nicht automatisch gebucht.
- **Abschluss → Jahresabschluss** bündelt acht Prüfungen. Die einzelnen Schritte führen in den jeweiligen Arbeitsbereich. Der JSON-Bericht enthält Jahressummen in Cent, Monatsstände und Prüfsummen. Eine offene Rechnung kann zum Stichtag berechtigt sein. Die Hinweise sind Arbeitshilfen und lösen keine automatische Festschreibung aus.

## Monatsabschluss ausprobieren

1. **Abschluss** zeigt alle Monate. Offene Bankumsätze und Entwürfe führen zu den passenden Listen. Bei einem monatsübergreifenden Bankentwurf gilt die Freigabe für die gesamte Datei. Fehlende Belege bleiben als Hinweis sichtbar.
2. **Vorläufig sperren** blockiert neue Buchungen und Bankimporte. Inhaber können die Sperre lösen. **Festschreiben** erfordert einen nicht leeren Monat, gültige Konten, erledigte Bankzuordnungen und abgeschlossene Buchungs- und Bankentwürfe. Der Inhaber bestätigt die Festschreibung separat. Die Anwendung kann sie anschließend nicht aufheben.
3. **Prüfnachweis** speichert eine JSON-Datei mit den Buchungstexten. Getrennt und vertraulich aufbewahren. **Gespeicherten Nachweis vergleichen** prüft die Datei gegen den aktuellen Stand. Die SHA-256-Kette umfasst die Journalfelder, den Stornobezug, den vorherigen Hash und die Festschreibungsdaten. Belege, Zuordnungen und sonstige Stammdaten sind nicht Bestandteil der Kette. Bei vollständigem Zugriff auf den Speicher lässt sich die Kette neu berechnen. Es gibt keine externe Signatur oder revisionssichere Archivierung.
4. **Journal → Buchungsdetails → Buchung stornieren** erzeugt eine Gegenbuchung mit Datum und Begründung. Das Datum darf frühestens auf das Originaldatum fallen und muss im selben Geschäftsjahr in einem offenen Monat liegen. Verknüpfte Bankumsätze und Zahlungen lassen sich noch nicht direkt stornieren. Im Zahlungsfluss werden beide Seiten eines Stornos ausgeblendet. Journal und DATEV-Export behalten beide Buchungen in ihren jeweiligen Monaten.
5. **DATEV-Export** erzeugt für den gewählten Monat einen EXTF-Buchungsstapel in UTF-8. Die Vorschau verwendet den bisherigen Exportkern, begrenzt Texte auf 60 Zeichen und enthält keine Belegdateien. Ein Import in der Kanzleisoftware wurde noch nicht geprüft.

Unter **Integrationen** lässt sich die Antwort von `check_closing` ohne KI-Verbindung ausprobieren. Mit `{"month":2}` enthält `months` nur den Februar. Ohne Parameter werden alle zwölf Monate geliefert. Die bisherigen Kennzahlen auf der obersten Ebene beziehen sich auf das Geschäftsjahr. Festschreibung, Storno und Freigabe sind keine MCP-Werkzeuge.

Ältere V3-Sicherungen lassen sich ohne nachträgliche Festschreibung öffnen. Vor dem Wechsel eine Sicherung anlegen. Sicherungen aus Alpha 4 benötigen zum Wiederherstellen mindestens Alpha 4.

## Betriebsarten

Für die Entwicklung werden Node.js 22.16 oder neuer und pnpm 10.34.10 benötigt. Alle folgenden Befehle laufen im Verzeichnis `v3`.

```sh
pnpm install --frozen-lockfile
pnpm run bundle
pnpm run dev
```

**Browser** · Unter „Eigene Firma öffnen“ einen Arbeitsbereich anlegen. Er bleibt in einer eigenen IndexedDB. Die Alpha liest die Datenbank der bisherigen App nicht. Der öffentliche Offline-Cache enthält nur Programmdateien. Ein serverseitiger MCP-Client hat keinen Zugriff auf die Browserdaten. Der Übergang erfolgt über eine explizite Sicherung.

**Lokaler Server** · SQLite wird standardmäßig im Arbeitsverzeichnis angelegt. `OB_DB` legt den Dateipfad fest. Die Datenbank und Sicherungen geschützt aufbewahren. Node kann für SQLite eine Experimentalwarnung ausgeben.

```sh
export OB_DB="$PWD/alpha.sqlite"
pnpm run manage demo demo
export OB_USERS="$(node -e 'console.log(JSON.stringify([{name:"Inhaber",tenant:"demo",role:"owner",token:crypto.randomUUID()}]))')"
pnpm start
```

Die Beispielinitialisierung nur einmal ausführen. Den persönlichen Schlüssel mit einem Passwortmanager verwalten. Zum Testen kann er vor dem Start unter macOS mit `node -e 'process.stdout.write(JSON.parse(process.env.OB_USERS)[0].token)' | pbcopy` kopiert werden. Im Browser `http://127.0.0.1:3300/?server` öffnen und unter „Eigener Server“ einfügen. Nach erneutem Laden wieder verbinden.

**Desktop** · Nach dem Bundle startet `pnpm run desktop` die Electron-Oberfläche mit einem lokalen Dienst auf einem freien Loopback-Port. Ohne Konfiguration wird ein separater Demo-Mandant angelegt. Für den Zugriff auf einen vorhandenen Mandanten `OB_DB` als absoluten SQLite-Pfad und `OB_TENANT` setzen. Keine signierten Installationspakete.

**Docker** · Nach dem Bundle mit `OB_DEMO=1 docker compose -p openbilanz-next -f docker/compose.yaml up -d --build` starten. Die obige Variable `OB_USERS` muss gesetzt sein. Die Installation bindet nur an `127.0.0.1:13330`. Die Daten liegen im benannten Volume. Für PostgreSQL eine eigene `DATABASE_URL` angeben. Daten werden beim Wechsel des Speichers nicht automatisch kopiert. Für die Verwendung über einen SSH-Tunnel denselben lokalen Port nutzen. Die Alpha ist für einen privaten Testbetrieb vorgesehen.

## MCP und API

```sh
OB_TENANT=demo OB_DB="$PWD/alpha.sqlite" node dist/mcp/index.mjs
```

Der stdio-Prozess erwartet einen MCP-Client. Die lokale Konfiguration für Codex kann nach dem Build beispielsweise so aussehen. Absolute Pfade einsetzen.

```toml
[mcp_servers.openbilanz]
command = "node"
args = ["/absoluter/pfad/v3/dist/mcp/index.mjs"]

[mcp_servers.openbilanz.env]
OB_TENANT = "demo"
OB_DB = "/absoluter/pfad/v3/alpha.sqlite"
OB_MCP_WRITE = "draft"
```

Ohne `OB_MCP_WRITE` stehen 26 Lesewerkzeuge zur Verfügung. Beispiele für Anfragen sind „Zeig mir den Zahlungsfluss im März“ oder „Finde Buchungen ohne Beleg“. Mit `draft` kommen vier Werkzeuge hinzu. Ein Client kann beispielsweise mit `propose_booking` eine Buchung mit Datum, Text, Soll, Haben und Centbetrag vorschlagen. Nach einem externen Vorschlag die Oberfläche aktualisieren. MCP bietet keine Freigabe und kein Löschen.

| Zugriff | Werkzeuge |
| --- | --- |
| Lesen | get_company, get_dashboard, get_cashflow, get_balance_sheet, get_profit_loss, get_deadlines, get_tax_estimate, list_open_invoices, check_closing, list_transactions, find_missing_documents, create_report, list_assets, get_annual_review, suggest_bank_matches, get_tasks, list_recurring, suggest_documents, list_contacts, list_scenarios, list_articles, list_quotes, list_jobs, list_invoice_series, list_partner_balances, ask_finance |
| Entwürfe | propose_booking, create_invoice_draft, propose_rule, import_bank_statement |

Mit `get_tasks` die offenen Aufgaben abrufen, mit `list_recurring` die Serientermine prüfen und mit `suggest_documents` erkannte Werte und Zuordnungsvorschläge ohne vollständigen OCR-Text anzeigen. Weitere Werkzeuge liefern die Jahresprüfung (`get_annual_review`), Anlagepläne (`list_assets`) und Bankvorschläge (`suggest_bank_matches`). Die Listen für Anlagen, Bankabgleich, Serien und Belege nehmen `offset` und `limit` entgegen. `list_open_invoices` liefert die volle Summe als `cents` und den offenen Betrag als `outstanding`. Der folgende Beispielaufruf für `create_invoice_draft` nutzt zwei Positionen.

```json
{
  "number": "RE-2026-001",
  "customer": "Musterfirma",
  "direction": "out",
  "description": "Webprojekt",
  "due": "2026-12-30",
  "cents": 23800,
  "lines": [
    {"text": "Analyse", "quantity": 1, "unitCents": 10000, "rate": 19},
    {"text": "Umsetzung", "quantity": 2, "unitCents": 5000, "rate": 19}
  ]
}
```

Der HTTP-Dienst stellt `POST /mcp`, `GET /api/state`, `POST /api/actions` und das Schema unter `/openapi.json` bereit. Ein TypeScript-Client steht in `packages/sdk`. Schreibvorgänge benötigen den aktuellen Versionsstand. Bei Konflikten neu laden und die Änderung prüfen.

Jeder Eintrag in `OB_USERS` enthält `name`, `tenant`, `role` und einen eigenen zufälligen `token` mit mindestens 32 Zeichen. Die Rollen bauen aufeinander auf. `read` liest den Arbeitsbereich, `draft` erstellt Vorschläge, `approve` prüft und verwaltet Einträge, `owner` kann vorläufig gesperrte Monate wieder öffnen und Monate endgültig festschreiben. Für MCP einen separaten Schlüssel mit `mcpOnly: true` und der Rolle `read` oder `draft` verwenden. Der REST-Lesezugriff beinhaltet auch Belege und den importierten Originalstand. MCP liefert keine Belegdateien, kann jedoch Buchungstexte und Geschäftsdaten an den verwendeten KI-Dienst übertragen.

Optional nimmt der MCP-Endpunkt signierte OAuth-Zugriffstoken eines externen Anbieters entgegen. Dazu `OB_ISSUER`, `OB_JWKS`, `OB_RESOURCE` (HTTPS-Zielgruppe), `OB_ORIGIN` und `OB_SUBJECTS` (JSON-Zuordnung von sub zu Name, Rolle und Mandant) konfigurieren. Die Scopes sind `ob:read` und `ob:draft`. Das Projekt enthält keinen eigenen Autorisierungsserver. Diese Variante ist noch nicht mit einem externen Anbieter abgenommen.

## Sicherung und Migration

Ein V3-Arbeitsbereich enthält eine Firma und ein Kalenderjahr. Import und Wiederherstellung erzeugen eine neue Kopie. Bestehende Mandanten werden nicht überschrieben. Die V3-JSON-Sicherung enthält alle Belege und Daten im Klartext. Die frühere OBZ-Datei einschließlich Passwort geschützt behalten.

```sh
pnpm run manage inspect pruefung /pfad/sicherung.obz
pnpm run manage restore kopie-2026 /pfad/sicherung.obz 0
pnpm run manage backup kopie-2026 /pfad/gesichert.json
pnpm run manage create firma-2027 "Meine GmbH" 2027
```

Bei ungültigen Kalendertagen zeigt die Browser-Vorschau die betroffenen Zeilen an. Nur für offene Buchungen kann ein Ersatzdatum in der Kopie gewählt werden. Jede Korrektur erscheint im Protokoll. Die CLI sperrt den betroffenen Abschluss. Gültige Abschlüsse derselben Datei bleiben unabhängig verfügbar.

Bei verschlüsselten Dateien `OB_PASSWORD` aus einem Secret-Store bereitstellen und danach entfernen. Der letzte Parameter von restore ist der Index aus inspect. Beim Import eines V2-Abschlusses bleiben der Unternehmensdatensatz und der gewählte Abschluss als Original erhalten. Der Vergleich prüft Bilanzsummen und Jahresergebnis gegenüber der Journalberechnung. Manuelle Bilanzwerte, spezielle Konten und abweichende Geschäftsjahre erfordern besondere Prüfung. Die OBZ-Ausgabe des Originals enthält keine nachträglichen V3-Änderungen.

## Grenzen dieser Alpha

Für produktive Abschlüsse weiterhin die bisherige Anwendung verwenden. V3 bietet noch keine vollständige Übernahme aller V2-Funktionen. Das betrifft insbesondere abweichende Geschäftsjahre, steuerliche Sonderfälle, DATEV-Import, XBRL und Arelle sowie Anlagenabgänge. Im Verzeichnis gibt es noch keine Depot-Losrechnung oder automatische Bewertung. Die gespeicherten Zustände werden als Ganzes mit Versionsvergleich geschrieben. Das ist für kleine Testdatenbestände ausgelegt.

Die Alpha enthält keine automatische Bankanbindung, keine automatische Belegweiterleitung und keine Hintergrund-Synchronisation. Ein generatives Sprachmodell wird separat betrieben. Für eine verbindliche Nutzung stehen fachliche Prüfung, unabhängige Sicherheitsprüfung und Datenwiederherstellung unter realistischen Lasten aus.

## Tests

```sh
pnpm test
pnpm exec playwright install chromium
pnpm run browser
```

Die Postgres-Prüfung benötigt eine isolierte Testdatenbank über `DATABASE_URL`. Der bestehende Testlauf bleibt mit `npm test` im übergeordneten Projekt verfügbar.
