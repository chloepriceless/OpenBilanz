# OpenBilanz 3.0 · Alpha 2

[Browser-Vorschau](https://openbilanz.de/v3/) · [Bestehende Anwendung](https://openbilanz.de/app/)

Die Vorschau startet mit der fiktiven Hafenblick GmbH. **Neu → Buchung → Zur Prüfung vorlegen** legt einen Entwurf an. Der Posteingang zeigt auch Vorschläge von MCP-Clients. Nur berechtigte Benutzer können sie in der Oberfläche oder über die REST-API übernehmen.

## Was bereits funktioniert

- Dashboard mit Monatsdiagramm für das Bankkonto 1800, Aufgaben und Fristen. Die Kennzahlen basieren auf dem Journal. Strg+K bzw. ⌘K sucht in Navigation und Buchungen.
- Journal mit Filtern, Sortierung, konfigurierbaren Spalten und CSV-Export. Einfache Eingabe für Bankbewegungen und Eingabe per Soll/Haben.
- Bankimport in EUR als CSV, CAMT.053, MT940 oder IBKR Flex. Gleiche Referenzen oder identische Zeilen ohne Referenz werden beim Import zusammengefasst. Echte Mehrfachumsätze benötigen unterschiedliche Referenzen. Eine Kontierungsregel schlägt ein Konto vor.
- Belege als PDF, JPEG oder PNG bis 5 MB je Datei. OCR für JPEG und PNG erfolgt im Browser. SHA-256, Zuordnung und Originaldatei werden mit dem Arbeitsbereich gespeichert.
- Forderungen und Verbindlichkeiten, Zahlungszuordnung, Erinnerungstext und einfacher UBL-Entwurf mit einer Position. Keine E-Mail wird automatisch verschickt.
- Journalbilanz, vereinfachtes Steuermodell, Monatssperren, sechsmonatige Liquiditätsvorschau sowie Verzeichnis für Verträge, Darlehen, Depotwerte und Beteiligungen. Die Verzeichniswerte verändern das Journal nicht.
- Eigene Berichte als JSON-Vorlagen. Ein Beispiel ist [Miete](examples/miete.json). Die Auswertung liest die gefilterten Buchungen und zeigt Soll, Haben und Saldo. Erweiterungen enthalten keine ausführbaren Skripte.

## Monatsabschluss ausprobieren

1. **Abschluss** zeigt alle Monate. Offene Bankumsätze und Entwürfe führen zu den passenden Listen. Bei einem monatsübergreifenden Bankentwurf gilt die Freigabe für die gesamte Datei. Fehlende Belege bleiben als Hinweis sichtbar.
2. **Vorläufig sperren** blockiert neue Buchungen und Bankimporte. Inhaber können die Sperre lösen. **Festschreiben** erfordert einen nicht leeren Monat, gültige Konten, erledigte Bankzuordnungen und abgeschlossene Buchungs- und Bankentwürfe. Der Inhaber bestätigt die Festschreibung separat. Die Anwendung kann sie anschließend nicht aufheben.
3. **Prüfnachweis** speichert eine JSON-Datei mit den Buchungstexten. Getrennt und vertraulich aufbewahren. **Gespeicherten Nachweis vergleichen** prüft die Datei gegen den aktuellen Stand. Die SHA-256-Kette umfasst die Journalfelder, den Stornobezug, den vorherigen Hash und die Festschreibungsdaten. Belege, Zuordnungen und sonstige Stammdaten sind nicht Bestandteil der Kette. Bei vollständigem Zugriff auf den Speicher lässt sich die Kette neu berechnen. Es gibt keine externe Signatur oder revisionssichere Archivierung.
4. **Journal → Buchungsdetails → Buchung stornieren** erzeugt eine Gegenbuchung mit Datum und Begründung. Das Datum darf frühestens auf das Originaldatum fallen und muss im selben Geschäftsjahr in einem offenen Monat liegen. Verknüpfte Bankumsätze und Zahlungen lassen sich noch nicht direkt stornieren. Im Zahlungsfluss werden beide Seiten eines Stornos ausgeblendet. Journal und DATEV-Export behalten beide Buchungen in ihren jeweiligen Monaten.
5. **DATEV-Export** erzeugt für den gewählten Monat einen EXTF-Buchungsstapel in UTF-8. Die Vorschau verwendet den bisherigen Exportkern, begrenzt Texte auf 60 Zeichen und enthält keine Belegdateien. Ein Import in der Kanzleisoftware wurde noch nicht geprüft.

Unter **Integrationen** lässt sich die Antwort von `check_closing` ohne KI-Verbindung ausprobieren. Mit `{"month":2}` enthält `months` nur den Februar. Ohne Parameter werden alle zwölf Monate geliefert. Die bisherigen Kennzahlen auf der obersten Ebene beziehen sich auf das Geschäftsjahr. Festschreibung, Storno und Freigabe sind keine MCP-Werkzeuge.

Ältere V3-Sicherungen lassen sich ohne nachträgliche Festschreibung öffnen. Vor dem Wechsel eine Sicherung anlegen. Neue Sicherungen mit Prüfkette oder Stornobezug erfordern mindestens Alpha 2.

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

Ohne `OB_MCP_WRITE` stehen 12 Lesewerkzeuge zur Verfügung. Beispiele für Anfragen sind „Zeig mir den Zahlungsfluss im März“ oder „Finde Buchungen ohne Beleg“. Mit `draft` kommen vier Werkzeuge hinzu. Ein Client kann beispielsweise mit `propose_booking` eine Buchung mit Datum, Text, Soll, Haben und Centbetrag vorschlagen. Nach einem externen Vorschlag die Oberfläche aktualisieren. MCP bietet keine Freigabe und kein Löschen.

| Zugriff | Werkzeuge |
| --- | --- |
| Lesen | get_company, get_dashboard, get_cashflow, get_balance_sheet, get_profit_loss, get_deadlines, get_tax_estimate, list_open_invoices, check_closing, list_transactions, find_missing_documents, create_report |
| Entwürfe | propose_booking, create_invoice_draft, propose_rule, import_bank_statement |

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

Für produktive Abschlüsse weiterhin die bisherige Anwendung verwenden. V3 bietet noch keine vollständige Übernahme aller V2-Funktionen. Das betrifft insbesondere Eröffnungsassistent, steuerliche Sonderfälle, DATEV-Import, XBRL und Arelle, Anlagenabschreibung und Mehrpositionsrechnungen. Im Verzeichnis gibt es noch keine Depot-Losrechnung oder automatische Bewertung. Die gespeicherten Zustände werden als Ganzes mit Versionsvergleich geschrieben. Das ist für kleine Testdatenbestände ausgelegt.

Die Alpha enthält keine automatische Bankanbindung, keinen integrierten KI-Dienst, keine automatische Belegweiterleitung und keine Hintergrund-Synchronisation. Für eine verbindliche Nutzung stehen fachliche Prüfung, unabhängige Sicherheitsprüfung und Datenwiederherstellung unter realistischen Lasten aus.

## Tests

```sh
pnpm test
pnpm exec playwright install chromium
pnpm run browser
```

Die Postgres-Prüfung benötigt eine isolierte Testdatenbank über `DATABASE_URL`. Der bestehende Testlauf bleibt mit `npm test` im übergeordneten Projekt verfügbar.
