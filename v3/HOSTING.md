# Optionales Hosting mit Ende-zu-Ende-Verschlüsselung

**Entwurf für den Ausbau.** OpenBilanz 3.0.0 bietet lokale Arbeitsbereiche, verschlüsselte OB3-Exporte und einen privaten Server. Der heutige Server verarbeitet lesbare Geschäftsdaten. Die folgenden Funktionen sind noch nicht für Kunden verfügbar.

## Was ein Kunde sieht

Beim Start wählt der Kunde „Auf diesem Gerät“ oder „Mit meinem Konto verbinden“. Lokale Daten bleiben lokal, bis der Kunde einen Arbeitsbereich auswählt, die Zielorganisation und Firma prüft und die erste verschlüsselte Übertragung freigibt. Der bestehende kostenlose Einstieg bleibt unter `/app/` erreichbar.

| Zugang | Lokaler Betrieb | Synchronisierung |
| --- | --- | --- |
| Browser | Ohne Installation, mit lokaler Sicherung | Entsperrung und Entschlüsselung im Browser |
| Windows, macOS und Linux | Signierter Client mit lokalem Speicher | Gleicher Datenbestand und gleiche Rechte wie im Web |

Die heutige Electron-Anwendung startet einen lokalen Dienst mit SQLite. Für das Hosting braucht sie einen eigenen verschlüsselten Datenspeicher und einen Synchronisierungsclient. Web und Desktop sollen dieselbe geprüfte Bibliothek verwenden. Signierte Installationspakete, getrennte Freigabeschlüssel, überprüfbare Builds und signierte Updates gehören zur Desktop-Auslieferung.

## Was der Anbieter sieht

Ein Kunde erhält eine Organisation und eine neutrale Subdomain wie `k7d4.kunden.openbilanz.de`. Darunter kann er mehrere GmbHs und Einzelunternehmen mit eigenen Geschäftsjahren anlegen.

| Rolle | Aufgaben |
| --- | --- |
| Anbieter | Organisation einrichten, Tarif, Zahlungsstatus, Speicherverbrauch, Vertragslaufzeit, Sperrung und Löschung verwalten |
| Kundenadmin | Geräte freigeben, Mitarbeitende einladen, Firmen und Rollen zuordnen |
| Mitarbeitende | Nur freigegebene Firmen öffnen und Aktionen entsprechend der Rolle ausführen |

Die Anbieteransicht hat keine Funktion „Als Kunde anmelden“. Rechnungsdaten des Hostingvertrags gehören in eine eigene Verwaltung. Die Subdomain dient der Auswahl. Der Server prüft bei jedem Zugriff die Organisation, Mitgliedschaft, Firma und Rolle, auch bei Downloads, Warteschlangen und Wiederherstellungen.

Der Dienst braucht technische Metadaten wie zufällige Kennungen, öffentliche Schlüssel, Datenmengen und Versionsstände. Auch IP-Adressen und Zugriffszeiten können anfallen. Minimale Protokollierung, kurze Aufbewahrung und getrennte Zugriffe begrenzen die Einsicht. Firmennamen, Dateinamen, Geschäftspartner, Konten, Summen und Belege gehören in verschlüsselte Inhalte. Keine sensiblen Angaben in Subdomains, URLs, Logs oder Fehlertexten.

## Anmeldung und Schlüssel

1. **Anmelden.** Ein zentraler Anmeldedienst prüft WebAuthn-Passkeys mit Benutzerverifikation. Kurze, einmalige Anmeldecodes sind an die konkrete Zieladresse gebunden. Jede Subdomain erhält eine eigene Sitzung. Keine gemeinsamen Domain-Cookies. Für die Anbieteroberfläche ein eigener Anmeldedienst mit Hardware-Schlüsseln.
2. **Entsperren.** Der Client erzeugt zufällige Schlüssel pro Firma. Auf unterstützten Geräten kann WebAuthn PRF lokal einen Schlüssel zum Entsperren ableiten. PRF-Ausgaben bleiben auf dem Gerät. Die normale WebAuthn-Signatur ist kein Verschlüsselungsschlüssel. Fehlt PRF, braucht der Kunde eine freigegebene Alternative, etwa einen separaten Wiederherstellungsschlüssel. Niemals automatisch auf Klartext zurückfallen.
3. **Teilen.** Neue Geräte und Mitglieder benötigen eine verifizierte Freigabe durch ein berechtigtes Kundengerät. Der Server speichert nur verschlüsselt verpackte Schlüssel. Die Integrität der Mitgliederliste und Geräteidentitäten muss auch bei einem manipulierten Server überprüfbar bleiben. Ein Anbieter-Reset darf keine Daten entschlüsseln.
4. **Wiederherstellen.** Beim Einrichten einen zweiten unabhängigen Zugang oder einen offline verwahrten Wiederherstellungsschlüssel anlegen und die Wiederherstellung testen. Bei Verlust aller Zugänge und Schlüssel kann der Anbieter die Inhalte nicht retten.
5. **Entziehen.** Sitzungen und Gerätezulassungen widerrufen, Schlüssel für zukünftige Daten erneuern. Bereits heruntergeladene Kopien bleiben beim Empfänger.

