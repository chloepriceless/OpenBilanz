# Fix-Pakete aus dem Code-Review vom 16.12.2026 (HEAD 7f393ef)

Quelle: Review durch 4 Claude-Prüfer, Codex und Fable. Merkel: `openbilanz-code-review-2026-12-16`,
`xrechnung-3-0-specification-identifier-bt-24`. Schwere: P1 falsches Ergebnis im realistischen Fall,
P2 enger aber echt, P3 klein. Zeilen sind Stand 7f393ef.

Allgemeine Regeln für jedes Paket:
- Erst die Stelle lesen und den Fehler selbst bestätigen. Wenn er nicht stimmt: nicht ändern, im Bericht begründen.
- Jeder Fix bekommt einen Regressionstest (v2: `tests/run.js`, v3: `v3/tests/*.test.ts` mit vitest).
- Wo eine vollständige fachliche Umsetzung zu groß/unsicher ist: harte, verständliche Sperre oder Warnung statt
  stiller Falschrechnung, und das im Bericht als „gesperrt statt umgesetzt“ kennzeichnen.
- Kein Refactoring außerhalb des Pakets. Bestehende Tests müssen grün bleiben:
  `node tests/run.js` (Root) und `cd v3 && npx tsc --noEmit && npx vitest run`.
- Benutzertexte auf Deutsch, Stil wie im umgebenden Code. CHANGELOG.md unter `[Unreleased]` ergänzen.

## Paket A – v2 UStVA, Steuer, Fristen
Dateien: public/shared/ustva.js, steuer.js, journal.js, fristen.js, skr04*.js (nur Steuer-Attribute), ausgangsrechnung.js (nur Ist), app.js nur Steuer-Formular.
1. [P1] UStVA Kz 81/86 nur aus 4400/4000 bzw. 4300 (`ustva.js:38-39,78-79`). Steuersatz je Konto aus Tabelle/Attribut ableiten: 4720/4736 (Erlösschmälerung/Skonto 19 %, mindern Kz 81), 4947/4948 Sachbezüge, 4640/4645 Privatnutzung, 4845, 4569, 4862 und 7-%-Pendants. Beispiel: 1000 4400 + 190 3806, −20 4736 + −3,80 3806, 500 4947 + 95 3806 → Kz 81 = 1480, Kz 83 = 281,20.
2. [P2] Vorsteuer nur 1406/1401 (`ustva.js:85`). 1433 Einfuhrumsatzsteuer → Kz 62, 1400 und weitere Vorsteuerkonten abbilden oder warnen.
3. [P2] 3809 (Erwerbsteuer ohne VSt-Abzug) fehlt in UStVA und Sonderfristen (`ustva.js:138-161`, `journal.js:22`, `fristen.js:200`).
4. [P1→P2] Ist-Versteuerung: USt wird im Rechnungsmonat angemeldet (`ausgangsrechnung.js:207-225`, `ustva.js:63-84,191-197`). Bei Ist: USt nach Zahlungsdatum (inkl. Teilzahlungen) zuordnen; wenn nicht sauber machbar, UStVA bei Ist mit Rechnungsmodul sperren mit klarer Meldung.
5. [P3] „Steuerfrei §4" immer Kz 43 (`ausgangsrechnung.js:165` → 4150, `ustva.js:122-124`); §4 Nr. 8–29 gehört in Kz 48 – Unterscheidung anbieten.
6. [P2] Gewerbeverlust explizit 0 wird durch KSt-Vortrag ersetzt (`steuer.js:126-127`, `app.js:1151`). Leer (null/'') von 0 unterscheiden; Hinweistext anpassen.
7. [P3] `addMonate` am Monatsende (`fristen.js:46-52`): 30.06.+6 → 31.12.
8. [P3] v3 UStVA-Termin für Kleinunternehmer und Wochenend-Verschiebung (`v3/packages/tax/index.ts:9-24`).

