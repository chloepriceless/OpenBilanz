# OpenBilanz – Zentrale Konfiguration

Die Konfiguration steuert ausschließlich OpenBilanz. Sie ist unabhängig von Mandanten, externen Anwendungen und Integrationsszenarien; mandantenspezifische Stammdaten bleiben getrennt gespeichert.

Basis: OpenBilanz 2.21.0. Der Self-Hosting-Modus benötigt weiterhin Node.js >= 18, keinen Docker und für diese Erweiterungen kein `npm install`. Python/Arelle und die bisherigen optionalen Komponenten werden separat installiert.

## Start

`config/reference.conf` enthält die Standardwerte. Kopiere `config/openbilanz.conf.example` nach `config/openbilanz.conf` und trage nur die gewünschten Abweichungen ein. Die lokale Konfigurationsdatei ist in `.gitignore` eingetragen. Niemals API-Geheimnisse einchecken. Starte im Projektordner:

```bash
sh start.sh
# oder unter Windows direkt:
node server.js
# alternative lokale Konfigurationsdatei:
node server.js --config "D:/config/ob.conf"
```

Die Priorität ist Standardwerte < lokale Datei < vorhandene Umgebungsvariablen < explizite `--set 'schlüssel = wert'`-Argumente. `--config` ersetzt den Pfad der lokalen Datei. Die Konfiguration wird beim Start validiert und einmal geladen. Neustart erforderlich. Unbekannte Schlüssel, unzulässige Typen und Grenzwerte führen zu einem Startfehler. Pfade für Daten und Taxonomie werden relativ zum Projektordner aufgelöst. Python wird als Programmname oder absoluter Pfad verwendet. Unter Windows Pfade bevorzugt mit `/` schreiben.

**HOCON-Teilumfang:** Unterstützt werden Punktpfade, verschachtelte Objekte, skalare Werte (Strings, Zahlen, Boolean, null), `=` bzw. `:`, Kommentare (`#`, `//`) und optionale Kommas. Kein vollständiger HOCON-Parser: `include`, `${...}`-Substitutionen, Arrays und String-Konkatenation sind nicht implementiert. Die ursprünglich geplante externe Bibliothek konnte im Entwicklungscontainer nicht installiert werden (npm-Registry nicht erreichbar). Der bewusst begrenzte Parser ist in `lib/config.js` gekapselt und getestet. Die Beispieldateien benötigen keine nicht unterstützte Syntax.

## Parameter

| Schlüssel | Standard | Bedeutung |
|---|---|---|
| `server.host` | `127.0.0.1` | Nur lokal lauschen |
| `server.port` | `3000` | HTTP-Port |
| `server.unsafe-network` | `false` | Unsicheren Netzwerkbetrieb freigeben (nicht empfohlen) |
| `storage.data-directory` | `./data` | Mandanten- und Buchhaltungsdaten |
| `python.executable` | `null` | Automatisch `python` unter Windows, sonst `python3` |
| `ebilanz.taxonomy.directory` | `./taxonomie` | Verzeichnis mit Taxonomie-ZIP |
| `ebilanz.taxonomy.package` | `null` | Bestimmtes Taxonomie-ZIP (optional) |
| `ebilanz.validation.enabled` | `true` | Arelle-Validierung aktivieren |
| `ebilanz.validation.timeout-seconds` | `240` | Timeout für Arelle |
| `datev.import.encoding` | `utf-8` | Vorauswahl des DATEV-Zeichensatzes |
| `features.booking-search` | `true` | Buchung suchen und kopieren |
| `features.booking-templates` | `true` | Buchungsvorlagen, Vorlagenauswahl und Hinweise auf fällige wiederkehrende Buchungen |
| `features.receipt-number` | `true` | Belegnummer in Erfassung, Import, Journal, Berichten, Exporten und externer API |
| `features.receipt-position` | `true` | Belegposition in denselben Bereichen; nur wirksam bei aktivierter Belegnummer |
| `features.journal-print` | `true` | Journal als PDF |
| `features.accounts-print` | `true` | Sachkonten als PDF |
| `features.light-blue-buttons` | `false` | Normale helle Buttons mit dem hellblauen Hinweis-Hintergrund darstellen |
| `features.bulk-delete-bookings` | `false` | Sammellöschung aller einzeln löschbaren Buchungen des aktuellen Abschlusses |
| `features.light-pink-buttons` | `false` | Hellpinker Hintergrund für rot beschriftete/destruktive Buttons |
| `features.persistent-context` | `false` | Letzten Navigationskontext nach Serverneustart oder Browser-Refresh wiederherstellen (Self-Hosting) |
| `booking-search.max-results` | `10` | Maximale Trefferanzahl (1–10000) |
| `api.enabled` | `false` | Externe Buchungs-API aktivieren |
| `api.token` | `null` | Zufälliges Bearer-Geheimnis (mindestens 24 Zeichen, wenn API aktiv) |

