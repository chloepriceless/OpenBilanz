# Mitwirken an OpenBilanz

Beitraege sind willkommen &ndash; egal ob Fehlerkorrektur, neue SKR04-Konten,
bessere E-Bilanz-Abdeckung oder Dokumentation.

## Entwicklung

Voraussetzung: **Node.js >= 18**. Es gibt bewusst **keine npm-Abhaengigkeiten**
(zero dependency) &ndash; bitte dabei bleiben.

```bash
node server.js        # Tool starten -> http://localhost:3000
npm test              # Test-Suite (node tests/run.js)
```

Fuer die E-Bilanz-Validierung zusaetzlich:

```bash
pip install arelle-release
./tools/setup-taxonomie.sh
node lib/validate.js <xbrl-datei>
```

## Architektur

| Pfad | Inhalt |
|---|---|
| `server.js` | Zero-Dependency-Webserver + JSON-API |
| `lib/` | Node-Module: Persistenz, XBRL-Erzeugung, Validierung |
| `v3/packages/fachlogik/` | Geteilte Fachlogik von OpenBilanz 2 und 3 (laeuft in Node UND im Browser): HGB-Gliederung, Rechenkern, Taxonomie-Mapping, SKR04, Steuer, XBRL, DATEV, Importe. **Einzige Quelle** |
| `public/shared/` | Module, die nur OpenBilanz 2 nutzt, sowie **erzeugte Kopien** der Fachlogik (nicht im Repository, nicht bearbeiten) |
| `tools/sync-fachlogik.js` | Erzeugt und prueft die Kopien in `public/shared/` |
| `public/` | Oberflaeche (Vanilla JS, kein Build-Schritt) |
| `tests/` | Test-Suite |

## Grundsaetze

- **Zero Dependencies.** Kein npm-Paket, kein Build-Schritt.
- **Geteilte Module** in `v3/packages/fachlogik/` und `public/shared/` muessen
  in Node und im Browser laufen (UMD-Wrapper beibehalten).
- **Fachliche Korrektheit zuerst.** Aenderungen an Bilanz-/GuV-/Steuerlogik
  bitte mit Paragraphenbezug (HGB, EStG, GewStG, KStG) belegen.
- **Tests gruen halten.** Neue Logik braucht einen Test in `tests/run.js`.
  Aenderungen an der E-Bilanz mit Arelle gegen die amtliche Taxonomie pruefen.
- Sichtbare Texte (Oberflaeche, Labels, Meldungen) mit echten Umlauten
  (ae/oe/ue/ss vermeiden). Code-Bezeichner (Variablen, Properties, Enum-Werte,
  CSS-Klassen) bleiben dagegen ASCII.

## Gemeinsame Fachlogik von OpenBilanz 2 und 3

OpenBilanz 2 (`server.js`, `lib/`, `public/`) ist eingefroren und bleibt als
lauffähige Altversion sowie als Quelle für die Übernahme nach OpenBilanz 3
erhalten. Die Fachlogik, die beide Versionen teilen, liegt nur noch in
`v3/packages/fachlogik/`. Dort wird geändert, nirgends sonst.

OpenBilanz 2 lädt diese Module weiterhin aus `public/shared/` (im Browser per
`<script src="shared/…">`, in Node per `require`, offline über `public/sw.js`).
Dafür erzeugt `tools/sync-fachlogik.js` echte Kopien:

- Die Kopien stehen in `.gitignore` und beginnen mit der Zeile
  `/* GENERIERT - NICHT BEARBEITEN. Quelle: … | sha256:… */`.
- `node server.js`, `npm start`, `npm test`, `npm run test:browser` und
  `tools/serve-website.py` gleichen sie beim Start selbst ab. Von Hand:
  `npm run sync` (nur prüfen: `node tools/sync-fachlogik.js --check`).
- Wurde eine Kopie von Hand geändert, bricht der Abgleich mit einer Meldung
  ab, statt die Änderung zu überschreiben. Die Änderung nach
  `v3/packages/fachlogik/` übertragen und danach
  `node tools/sync-fachlogik.js --force` ausführen.
- Wer `public/` als statische Website ausliefert (`/v2/`), führt vorher
  `npm run sync` aus. Ohne diesen Schritt fehlen 22 Module in `public/shared/`.
- `tests/run.js` schlägt fehl, wenn Kopie und Quelle voneinander abweichen
  oder eine erzeugte Datei nicht in `.gitignore` steht.

Die Liste der gespiegelten Module steht in `tools/sync-fachlogik.js`. Module,
die nur OpenBilanz 2 nutzt (z. B. `store-idb.js`, `xrechnung-cii.js`,
`zugferd-pdf.js`), bleiben normale Dateien in `public/shared/`.

Änderungen an der Fachlogik betreffen beide Versionen: `npm test` im
Projektstamm und `pnpm test` in `v3/` müssen grün bleiben.

## Pull Requests

1. Branch erstellen, Aenderung umsetzen.
2. `npm test` muss fehlerfrei durchlaufen.
3. Bei E-Bilanz-Aenderungen: Validierung dokumentieren.
4. PR mit kurzer Beschreibung und ggf. Paragraphenbezug.

## Kein Steuerrat

Das Projekt ist ein Werkzeug, keine Steuerberatung. Beitraege sollten diese
Linie wahren und im Zweifel auf fachliche Pruefung hinweisen.