## Paket B – v2 Importe (DATEV, Bank, E-Rechnung-Eingang)
Dateien: public/shared/datev.js, importe.js, mt940.js, camt*.js, import-protokoll.js, public/ui/buchhaltung.js (nur Import-Teil ~Z. 50-340).
1. [P1] DATEV Export: BU-Schlüssel leer, Automatikkonten 4300/4400 (`datev.js:157-158`). Beim Export mit separat gebuchter Steuer BU 40 setzen bzw. korrekt behandeln. Import (`datev.js:79-121`, `buchhaltung.js:313-328`): BU-Schlüssel und Automatikkonten lesen und brutto in netto+Steuer teilen, Währungsfelder (WKZ/Kurs/Basisumsatz) beachten oder nicht unterstützte Zeilen ablehnen.
2. [P3] DATEV-Import bricht ganz ab bei Debitoren/Kreditoren (10000…, 70000…) (`buchhaltung.js:66-70`). Abbilden (auf 1200/3300 mit Hinweis) oder nur betroffene Zeilen ablehnen.
3. [P1] UBL-CreditNote als Eingangsrechnung gebucht (`importe.js:303-336`, `buchhaltung.js:192-205`). Typcode 381/CreditNote-Root lesen und Buchung umkehren; Währung ≠ EUR ablehnen; Kategorie AE (Reverse Charge) → 3837/1407 (Kz 46/47) oder ablehnen.
4. [P2] Kleinunternehmer: Import bucht Vorsteuer auf 1406 (`buchhaltung.js:196-205`). Bei §19 Steuer dem Aufwand zuschlagen.
5. [P2] Bankimport-Default Eingang → 4400 brutto (`importe.js:397`, `buchhaltung.js:260-268`). Default 1200 bzw. Abgleich mit offenen Rechnungen; Brutto-Split bei 4400/6300 anbieten.
6. [P2] Kein Dublettenschutz Bank-/DATEV-Import (`buchhaltung.js:262-285,313-332`, `import-protokoll.js:91` ungenutzt). Datei-Hash + Zeilen-Fingerabdruck prüfen, Warnung.
7. [P2] 0,00-Zeile bricht Bankimport ab (`mt940.js:45`, `importe.js:56`; v3 `core/schema.ts:12` ZodError bei CSV). Nullzeilen überspringen und zählen (v2 und v3-Bankimport).
8. [P3] MT940 Valuta statt Buchungsdatum (`mt940.js:33-36`). Buchungsdatum (MMDD) nutzen, Jahreswechsel behandeln.
9. [P3] Kontovorschlag: Finanzamt-Regel vor KSt (`importe.js:390-392`). Spezifische Steuerregeln zuerst.

