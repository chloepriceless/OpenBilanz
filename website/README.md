# Website von OpenBilanz

Die öffentliche Website ist statisch. Der Webserver stellt keine Datenbank, MCP- oder REST-Schnittstelle bereit.

| Pfad | Inhalt |
| --- | --- |
| `/` | `index.html`, `home.css` und `home.js` aus diesem Ordner |
| `/assets/` | Wortmarke, Icons und Stadtmotiv aus `public/assets/` |
| `/app/` | Inhalt von `v3/apps/web/dist/` nach `pnpm run bundle` im Verzeichnis `v3` |
| `/v2/` | Inhalt von `public/` nach `npm run sync` im Projektstamm und die betreiberspezifische Datei `rechtliche-links.json` |
| `/v3/` | Weiterleitung zu `/app/` für frühere Lesezeichen |
| `/demo/` | Bestehende Beispieldatei für Links der Version 2 |

`npm run sync` erzeugt in `public/shared/` die Kopien der gemeinsamen Fachlogik aus `v3/packages/fachlogik/`. Diese 22 Dateien stehen nicht im Repository. Ohne sie startet Version 2 nicht und der Service Worker kann seine Offline-Liste nicht laden.

Impressum, Datenschutz, Haftungsausschluss und deren `landing.css` bleiben im jeweiligen Hostingprojekt. Vor dem Austausch die statischen Dateien und die Caddy-Konfiguration außerhalb der Website sichern. Das Verzeichnis mit der V2-App bei Updates von V3 erhalten. Die Caddy-Konfiguration erst validieren und dann neu laden.

Nach dem Rollout beide App-Versionen im selben Browserprofil mit Testdaten öffnen. Offline-Neustart, Sicherung und Wiederherstellung sowie alte Demo-Links prüfen. Der Server darf keine Arbeitsbereiche, Zugangsschlüssel oder Sicherungen ausliefern.
