# HANDOVER – Review-Fixes OpenBilanz (16.12.2026)

## Aufgabe und Ziel
Chrissi: „alle bitte fixen“ – alle Befunde aus dem Code-Review vom 16.12.2026 (HEAD 7f393ef) beheben.
Befunde und Paketzuschnitt: `.planning/handover/FIX-PAKETE-2026-12-16.md`. Merkel: `openbilanz-code-review-2026-12-16`,
`xrechnung-3-0-specification-identifier-bt-24`.

## Stand (16.12.2026)
- Runde 1 (Pakete A–G) und Runde 2 (Codex-Befunde zu den Fixes, 26 Stück, alle bestätigt+behoben) in `main` (e15a657), NICHT gepusht.
- Tests grün: v2 425 + browser.js; v3 tsc, vitest 252/5 skip, bundle, browser, test:vault.
- Entscheidung Chrissi: openbilanz.de/app = v3, v2 eingefroren. Läuft: Fable verschiebt die 17 von v3 genutzten Module
  aus public/shared nach v3 (eigener Worktree), v2 bekommt sie per Kopierschritt.
- Offen für Steuerberatung: DATEV-Automatikkonten (Namenserkennung), Skonto-Konten 4736/4731/5736/5731, 3809 mit 19 %,
  USt-Konten 3820/3830 im Soll als B.II.

## Nächste Schritte (Integrator)
1. Je Paket Bericht lesen, Branch nach `main` mergen (Reihenfolge A, B, C, D, E, F, G), Konflikte in tests/run.js lösen.
2. Nach jedem Merge: `node tests/run.js` und `cd v3 && npx tsc --noEmit && npx vitest run`.
3. CHANGELOG `[Unreleased]` aus den Paketberichten zusammenführen, `.gitignore` committen, `npm run stamp`.
4. `git codex-review --jetzt` (Codex-Sammelreview), Befunde abgleichen.
5. Push nach GitHub erst nach Chrissis OK (Repo ist öffentlich). Worktrees/Branches danach aufräumen.

## Offene Fragen
- Untracked `.planning/OPENBILANZ-*` (Marktvergleich, Tarifcheck, Hosting) und HANDOVER-FOERDERUNG: intern lassen? (nicht committen)
- Paket F (Storno/Skonto/E-Rechnung v3) und E1 (Migration Rechnungen) sind Funktionsumbauten – Ergebnisse genau prüfen.

---


## Stand 16.12.2026 abends
- main lokal 104 Commits vor origin/main, NICHT gepusht (wartet auf Christins OK). Alle Tests grün: v2 436 (UTC/LA), browser.js; v3 tsc, vitest 253/5 skip, bundle, browser, test:vault.
- Fachlogik liegt in v3/packages/fachlogik (Fable-Zusammenführung), v2 eingefroren, public/shared-Kopien per `npm run sync`.
- Danach in main: DATEV-Automatikkonten nach amtlichem SKR04 2026 (+Bereiche), USt/VSt-Verrechnung in der Bilanz, Schlussreview-Codex-Befunde (4/4 bestätigt + behoben). CHANGELOG 2.23.0-dev.3 nachgeführt.
- T2-Tickets an Taktgeber zurückgegeben (Ledger + herdr-Nachricht), nicht mehr Thema hier.
- Offen: Push-OK; Tag v2.22.0 fehlt weiter; AM-Konten ohne UStVA-Zuordnung (z. B. 4410–4419) werden geteilt, aber nicht in der UStVA gemeldet (v2-UStVA, eingefroren); v3 hat keine UStVA.

# Älterer Stand (26.10.2026)

# HANDOVER — OpenBilanz (Pfenni / gmbh-verwaltung)

_Letzte Aktualisierung: 2026-10-26 ~02:50 (Mac, geplante Codex-Nachprüfung)._

## Aufgabe & Ziel
GitHub-Issues #1–#4 von OpenBilanz (github.com/chloepriceless/OpenBilanz) abarbeiten, inkl. Abgleich
der Gegenprüfungen. Grenze: KEINE echten Buchungen/Geldbewegungen/Firmen-Mail ohne 4-Augen + Christin-OK.
Push, Issues schließen, Merge nach main und Release nur auf Christin-Go.

## Stand — Branch `fix/github-issues-1-4` (GEPUSHT 26.10. auf Christin-Go, 13 Commits), 329 Tests grün (UTC/Berlin/LA)
Basis: `feat/skr04-glossar-vollabdeckung` (1964015, = origin) → darauf:
- `5d30935` #2 #3 #4: GuV vollständig in XBRL, GCD-Härtefall-Feldname, Liberation-Download (Vorsession).
- `31fbcef` GJ-Beginn-Plausi las `a.geschaeftsjahrVon` statt `a.gjVon` (Warnung kam nie).
- `ec424cd` **#1 offene Buchungen im Journal bearbeiten** — `BuchungsPruefung.bearbeite()`
  (public/shared/buchungspruefung.js), Inline-Zeile + Handler in public/app.js (`BuEditId`, `bue*`-IDs),
  Änderungsprotokoll mit Alt→Neu, SW-Cache v8. E2E per Playwright verifiziert.