Umgebungsvariablen: `PORT`, `HOST`, `OPENBILANZ_UNSAFE_NETWORK`, `EBILANZ_TAXONOMIE`, `OPENBILANZ_API_TOKEN`. `/api/config` liefert ausschließlich die nicht geheimen UI-Parameter. Der Website-/IndexedDB-Modus verwendet die eingebauten Standardwerte (kein HOCON-Dateizugriff im Browser und keine externe API).

Beispiel für eine lokale Installation:

```hocon
python.executable = "D:/develop/Python_3.11.2/python.exe"
datev.import.encoding = "utf-8"
# Für ANSI-Dateien alternativ: "windows-1252"
booking-search.max-results = 10
features {
  booking-search = true
  booking-templates = true
  receipt-number = true
  receipt-position = true
  journal-print = true
  accounts-print = true
  light-blue-buttons = false
  bulk-delete-bookings = false
  light-pink-buttons = false
  persistent-context = false
}
api.enabled = true
# api.token = "eigenes mindestens 24 Zeichen langes zufälliges Geheimnis"
```

API-Token z.B. mit `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` erzeugen und lokal eintragen. 

### Optionale Sammellöschung und Button-Farbe

```hocon
features.bulk-delete-bookings = true
features.light-pink-buttons = true
```

Beide Schalter sind unabhängig und standardmäßig `false`. Die Sammellöschung zeigt rechts neben „Salden in Bilanz/GuV übernehmen“ den Button „Alle löschbaren Buchungen löschen“, sofern wenigstens eine Buchung einzeln löschbar ist. Nach Bestätigung werden ausschließlich nicht festgeschriebene Buchungen des aktuell bearbeiteten Abschlusses entfernt. Bei Abbruch bleibt alles unverändert; eine entfernte offene Stornobuchung hebt die Storno-Markierung ihres Originals auf, sofern keine andere Gegenbuchung verbleibt. Die Änderung wird einmal gespeichert und im Änderungsprotokoll mit Anzahl vermerkt. Bilanz und GuV werden nicht automatisch neu übernommen. Die Einzellöschung bleibt unabhängig vom Feature verfügbar.

Die optionale Farbe `#fff5f8` gilt anwendungsweit für `.btn-gefahr` und `.btn-warn` (auch die kompakten Löschaktionen in der Rechnungsverwaltung). Der rote Text bleibt bzw. wird bei Warnaktionen gesetzt. Die Farbe ist unabhängig von `features.light-blue-buttons`; normale und primäre Buttons bleiben von der Pink-Option unberührt. Website-Modus verwendet die eingebauten Standardwerte (beide aus). Nach einer Konfigurationsänderung Server neu starten und Browser neu laden.

### Optionaler persistenter Navigationskontext

```hocon
features.persistent-context = true
```

Im Self-Hosting-Modus speichert OpenBilanz den letzten Navigationskontext in `navigation-context.json` unter `storage.data-directory` (Standard: `data/`). Die Datei enthält ausschließlich `mandantId`, `abschlussId` (ggf. `null`) und `view`. Sie ist eine instanzweite Bedienpräferenz, keine Buchhaltung oder Sicherung. Ein gültiger Kontext wird nach einem Serverneustart oder Neuladen des Browsers wiederhergestellt. Bei fehlender, nicht lesbarer, ungültig kodierter oder syntaktisch bzw. semantisch ungültiger Datei wird stets die Startseite ohne geöffneten Abschluss angezeigt. Auch unbekannte oder fehlende Felder, ein nicht mehr vorhandener Mandant/Abschluss, eine unbekannte Seite und ein unzulässiger Bereich für die Abschlussart führen zur Startseite. Ein noch gültiger Mandant bleibt bei einem nicht mehr gültigen Abschluss ausgewählt; andernfalls wird Standard bzw. der erste vorhandene Mandant gewählt. Der Startseiten-Kontext wird anschließend gespeichert, sofern möglich. Bei deaktiviertem Feature bleibt die Datei unverändert, das bisherige Startverhalten erhalten. Website-/IndexedDB-Modus: nicht verfügbar. Bei mehreren Browsern gilt der zuletzt gespeicherte Kontext der Instanz. Nicht Bestandteil von `.obz`-Buchhaltungsdaten.

### Optionale Buchungsvorlagen

`features.booking-templates = false` blendet den gesamten Bereich „Buchungsvorlagen“, das Vorlage-Dropdown in „Buchung erfassen“ und Hinweise auf fällige wiederkehrende Buchungen samt Übernahmeaktionen aus. Vorlagen können dann nicht über die Buchhaltungsoberfläche angelegt, gelöscht oder angewendet werden. Vorhandene Vorlagen und deren Wiederholungsdaten bleiben in den Mandantenstammdaten (`eigeneVorlagen`) und vollständigen Sicherungen erhalten. Die unabhängige Buchungssuche und Kontenvorlagen für eigene Konten sind davon nicht betroffen. Nach einer Änderung der lokalen HOCON-Datei Server neu starten und Browser neu laden.