## Paket C – v2 Abschluss, Bilanz, E-Bilanz, AfA, GoBD
Dateien: public/shared/berechnung.js, xbrl.js, taxonomie.js, kontenabschluss.js, pruefkette.js, store-idb.js (Restore), gdpdu.js, public/ui/ausgabe.js, public/app.js (AfA ~2580-2750), public/ui/buchhaltung.js (nur „Salden übernehmen" ~1146, 1625-1647, Storno ~1127-1143), lib/store.js.
1. [P1] Veraltete Abschlusswerte: `abschluss.werte` nur per „Salden übernehmen" (`buchhaltung.js:1625-1647`); Export (XBRL, Steuerberater-ZIP, PDF) nutzt sie ohne Abgleich. Vor Export Kontensalden vs. werte vergleichen; bei Abweichung Export blockieren/klar warnen mit Angebot „jetzt übernehmen" (Direkteingabe-Abschlüsse ohne Buchungen nicht stören).
2. [P1] AfA nach Kalenderjahr statt Geschäftsjahr (`app.js:2583-2633,2723`; Anlagenspiegel, Abgangsjahr). Plan je Geschäftsjahr monatsgenau.
3. [P1] Negatives Eigenkapital: XBRL-Rechenregel verletzt (`berechnung.js:175-194`, `xbrl.js:238-245`). `bs.eqLiab.equity.deficitNotCoveredByCapital` bzw. Aktivposten „nicht durch EK gedeckter Fehlbetrag" (§268 Abs. 3 HGB) korrekt ausgeben, Summen konsistent. Gegen `taxonomie/` Linkbase 6.9 prüfen, falls lokal vorhanden.
4. [P2] Ausstehende Einlagen: `subscribed`/`calledIn`/`unpaidCap` inkonsistent, `subscribed.corp` fehlt (`berechnung.js:93,170`, `taxonomie.js:93,120-122`, `xbrl.js:243-255`). Nominalkapital ausgeben, Rechenbeziehung corp − unpaidCap.
5. [P2] Negative Bilanzposten ohne Umgliederung (`kontenabschluss.js:49-53`): Bank im Haben → Verbindlichkeiten ggü. Kreditinstituten, USt-Konto im Soll → sonstige Vermögensgegenstände; mindestens Fehler bei negativem Posten.
6. [P2] Konto 2908 und 2901–2907 gehen verloren (`kontenabschluss.js:52`). In Kapitalberechnung einbeziehen.
7. [P2] v3: MicroBilG-Einstiegsschema mit regulärer GKV-GuV (`v3/packages/accounting/index.ts:58-64`, `xbrl.js:107-108,145-154`). Schema an GuV-Format koppeln; Kleinst-GuV-Formatangabe (`xbrl.js:152-154`).
8. [P3] E-Bilanz-Download zeigt Generator-Warnungen nicht, Platzhalter-Steuernummer 00000000000 (`ausgabe.js:458-463`, `store-adapter.js:105`, `xbrl.js:88-93`). Warnungen anzeigen, ohne Steuernummer sperren oder deutlich warnen.
9. [P2] Festschreibung: `storniert` nicht in `kanonisch()`/`werte()` (`pruefkette.js:90-95,149`) → Doppelstorno nach Datenmanipulation. Storno-Status aus Referenzen ableiten, ein Storno je Original erzwingen.
10. [P2→P3] Backup-Restore umgeht GoBD (`store-idb.js:362-394`, `pruefkette.js:163-174`). Vor Restore mit aktuellem Stand vergleichen, Verlust festgeschriebener Buchungen nur nach Bestätigung, Restore protokollieren.
11. [P2] Mandanten-IDs case-sensitiv, Verzeichnis auf case-insensitivem FS geteilt (`lib/store.js:36-48,105-119,178-185`). Eindeutigkeit case-insensitiv prüfen.
12. [P2] GDPdU `index.xml` nicht DTD-konform (`gdpdu.js:79,87-92`): wie v3 (`v3/packages/reporting/gdpdu.ts:101,105`).
13. [P2] v2 Einzelstorno von Rechnungsbuchungen `B-AR-*` im Journal (`buchhaltung.js:446-449`) sperren – Korrektur nur über Stornorechnung (siehe Paket D).

## Paket D – v2 Ausgangsrechnungen und E-Rechnung
Dateien: public/shared/xrechnung-ubl.js, xrechnung-cii.js, zugferd-pdf.js, ausgangsrechnung.js (nicht Ist-Logik), public/ui/faktura.js, tests/run.js.
1. [P2] Spezifikationskennung veraltet. Offiziell (XRechnung 3.0.2, xeinkauf.de): `urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0` – UBL `xrechnung-ubl.js:40` UND CII `xrechnung-cii.js:29` (dort steht fälschlich `conformant`), `E-RECHNUNG.md:215`, Tests `tests/run.js:1542,2122`. Prüfen, ob ZUGFeRD-Profil-Kennung separat ist und korrekt bleibt.
2. [P2] CII ohne Handelsregisternummer BT-30 (BR-CO-26 ohne USt-IdNr).
3. [P2] Innergemeinschaftliche Lieferung (K) / AE: eigene USt-IdNr erzwingen, Lieferland BT-80 ausgeben (`xrechnung-ubl.js:151-153,373-379`, `xrechnung-cii.js:213-220`).
4. [P3] XRechnung ohne IBAN ohne Zahlungsangaben (`xrechnung-ubl.js:331-333`, `faktura.js:433-451`, BR-DE-1). Prüfen/warnen.
5. [P2] Keine Stornorechnung für festgeschriebene Rechnungen (`ausgangsrechnung.js:228` wirft bei Gutschrift, `faktura.js:369`). Stornorechnung als eigener Vorgang mit eigener Nummer, Bezug auf Original, Gegenbuchungen, Original auf STORNIERT.
6. [P3] Kleinunternehmer kann „NORMAL 19 %" wählen (`faktura.js:528-529,815-816`, §14c). Gegen Stammdaten sperren.
7. [P3] Wirtschafts-IdNr als USt-IdNr ausgegeben (`ausgangsrechnung.js:107`).
8. [P3] ZUGFeRD-PDF ohne Seitenumbruch, ohne Steuersatz und Leistungszeitraum (`zugferd-pdf.js:166-215`).
9. [P3] v2-Exportstempel veraltet (`public/shared/version.js:17-18`) – am Ende `npm run stamp`, NUR vom Integrator (nicht im Paket).

## Paket E – v3 Migration, Buchhaltung, Abschluss
Dateien: v3/packages/database/migration.ts, v3/packages/accounting/**, v3/packages/reporting/** (außer assistant.ts), v3/packages/core/index.ts (Storno/Match), v3/apps/web/v2-workspace.tsx, closing.tsx, time-accounts.tsx.
1. [P1] Migration verwirft Rechnungen, Kunden, Nummernkreis (`migration.ts:100-120`, `invoices/sales.ts:28-51`). Übernehmen oder mindestens Nummern reservieren, sodass v3 keine doppelte Nummer vergibt; offene Posten übernehmen.
2. [P2] §19 nicht migriert (`business.small`).
3. [P2] Eigene Konten aus v2 unbekannt (`accounting/index.ts:4`, `closing.ts:22-25`, `rollover.ts:35`). Übernehmen oder Import hart sperren.
4. [P2] Anlagenverzeichnis geht verloren (`accounting/assets.ts:14-24`). Anlagen als vorgetragen übernehmen.
5. [P2] Abweichendes GJ → Kalenderjahr (`migration.ts:55-63`, `advisor.ts:8-14`). GJ-Grenzen erhalten oder Migration sperren.
6. [P2] Jahreswechsel dauerhaft gesperrt bei Abweichung v2-Werte↔Journal (`rollover.ts:40`, `migration.ts:139-158`). Warnung mit Bestätigung.
7. [P2] Storno im Folgemonat ändert versiegelten Monat (`core/index.ts:456-470`, `accounting/seal.ts:42-49`, `reporting/business.ts:27-47`). Je Buchungsdatum vorzeichenrichtig aggregieren.
8. [P2] Bankabgleich akzeptiert Buchung aus anderem Monat (`accounting/index.ts:27-40`, `closing.ts:7-45`). Datum im gemeinsamen Prädikat prüfen.
9. [P3] `today()` nach Host-Uhr (`core/schema.ts:840`) → Europe/Berlin (Intl).
10. [P3] Zeitkonten beim Jahreswechsel auf 0 (`rollover.ts:153-167`). Saldo und Resturlaub vortragen.

## Paket F – v3 Rechnungen
Dateien: v3/packages/invoices/**, v3/packages/core/schema.ts (nur Rechnungs-/Kontaktschema), v3/apps/web/invoice*.tsx, letters.tsx, sales.tsx, receivables.tsx, jobs.tsx, job-forms.tsx.
1. [P2] 0 % ohne Befreiungsgrund, kein §13b/§14a, keine Kunden-USt-IdNr (`core/schema.ts:61,81-89`, `invoices/pdf.ts:296,336-339`). Steuerkategorie (S/Z/E/AE/K/O) + Grundtext je Position, USt-IdNr am Kontakt, Pflicht bei 0 % ohne §19.
2. [P2] Rechnungsdatum ≤ Fälligkeit erzwingt Rückdatierung (`invoices/issue.ts:31`, `web/letters.tsx:234-239,356`). Fälligkeit beim Ausstellen aus Zahlungsziel neu berechnen.
3. [P2] Kein Storno/Gutschrift ausgestellter Rechnungen (`invoices/ledger.ts:101`, `core/index.ts:65-74`). Stornorechnung mit eigener Nummer, Bezug, gleicht Original aus.
4. [P2] Kein Skonto/Differenzausgleich (`invoices/index.ts:64`). Zahlungsdifferenz mit Erlösschmälerung und anteiliger USt-Korrektur buchen.
5. [P2] E-Rechnung: v3 hat nur UBL-Entwurf (`apps/web/invoice.tsx:101-107` via `accounting/legacy.cjs`), nicht am Ausstellen, ausgeblendet bei Abschlag/Rest/priorPaid (`receivables.tsx:112-123`), verweigert Bruchteil-Cent/0 %. Ziel: beim Ausstellen XRechnung (UBL) erzeugen und speichern; ZUGFeRD falls mit vorhandenem v2-Code (`public/shared/xrechnung-cii.js`, `zugferd-pdf.js`) machbar. Depends on F1.
6. [P3] Rabatt auf Stückpreis gerundet (`invoices/pricing.ts:91-93`, `web/invoice-lines.tsx:109-110`). 0,05 € −15 % × 1000 = 42,50.
7. [P3] Arbeitszeit auf 3 Dezimalen (`invoices/worktime.ts:8`, `jobs.ts:160`). 20 min × 60 €/h = 20,00.
8. [P3] Mahnungen mit Host-Datum (`notices.ts:23`) – nutzt today() aus Paket E9; nur Aufrufer prüfen.

## Paket G – v3 Hosting, Tresor, Desktop, Intake, Assistent
Dateien: v3/apps/hosting/**, v3/apps/web/vault/**, v3/packages/vault/**, v3/apps/desktop/**, v3/apps/intake/**, v3/packages/reporting/assistant.ts, v3/apps/mcp/**.
1. [P2] Neues Gerät ohne Pin akzeptiert unsignierte Head-Pointer (`vault/client.ts:372-374`). Außer lokal immer Signatur+Policy verlangen; Altdaten nur über expliziten Legacy-Pfad mit Warnung.
2. [P2] Mitglied entfernen → Rotation verdoppelt Speicher, danach 413 (`vault/client.ts:326-339`, `vault/crypto.ts:153-174`, `hosting/routes.ts:479-485`, `storage.ts:248-302`). Reserve vor Rotation prüfen, alte Generationen nach erfolgreicher Rotation freigeben bzw. Retention berücksichtigen.
3. [P3] >129 Versionen Rückstand = ausgesperrt (`client.ts:378`, `routes.ts:470`). Neu-Verankerung über verifizierte Signatur mit Bestätigung.
4. [P3] Gepackte Desktop-App erlaubt http-Loopback (`desktop/vault.cjs:12,61`, `web/vault/login.tsx:133-138`). Nur wenn `!app.isPackaged`.
5. [P3] forget/extra Passkeys nur mit Session (`hosting/server.ts:497-510`, `access.ts:264-273`). Frische WebAuthn-Assertion bzw. Verifier-Signatur verlangen.
6. [P3] resetMember rotiert nicht (`web/vault/hub.tsx:142`). Schlüsselversion in memberKey oder UI-Hinweis „entfernen und neu einladen".
7. [P3] Sitzzahl Business/Professional nicht durchgesetzt (`hosting/routes.ts:244-246,212-213,142-143`, `packages/vault/tariff.ts:13-15`). Auf `plan.tariff.users` begrenzen.
8. [P3] Stripe-Checkout hängt in `preparing` (`hosting/stripe.ts:309-345`). Ohne Session nach Ablauf oder bei definitivem Fehler auf expired setzen.
9. [P3] Webhook-Ratelimit vor Signaturprüfung (`hosting/server.ts:171-172`). Globalen Bucket nur für ungültige Signaturen zählen.
10. [P2] IMAP-Intake hängt an Mail mit abweichender Größe (`apps/intake/sources.ts:157,169`). Überspringen, protokollieren, UID quittieren.
11. [P3] Finanzfragen beantworten falsche Frage (`reporting/assistant.ts:93-99,136,145-151,179-181`): Datumsbereiche, „gestern", „03/26", „H1", „bis/seit/ohne März", „Steuern zahlen" → als nicht unterstützt ablehnen statt falsche Zahl.

## Paket H – Repo (Integrator selbst)
- `.gitignore`: `dist/` komplett ignorieren.
- Am Ende `npm run stamp`, CHANGELOG zusammenführen, Tests, Codex-Sammelreview.