## Datenfluss und Grenzen

- Buchungen, Suche, PDF, Import und Auswertungen laufen auf dem Kundengerät. Verschlüsselte Änderungen und Anhänge werden vor dem Versand authentifiziert. Firma, Objekt, Version und Schlüsselgeneration werden kryptografisch gebunden. Clients prüfen die Historie auf Rücksprünge und zeigen konkurrierende Änderungen an. Keine stillen Überschreibungen.
- Transport mit TLS. Datenbank, Objektspeicher, Snapshots, Warteschlangen und Sicherungen enthalten nur verschlüsselte Nutzdaten. Zusätzlich Datenträger und Betreiber-Backups verschlüsseln, Schlüssel getrennt verwalten. Lokale Daten, Suchindizes und Entwürfe im Hostingmodus ebenfalls verschlüsseln. Bei Sperre Schlüssel und lesbare Ansichten verwerfen.
- Der aktuelle MCP-Server, Bankabruf, Postfach, E-Mail, Freigabelinks und KI-Dienste setzen teilweise lesbare Daten voraus. Im Hostingmodus zunächst deaktivieren. Später nur lokal oder über einen vom Kunden kontrollierten Dienst mit eigener Freigabe pro Firma betreiben. Ein externer Dienst kann die ihm freigegebenen Inhalte sehen.
- Ein manipuliertes Web-Update könnte nach dem Entsperren Klartext abgreifen. Getrennte Freigaben, überprüfbare Versionen, keine Drittanbieter-Skripte und ein unabhängig prüfbarer Desktop-Client reduzieren das Risiko. Auch signierte Programme brauchen vertrauenswürdige Updates und ein sicheres Endgerät.

## Hilfe ohne Zugriff auf die Buchhaltung

Bereits möglich ist ein [lokaler Fehlerbericht](HANDBUCH.md#fehlerbericht). Der Kunde sieht vor dem Download dieselben Angaben, die in der Datei stehen. Eine Anleitung zum Nachstellen mit erfundenen Daten genügt oft.

Für ein späteres Supportportal soll der Kunde den Empfänger und jeden Anhang ausdrücklich auswählen, die Vorschau prüfen und das Paket separat für den Support verschlüsseln. Zugriff nur auf das konkrete Ticket, mit Ablaufdatum und Löschprotokoll. Kein automatischer Versand, kein Zugriff auf den Arbeitsbereich. Bereits gelesene Informationen lassen sich nicht zurückrufen.

## Reihenfolge vor einem bezahlten Pilotbetrieb

1. Bedrohungsmodell und Schlüsselverwaltung unabhängig prüfen lassen. Wiederherstellung auf einem neuen Gerät ohne Anbieterzugriff nachweisen.
2. Synchronisierung mit synthetischen Testfirmen auf zwei Geräten testen. Manipulierte Daten, alte Stände, Konflikte, verlorene Geräte und Rollenwechsel abdecken.
3. Mandantentrennung für alle Endpunkte, Subdomains und Backups testen. Mit Testmarkern belegen, dass Datenbank, Logs, Snapshots und Supportpakete keine Geschäftsdaten im Klartext enthalten.
4. Signierte Desktop-Builds je Plattform prüfen, Browserkompatibilität und Wiederherstellung testen. Externe Sicherheitsprüfung, Datenschutzprüfung, Notfallabläufe und Betriebskonzept vor der ersten echten Kundenfirma abschließen.

Als Geschäftsmodell bietet sich ein Grundpreis je Organisation mit enthaltenem Speicher und optionalen Zusatzpaketen an. Die Zahl der Buchungen oder Rechnungsbeträge braucht der Anbieter dafür nicht zu kennen.

[WebAuthn PRF beim W3C](https://www.w3.org/TR/webauthn-3/#prf-extension) · [WebAuthn-Erweiterungen bei MDN](https://developer.mozilla.org/en-US/docs/Web/API/Web_Authentication_API/WebAuthn_extensions) · [OWASP zur Mandantentrennung](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) · [OWASP zur Schlüsselverwaltung](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)