- `de8ba41` geführte Umbuchung zeigt Plausi-Hinweise jetzt per confirm (verwarf sie vorher).
- `e3bd0c0` E-Bilanz: Bilanz-Unterposten neben römischem Wert als NIL (Arelle calcInconsistency),
  offene Einlagen B.II als `receiv.other.unpaidCapital`, NIL ohne decimals. Arelle: 5 Bilanz- + 4 GuV-Fälle sauber.
- `2cb85fd` setup-pdf-lib.sh: Lizenzdatei in Vorhanden-Prüfung.
- `ee43da8` Storno einer Eröffnungsbuchung ohne 9000-Hinweis bearbeitbar.
- `ac8e403` setup-pdf-lib.sh: nur fehlende Lizenz → nur LICENSE nachladen, offline Warnung statt Abbruch.
- `821dab0` Test-Zusicherung unpaidCapital wirksam; `7dd0c5d` Handover.
- `d2409fd` Konto außerhalb des Kontenrahmens (DATEV-Import, z. B. 10000) bleibt im Lazy-Dropdown erhalten
  (vorher: Bearbeiten scheiterte mit „Soll-Konto fehlt“). Einziger Befund der echten Codex-Prüfung.

## Gegenprüfung
Codex im Nutzungslimit bis 26.10. 02:30 → Hook (`.git/codex-reviews/<sha>.md`) prüfte per Claude.
Abgearbeitet: 5d30935 (2 bestätigt+gefixt, 1 widerlegt per Calc-Linkbase), 31fbcef (gefixt in de8ba41),
ec424cd (P3 9000 gefixt; P3 „E2E nicht im Repo“ bewusst offen: Repo ist zero-dependency, kein UI-Test-Setup).
2cb85fd: P3 Offline-Abbruch → gefixt in ac8e403. ee43da8: ohne Befund.
e3bd0c0: P3 wirkungslose Testzusicherung → gefixt in nächstem Commit; ungeprüfte Punkte nachgeholt
(B.II.4 + offene Einlagen, Kleinst/microbilg-Shell: Arelle ohne Befund). **Offen/ungeprüft:** ob ERiC
NIL-Unterposten in seiner Rechenprüfung wie XBRL 2.1 auslässt — nur mit ERiC testbar.
**26.10. 02:37 echte Codex-Prüfung** (`codex review --base feat/skr04-glossar-vollabdeckung`): 1 Befund (P2,
Fremdkonto im Dropdown), im Browser reproduziert, gefixt in d2409fd. Sonst keine Einwände.
Hook-Review (Codex) zu d2409fd: keine Regression.

## Werkzeuge (Mac)
- Arelle-venv + entpackte Taxonomie 6.9 aus Vorsession:
  `/private/tmp/claude-501/-Users-christin-Projects-GmbH-Verwaltung/5217922b-61d3-4e72-a67b-b0c9ecbfdfd0/scratchpad/`
  (`arelle-venv/`, `tax/`, `gen/check.sh <scratch> <dir>`). /private/tmp — kann verschwinden.
- Playwright: `require('/Users/christin/Projects/mispel-demo/node_modules/playwright')`;
  App lokal: `python3 -m http.server 8765 --bind 127.0.0.1 --directory public`;
  Onboarding vorher per `markiereOnboardingGesehen(); dialogZu();` wegklicken.
- Merkel-Eintrag: „OpenBilanz 25.10.2026: Buchung bearbeiten (#1) + E-Bilanz-Calc-Regeln“.

## Erledigt 26.10. (Christin-Go)
- Branch gepusht; Issues #1–#4 auf GitHub kommentiert (mit Commit-Links) und geschlossen.

## Offen / GATED auf Christin
- Merge von `fix/github-issues-1-4` (baut auf `feat/skr04-glossar-vollabdeckung` auf) Richtung main.
- Pyodide-Download (`tools/setup-pyodide.sh`) ohne SHA-256-Pin — einziger technischer Rest aus dem
  Release-Review 14.06. (alle anderen 15 Code-Punkte seitdem behoben, siehe git log 88ee3e8..1964015).
- Weiter offen aus Juni: v2.22.0-Release-Zeremonie (Basis-Branch 32+ Commits vor main) · #13 LICENSE-Copyright ·
  `.planning/RELEASE-REVIEW-2026-06-14-FINDINGS.md` (untracked) committen ja/nein.
- Feature-Gap (kein Bug): fx.js nicht in UI integriert.

## Resume
```
cd ~/Projects/GmbH-Verwaltung && git switch fix/github-issues-1-4 && npm test
ls -t .git/codex-reviews/ | head     # offene Review-Dateien lesen
```
