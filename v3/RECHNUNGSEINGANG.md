# Rechnungen empfangen

**Ein IMAP-Postfach reicht aus.** Paperless-ngx ist eine optionale Quelle für Betriebe, die dort bereits Dokumente ablegen.

| Wo arbeitest du? | So kommen die Belege an |
| --- | --- |
| [Lokal im Browser](https://openbilanz.de/app/) oder im lokalen Tresor | Eine E-Mail als EML speichern oder die Rechnung direkt auswählen. Das funktioniert auch ohne Postfachzugang. |
| [Gehosteter Tresor](#abrufdienst-für-den-gehosteten-tresor) | Ein Dienst auf deinem Rechner, Server oder NAS holt die Belege und verschlüsselt sie vor dem Versand. Der Browser darf dabei geschlossen sein. |
| [Eigener Buchhaltungsserver](BETRIEB.md#bank-und-e-mail) | Der Server ruft IMAP und auf Wunsch Paperless direkt ab. Er hat Zugriff auf die Zugangsdaten und Dokumente. |

> Prüfe die Zuordnung zum richtigen Firmenjahr beim ersten Abruf mit einer Beispielrechnung. Der neue Abrufdienst hat noch keine unabhängige Sicherheitsprüfung durchlaufen.

## Erst eine Rechnung testen

1. Öffne das passende Firmenjahr und gehe zu **Belege → Rechnungseingang → Eingang öffnen**.
2. Wähle eine EML-Datei, ein PDF, ein JPEG, ein PNG oder eine XML-Rechnung. Im gehosteten Tresor kannst du auch eine Sendung **entschlüsseln**. Bei mehreren Anhängen entscheidest du einzeln über die Übernahme.
3. Vergleiche unter **Original prüfen** die Angaben mit der Rechnung. Kontrolliere besonders Lieferant, Rechnungsnummer, Fälligkeit, Währung und Anzahlungen. **Als Beleg übernehmen** speichert das Original im Archiv. Eine identische Datei wird am SHA-256-Wert erkannt. Anders erzeugte Dateien mit derselben Rechnung können trotzdem doppelt vorliegen.
4. Wähle den Beleg im Archiv und öffne **Eingangsrechnung vorbereiten**. Ergänze fehlende Felder. Bei 119 € Gesamtbetrag und 10 € Anzahlung bleiben beispielsweise 109 € offen. Reiche den offenen Betrag zur Prüfung ein.
5. Prüfe den Entwurf im **Posteingang**. Nach der Freigabe lässt sich das Original bei der Verbindlichkeit öffnen. Der Jahresprüfungsexport enthält es auch vor der Zahlung. Buchung und Zahlung bleiben gesonderte Schritte.

Die Erkennung unterstützt unter anderem UBL, CII und eingebettete XML in geeigneten ZUGFeRD-PDFs. Die erkannten Angaben sind Vorschläge. Gutschriften, Fremdwährungen und abweichende Dokumenttypen separat prüfen. Ein Dateitypcheck ersetzt weder eine vollständige E-Rechnungsvalidierung noch eine Schadsoftwareprüfung.

### Original und Textaufbewahrung

Der Eingang übernimmt unterstützte Anhänge. Bewahre steuerlich erhebliche Nachrichteninhalte, zusätzliche Anlagen und die benötigten Originale mit ihrem Bezug zum Vorgang auf. Für die Ablage bereinigt der Eingang Sonderzeichen, kürzt den Dateistamm auf höchstens 120 Zeichen und wählt die Endung nach dem erkannten Typ. Neue Eingänge erhalten zusätzlich den verfügbaren Quelldateinamen ohne Verzeichnispfad, sofern er höchstens 1.024 Zeichen lang ist und keine Steuerzeichen enthält. Fehlt bei Paperless der Dateiname, dient der Titel als Ersatz. Bei E-Mail-Anhängen ohne Namen kann der Platzhalter „Beleg“ erscheinen. Dateibytes und SHA-256 beziehen sich auf das übernommene Original.

Die Texterkennung liefert eine Ausfüll- und Suchhilfe von höchstens 20.000 Zeichen. Die lokale PDF-Erkennung berücksichtigt bis zu acht Seiten und wendet OCR auf eine erste Seite ohne Text an. Bereits mitgelieferter Text aus Paperless kann gekürzt sein. Bei elektronischen Rechnungen können ausgewählte Rechnungsfelder an die Stelle des Suchtexts treten. **Text erkennen** im Formular einer bereits gespeicherten Rechnung trägt die Angaben nur dort ein.

Für einen geprüften oder korrigierten Volltext unter **Belege → Vollständigen Belegtext prüfen** den vollständigen Inhalt mit sämtlichen Seiten abgleichen und die Fassung bestätigen. Jede Fassung bleibt erhalten und ist zusammen mit dem ausgewählten Beleg im GoBD-Prüfungsexport enthalten. Für mehr als 1.000.000 Zeichen und für anderweitig archivierte OCR-Daten die vollständigen Dateien getrennt mit ihrem Belegbezug erhalten und auf Anforderung bereitstellen.

## Abrufdienst für den gehosteten Tresor

### 1. Ziel und Quellen festlegen

Öffne als Inhaber im gewünschten Firmenjahr **Belege → Eingang öffnen → IMAP einrichten · Paperless-ngx optional**.

- Gib den IMAP-Server, den Benutzernamen, den Ordner, das Startdatum und die erlaubten Absender an. Trenne mehrere Adressen mit Kommas. Die Absenderliste vergleicht das From-Feld. Die Prüfung der Absenderidentität und Spamfilter gehören in den Maildienst. Erlaube alle Absender nur in einem vorgefilterten Rechnungsordner.
- Lade über **Quellendatei herunterladen** die Datei `quellen.json`. Sie enthält Einstellungen und persönliche Angaben wie E-Mail-Adressen. Passwörter und API-Token bleiben auf dem Gerät mit dem Abrufdienst.
- Wähle **Dienst koppeln und Zieldatei laden**. `ziel.json` ist vertraulich. Sie berechtigt zur Zustellung an genau dieses Firmenjahr. Sie erlaubt weder Lesen noch Freigeben. Bewahre beide Dateien geschützt auf und entferne zusätzliche Downloadkopien.
- Bei einer IP-Beschränkung muss der Abrufdienst das Kundensystem von einer erlaubten Adresse erreichen. Die Kopplung verwendet die eigentliche Kundensubdomain. Weiterleitungen werden abgelehnt.

### 2. Dienst vorbereiten

Verwende den Quellcode aus diesem Repository mit Node.js ab 22.16 und pnpm 10. Führe die Befehle im Verzeichnis `v3` aus.

```sh
pnpm install --frozen-lockfile
pnpm run bundle
node -e "require('node:fs').mkdirSync('.runtime/intake',{recursive:true,mode:0o700})"
```

Lege `quellen.json`, `ziel.json` und eine selbst erstellte Datei `.env` in `.runtime/intake/` ab. Verwende einen geschützten Editor für die Zugangsdaten. Beschränke die Leserechte auf das Dienstkonto. Schicke keine Schlüssel oder Konfigurationsdateien an den Support.

Für den IMAP-Abruf genügt diese Zeile in `.env` mit deinem eigenen App-Passwort, sofern der Anbieter es unterstützt.

```dotenv
OB_IMAP_PASS='HIER_LOKAL_ERSETZEN'
```

Beispiel für `quellen.json` mit einem einzelnen Postfach, TLS auf Port 993 und Abruf alle 15 Minuten.

```json
{
  "minutes": 15,
  "sources": [
    {
      "type": "imap",
      "host": "imap.example.org",
      "user": "rechnung@example.org",
      "folder": "INBOX",
      "since": "2026-01-01",
      "senders": ["rechnung@lieferant.example"],
      "passwordEnv": "OB_IMAP_PASS",
      "archive": false
    }
  ]
}
```

Für mehrere Postfächer kannst du bis zu 25 Quellen in `sources` eintragen. Verwende je Konto einen eigenen Variablennamen mit dem Präfix `OB_`. Das Intervall liegt zwischen 5 und 1440 Minuten. Eine Konfiguration gilt für **eine Firma und ein Geschäftsjahr**. Das Startdatum hat keine obere Grenze. Prüfe beim Jahreswechsel Ordner, Zuordnung und Kopplung. Betreibe getrennte Dienstinstanzen mit eigenen Konfigurations- und Statusverzeichnissen für verschiedene Ziele.

### 3. Prüfen und starten

Wähle eine der beiden Varianten. `--check` prüft die Kopplung und die Verbindung zu den Quellen ohne Zustellung. `--once` verarbeitet einen Durchlauf. Ohne Option läuft der Dienst, bis du ihn beendest.

**Direkt auf Windows, macOS oder Linux**

```sh
node --env-file=.runtime/intake/.env dist/intake/index.mjs --check
node --env-file=.runtime/intake/.env dist/intake/index.mjs --once
node --env-file=.runtime/intake/.env dist/intake/index.mjs
```

**Docker Compose auf einem dauerhaft laufenden Gerät**

```sh
docker compose -p ob-eingang -f docker/intake.yaml build
docker compose -p ob-eingang -f docker/intake.yaml run --rm rechnungseingang --check
docker compose -p ob-eingang -f docker/intake.yaml run --rm rechnungseingang --once
docker compose -p ob-eingang -f docker/intake.yaml up -d
docker compose -p ob-eingang -f docker/intake.yaml logs --tail 30
```

Der Container läuft ohne Root-Rechte. UID 1000 braucht Leserechte für die JSON-Dateien sowie Zugriff auf das Verzeichnis. Verwende unter Linux bei Bedarf gezielte Zugriffsrechte für diese UID. Für jede weitere Firma brauchst du einen eigenen Konfigurationsordner und einen eigenen Compose-Projektnamen. Der Fortschritt liegt im Volume `fortschritt`. Betreibe pro Ziel nur einen Abrufdienst.

### Optionales OAuth für IMAP

Statt `passwordEnv` kannst du `"accessTokenEnv": "OB_IMAP_ACCESS"` verwenden, wenn du den Zugriffstoken extern aktualisierst und den Dienst neu startest. Für eine automatische Erneuerung ersetze `passwordEnv` durch ein Feld `oauth` mit folgendem Wert.

```json
{
  "provider": "microsoft",
  "clientId": "DEINE-CLIENT-ID",
  "tenant": "common",
  "refreshEnv": "OB_IMAP_REFRESH"
}
```

Der erste OAuth-Login und die Freigabe für IMAP erfolgen extern beim Anbieter. Hinterlege den erhaltenen Refresh-Token lokal als `OB_IMAP_REFRESH`. Falls die Anwendung ein Client-Secret verlangt, ergänze im Objekt `"clientSecretEnv": "OB_IMAP_CLIENT_SECRET"` und hinterlege den Wert lokal. Unterstützt sind [Microsoft](https://learn.microsoft.com/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth) mit `outlook.office365.com` und Google mit `provider` gleich `google` und `imap.gmail.com`. Bei Google entfällt `tenant`. Auch ein Verbindungstest kann den lokal gespeicherten Refresh-Token erneuern.

### Optionales Paperless-ngx

Hast du schon ein Archiv, kannst du **Vorhandenes Paperless-ngx anbinden** aktivieren und bei Bedarf IMAP abwählen. Der Dienst liest die [Paperless-ngx REST-API](https://docs.paperless-ngx.com/api/) mit einem eigenen Benutzer. Beschränke dessen Leserechte auf die vorgesehenen Dokumente. Verwende je Firma einen getrennten Tag. Der Tag allein ist keine Zugriffskontrolle.

Trage die HTTPS-Basisadresse ohne `/api`, die numerische Tag-ID und das Startdatum ein. Ergänze `OB_PAPERLESS_TOKEN` in der lokalen `.env`. Beispiel für einen Eintrag in `sources` mit Tag 17.

```json
{
  "type": "paperless",
  "url": "https://archiv.example.org",
  "tag": 17,
  "since": "2026-01-01",
  "tokenEnv": "OB_PAPERLESS_TOKEN"
}
```

Das Datum bezieht sich auf das Dokumentdatum in Paperless. Pro Durchlauf liest der Dienst eine Seite mit bis zu 15 Dokumenten und prüft nach dem Download erneut Tag und Änderungsstand. Er übernimmt unterstützte Originale mit Dokumentnummer, Titel und verfügbarem OCR-Text. Er ändert weder Dokumente noch Tags. Überprüfe beim ersten Abruf, ob deine Version die verwendeten Filter unterstützt.

## Betrieb und Grenzen

- Der Dienst öffnet IMAP-Ordner schreibgeschützt. Er berücksichtigt auch gelesene Nachrichten ab dem Startdatum, bis zu 40 pro Quelle und Lauf. Er löscht und verschiebt keine Nachrichten und folgt keinen Downloadlinks aus E-Mails.
- EML bis 12 MB, PDF, JPEG und PNG bis 5 MB je Datei, XML in UTF-8 bis 1 MB. Prüfe übersprungene Dateien und das Dienstprotokoll. Einzelne fehlerhafte Nachrichten können den Fortschritt dieser Quelle anhalten.
- Im Hosting werden Anhänge und ihre Herkunft vor dem Versand verschlüsselt. Der Betreiber sieht unter anderem das Ziel, Zeitpunkt, Größe und Anzahl der Zustellungen. Maximal 100 offene Sendungen je Firmenjahr und insgesamt 100 MB für die Warteschlangen eines Kunden. Die Warteschlange zählt zum Speicherlimit. Bei vollem Eingang erst Sendungen prüfen und übernehmen oder verwerfen.
- Der Fortschritt liegt lokal in `.runtime/intake/status` oder dem Docker-Volume. `OB_INTAKE_DIR` und `OB_INTAKE_STATE` erlauben getrennte Pfade. Erneuerte OAuth-Token und bei `archive: true` zusätzliche Originalmails mit passenden Anhängen liegen dort **unverschlüsselt**. Schütze Datenträger und Sicherungen entsprechend. Die Originalmail wird standardmäßig nur im Postfach aufbewahrt.
- **Verwerfen** entfernt nur die zustellbare Kopie. Dieselbe Datei wird mit unverändertem Fortschritt nicht erneut zugestellt. Bei Bedarf das Original manuell importieren. Ausstehende Sendungen vor einer Sicherung oder einem Umzug übernehmen. Die Firmenjahresdatei enthält nur bereits übernommene Belege.
- **Zugang widerrufen** sperrt weitere Zustellungen. Bereits eingegangene Sendungen bleiben zur Prüfung erhalten. Beende den Dienst, leere den Eingang und kopple bei Bedarf neu. Bei verlorenem Gerät zusätzlich die Zugangsdaten bei den Quellen widerrufen.
