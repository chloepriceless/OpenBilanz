# OpenBilanz 3 · Installation und Schnittstellen

[← Schnellstart](README.md) · [Handbuch](HANDBUCH.md) · [Sicherung und Migration](#sicherung-und-migration) · [MCP und API](#mcp-und-api) · [Tests](#tests)

## Betriebsarten

| Ich möchte … | Start | Daten |
| --- | --- | --- |
| sofort ausprobieren | [App öffnen](https://openbilanz.de/app/) | Beispielfirma im Arbeitsspeicher |
| eine eigene Firma im Browser testen | [Eigene Firma öffnen](HANDBUCH.md#eigene-firma) | IndexedDB im Browserprofil |
| OpenBilanz auf dem Rechner betreiben | [Lokaler Server](#lokaler-server) oder [Desktop](#desktop) | SQLite |
| den Dienst privat hosten | [Docker](#docker) | SQLite im Volume oder PostgreSQL |
| einen Assistenten verbinden | [MCP](#mcp-und-api) | Zugriff auf den ausgewählten Server- oder Datenbankmandanten |

Der Offline-Cache enthält nur Programmdateien. Ein MCP-Client hat keinen Zugriff auf die Daten des Browserprofils. Verwende für den Wechsel eine [Sicherung](#sicherung-und-migration).

## Entwicklung

Für die folgenden Befehle brauchst du Node.js ab 22.16 und pnpm 10.34.10. Beginne im Projektstamm.

```sh
cd v3
pnpm install --frozen-lockfile
pnpm run bundle
```

Alle weiteren Befehle laufen in `v3/`. Für die Entwicklung der Oberfläche starte `pnpm run dev` und öffne die ausgegebene Adresse. Das Bundle wird auch für den Server, Desktop und Docker benötigt.

### Windows mit PowerShell

Öffne PowerShell im Projektstamm. Die Befehle verwenden den Windows-Starter `pnpm.cmd`. Falls pnpm fehlt, installiere es mit `npm.cmd install --global pnpm@10.34.10`. Für diesen lokalen Test genügt SQLite.

```powershell
Set-Location v3
pnpm.cmd install --frozen-lockfile
if ($LASTEXITCODE) { throw 'Installation fehlgeschlagen' }
pnpm.cmd run bundle
if ($LASTEXITCODE) { throw 'Build fehlgeschlagen' }
```

Für den **Desktop** starte jetzt `pnpm.cmd run desktop` und bestätige die Verbindung mit dem lokalen Dienst. Beim ersten Start kann Electron noch einen Download benötigen.

Für den **lokalen Server** kannst du stattdessen eine neue Testdatenbank anlegen. Führe diesen Block nur für eine neue Installation aus. Erzeugte Zugangsschlüssel gehören weder in Protokolle noch in das Repository.

```powershell
& {
  if ($env:DATABASE_URL -or $env:OB_DB -or $env:OB_USERS) { throw 'Bestehende Konfiguration prüfen' }
  $env:OB_DB = Join-Path $PWD 'openbilanz-test.sqlite'
  if (Test-Path -LiteralPath $env:OB_DB) { throw 'Testdatenbank bereits vorhanden' }
  pnpm.cmd run manage demo demo
  if ($LASTEXITCODE) { throw 'Initialisierung fehlgeschlagen' }
  $env:OB_USERS = ConvertTo-Json -InputObject @(@{
    name = 'Inhaber'
    tenant = 'demo'
    role = 'owner'
    token = [guid]::NewGuid().ToString()
  }) -Compress
  Set-Clipboard -Value (($env:OB_USERS | ConvertFrom-Json)[0].token)
  pnpm.cmd start
}
```

Öffne [den lokalen Server](http://127.0.0.1:3300/?server) und füge den Schlüssel unter **Eigener Server** ein. Bewahre ihn für spätere Starts geschützt auf und leere die Zwischenablage. Beende den Server mit **Strg+C**. Die Umgebungsvariablen gelten für dieses PowerShell-Fenster. Setze bei jedem Start und bei jeder Sicherung denselben absoluten Datenbankpfad.

In `config/openbilanz.conf` funktionieren Windows-Pfade mit Schrägstrichen, etwa `storage.database = "C:/Daten/openbilanz.sqlite"`. Einzelne Rückstriche führen in Anführungszeichen zu Escape-Sequenzen. Lege das übergeordnete Verzeichnis einer ausdrücklich angegebenen SQLite-Datei vorher an.

## Lokaler Server

Bei bestehenden Installationen den bisherigen Datenbankpfad in `OB_DB` beibehalten, auch wenn die Datei noch `alpha.sqlite` heißt.

Der folgende Test legt eine SQLite-Datenbank mit dem Mandanten `demo` an. Führe die Initialisierung nur einmal aus. Falls `DATABASE_URL` gesetzt ist, prüfe zuerst die ausgewählte Datenbank.

```sh
export OB_DB="$PWD/openbilanz.sqlite"
pnpm run manage demo demo
```

### Testzugang erzeugen

Vor dem Start des lokalen Servers oder von Docker brauchst du einen Zugang für denselben Mandanten. Dieser Befehl erzeugt einen neuen Schlüssel in der aktuellen Shell. Bewahre ihn für spätere Starts geschützt auf.

```sh
export OB_USERS="$(node -e 'console.log(JSON.stringify([{name:"Inhaber",tenant:"demo",role:"owner",token:crypto.randomUUID()}]))')"
```

Unter macOS kannst du den erzeugten Schlüssel vor dem Start in die Zwischenablage kopieren.

```sh
node -e 'process.stdout.write(JSON.parse(process.env.OB_USERS)[0].token)' | pbcopy
```

Starte den Dienst mit `pnpm start`. Öffne [den lokalen Server](http://127.0.0.1:3300/?server) und füge den Schlüssel unter **Eigener Server** ein. Nach dem Neuladen musst du dich erneut verbinden. Die Datenbank und Sicherungen geschützt aufbewahren. Node kann für SQLite eine Experimentalwarnung ausgeben.

### Jahresakten konfigurieren

Der private V3-Server liest beim Start optional `config/openbilanz.conf` relativ zum Arbeitsverzeichnis. Kopiere bei Bedarf die [Beispieldatei](config/openbilanz.conf.example). Eine andere Datei wählst du mit `pnpm start --config /pfad/zur/datei.conf`. Das unterstützte HOCON-Teilformat kennt Objekte, Punktpfade, skalare Werte sowie Kommentare mit `#` und `//`. Zeichenketten mit Sonderzeichen in doppelte Anführungszeichen setzen. Unbekannte Optionen oder ungültige Werte brechen den Start ab.

Die Reihenfolge ist Standardwerte, Datei, Umgebungsvariablen und zuletzt wiederholbares `--set`. Mit `pnpm start --set 'features.booking-search=true'` aktivierst du die Suche für einen Start. Auf dem Server ist von den Schaltern zunächst nur `booking-templates` aktiv. Die Beispieldatei schaltet zusätzlich Suche und beide PDF-Berichte ein. In der lokalen Webanwendung sind diese drei Funktionen bereits aktiv. Dort gilt standardmäßig die automatische DATEV-Erkennung und der Browserkalender.

| Einstellung | Bedeutung |
| --- | --- |
| `server.host`, `server.port` | `OB_HOST` und `PORT` überschreiben die Dateiangaben. Standard ist `127.0.0.1:3300`. |
| `storage.data-directory` | Verzeichnis für den optionalen Navigationskontext und standardmäßig für `openbilanz.sqlite`. `storage.database` oder `OB_DB` wählen eine bestimmte SQLite-Datei. Ein gesetztes `DATABASE_URL` verwendet weiterhin PostgreSQL. Für Verwaltungsbefehle denselben Datenbankzugang über die Umgebung setzen. |
| `display.date-format` | `dd.MM.yyyy`, `yyyy-MM-dd`, `dd/MM/yyyy`, `MM/dd/yyyy` oder `dd-MM-yyyy`. Die Datenhaltung bleibt bei ISO-Kalendertagen. |
| `datev.import.encoding` | `utf-8` als Serverstandard, `windows-1252`, `iso-8859-1`, `utf-16le`, `utf-16be` oder `auto`. DATEV-Export bleibt UTF-8 mit BOM. |
| `booking-search.max-results` | 1 bis 10 000, standardmäßig 10 Treffer. |
| `features.*` | [Bedienung der Jahresakten](HANDBUCH.md#buchungsoptionen-der-jahresakten). `light-blue-buttons` und `light-pink-buttons` färben gewöhnliche bzw. warnende Schaltflächen. `receipt-position` wirkt nur zusammen mit `receipt-number`. |
| `features.persistent-context` | Speichert Mandant, Abschluss und Seite getrennt je Zugang und Arbeitsbereich als atomar ersetzte JSON-Datei unter `navigation-context/`. Nach erneutem Anmelden öffnet sich die letzte gültige Ansicht. Der Schlüssel wird dabei nicht gespeichert. Deaktivieren lässt vorhandene Dateien unverändert. |

Bei abweichendem Speicherort in `config/openbilanz.conf` halten `manage` und der lokale MCP-Datenbankzugriff vor dem Öffnen einer Datenbank an, bis du `OB_DB` oder `DATABASE_URL` ausdrücklich setzt. Die reine Dateiprüfung mit `manage inspect` bleibt möglich. Beim Start mit einer anderen Datei über `--config` oder mit `--set` können separate Prozesse den Zielpfad des Servers nicht ermitteln. Setze dort stets den absoluten Pfad oder dieselbe PostgreSQL-Verbindung. Verwende in der Konfigurationsdatei für Windows-Pfade etwa `"C:/Daten/openbilanz.sqlite"`.

Der Server nutzt die bestehende V3-Anmeldung. Die E-Bilanz-Prüfung läuft weiterhin lokal im Browser. V2-Schalter für einen Python-Prozess, Taxonomiepfade und ungeschützten Netzwerkbetrieb gelten hier nicht.

### Buchungs-API für einen Arbeitsbereich

Die Schnittstelle ist standardmäßig aus. Aktiviere sie ausschließlich im privaten Server mit `api.enabled=true`, der vorhandenen Arbeitsbereichs-ID in `api.workspace` oder `OPENBILANZ_API_WORKSPACE` und einem eigenen zufälligen Schlüssel in `OPENBILANZ_API_TOKEN` oder `api.token` mit mindestens 24 druckbaren ASCII-Zeichen ohne Leerzeichen. Verwende einen eigenen Schlüssel, getrennt von den Benutzerzugängen. Er erlaubt Lesen und Schreiben für **alle Mandanten in diesem Arbeitsbereich**. Er gehört weder ins Repository noch in die Browserkonfiguration.

Beide Endpunkte erwarten `Authorization: Bearer <Schlüssel>`. `GET /api/config` liefert die UI-Einstellungen ohne Schlüssel oder Datenpfade. `mandant` bezeichnet den Mandanten innerhalb der Jahresakten und hat den Standardwert `standard`. Das vierstellige `jahr` bezieht sich auf den Abschlussstichtag. Fehlende Mandanten und Abschlüsse werden nicht automatisch angelegt.

```sh
curl -H "Authorization: Bearer $OPENBILANZ_API_TOKEN" \
  'http://127.0.0.1:3300/api/buchungen?mandant=standard&jahr=2025'
```

Die Antwort enthält `mandant`, `jahr`, `abschlussId` sowie `buchungen` in gespeicherter Reihenfolge einschließlich festgeschriebener Sätze und Stornos. Deaktivierte Belegfelder fehlen. Für vollständige Sicherungen den Bestandsexport verwenden.

`POST /api/buchungen/upsert?mandant=standard&jahr=2025` erwartet JSON in UTF-8. Bei aktivierten Belegfeldern kann der Inhalt so aussehen.

```json
{"datum":"2025-03-15","soll":"6855","haben":"1830","text":"Kontoführungsgebühr","betrag":12.34,"belegnummer":"0017","belegposition":"12"}
```

Der Schlüssel besteht exakt aus Datum, Sollkonto, Habenkonto und Text. Eine Änderung eines Schlüsselwerts kann eine neue Buchung erzeugen. Ein neuer Satz erhält eine ID und HTTP 201. Eine Aktualisierung behält die ID und liefert HTTP 200. Der Betrag ist positiv mit höchstens zwei Nachkommastellen. Fehlende Belegfelder bleiben unverändert. Leere Zeichenketten löschen aktive Angaben. Inaktive Felder dürfen nur leer sein. Antworten enthalten `aktion`, `buchung` und `warnungen`. Prüfe die Warnungen vor der Festschreibung.

**Mehrere Positionen.** Auch bei verschiedenen Belegnummern oder Positionen aktualisiert ein identischer Schlüssel dieselbe offene Buchung. Wenn Belegangaben geändert wurden, erhältst du nach der Aktualisierung einen Hinweis. Gib für getrennte Positionen bei gleichem Datum und gleichen Konten einen eindeutigen, stabilen Text mit, etwa `Fahrt 0017 Pos. 12`. Sollen ausschließlich neue Buchungen entstehen, verwende `POST /api/buchungen/upsert?mandant=standard&jahr=2025&nurAnlegen=true`. Trifft der Schlüssel auf eine vorhandene Zeile, bleibt sie unverändert und du erhältst HTTP 409. Gleiche Anzahl, Belegpositionen und Summe mit der Quelldatei ab. Werte die zurückgegebenen Warnungen aus. Bei Überlänge können Belegangaben vollständig gespeichert werden, während die DATEV-Ausgabe mit diesen Angaben scheitert.

V3 schreibt über die normale Revisionsprüfung und protokolliert die Änderung. Bei parallelen Änderungen zuerst den aktuellen Stand neu laden. HTTP 400 steht für ungültige Daten, 401 für eine fehlende oder falsche Anmeldung und 404 für eine inaktive API oder fehlende Daten. HTTP 409 meldet unter anderem mehrdeutige Treffer, Festschreibungen, festgestellte Abschlüsse, Stornos, Verknüpfungen und Versionskonflikte. Eine automatische Festschreibung findet nicht statt.

## Desktop

Nach dem Bundle startet `pnpm run desktop` die Electron-Oberfläche mit einem lokalen Dienst auf einem freien Loopback-Port. Ohne Konfiguration wird ein separater Demo-Mandant angelegt. Für den Zugriff auf einen vorhandenen Mandanten `OB_DB` als absoluten SQLite-Pfad und `OB_TENANT` setzen. Keine signierten Installationspakete.

## Docker

Erstelle das [Bundle](#entwicklung) und setze [den Testzugang](#testzugang-erzeugen) in derselben Shell. Docker verwendet einen eigenen Speicher. Für die Beispielfirma im Container genügt dieser Start.

```sh
OB_DEMO=1 docker compose -p openbilanz-next -f docker/compose.yaml up -d --build
```

Öffne [127.0.0.1:13330](http://127.0.0.1:13330/?server). Der Dienst bindet nur an die lokale Adresse. Bei einem SSH-Tunnel verwende denselben lokalen Port. SQLite liegt im Volume `next-data`. Für PostgreSQL setze `DATABASE_URL`. Der Wechsel zwischen beiden Speichern kopiert keine Daten. Die Alpha ist für privaten Testbetrieb vorgesehen.

## Lokale Taxonomieprüfung

Führe vor dem V3-Build im Wurzelverzeichnis des Projekts `bash tools/setup-pyodide.sh` aus. Das Skript richtet Pyodide, Arelle und das Taxonomiepaket 6.9 ein. Für 6.10 zusätzlich im Wurzelverzeichnis `bash tools/setup-taxonomie.sh 6.10` ausführen. Baue anschließend in `v3/` mit `pnpm run bundle`. Der Build übernimmt die lokalen Dateien. Unter **Jahresakten → E-Bilanz** kann der Browser die Struktur damit lokal prüfen. Ohne das Paket bleibt die Konsistenzprüfung verfügbar. Mit installiertem Paket prüft `ARELLE=1 pnpm run browser` zusätzlich den tatsächlichen Validierungslauf für 6.9. Mit `ARELLE=1 ARELLE610=1 pnpm run browser` beide Versionen prüfen. Die lokale Prüfung ersetzt keine ERiC-Prüfung.

**Windows mit Git Bash.** Die beiden optionalen Skripte benötigen Git für Windows, Python 3 mit pip, curl und tar mit bzip2. Öffne Git Bash im Projektstamm. Die Befehle laden mehrere hundert MB und prüfen die hinterlegten Prüfsummen.

```bash
python -m pip --version
bash tools/setup-pyodide.sh && bash tools/setup-taxonomie.sh 6.10
```

Baue nach erfolgreicher Einrichtung in PowerShell im Verzeichnis `v3` erneut mit `pnpm.cmd run bundle` und starte OpenBilanz neu. Der normale SQLite-Betrieb benötigt diese Pakete nur für die zusätzliche Taxonomieprüfung.

## Sicherung und Migration

[Direkt öffnen](https://openbilanz.de/app/?open=v2) genügt zum Ansehen, Bearbeiten von Direkteingaben und Exportieren eines V2-Abschlusses. **V2-Daten aus diesem Browser lesen** setzt dasselbe Browserprofil und dieselbe Herkunft voraus. Die ursprüngliche Datenbank bleibt unverändert. Änderungen vor dem Schließen über **Als verschlüsselte OBZ sichern** herunterladen. Die Sicherung enthält alle Mandanten der geöffneten Datei.

Über **Als V3-Jahresakten übernehmen** kannst du den vollständigen Bestand mit allen Mandanten und Zeiträumen lokal weiterführen. Über **Sicherung einlesen** oder im Tresor kannst du alternativ ein einzelnes Firmenjahr wählen. Die Unterschiede erklärt das [Handbuch](HANDBUCH.md#jahresakten). Ein reiner Positionsabschluss erzeugt keine Buchungen. Sein gespeicherter Stand ist nach der Übernahme unter **Abschluss → E-Bilanz → Datenquelle** zugänglich.

### Im Browser

1. **Sichern.** In Version 2 wählst du **Sichern** für die `.obz`-Datei. In Version 3 klickst du im eigenen Arbeitsbereich links oben auf den Firmennamen und wählst unter **Datensicherung** ein eigenes Passwort. Bestätige es und klicke auf **Verschlüsselte Sicherung herunterladen**. Die Datei endet auf `.ob3`. Bewahre das Passwort getrennt auf. Bei Verlust gibt es keinen Generalschlüssel.
2. **Prüfen.** Öffne in Version 3 den Arbeitsbereich. Trage bei Bedarf das Passwort ein und wähle **OB3, OBZ oder JSON prüfen**.
3. **Vergleichen.** Wähle Firma und Jahr. Vergleiche Bilanzsummen und Jahresergebnis. Prüfe Abweichungen vor der Übernahme.
4. **Kopie anlegen.** Klicke auf **Als separate Kopie importieren**. Die ursprüngliche Datei bleibt erhalten.

> **Vertrauliche Daten.** Der Einzelimport umfasst eine Firma und ein Kalenderjahr. Ein vollständiger Jahresaktenbestand enthält alle übernommenen Mandanten. Gib diesen Arbeitsbereich nur Personen frei, die auf sämtliche enthaltenen Daten zugreifen dürfen. Import und Wiederherstellung erzeugen eine neue Kopie. Bestehende Mandanten werden nicht überschrieben. Die Verschlüsselung der OB3-Datei schützt ausschließlich die exportierte Kopie. Der Browser, die Desktop-Datenbank und der private Server arbeiten weiterhin mit lesbaren Daten. Der optionale JSON-Export enthält alle Belege und Daten im Klartext. Die frühere OBZ-Datei einschließlich Passwort geschützt behalten.

### Auf dem Server

Der lokale V2-Server speichert seine Daten in einem Verzeichnis. Verwende eine vollständige Kopie von `data` bei gestopptem V2-Server. Du kannst diesen Ordner im Browser unter **V2-Datei öffnen** auswählen oder den Pfad bei `inspect` und `restore` anstelle der Datei angeben. Beide Verfahren lesen den Ordner ausschließlich. Ist `mandanten.json` vorhanden, zählen die Daten unter `mandanten/<kennung>/`. Die zurückbehaltene Einfirmenkopie im Hauptverzeichnis und alte Sicherungsordner bleiben außen vor. Ohne Index liest V3 das ältere Layout mit `unternehmen.json` und `abschluesse/`. Bei gleichen Abschlusskennungen verschiedener Firmen erhält die weitere Kennung ein Firmenpräfix. Der Vorjahresverweis wird angepasst. Bei einer offenen `rechnung.pending` muss zuerst der Speichervorgang in V2 abgeschlossen oder eine vollständige Sicherung gewählt werden.

`inspect` zeigt die verfügbaren Abschlüsse. Bei einer OBZ steht der Gesamtbestand als **Jahresakten** hinter den einzelnen Abschlüssen. Ersetze die `0` beim Wiederherstellen durch den passenden Index und wähle eine freie Mandantenkennung. `backup` schreibt in eine neue Datei.

**Datenbank abgleichen.** `manage` verwendet `DATABASE_URL`, `OB_DB` oder die Standarddatei `openbilanz.sqlite` im Arbeitsverzeichnis. Die Schutzprüfung berücksichtigt nur die reguläre `config/openbilanz.conf`. Eine abweichende Datei über `--config`, spätere Serveroptionen und einen in einem anderen Terminal gesetzten Datenbankzugang kann sie nicht erkennen. Setze vor dem Aufruf den Datenbankzugang des laufenden Servers. Kontrolliere die Sicherung mit `inspect` auf Firma, Geschäftsjahr und Buchungszahl.

```sh
pnpm run manage inspect pruefung /pfad/sicherung.obz
pnpm run manage restore kopie-2026 /pfad/sicherung.obz 0
pnpm run manage backup kopie-2026 /pfad/gesichert.json
pnpm run manage create firma-2027 "Meine GmbH" 2027
```

Bei ungültigen Kalendertagen zeigt die Browser-Vorschau die betroffenen Zeilen an. Nur für offene Buchungen kann ein Ersatzdatum in der Kopie gewählt werden. Jede Korrektur erscheint im Protokoll. Die CLI sperrt den betroffenen Abschluss und die vollständige Übernahme mit ungültigen Buchungsdaten. Gültige Abschlüsse derselben Datei bleiben unabhängig verfügbar.

Falls die Datenprüfung eine reguläre Sicherung blockiert, schreibt `pnpm run manage rescue mandant /sicherer/pfad/roh.json` den ungeprüften Datenbankinhalt in eine neue Klartextdatei. Den Befehl nur für den gewählten privaten Servermandanten verwenden. Die Datei ausschließlich auf einem verschlüsselten Datenträger sichern und vor einer Übernahme separat prüfen. Der Befehl verändert keine Buchungen.

Bei verschlüsselten Dateien `OB_PASSWORD` aus einem Secret-Store bereitstellen und danach entfernen. Der letzte Parameter von restore ist der Index aus inspect. Beim Import eines V2-Abschlusses bleiben der Unternehmensdatensatz und der gewählte Abschluss als Original erhalten. Der Vergleich prüft Bilanzsummen und Jahresergebnis gegenüber der Journalberechnung. Manuelle Bilanzwerte, spezielle Konten und abweichende Geschäftsjahre erfordern besondere Prüfung. Die OBZ-Ausgabe des Originals enthält keine nachträglichen V3-Änderungen.

Ein Einzelunternehmen legst du mit `pnpm run manage create werkstatt "Lena Muster" 2026 solo` an.

<details>
<summary>Kompatibilität älterer Sicherungen</summary>

Erstelle vor einem Update eine Sicherung. Verwende zum Wiederherstellen möglichst dieselbe oder eine neuere Version. Ältere Daten erhalten keine nachträgliche Festschreibung.

| Enthaltene Daten | Mindestens |
| --- | --- |
| Festschreibungsnachweise | Alpha 4 |
| Erweiterte Regeln | Alpha 6 |
| Artikel und Rechnungsserien | Alpha 9 |
| Kalkulation und Anfahrt | Alpha 11 |
| Kundenkonditionen | Alpha 12 |
| Aufträge und Angebotskosten | Alpha 13 |
| Dokumente und Wiedervorlagen | Alpha 14 |
| Betriebsdaten | Alpha 15 |
| Einkauf und Inventur | Alpha 16 |
| Materialpreise mit vier Nachkommastellen | Alpha 17 |

</details>

## Jahreswechsel

Im Browser wird für den Jahreswechsel ein eigener lokaler Arbeitsbereich angelegt. Im Beispielmodus ist der Wechsel flüchtig. Bei Serverbetrieb kann die Inhaberrolle das Folgejahr als V3-JSON herunterladen. Die Datei enthält vertrauliche Daten im Klartext. Alternativ kann die Administration den Wechsel direkt im Server-Speicher durchführen. Der erste Aufruf zeigt die Vorschau. Beim zweiten Aufruf die angezeigte Revision anstelle der Beispielzahl 42 verwenden. Ein bereits belegtes Ziel oder ein veralteter Quellstand bricht den Vorgang ab.

```sh
pnpm run manage rollover firma-2026
pnpm run manage rollover firma-2026 firma-2027 42
```

Der neue Mandant benötigt einen eigenen Zugriff in der Serverkonfiguration. Der Wechsel ändert keine Berechtigungen.

## MCP und API

**Zum Ausprobieren** öffne **Integrationen** im Beispielmodus. Die Monatsprüfung `check_closing` lässt sich dort ohne externen KI-Dienst testen.

| Ziel | Verbindung |
| --- | --- |
| Zugriff auf einen eingerichteten Server | [HTTP mit separatem Schlüssel](#http) |
| Lokaler Client mit direktem Zugriff auf SQLite | [stdio mit absolutem Dateipfad](#stdio) |
| Eigene Anwendung | [REST und TypeScript](#rest) |

### HTTP

1. Verbinde die Oberfläche mit deinem privaten Server.
2. Lege unter **Benutzer** einen eigenen MCP-Schlüssel an. Beginne mit der Rolle `read`. Wenn der Client Entwürfe anlegen soll, verwende `draft`.
3. Trage den unter **Integrationen** angezeigten Endpunkt im Client ein. Nutze den Schlüssel als Bearer-Token.
4. Frage beispielsweise „Was fehlt für den Monatsabschluss im Februar?“ und vergleiche die Antwort mit **Abschluss → Monate**.

Seit 3.3 werden Web-Schlüssel am MCP-Endpunkt abgewiesen. Für statische Schlüssel in `OB_USERS` ist `"mcpOnly":true` mit `read` oder `draft` erforderlich. In der Benutzerverwaltung einen eigenen Schlüssel anlegen und den Client vor dem Wechsel umstellen.

Jeder MCP-Zugang gehört zu einem Mandanten. Beim Wechsel der Firma im Browser bleibt die Verbindung des Clients unverändert.

### stdio

Erstelle das [Bundle](#entwicklung) und initialisiere die [lokale Datenbank](#lokaler-server). Der folgende Prozess erwartet einen MCP-Client.

```sh
OB_TENANT=demo OB_DB="$PWD/openbilanz.sqlite" node dist/mcp/index.mjs
```

Beispiel für einen lokalen Codex-Client mit Lesezugriff. Ersetze beide absoluten Pfade.

```toml
[mcp_servers.openbilanz]
command = "node"
args = ["/absoluter/pfad/v3/dist/mcp/index.mjs"]

[mcp_servers.openbilanz.env]
OB_TENANT = "demo"
OB_DB = "/absoluter/pfad/v3/openbilanz.sqlite"
```

Um Entwürfe zu erlauben, ergänze im Abschnitt `[mcp_servers.openbilanz.env]` die Zeile `OB_MCP_WRITE = "draft"`. Aktualisiere die Oberfläche nach einem externen Vorschlag. Freigabe, Storno, Festschreibung und Löschen stehen über MCP nicht zur Verfügung.

### Werkzeuge

| Bereich | Werkzeuge |
| --- | --- |
| Firma und Kennzahlen | `get_company`, `get_dashboard`, `get_cashflow`, `get_balance_sheet`, `get_profit_loss`, `get_tax_estimate` |
| Kontakte und Verkauf | `list_contacts`, `list_articles`, `list_quotes`, `list_jobs`, `list_open_invoices`, `list_invoice_series`, `list_partner_balances` |
| Journal und Belege | `list_transactions`, `find_missing_documents`, `suggest_documents`, `suggest_bank_matches`, `create_report` |
| Planung und Abschluss | `get_deadlines`, `check_closing`, `get_annual_review`, `get_tasks`, `list_recurring`, `list_scenarios`, `list_assets`, `ask_finance` |
| Nur mit Entwurfsrecht | `propose_booking`, `create_invoice_draft`, `propose_rule`, `import_bank_statement` |

<details>
<summary>Welche Daten liefern die Lesezugriffe?</summary>

Über **MCP** zeigt `list_quotes` den Status, die Wiedervorlage und die Summen jedes Angebots in Cent. `list_jobs` liefert zusätzlich die Anzahl der Bestätigungen und Lieferscheine. Anschriften, Gesprächsnotizen und einzelne Einkaufspreise werden in diesen Abfragen nicht ausgegeben. Die genannten Importe und Dokumentaktionen benötigen in der Oberfläche Freigaberechte oder die Eigentümerrolle.

**MCP** liefert mit `list_jobs` eine paginierte Übersicht einschließlich geplanter Werte, Zeit in Minuten und Deckungsbeitrag. Beträge sind in Cent. `net`, `unbilled` und `billed` sind Nettowerte, `paid` und `outstanding` Bruttowerte. Namen der Mitarbeitenden, Einsatzadressen und Notizen werden dabei weggelassen. Die Abfrage hat keine Schreibrechte.

- **MCP** kann mit `list_articles`, `list_invoice_series` und `list_partner_balances` Artikel und Vorlagen, Serientermine und Partnersalden lesen. Für `create_invoice_draft` die passenden Felder der Vorlage ergänzen und nur die Rechnungspositionen übergeben.

- **Integrationen** zeigt nach dem Verbinden mit dem privaten Server den MCP-Endpunkt und verlinkt für Inhaber die Benutzerverwaltung. Verwende für deinen Client den Endpunkt mit einem eigenen MCP-Schlüssel als Bearer-Token. Über `list_contacts` erhältst du ID, Name und Art aktiver Kontakte. Verwende ID als `contactId` und Name als `customer` bei `create_invoice_draft`. Mit `list_scenarios` vergleichst du die gespeicherten Varianten. Beide Listen unterstützen `offset` und `limit`.

- **MCP** stellt mit `ask_finance` dieselbe Auswertung bereit. Beispiel für die Argumente ist `{"question":"Was fehlt für den Monatsabschluss?","month":2}`. Die Antwort kann bis zu fünf Geschäftspartner oder Buchungstexte enthalten. Das Werkzeug darf nur lesen und ruft selbst kein Sprachmodell auf. Beachte die Datenverarbeitung durch deinen MCP-Client.

- **MCP** liefert bei `check_closing` mit Monatsangabe unter `review` eine priorisierte Liste (`tasks`), mögliche Doppelbuchungen als Gruppen von IDs (`duplicates`) und die Kennzahlen (`facts`). `ask_finance` nutzt für die Abschlussfrage dieselbe Berechnung. `suggest_documents` liefert die erkannte Rechnungsnummer als `reference`. `suggest_bank_matches` enthält unter `receipt` Beleg-ID, Belegdatum, Tagesabstand und gegebenenfalls die passende Rechnungsnummer. Diese Werkzeuge lesen ausschließlich. Für die Stapelprüfung in der Oberfläche prüft der Server die Auswahl erneut.

- **MCP** liefert in `suggest_bank_matches` bei offenen Umsätzen ohne Zuordnungskandidaten gegebenenfalls `proposal` mit Konto, Soll und Haben sowie dem Regeltext (`rule`) oder der Anzahl früherer Buchungen (`history`). Der Aufruf liest nur. Das Werkzeug bleibt an eine Firma gebunden.

Unter **Integrationen** lässt sich die Antwort von `check_closing` ohne KI-Verbindung ausprobieren. Mit `{"month":2}` enthält `months` nur den Februar. Ohne Parameter werden alle zwölf Monate geliefert. Die bisherigen Kennzahlen auf der obersten Ebene beziehen sich auf das Geschäftsjahr. Festschreibung, Storno und Freigabe sind keine MCP-Werkzeuge.

</details>

### Beispiel für einen Rechnungsentwurf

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

### REST

Der HTTP-Dienst stellt `POST /mcp`, `GET /api/state`, `POST /api/actions` und das Schema unter `/openapi.json` bereit. Ein TypeScript-Client steht in `packages/sdk`. Schreibvorgänge benötigen den aktuellen Versionsstand. Bei Konflikten neu laden und die Änderung prüfen.

## Zugänge und Rollen

Jeder Eintrag in `OB_USERS` enthält `name`, `tenant`, `role` und einen eigenen zufälligen `token` mit mindestens 32 Zeichen. Die Rollen bauen aufeinander auf. `read` liest den Arbeitsbereich, `draft` erstellt Vorschläge, `approve` prüft und verwaltet Einträge, `owner` kann vorläufig gesperrte Monate wieder öffnen und Monate endgültig festschreiben. Für MCP einen separaten Schlüssel mit `mcpOnly: true` und der Rolle `read` oder `draft` verwenden. Der REST-Lesezugriff umfasst den gesamten berechtigten Arbeitsbereich mit Belegen, weiteren Jahresakten, Änderungshistorie und importiertem Originalstand. Eine Auswahl im Browser begrenzt diese Berechtigung nicht. Für getrennte Lesekreise jeweils einen eigenen Arbeitsbereich einrichten. Vor einer Außenprüfung den Umfang auf einem Testzugang tatsächlich kontrollieren. MCP liefert keine Belegdateien, kann jedoch Buchungstexte und Geschäftsdaten an den verwendeten KI-Dienst übertragen.

- **Benutzer** erlaubt Inhabern auf dem privaten Server, pro Arbeitsbereich weitere Web- oder MCP-Schlüssel anzulegen, zeitlich zu begrenzen, Rollen zu ändern und Zugänge zu widerrufen. Den Schlüssel einmalig kopieren und geschützt aufbewahren. Web-Zugänge erlauben Lesen einschließlich Sicherungen, Entwürfe oder Freigabe. Für MCP stehen Lesen und Entwürfe zur Auswahl. Bei externer OAuth-Konfiguration werden MCP-Zugänge dort verwaltet. Inhaber und statisch konfigurierte Konten bleiben in der Serverkonfiguration.

Neue Protokolleinträge enthalten bei entsprechendem Serverzugang die Rolle und eine Zugangskennung. Für verwaltete Zugänge gilt die ID des Mitglieds. Bei statischer Konfiguration hängt die Kennung von Arbeitsbereich und Schlüssel ab. Eine Schlüsselrotation verändert sie. Die Zuordnung von Person, Kennung, Rolle und Gültigkeit sowie Rechteänderungen geschützt dokumentieren. Jede Person erhält einen eigenen Zugang. Lokale Einzelplatzangaben und alte Einträge ohne Kennung erlauben keine verlässliche Unterscheidung mehrerer Benutzer.

Unter **Benutzer → Berechtigungsverlauf** können Inhaber eine JSON-Datei mit den zusätzlichen Zugängen, ihrem Verlauf und den aktuellen Zugangsfreigaben einschließlich der freigegebenen Kanzleimonate sichern. Der Export enthält keine Schlüssel oder Schlüsselprüfwerte. Sie enthält personenbezogene Angaben. Verwalte diesen Nachweis getrennt und prüfe Datum, Arbeitsbereich und Aktualität. Die Spalten `previous` und `role` geben die bisherige und neue Rolle an. Ein leerer Ausgangswert bezeichnet die Anlage, ein leerer Zielwert den Widerruf. `step` zählt je Zugang, `actor` bezeichnet den ausführenden Zugang, soweit bekannt. Die Aufzeichnung beginnt mit der Einführung dieser Funktion. Vorherige Vergaben, statische Konfigurationsänderungen, externer Identitätsdienst und tatsächliche Kontrollen müssen aus den jeweiligen Quellen ergänzt werden. Ein Ablaufdatum gilt einschließlich des genannten UTC-Tags.

Die Serverdatenbank speichert für zusätzliche Zugänge Schlüsselprüfwerte, Zugangsangaben und den Änderungsverlauf. Sichere `ob_members` und `ob_member_events` zusammen mit den übrigen Serverdaten. Beide Tabellen liegen außerhalb der einzelnen Firmensicherungen. Eine Wiederherstellung in einen bestehenden Arbeitsbereich lässt dessen Zugänge bestehen. Ein Widerruf greift bei der nächsten Anfrage. Bereits heruntergeladene Daten bleiben beim Empfänger. Vor dem Update sichern. Für neue Firmensicherungen wird mindestens Alpha 7 benötigt.

Für mehrere Firmen im bestehenden Eintrag in `OB_USERS` das optionale Feld `"workspaces":[{"tenant":"zweite-gmbh-2026","role":"read"}]` ergänzen. Die Firma muss bereits angelegt sein. Jede Firma darf nur einmal in diesem Zugang vorkommen. `GET /api/workspaces` liefert die verfügbaren Firmen und Rollen. Bei `GET /api/state` und `POST /api/actions` wählt der Header `X-OpenBilanz-Tenant` die Firma. Ohne Header gilt die Hauptfirma. Das SDK sendet bei ausgewählter Firma zusätzlich `tenant` im Schreibauftrag. Abweichungen werden abgelehnt. Die Auswahl im Browser wechselt keine MCP-Verbindung. Für jeden MCP-Mandanten einen eigenen Schlüssel verwenden.

### Kanzleizugang

Für den eingeschränkten Kanzleiabruf einen **separaten** Zugang in `OB_USERS` mit einem eigenen zufällig erzeugten Schlüssel konfigurieren. Den Platzhalter ersetzen und den Server mit der aktualisierten Konfiguration neu starten.

```json
{"name":"Kanzlei","tenant":"zweite-gmbh-2026","role":"advisor","token":"<neuer Schlüssel>","advisorPeriods":["2026-02","2026-03"]}
```

Dieser Schlüssel erlaubt nur `GET /api/advisor/2026-02` und `GET /api/advisor/2026-03` mit Bearer-Authentifizierung. Jede Anfrage liefert ein neues Monatspaket ohne Originaldateien oder DATEV-Stapel. Die Freigabe gilt bis zur Änderung der Konfiguration und umfasst spätere Buchungen dieser Monate. Für einen unveränderlichen Stand das erzeugte Paket separat archivieren. Zum Entziehen des Zugangs den gesamten Eintrag entfernen. Die eigenständige Rolle `advisor` verlangt mindestens eine Monatsfreigabe. Zusätzliche Felder wie `workspaces` oder `mcpOnly` sind für diese Rolle gesperrt.

### OAuth

Optional nimmt der MCP-Endpunkt signierte OAuth-Zugriffstoken eines externen Anbieters entgegen. Dazu `OB_ISSUER`, `OB_JWKS`, `OB_RESOURCE` (HTTPS-Zielgruppe), `OB_ORIGIN` und `OB_SUBJECTS` (JSON-Zuordnung von sub zu Name, Rolle und Mandant) konfigurieren. Die Scopes sind `ob:read` und `ob:draft`. Das Projekt enthält keinen eigenen Autorisierungsserver. Diese Variante ist noch nicht mit einem externen Anbieter abgenommen.

## Bank und E-Mail

Im Servermodus unter **Betrieb → Verbindungen** als Inhaber einrichten. Für externe Dienste serverseitig `OB_CONNECT_TENANT` auf die Kennung genau eines Arbeitsbereichs setzen. Beim Jahreswechsel die Zuordnung bewusst aktualisieren. Geheimnisse ausschließlich über die Serverumgebung bereitstellen. Die Containerdefinition reicht die folgenden optionalen Variablen durch.

| Dienst | Konfiguration und Grenzen |
| --- | --- |
| [Qonto Business API](https://docs.qonto.com/api-reference/business-api/transactions-statements/transactions/list-transactions) | `OB_QONTO_ACCOUNT` ist die Kontokennung und `OB_QONTO_TOKEN` ein gültiger, extern zu erneuernder OAuth-Zugriffstoken. Abruf eines Monats in der Zeitzone Europe/Berlin, abgeschlossene Euro-Umsätze, maximal 2.000 neue Zeilen pro Entwurf. Die Transaktions-ID schützt vor wiederholtem Abruf. Bei parallelen Dateiimporten auf abweichende Referenzen achten. Keine Überweisungen. |
| Belegpostfach | `OB_IMAP_HOST`, `OB_IMAP_USER`, `OB_IMAP_PASS`, `OB_IMAP_SENDERS` (zugelassene Absenderadressen, durch Komma getrennt) und optional `OB_IMAP_LIMIT_MB` (Standard 100 MB für alle gespeicherten Base64-Anhänge der Firma), optional `OB_IMAP_FOLDER` mit Standard INBOX. TLS auf Port 993. `OB_MAIL_INTERVAL` von 5 bis 1440 aktiviert den Abruf im Minutentakt, sonst nur manuell. Nur einen getrennten, vorab geprüften Posteingang anbinden. Der Absenderfilter prüft allein die From-Adresse. Die Identität muss der eigene Maildienst prüfen. Unpassende Anhänge verbleiben im Postfach. Das Erreichen der Grenze stoppt die Übernahme des Stapels. Fehler automatischer Abrufe erscheinen als `imap-failed` im Dienstprotokoll. Pro Lauf werden die jüngsten 25 Nachrichten bis 7 MB gelesen, maximal 10 neue PDF-, JPEG-, PNG- oder Rechnungs-XML-Anhänge bis 5 MB je Datei (XML bis 1 MB) und insgesamt 7 MB Base64 übernommen. Bei hohem Eingang ältere Nachrichten separat prüfen. Die Nachrichten bleiben unverändert. Die Dateisignatur ersetzt keine Schadsoftwareprüfung. |
| E-Mail-Versand | `OB_SMTP_HOST`, `OB_SMTP_USER`, `OB_SMTP_PASS`, `OB_SMTP_FROM`, optional `OB_SMTP_PORT` für TLS auf 465 oder STARTTLS auf 587. Getrennte Vorlagen für Angebote und Rechnungen. Gespeicherten Text und Empfänger prüfen und den Versand ausdrücklich bestätigen. Empfänger ist die Adresse des zugehörigen aktiven Kundenkontakts. Das Protokoll dokumentiert den Auftrag und die Rückmeldung des Mailservers. Bei unklarem Status vor einem erneuten Versand den Postausgang prüfen. |

### Rechnungen auf dem privaten Server abrufen

Mit `OB_CONNECT_TENANT` wählst du das Firmenjahr. Unter **Betrieb → Verbindungen** kannst du die Quellen einzeln abrufen. `OB_MAIL_INTERVAL` aktiviert die eingerichteten Quellen auch im Hintergrund. Prüfe die Ergebnisse unter **Belege**. Der Server übernimmt die unterstützten Originale direkt ins Archiv. Du entscheidest über die Freigabe der Verbindlichkeit.

- Setze zusätzlich zu den IMAP-Einstellungen `OB_IMAP_SINCE=2026-01-01` für einen fortlaufenden Abruf ab dem angegebenen Datum. Dann gelten bis zu 40 Nachrichten je Durchlauf und 12 MB je Nachricht. Ohne Startdatum bleibt die Begrenzung auf die jüngsten 25 Nachrichten bestehen.
- Optional kannst du mit `OB_PAPERLESS_URL` (HTTPS-Basisadresse), `OB_PAPERLESS_TOKEN` und `OB_PAPERLESS_TAG` (numerische Tag-ID) eine vorhandene Paperless-ngx-Instanz anbinden. `OB_PAPERLESS_SINCE` grenzt das Dokumentdatum ein, standardmäßig ab dem 1. Januar des Firmenjahres. Verwende ein eigenes Konto mit eingeschränkten Leserechten. Automatische Abruffehler erscheinen als `paperless-failed`.
- Beide Quellen arbeiten unabhängig. Pro Quelle und Lauf gelten maximal zehn neue Dateien und 7 MB Base64. `OB_IMAP_LIMIT_MB` begrenzt das gesamte Belegarchiv. Der Abruffortschritt liegt im Arbeitsspeicher. Nach einem Neustart werden die Quellen erneut geprüft und vorhandene Originale anhand ihres SHA-256-Werts übersprungen.

Diese Einrichtung gibt dem privaten Server Zugang zu den Rechnungen. Für gehostete Tresore gibt es einen getrennten [lokalen Abrufdienst](RECHNUNGSEINGANG.md) mit Verschlüsselung vor dem Versand.

### Kunden- und Kanzleilinks

Kunden- und Kanzleilinks erfordern einen für die Empfänger erreichbaren Server mit passender `OB_ORIGIN`. Für externe Zugriffe HTTPS verwenden. Eine Adresse auf 127.0.0.1 ist nur lokal oder über einen eingerichteten Tunnel erreichbar. Die statische Vorschau stellt keinen Serverzugang bereit.

- **Kundenportal** gibt ein gespeichertes Angebot mit Briefpapier oder eine ausgestellte Rechnung als PDF frei. Bei einem offenen und gültigen Angebot kann der Empfänger mit Namensangabe annehmen oder ablehnen. Die Entscheidung erscheint im Angebotsverlauf. Der Link dient als Zugangsnachweis. Eine Identitätsprüfung oder qualifizierte elektronische Signatur ist nicht enthalten.
- **Kanzleizugang** gibt genau einen Monat mit EXTF-Stapel und auf Wunsch den verknüpften Originalbelegen frei. `DATEV-Zuordnung.csv` verbindet die laufende Buchungsnummer im Stapel mit Journal-, Beleg- und Stornoreferenz. Das ZIP enthält keine Verschlüsselung. Ändert sich der Buchungsstand des Monats, ist eine neue Freigabe erforderlich. Kein direkter DATEV-Cloudversand.

Links sind 1 bis 90 Tage gültig. Nur beim Erstellen ist der vollständige Link sichtbar. Wer ihn besitzt, kann auf die freigegebenen Inhalte zugreifen. Vertraulich übermitteln und bei Bedarf unter **Erteilte Freigaben** widerrufen. Der Server speichert den Token als SHA-256-Prüfsumme in `ob_links`, getrennt von den Buchhaltungsdaten. Freigaben vor dem Wiederherstellen eines Arbeitsbereichs widerrufen, da sie in der Serverdatenbank erhalten bleiben.

## Streckenberechnung

Die Datei `packages/invoices/de-postcodes.tsv` enthält je PLZ gemittelte und gerundete Ortskoordinaten aus [GeoNames Deutschland](https://download.geonames.org/export/zip/DE.zip) unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Mit `node scripts/postcodes.mjs /pfad/DE.zip` lassen sie sich neu erzeugen.

Die Funktion ist standardmäßig deaktiviert. Für einen freigegebenen Mandanten können Administratoren auf dem privaten Server `OB_GRAPHHOPPER_KEY` und `OB_GRAPHHOPPER_TENANT` setzen und den Dienst neu starten. Der Schlüssel bleibt auf dem Server. Der angemeldete Benutzer braucht mindestens Entwurfsrechte. Vor jeder Anfrage zeigt die Oberfläche beide Anschriften an. Nur nach Bestätigung übermittelt der Server sie an [GraphHopper zur Geokodierung](https://docs.graphhopper.com/openapi/geocoding/getgeocode) und fragt mit den Koordinaten die [Pkw-Route](https://docs.graphhopper.com/openapi/routing/getroute) ab. Die Funktion ist auf deutsche Anschriften beschränkt. Startadresse ist das Briefpapier, Ziel der aktuelle Kontakt oder die Angebotsanschrift. Gefundene Adressen und Strecke vor der Übernahme kontrollieren. Für reine Browser-Arbeitsbereiche steht die lokale Schätzung zur Verfügung.

## Sprachmodell

### Eigener Schlüssel in der Web-App

Unter **Finanzfragen → Eigene KI verbinden** stehen OpenAI, Mistral, Google Gemini und Anthropic Claude zur Auswahl. Die Modell-ID findest du bei deinem Anbieter. Kosten und Zugriffsrechte regelst du dort. Es gibt keinen gemeinsamen OpenBilanz-Schlüssel und keinen automatischen Wechsel des Anbieters.

Die Web-App hält die Verbindung im Arbeitsspeicher, bis du den Arbeitsbereich wechselst oder die Seite neu lädst. Im Tresor kannst du sie optional für das aktuelle Konto und Firmenjahr verschlüsselt auf diesem Gerät speichern. Die Einstellung wird weder synchronisiert noch in die Firmensicherung übernommen. Entferne sie auf jedem Gerät separat. Bei Verlust oder Verdacht auf Missbrauch widerrufe den Schlüssel beim Anbieter.

Jede Anfrage erfordert eine Bestätigung der Vorschau. Ein separater Browser-Worker sendet über HTTPS Modell-ID, Erklärungsanweisung, Titel, Zeitraum und die ausgewählten Kennzahlen direkt an den Anbieter. Der Anbieter erhält den API-Schlüssel und die üblichen Verbindungsdaten wie die IP-Adresse. Firmenname, Fragetext, Buchungstexte, Belege und Einzelposten sind kein Teil dieser Anfrage. Kennzahlen können vertraulich sein. Verwende nur ein vertrauenswürdiges Gerät und einen eingeschränkten Schlüssel. Während der Nutzung können kompromittierte Browser, Erweiterungen oder manipulierte Webversionen den Schlüssel auslesen. Einzelne Anbieter oder Organisationsrichtlinien können direkte Browseranfragen blockieren.

### Separater privater Server

Ohne Konfiguration funktioniert die lokale Analyse auch offline. Für eine zusätzliche Erklärung kann die Administration einen eigenen Dienst für genau einen Mandanten konfigurieren. Die folgenden Variablen werden beim Serverstart gelesen und sind auch in Docker Compose vorgesehen.

| Variable | Wert |
| --- | --- |
| `OB_AI_TENANT` | Kennung des freigegebenen Mandanten |
| `OB_AI_URL` | Vollständiger HTTPS-Endpunkt für Chat Completions, lokal auch HTTP über Loopback |
| `OB_AI_MODEL` | Modellbezeichnung des eigenen Dienstes |
| `OB_AI_TOKEN` | Optionaler Bearer-Schlüssel, nur auf dem Server |

Über **Mit Sprachmodell erklären** öffnest du die Vorschau. Erst nach Bestätigung sendet der Browser die Frage und die angezeigte Vorschau an den eigenen OpenBilanz-Server. Er prüft Mandant, Ziel, Revision und die aktuell berechneten Zahlen. An den konfigurierten Dienst gehen nur Modellname, Erklärungsanweisung, Berichtstitel, Zeitraum und aggregierte Kennzahlen. Fragetext, Einzeldaten, Belege und Firmennamen bleiben bei OpenBilanz. Der Dienst muss JSON mit `model` und `messages` annehmen und Klartext in `choices[0].message.content` liefern. Die Erklärung ist unverbindlich und hat keine Schreibrechte. Alle Webzugänge der freigegebenen Firma können den Dienst nach Bestätigung aufrufen. Vorab Kosten und Umgang des Anbieters mit den Daten klären.

## Tests

```sh
pnpm test
pnpm exec playwright install chromium
pnpm run browser
```

Die Postgres-Prüfung benötigt eine isolierte Testdatenbank über `DATABASE_URL`. Der bestehende Testlauf bleibt mit `npm test` im übergeordneten Projekt verfügbar.

[↑ Betriebsarten](#betriebsarten) · [Zum Handbuch](HANDBUCH.md)

## Verschlüsselung und Hosting

Der OB3-Export verschlüsselt den vollständigen V3-Arbeitsbereich auf dem Gerät. Das Format `OB3-ENC1` verwendet PBKDF2-HMAC-SHA-256 mit 600.000 Durchläufen und zufälligem 16-Byte-Salt, AES-256-GCM mit zufälligem 12-Byte-IV und 16-Byte-Tag. Die Kopfzeile wird authentifiziert. Verwende eine lange, einzigartige Passphrase und prüfe eine Sicherung durch erneutes Einlesen. Der separate JSON-Export und die Sicherung über die CLI enthalten Klartext.

Der [Tresor mit verschlüsselter Synchronisierung](HOSTING.md) ist ein getrennter Pilotdienst. Der bisherige private Server benötigt weiterhin lesbare Daten.

### Prüfung vor dem Umstieg auf Version 3.3

- Sicherungen der bisherigen Version getrennt aufbewahren. Belegdateien werden beim Laden gegen Dateityp und SHA-256 geprüft. Bei Abweichungen die lokale Rohkopie unter **Lokale Daten retten** geschützt ablegen. Die Kopie enthält lesbare Firmendaten. Die Originaldatei mit einer bekannten Sicherung vergleichen und nur einen geprüften Stand als neue Firma importieren.
- Den alten Abschluss unter **Sicherung** mit einem eigenen bestätigten Passwort als OBZ sichern. Im Jahrespaket Bearbeitungssperre, Herkunft und Festschreibung separat prüfen. Der Belegverlauf erfasst neue Zuordnungen ab 3.3. Für frühere Zuordnungen werden keine Zeitpunkte nachgetragen.
- Bleibt der Versandstatus unklar, den Postausgang und die Zustellung prüfen. Erst danach die erneute Übergabe bestätigen. Ein erfolgreicher SMTP-Aufruf ist kein Zustellnachweis.
- Die letzte Inventur ohne Folgebewegungen kann mit neuer Zählung und Begründung korrigiert werden. Frühere Werte bleiben im Verlauf erhalten.

### MCP mit lokal entschlüsseltem OB3-Export

Im Tresor unter **Verwalten → Verschlüsselte OB3-Datei sichern** ein Firmenjahr auswählen. Passwort getrennt außerhalb des Projekts in eine private Datei schreiben. Unter macOS und Linux muss sie dem aktuellen Nutzer gehören und darf für andere nicht lesbar sein, zum Beispiel mit Modus 0600. Unter Windows die Dateiberechtigungen selbst beschränken.

```toml
[mcp_servers.openbilanz_kopie]
command = "node"
args = ["/absoluter/Pfad/zu/v3/dist/mcp/index.mjs"]

[mcp_servers.openbilanz_kopie.env]
OB_MCP_OB3 = "/privat/Firma.ob3"
OB_MCP_PASSWORD_FILE = "/privat/passwort"
```

Der lokale Prozess entschlüsselt beim Start eine ausgewählte Kopie bis 256 MiB. Bei gesetztem `OB_MCP_WRITE` verweigert er den Start. Für neue Daten die Datei ersetzen und MCP neu starten. Der Hostingdienst erhält weder das Dateipasswort noch einen Zugang zur MCP-Sitzung. Abfrageergebnisse gehen an den gewählten MCP-Client und gegebenenfalls seinen KI-Dienst. Nur für ausdrücklich freigegebene Daten einsetzen.

## Externe Prüfung und Freigabe

Der E-Bilanz-Export unterstützt ausgewählte Einzelabschlüsse von GmbH, UG und gGmbH in der Kerntaxonomie. Prüfe für jeden Fall, ob zusätzliche Berichtsteile, abweichende steuerliche Werte, besondere Geschäftsbetriebe oder eine Spezialtaxonomie erforderlich sind. Die lokale Vorprüfung erteilt keine Versandfreigabe. Browser und Server laden kein ERiC und versenden keine Steuerdaten. Für die Entwicklung gibt es ein separates lokales Prüfskript.

### Lokale ERiC-Probe für die Entwicklung

Arbeite im Verzeichnis `v3/` mit Node.js 22, pnpm und Python 3 auf Linux oder macOS. `pnpm run test:eric prepare` erzeugt synthetische Beispiele durch den regulären V3-Export und ergänzt Gegenproben mit fehlendem Ort und widersprüchlichem Stichtag. Dieser Schritt benötigt kein SDK und wertet keine ERiC-Regeln aus.

Für den nativen Lauf benötigst du das selbst bezogene, signaturgeprüfte [ERiC-Entwicklerpaket](https://www.elster.de/eportal/infoseite/entwickler) passend zu Plattform und Prozessor. Verwende eine isolierte Umgebung ohne Netzwerkzugriff. Verweise mit `OB_ERIC_LIB` auf das absolute `lib`-Verzeichnis samt Unterordner `plugins`. Unter Linux nimm dieses Verzeichnis vor dem Programmstart in `LD_LIBRARY_PATH` auf. Nutze nur freigegebene Bibliotheken und bewahre Originalpaket und Hersteller-ID außerhalb des Projekt- und Webverzeichnisses auf.

| Aufruf | Aussage |
|---|---|
| `pnpm run test:eric system` | Lädt das Originalpaket, prüft System und Hilfsfunktionen mit gültigen und fehlerhaften Eingaben und meldet die vorhandenen Bilanzmodule. |
| `pnpm run test:eric 6.9` | Prüft die synthetischen ELSTER-Datensätze der Taxonomie 6.9 mit dem zugehörigen Modul. |
| `pnpm run test:eric 6.10` | Erfordert zusätzlich ein Paket, das das Modul für 6.10 tatsächlich enthält. |

Für die beiden Bilanzläufe setze `OB_ERIC_ID_FILE` auf eine nur lokal lesbare Datei mit der fünfstelligen, für das Produkt zugeteilten Hersteller-ID. Die Entwickleranmeldung ersetzt diese ID auch bei Testfällen nicht. Siehe ERiC-Entwicklerhandbuch 43.5.4.0, Abschnitt 6.5.3. Das Skript benötigt weder Passwörter noch Zertifikate. Es fordert ausschließlich Validierung und Hinweisprüfung an. Es gibt Fallnamen, Rückgabecodes und Regelnummern aus und verwirft die temporären ERiC-Protokolle. Ein fehlendes Modul, eine fehlende ID, unerwartete Hinweise und abweichende Negativkontrollen beenden den Lauf mit Fehlerstatus. Dokumentiere auch abgebrochene Läufe. Ein erfolgreicher Lauf umfasst nur die geprüften Beispiele und die eingesetzte Bibliotheksversion.

Für die lokale Empfängerliste lade den aktuellen [GemFA-XML-Export des BZSt](https://www.bzst.de/DE/Service/Behoerdenwegweiser/Finanzamtsuche/finanzamtsuche.html) herunter. `python3 scripts/eric-check.py offices < gemfa.zip > empfaenger-neu.ts` prüft die Nummern mit der geladenen Bibliothek. Vergleiche das Ergebnis mit `packages/accounting/tax-offices.ts` und kläre Änderungen vor Übernahme. Verwende für die Ausgabe einen freien Dateipfad.

### Prüfablauf je Programmstand

1. Halte Programmstand, Abhängigkeiten, Betriebsart, Testfälle, erwartete Ergebnisse und Prüfer fest. Verwende isolierte Testdaten und eine eigene Testdatenbank. Prüfe beide [amtlichen Taxonomiepakete](https://www.esteuer.de/). Im Ordner `v3/` erzeugt `python3 scripts/fiscal-fields.py` aus beiden Paketen die Liste der berücksichtigten Mussfelder und Summenbeziehungen. Prüfe Abweichungen zur ausgelieferten Datei.
2. Führe `pnpm run test:steuerrecht`, die vollständige Testsuite mit `pnpm test`, `pnpm run bundle`, `ARELLE=1 ARELLE610=1 pnpm run browser` und für den Tresor `pnpm run test:vault` aus. Vergleiche Kontrollsummen, Kontenzuordnung, Ergebnis nach Überleitung, Betriebsvermögensvergleich und Anlagenspiegel mit einer unabhängigen Berechnung. Prüfe auch unzulässige Eingaben und Abbrüche. Ergänze für jeden reproduzierbaren Fehler einen Test und wiederhole den Lauf nach der Korrektur.
3. Beziehe das Originalpaket über den [ELSTER-Entwicklerzugang](https://www.elster.de/eportal/infoseite/entwickler). Prüfe Hersteller-ID, freigeschaltete Datenarten, Plattform, Version, Testmerker und das zugehörige Handbuch. Halte Pakete, Schlüssel, Zertifikate und vertrauliche Protokolle außerhalb des öffentlichen Repositorys. Prüfe die Instanz samt ELSTER-Header offline mit ERiC. Gleiche die Fehlercodes aus Positiv- und Negativfällen mit Teil B des jeweiligen technischen Leitfadens ab. Dokumentiere anschließend einen ausdrücklich autorisierten Testversand mit synthetischen Daten und Serverantwort. Für eine externe Abgabelösung muss der Import in der konkreten Zielsoftware inklusive Ergänzungen und Prüfprotokoll nachgewiesen sein.
4. Archiviere für den Anwendungsbereich von [§ 87c AO](https://www.gesetze-im-internet.de/ao_1977/__87c.html) das Protokoll des letzten Testlaufs und die Programmauflistung für fünf Jahre. Die Frist beginnt mit Ablauf des Kalenderjahres der ersten Produktivfreigabe. Bei Änderungen beginnt sie frühestens mit Ablauf des Kalenderjahres der ersten Produktivfreigabe dieser Änderung. Prüfe vor produktiver Freigabe und nach jeder für den produktiven Einsatz freigegebenen Änderung. Halte Funktionsgrenzen, Abweichungen und die Entscheidung zur Freigabe fest.

### Prüfung der Buchführung im Betrieb

Für eine technische Gegenprobe im Ordner `v3/` führe `pnpm run test:gobd` mit Node.js 22, pnpm und Python 3 aus. Setze `DATABASE_URL` für die Serverfälle ausschließlich auf eine frische, isolierte PostgreSQL-Testdatenbank. Prüfe das Laufprotokoll auf ausgelassene Tests. Der vollständige Lauf mit `pnpm test` und die Browserproben gehören zusätzlich zur Freigabe.

Die [Arbeitsvorlage zur Verfahrensdokumentation](VERFAHRENSDOKUMENTATION.md) enthält Kontrollpunkte, einen Wiederanlaufplan und einen technischen Abgleich für den GoBD-Prüfungsexport. Halte den eingerichteten Stand und jede Freigabe mit Datum und verantwortlicher Person fest.

- Halte die tatsächlichen Abläufe, Verantwortlichen, Berechtigungen und Kontrollen je Betriebsart mit Datum und Versionshistorie fest. Dokumentiere Erfassung, Korrektur, Abstimmung, Umgang mit fehlenden Originalen, Aufbewahrung, Löschsperren, Datensicherung und einen erfolgreichen Wiederherstellungstest.
- Verfolge Eingangsrechnung, Ausgangsrechnung und Storno in beide Richtungen zwischen Original, Journal, Steuerposition und Abschluss. Prüfe Monatssperren und vergleiche Nachweise mit getrennt aufbewahrten Referenzen. Ergänze Protokollauszüge und fehlende Originale aus den Vorsystemen.
- Erprobe den unmittelbaren Lesezugriff, die mittelbare Auswertung und die maschinelle Datenüberlassung jeweils mit begrenzten Berechtigungen. Kontrolliere Mandanten- und Zeitraumgrenzen, Import in die Zielsoftware, Zeilenzahlen, Datentypen, Verknüpfungen und Summen. Die lokale Prüfung der DTD und Hashwerte deckt den Fremdimport nicht ab.

Die [GoBD](https://ao.bundesfinanzministerium.de/ao/2026/Anhaenge/BMF-Schreiben-und-gleichlautende-Laendererlasse/Anhang-33/inhalt.html) beziehen sich auf das gesamte Verfahren. Eine technische Prüfung von Beispieldaten allein kann die Ordnungsmäßigkeit des konkreten Betriebs nicht belegen.