### Optionale Belegnummer und Belegposition

```hocon
features {
  receipt-number = false
  receipt-position = false
}
```

| Belegnummer | Belegposition | Effektive Anzeige |
|---|---|---|
| `false` | `false` | keine Belegnummer/-position |
| `false` | `true` | keine Belegnummer/-position (Position effektiv deaktiviert) |
| `true` | `false` | nur Belegnummer |
| `true` | `true` | Belegnummer und Position |

Die Konfiguration wirkt gemeinsam auf Eingabefelder, DATEV-Importvorschau, Buchungsjournal, PDF-Berichte, Journal-CSV/JSON, GDPdU (CSV und index.xml), Steuerberaterpaket, DATEV-Export und die externe Buchungs-API. Nicht aktive Spalten/JSON-Eigenschaften entfallen; bei DATEV bleibt das feste EXTF-Schema erhalten, Belegfeld 1 bleibt bei abgeschalteter Belegnummer leer und ein Positionspräfix wird nur bei wirksamer Position erzeugt. Bei deaktivierter Position wird ein im importierten Text vorhandenes Präfix nicht zerlegt, sondern bleibt normaler Buchungstext. Externe API-Anfragen mit nichtleeren deaktivierten Feldern werden mit HTTP 400 abgelehnt; leere deaktivierte Felder werden ignoriert. Alte Werte werden weder gelöscht noch überschrieben. Interne Persistenz, vollständige Sicherungen, Prüfkette und die unabhängige Belegdatei-/Hash-Funktion bleiben unverändert. Auch Stornos können die historischen Referenzen für die Nachvollziehbarkeit intern behalten. Vor einer vollständigen steuerlichen Datenüberlassung ggf. beide Schalter wieder aktivieren; GDPdU warnt bei vorhandenen, ausgeblendeten Angaben. Nach Änderung Server neu starten und Browser neu laden.

Sicherung: lokales Datenverzeichnis und lokale Konfiguration separat sichern. Bei einem Kontenrahmen- oder Software-Update niemals diese Daten überschreiben. Ein vom Standard abweichendes Datenverzeichnis ggf. zusätzlich in `.gitignore` aufnehmen.

### Anzeigeformat für Kalenderdaten

```hocon
display.date-format = "dd.MM.yyyy"
```

Standard: `dd.MM.yyyy`. Unterstützt werden außerdem `yyyy-MM-dd`, `dd/MM/yyyy`, `MM/dd/yyyy` und `dd-MM-yyyy`. Nach Änderung der lokalen Konfiguration den Server neu starten und die Seite neu laden. Die Einstellung gilt für die sichtbaren Datumsfelder (Texteingabe mit Kalender-Schaltfläche), Datumsanzeigen über `datumDe` und die PDF-Ausgaben (Journal, Sachkonten, Bilanz, Rechnungsansicht). Die native Kalender-Popup-Darstellung selbst richtet sich nach dem Browser; bei Browsern ohne `showPicker()` erscheint als Rückfall zusätzlich das native Datumsfeld. Die statische Website-Variante ohne Node-Server verwendet den deutschen Standard.

Interne Kalenderwerte, JSON, CSV-Datenexporte, DATEV, XBRL, E-Rechnungs-XML und REST-API behalten ihre bisherigen Formate. Bestehende Daten und Prüfkette werden nicht migriert. Bereits gespeicherte Freitexte, z. B. Abschlussbezeichnungen, werden nicht nachträglich umgeschrieben.

### DATEV und interne Kodierung

Der Import-Zeichensatz betrifft ausschließlich die Dekodierung der ausgewählten DATEV-Datei. Der Standard ist UTF-8. JSON-Dateien werden weiterhin ausschließlich in UTF-8 gespeichert, unabhängig vom Import-Zeichensatz. Ungültige UTF-8-/JSON-Dateien werden mit Dateipfad gemeldet und nicht automatisch überschrieben oder repariert. Die HTTP-JSON-Dekodierung erfolgt erst nach Empfang aller Bytes.

Die bestehenden Feature-Schlüssel `journal-print` und `accounts-print` steuern jetzt reine PDF-Ausgaben; gedruckt wird im PDF-Viewer. `features.light-blue-buttons = true` verwendet die Farbe des Hinweis-Bereichs für normale Buttons. Primäre und destruktive Buttons behalten durch diese Option ihre Farben; destruktive Buttons können separat über `features.light-pink-buttons` gestaltet werden.
