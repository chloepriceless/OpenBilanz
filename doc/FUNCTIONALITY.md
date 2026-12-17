# OpenBilanz – Functional and Technical Specification

**Project version analyzed:** OpenBilanz 2.21.0, including configurable date display and effective account names in account reports.  
**Specification updated:** 2026-12-14.  
**Source basis:** original functional specification, current OpenBilanz source tree, `README.md`, `DATENFORMATE.md`, `E-RECHNUNG.md`, `doc/CONFIGURATION.md`, `doc/BUCHHALTUNGSFUNKTIONEN.md`, `doc/BOOKING-API.md`, server/storage and shared modules, and both test suites. The separately delivered `OpenBilanz_Java_Client.zip` is described as an integration artifact.  
**Purpose of this document:** authoritative description of the functionality implemented in the analyzed project state. It describes what the software currently does; planned work is only mentioned where the implementation itself explicitly exposes a limitation.

---

## 1. Product purpose

OpenBilanz is a local/open-source accounting and annual-closing application for German GmbH-style entities. It supports the preparation of opening balances and annual financial statements under HGB, running bookkeeping on SKR04, tax-related calculations and reports, E-Bilanz/XBRL generation, import/export workflows, e-invoicing, and local backup/restore.

The application is designed around local data ownership. It can run either:

1. as a self-hosted Node.js application with JSON files on local disk, or
2. as a browser/website application with IndexedDB persistence.

The application has no mandatory external cloud backend for bookkeeping data. OpenBilanz provides central local configuration management, persistent account-name overrides, cross-year booking search and copying, receipt metadata, configurable date presentation, journal/account PDF reports, and an optional local external booking API.

**Architecture and integration boundary:** OpenBilanz is an independent accounting application. The configuration manager configures OpenBilanz itself, not any company or external application. Company-specific data is isolated per client. External applications are loosely coupled via documented file formats or the optional HTTP/JSON API. OpenBilanz does not require or depend on a particular external application, DMS, programming language, vendor or organizational identity. External orchestration and system-specific adapters belong outside the OpenBilanz core. Java examples illustrate one possible API consumer, not a required integration.

---

## 2. Runtime and deployment modes

### 2.1 Self-hosting mode

The self-hosted mode is started with Node.js, normally via:

```text
node server.js
```

or the supplied `start.sh`.

The server:

- uses only Node.js standard-library modules at runtime;
- listens on `127.0.0.1` by default;
- uses port 3000 by default, configurable through HOCON, `PORT`, or CLI overrides;
- changes the HTML runtime marker from `website` to `selfhost` before serving the UI;
- exposes local REST-style API endpoints used by the browser UI;
- stores company and closing data as JSON files under `data/` by default, with a configurable storage directory;
- exposes non-secret frontend settings through `GET /api/config`;
- optionally exposes token-protected external booking endpoints (disabled by default; see section 30.3);
- can generate downloadable E-Bilanz/XBRL through the local API;
- can proxy a user-triggered VIES VAT-ID validation request.

Binding the server to a non-loopback address is intentionally treated as unsafe because the original UI endpoints have no user authentication. Network operation requires explicit opt-in via `server.unsafe-network = true` (or `OPENBILANZ_UNSAFE_NETWORK=1`), and the UI receives a visible warning banner.

### 2.2 Website/browser mode

The website mode runs without the Node persistence API. Data is stored locally in browser IndexedDB.

The browser mode:

- stores company, client, closing, and metadata records locally;
- requests persistent browser storage when supported;
- tracks unsaved changes since the last backup export;
- supports complete backup/restore with `.obz` files;
- can be used as a PWA/offline application through the supplied manifest/service worker;
- does not send bookkeeping data to an OpenBilanz server.

Some online functions, notably qualified VIES validation, require self-hosting because the browser cannot directly use the EU service due to cross-origin restrictions.


### 2.3 Central configuration management

Self-hosting requires Node.js >= 18. The application has no npm runtime dependency and do not require Docker, a virtual machine, or a separate database. Existing optional development and validation resources are installed separately.

Configuration files and precedence:

1. `config/reference.conf` — tracked defaults, not intended for local edits.
2. `config/openbilanz.conf` — optional local overrides, ignored by Git; initialize from `config/openbilanz.conf.example` if needed.
3. Environment variables: `PORT`, `HOST`, `OPENBILANZ_UNSAFE_NETWORK`, `EBILANZ_TAXONOMIE`, `OPENBILANZ_API_TOKEN`.
4. Repeated CLI arguments `--set 'key = value'` — highest precedence. `--config <path>` selects an alternative local file instead of the default local file.

```sh
node server.js --config "D:/config/ob.conf" --set 'server.port=3001'
```

`lib/config.js` flattens nested paths, merges overrides, validates known keys, types, enum values and numeric bounds, and caches an immutable configuration for the running process. Invalid configuration causes startup failure. A restart is required to apply changes. Relative storage/taxonomy paths are resolved against the project root; Python is an executable name or absolute path (forward slashes recommended for Windows paths).

The built-in parser implements a restricted HOCON subset: nested objects, dotted paths, scalar values, comments, optional commas, `=` and `:`. It does not implement includes, substitutions, arrays or string concatenation. The originally proposed third-party HOCON library is not part of this release.

| Configuration key | Default | Function / constraint |
|---|---|---|
| `server.host` | `127.0.0.1` | Bind address |
| `server.port` | `3000` | Integer 1–65535 |
| `server.unsafe-network` | `false` | Explicit opt-in for non-loopback operation |
| `storage.data-directory` | `./data` | Local persistent data root |
| `python.executable` | `null` | Auto: `python` on Windows, `python3` elsewhere; can override |
| `ebilanz.taxonomy.directory` | `./taxonomie` | Taxonomy ZIP search directory |
| `ebilanz.taxonomy.package` | `null` | Explicit taxonomy package path |
| `ebilanz.validation.enabled` | `true` | Enable server-side Arelle validation |
| `ebilanz.validation.timeout-seconds` | `240` | Integer 1–3600 |
| `datev.import.encoding` | `utf-8` | Default import encoding (section 16.1) |
| `features.booking-search` | `true` | Show cross-year booking search/copy |
| `features.booking-templates` | `true` | Show booking-template management, template selection and recurring booking reminders |
| `features.receipt-number` | `true` | Enable receipt-number input, mapping and presentation/export/API fields |
| `features.receipt-position` | `true` | Enable receipt-position input, mapping and presentation/export/API fields; effective only with receipt-number enabled |
| `features.journal-print` | `true` | Enable journal PDF UI |
| `features.accounts-print` | `true` | Enable account PDF UI |
| `features.light-blue-buttons` | `false` | Use the info-box accent background for ordinary buttons (not primary/destructive buttons) |
| `features.bulk-delete-bookings` | `false` | Offer bulk deletion of individually deletable bookings in the current closing |
| `features.light-pink-buttons` | `false` | Light pink background for destructive/red-label controls |
| `features.persistent-context` | `false` | Restore the last navigation context in self-hosting mode (section 2.5) |
| `booking-search.max-results` | `10` | Integer 1–10000; newest matching entries displayed oldest first |
| `display.date-format` | `dd.MM.yyyy` | Calendar display/input format (section 9.8) |
| `api.enabled` | `false` | Enable external booking API |
| `api.token` | `null` | Bearer secret, at least 24 characters when enabled |

`GET /api/config` returns only `features`, `maxResults`, `datevEncoding`, and `dateFormat`. It does not expose the API token or filesystem paths. The browser/IndexedDB mode uses built-in defaults, without HOCON file access or the external booking API. Feature flags do not delete stored receipt metadata and do not suppress existing metadata from exports.

### 2.4 Installation and update boundaries

The source distribution is a source archive without company data, Git history, or API secrets. Use `node server.js` or `sh start.sh`; no additional runtime package installation is necessary. Python/Arelle, taxonomy, Pyodide and optional PDF resources remain separately managed. No new all-in-one installer is supplied in this release. Before upgrades, back up the data directory, local configuration and optional taxonomy/vendor resources; evaluate updates on a separate copy of the data. A non-default data directory must also be kept out of version control.

### 2.5 Optional persistent navigation context

`features.persistent-context = true` enables restoration of the last selected client, closing (if any), and active page on browser reload or server restart. This is a self-hosting-only, instance-wide navigation preference; multiple browsers share the last successfully saved context. It does not modify company or closing records and is not included in the accounting snapshot. The feature defaults to disabled; disabling it neither reads nor overwrites the context file and retains the original startup workflow.

`public/shared/navigation-context.js` defines the allowed page identifiers, required fields and compatibility checks. The browser saves the context after navigation via `PUT /api/navigation-context` and loads it through `GET /api/navigation-context` (both use `Cache-Control: no-store`; disabled endpoint returns 404). The server module `lib/navigation-context.js` reads/writes `navigation-context.json` under the configured data directory, using UTF-8 JSON and an atomic temporary-file replacement. The API is part of the local browser UI, independent of the optional external booking API and its token. The file contains exactly `mandantId`, `abschlussId` (string or null), and `view` (string).

Restoration is all-or-nothing for the page and active closing: missing/unreadable file, invalid UTF-8 or JSON, missing/unexpected fields, invalid IDs, unknown page, missing client or closing, cross-client reference or incompatible closing type always fall back to `start`, without an active closing. This also applies on an empty installation when enabled, rather than automatically opening master data. A valid selected client can be retained when only its closing/page is invalid; otherwise the standard client or first existing client is used. A valid global page may retain a valid selected closing, but a stale closing reference invalidates even a global page. The fallback is saved as a new start-page context when possible. A failure to read or save this preference must not stop the accounting application. The assistant view restores its page, not its wizard step; scroll position, transient dialog state and unsaved form contents are not persisted.

---

## 3. Multi-client (Mandanten) support

OpenBilanz supports multiple isolated clients/companies.

### 3.1 Client index

A client has at least:

- an ID;
- a display name;
- an establishment timestamp.

The default client ID is `standard`.

### 3.2 Isolation

Company data and closings are associated with a client. Loading a closing verifies that it belongs to the active client. Cross-client access by closing ID is rejected.

### 3.3 Migration from older single-company storage

Both disk-backed and IndexedDB storage contain migration logic for older single-company data layouts.

The migration is designed to be:

- lossless;
- idempotent;
- safe for partially completed migration states;
- non-destructive to already assigned foreign client IDs;
- free of phantom/default clients on a genuinely empty installation.

The self-hosted store creates a pre-migration backup before transforming the old layout.

---

## 4. Company master data

The application stores company-specific master data used throughout bookkeeping, closing, tax, invoice, and export functions.

Master-data areas include, depending on the workflow:

- company name and address;
- founding date;
- share capital and capital-payment data;
- tax number and VAT-ID;
- business/activity type;
- managing director information;
- register information;
- banking details;
- invoice-specific sender data;
- customer master data;
- invoice-number configuration;
- own/custom accounts (`eigeneKonten`) and alternative account names (`kontenNamen`);
- bookkeeping templates and configuration;
- tax settings and special-case flags.

Changes to company master data can be recorded in an audit trail with timestamps.

---

## 5. Financial-statement types and entry modes

OpenBilanz supports at least two principal closing types:

- opening balance (`Eröffnungsbilanz`);
- annual financial statement (`Jahresabschluss`).

There are two primary ways to obtain the values for a closing:

1. **Direct entry** of balance-sheet and P&L values.
2. **Bookkeeping-driven mode**, where journal balances are mapped into balance sheet and P&L.

The system keeps these modes distinct so that bookkeeping-derived values do not create sticky state in a later direct-entry calculation.

---

## 6. HGB balance sheet and P&L calculation

### 6.1 Balance-sheet structure

The balance-sheet structure follows the HGB position hierarchy represented in `public/shared/positionen.js`.

The calculation engine:

- aggregates leaf and parent positions;
- calculates asset and liability totals;
- incorporates the annual result into equity;
- supports the special HGB treatment of subscribed capital and outstanding contributions;
- handles the item for assets not covered by equity where applicable;
- checks whether assets and liabilities balance.

Explicitly entered zero values on child positions override an otherwise entered parent value.

### 6.2 Partially paid share capital

The implementation supports the net method under § 272 HGB, including the distinction between called and uncalled outstanding contributions.

In bookkeeping mode, the relevant SKR04 accounts are mapped to the correct capital treatment. The opening-balance and direct-entry paths remain separate.

### 6.3 P&L

The P&L engine supports the total-cost method represented by the application’s HGB categories and can derive the annual surplus/deficit.

It also supports a shortened presentation for micro-entities where applicable.

### 6.4 Prior-year comparison

Annual statements can include prior-year values and a difference view showing current year, prior year, absolute change, percentage change, and trend indication.

---

## 7. Size-class determination and plausibility checks

The application determines HGB size classes using date-dependent statutory thresholds.

The calculation/checking layer includes plausibility checks such as:

- balance sheet not balanced;
- conflicting direct entry at parent and populated child positions;
- low equity ratio;
- positive result without an apparent tax provision;
- depreciation expense without corresponding fixed assets;
- participation income without financial investments;
- material prior-year deviations;
- reminder about strict lower-of-cost-or-market treatment for securities in current assets;
- accounting-specific consistency checks around capital treatment.

These checks are warnings/diagnostics and do not replace professional tax or legal review.

---

## 8. SKR04 chart of accounts

### 8.1 Account sources

The chart of accounts is assembled from:

- a curated SKR04 set in `public/shared/skr04.js` containing important mappings and special cases;
- a generated extended/full SKR04 set in `public/shared/skr04-voll.js`;
- company-specific custom accounts.

Curated entries take precedence over generated entries where the same account number exists. Company-specific custom accounts take precedence over both standard sources in the event of a number collision. Alternative names are applied to the resolved account without changing its accounting classification.

Every selectable account is expected to map either to a valid balance-sheet position, a valid P&L category, or to a special non-closing function such as the opening balance account.

### 8.2 Custom accounts

The `Kontenverwaltung` area in bookkeeping supports creating, editing and deleting company-specific accounts. A new account requires a numeric unique account number, a name and a template account. Its inherited classification is stored as a snapshot (`seite`, `pos` or `kat`, with `vorlage` identifying the template), not dynamically recalculated when the template changes.

Custom accounts are merged into account lookup and selection lists without duplicate numbers. The UI supports editing the name and, for unused accounts, changing the template. The account number is not editable in the edit form. Deleting a custom account or changing its accounting classification is blocked if it is referenced by bookings found in the current or historical annual journals. The checks are part of the application workflow, not a guarantee against arbitrary external modification of stored files.

### 8.3 Important included account groups

The account catalog includes, among other things:

- multiple bank accounts;
- receivables/payables;
- fixed and financial assets;
- participation and investment income;
- tax accounts;
- opening balance account 9000;
- current-asset securities;
- trading-company gain/loss accounts;
- foreign withholding-tax account;
- bank/depot/order-fee account 6855;
- VAT/reverse-charge/intra-community acquisition accounts.

### 8.4 SKR04 glossary

The application contains a searchable SKR04 glossary with explanations for selected accounts. The same search logic is used in the bookkeeping help and glossary UI.


### 8.5 Alternative account names and effective account lookup

Users can set or reset a company-specific alternative name for an account. `SKR04.setEigene(customAccounts, aliases)` registers the company-specific data. `kontoFinden(nr)` and `alleKonten()` resolve the effective accounts and names; `standardKonto(nr)` accesses the unmodified standard account.

Name precedence: nonempty alternative name > custom-account name > standard-account name. The effective account name is used in account selection and in the account PDF heading (section 31.3). Aliases do not modify balance-sheet/P&L mappings. The account-management UI separates `Eigene Konten` and `Alternative Kontenbezeichnungen` using equal-level headings and a divider; the save button is bottom aligned.

### 8.6 Chart-of-accounts update compatibility

The standard chart files are replaceable code resources; custom accounts and aliases are stored per company in `unternehmen.json` or the corresponding IndexedDB company object, shared across financial years. Updating the standard chart files alone does not overwrite these records.

| Standard chart update | Result |
|---|---|
| Standard account renamed | Existing alternative name remains effective |
| New standard account with unused number | Appears in the effective chart |
| New standard account collides with custom number | Custom account and saved classification prevail; `rahmenKonflikt` warning in account management |
| Template account mapping changes | Existing custom-account classification snapshot is retained |
| Standard account removed | Alias remains stored; removal does not automatically create a usable account |
| Custom account referenced by existing journal entries | UI prohibits deletion and template/classification change; name remains editable |

An alias for a missing account is shown as retained in the account-management UI. The account report may use that retained alias when resolving a historical account number. Historical standard accounts that disappear still require review; the extension does not automatically reconstruct their mapping. Backups and upgrades must preserve company data separately from the standard chart files.

---

## 9. Bookkeeping journal

### 9.1 Journal entries

Running bookkeeping records journal entries with at least:

- booking date;
- booking text;
- debit account;
- credit account;
- amount;
- status/fixation data and related metadata;
- optional numeric receipt number (`belegnummer`) and receipt position (`belegposition`).

The application calculates account balances from journal entries and maps closing balances into HGB positions.

### 9.2 Entry validation

Before a booking is accepted, the checking logic can detect or warn about:

- missing required values;
- debit account equal to credit account;
- suspicious expense-to-expense postings;
- date outside or after the expected reporting period;
- use of opening balance account 9000 outside the opening-balance workflow;
- capital-account special cases.

### 9.3 Autocomplete

Booking-text autocomplete learns from prior journal entries and can suggest debit and credit accounts. Storno entries are excluded from learning suggestions.

### 9.4 Keyboard workflow

The booking form supports keyboard-oriented entry, including navigation between fields, direct booking, and field reset shortcuts.

### 9.5 Templates and recurring bookings

Users can maintain booking templates containing a name, text, debit/credit accounts, and optional default amount.

Templates can be marked recurring with monthly, quarterly, or yearly cadence. The application calculates the next due date and can list currently due templates.

The optional feature `features.booking-templates` defaults to `true`. If disabled, the bookkeeping view omits the entire template-management section, the booking-form template selector and the recurring-booking reminder/actions; template event handlers are not bound. Existing company-specific `eigeneVorlagen` data, including recurrence metadata, remains unchanged in persistence and complete backups and becomes available again on re-enabling. Cross-year booking search, normal booking entry, and chart-of-accounts template inheritance are independent of this setting. Website mode retains the built-in enabled default.


### 9.6 Receipt number and receipt position

The `Buchung erfassen` form provides two separately configurable optional fields, `Belegnummer` and `Belegposition`, side by side directly above `Buchung hinzufügen`. Both participate in the keyboard entry workflow. Receipt position is effective only when receipt number is enabled. The configured combination false/true is normalized to false/false in the effective configuration, without rewriting the local configuration file.

Values are digit strings or empty strings, not monetary or numeric quantities; leading zeroes are preserved (e.g. `"0017"`). Signs, decimal points, letters and whitespace are invalid. Older bookings may omit these properties. No uniqueness or sequential-number requirement is imposed by these fields. They are distinct from booking IDs, document hashes and the invoice-number sequence.

```json
{
  "id": "B-example",
  "datum": "2026-03-15",
  "soll": "6855",
  "haben": "1830",
  "text": "Kontoführungsgebühr",
  "betrag": 12.34,
  "belegnummer": "0017",
  "belegposition": "12"
}
```

The metadata is persisted in the booking and included in full backups. It is included in the fixation hash when nonempty (section 12.3). Disabling a feature does not remove or modify previously stored values, including those of fixed bookings. The shared `receipt-fields.js` policy controls the effective feature dependency and non-mutating projections for all receipt-related booking views, imports, exports and the external booking API.

| Configured number | Configured position | Effective receipt columns/fields |
|---|---|---|
| false | false | none |
| false | true | none (dependent position disabled) |
| true | false | receipt number only |
| true | true | both |

The booking entry form, DATEV preview, booking journal and both booking PDFs omit the column entirely when receipt number is off. When only receipt number is on, the combined column is labeled `Belegnr.` (journal PDF: grouped `Beleg` / `Nr.`), without any position value. CSV and JSON exports omit disabled headers and properties, not just their values. GDPdU schema/data, the tax-adviser package, DATEV field mapping and external booking API obey the same effective policy. The original receipt attachment/hash, invoice-number sequence, raw storage/backup and audit-chain data are independent of these two optional fields. Storno records may internally retain original receipt metadata for traceability. Re-enabling features makes retained metadata visible again.

### 9.7 Cross-year booking search and copy

`Buchung suchen und kopieren` is an optional subsection integrated into the lower part of the `Buchung erfassen` card. It is visually separated from the booking-entry fields by additional vertical spacing and a horizontal separator directly above its heading. If `features.booking-search` is disabled, the complete subsection including separator, heading, search input and results is omitted. Results update as the user types. The search loads the current journal and other annual journals of the active client without changing the selected closing. Historical data is read only.

- Arbitrary text substrings, not just complete words or prefixes, are supported.
- Whitespace-separated fragments are combined with AND; matching is case-insensitive, removes combining diacritical marks and normalizes `ß` to `ss`.
- An empty query returns no results. The newest N matches by booking date are retained and displayed in ascending order (oldest at top, newest at bottom). N defaults to 10 and is configurable.
- The result list includes date, booking text, debit/credit accounts, amount and a `Kopieren` action.
- The implementation is a linear in-memory search using `public/shared/booking-utils.js`; historical journals are loaded on demand and cached for the search/render session. No persistent or inverted index is used.

Copying only populates the `Buchung erfassen` form with date, text, debit, credit and amount. Replacing an existing draft requires confirmation. Receipt fields and selected document/template are cleared; fixation, hashes, document metadata and reversal references are not copied. The source booking is unchanged. No booking ID, journal entry or protocol entry is created by copying. The user must review/edit the draft and explicitly submit it with `Buchung hinzufügen` (or the existing manual keyboard command). Normal validation and persistence then apply.

Target date construction: year = closing-date year; month = `letztesErfassungsdatum` (last recorded entry date), otherwise the last stored valid booking date for older data, otherwise January; day = original booking day, clamped to the last calendar day of the target month. The new date must lie inside the target fiscal period. The last-entry metadata is updated by successful booking entry, supported import workflows and API upsert. For non-calendar fiscal years, the constructed date can fall outside the period and is rejected rather than silently moved to another year.

Copying is rejected for a finalized closing, or a missing effective account. The normal booking validation runs upon manual submission. No automatic fixation takes place.

### 9.8 Configurable calendar display and entry

`display.date-format` supports `dd.MM.yyyy` (default), `yyyy-MM-dd`, `dd/MM/yyyy`, `MM/dd/yyyy`, and `dd-MM-yyyy`. Unsupported formats cause configuration validation failure. The setting is loaded through `/api/config` in self-hosting mode; website mode uses the German default.

`public/shared/date-ui.js` provides `DateUI.configure`, `format`, `parse` and `install`. It enhances existing HTML date inputs with a formatted text input and calendar button, preserving the original native field, its ISO value and event handling. A mutation observer also enhances newly rendered forms/dialogs. Manual input checks real calendar dates, leap years, required fields and min/max constraints. Invalid visible input is marked and normal action clicks are blocked until corrected. The calendar popup itself remains browser-dependent; browsers without `showPicker()` expose a native-field fallback.

The configured format applies to date displays routed through `datumDe`, the booking form/list/search and DATEV preview, and formatted dates in the journal/account PDFs, balance-sheet PDF and invoice presentation. Existing free-text labels are not rewritten. Native calendar popup appearance and machine-readable data formats are not controlled by the setting.

Internal booking dates remain ISO `yyyy-MM-dd`; JSON, journal CSV, DATEV, XBRL, e-invoice XML, API dates and hash inputs retain their original format conventions. No migration of historical dates is needed. ISO calendar dates are interpreted and formatted as calendar-day values without UTC/local-time conversion, so deadlines and recurring-template dates remain identical across time zones.

### 9.9 Optional bulk deletion of journal entries

When `features.bulk-delete-bookings` is enabled and at least one entry is individually deletable, the journal toolbar shows `Alle löschbaren Buchungen löschen` immediately after `Salden in Bilanz/GuV übernehmen`. Both individual and bulk deletion use the shared `BookingUtils.canDelete` predicate (not fixed) and `BookingUtils.deleteBookings` operation. The confirmation shows the number of entries to remove; cancellation performs no write. Only entries in the active closing are targeted. Fixed entries, their order, booking content and hash chain are preserved. When the last reversal of an original entry is deleted, its cancellation marker is reset, as in individual deletion; the marker is intentionally outside the hash input. If another reversal remains, the cancellation marker is retained. The operation saves through the existing persistence flow, records the number removed in the change protocol, and rerenders the journal and balance list. It does not automatically transfer balances into the financial statements. Individual deletion remains available regardless of the switch. Default: disabled.

### 9.10 Optional destructive-button appearance

`features.light-pink-buttons` (default `false`) applies the CSS class `light-pink-buttons` to the document root in self-hosting mode. The shared stylesheet gives `.btn-gefahr` and `.btn-warn` a light pink background (`#fff5f8`), red text, and a darker pink hover background. This includes compact destructive actions in invoice/customer screens. The setting is independent of `features.light-blue-buttons`; primary and ordinary actions are unaffected by the pink setting. Both new options are disabled by default in website mode.

---

## 10. Opening entries / balance carry-forward

For an annual statement, beginning balances can be brought forward using opening balance account 9000.

The opening-entry workflow:

- obtains balances from a prior closing;
- creates the required opening entries;
- posts against account 9000;
- supports bookkeeping-driven annual statements starting from carried-forward balances rather than zero.

The closing checklist can detect whether opening balances have been posted.

---

## 11. Reclassification / transfer bookings

The application supports reclassification between accounts.

Two modes are implemented:

1. direct reclassification (`target debit / source credit` for a standard asset-to-asset transfer);
2. two-step transfer through a transit account, defaulting to account 1460 but allowing an override.

The transit-account workflow produces two entries whose transit balance nets to zero.

Invalid reclassifications such as identical accounts, missing accounts, or zero amount are rejected.

---

## 12. GoBD-oriented fixation, cancellation, and auditability

### 12.1 Fixed bookings

Bookings can be fixed/finalized so that they are treated as immutable in the normal editing workflow.

### 12.2 Cancellation

Corrections are performed through storno/reversal rather than silently rewriting fixed bookings. The closing/balance logic excludes canceled pairs appropriately so that a booking and its reversal net out.

### 12.3 Cryptographic audit chain

`public/shared/pruefkette.js` implements a SHA-256 chain over fixed bookings.

The chain:

- is deterministic;
- extends when later bookings are fixed;
- detects later content modification;
- remains stable across cancellation marking according to the implemented rules;
- includes the receipt-number/position pair in the canonical input when either value is nonempty. The original canonical text is retained for bookings with both fields absent or empty, preserving historical hashes. Changing nonempty receipt metadata after fixation is detectable.

### 12.4 Document hashes on bookings

A booking may optionally hold metadata for an external receipt/document:

- file name;
- size;
- SHA-256 hash.

The actual receipt file remains under user control; OpenBilanz stores the hash as a verification reference.

---

## 13. Assets and depreciation

OpenBilanz contains an asset register and depreciation workflows.

Supported concepts include:

- fixed-asset records;
- linear depreciation;
- degressive depreciation where configured;
- annual depreciation calculation;
- generation of depreciation postings into the journal;
- asset schedule (`Anlagenspiegel`);
- asset disposals;
- extraordinary/partial-value write-downs;
- disposal columns in the asset schedule.

The annual-closing checklist can warn when assets exist but no depreciation accounts appear to have been posted.

---

## 14. Bank imports and account assignment

### 14.1 CAMT.053

The application can parse ISO-20022 CAMT.053 account statements, extracting transaction direction, amount, date, partner information, and purpose text.

Invalid/non-XML input or files without expected transaction entries are rejected.

### 14.2 MT940

The application can parse SWIFT MT940 statement data, including dates, debit/credit direction, amounts, and purpose text.

### 14.3 Account-assignment rules

Bank-import classification can use:

- built-in matching rules;
- user-maintained search-term → account mappings.

User rules take precedence over built-in defaults.

---

## 15. Broker import

The import layer contains support for Interactive Brokers Flex XML reports.

It can recognize at least:

- trades;
- dividends;
- withholding-tax entries.

The parser rejects empty/unsupported input.

---

## 16. DATEV import and export

### 16.1 DATEV import

The project parses DATEV EXTF booking batches and converts rows into OpenBilanz booking structures, including debit/credit direction.

Input without an EXTF header is rejected.

OpenBilanz provides a per-file character-encoding selector to the import UI. The configured default is `utf-8` (the original application default). Windows-1252 can be selected or configured locally. Available values: `windows-1252`, `utf-8`, `iso-8859-1` (mapped to Windows-1252 in this implementation), `utf-16le`, `utf-16be`, and `auto`. Changing the selector rereads the file and regenerates the preview. The binary decoder in `booking-utils.js` checks UTF-16 BOMs, then strict UTF-8 validity, then falls back to Windows-1252 in auto mode. Auto detection is heuristic, not general encoding identification. The selector controls only input decoding; decoded JavaScript strings are persisted as UTF-8 JSON, independently of the source code page. Existing malformed UTF-8/JSON files are not silently repaired or treated as missing. Disk reads report the file path on decoding/parse errors. HTTP JSON requests are decoded from the complete byte buffer as strict UTF-8.

When enabled, receipt-number import reads `Belegfeld 1` as a digit string and rejects nonnumeric values. Receipt-position import parses the leading pattern `digits + ". "` in the booking text; e.g. `12. ABC` becomes position `12` and text `ABC`. A normal text starting with that pattern is indistinguishable from an encoded position. Disable the respective receipt feature before import when such external data must not be interpreted as receipt metadata. Disabled receipt-number mapping does not preserve the foreign field as receipt metadata. Disabled position mapping leaves the numeric prefix in the original booking text and does not create a position property; disabling receipt number also disables position parsing. Disabled fields are omitted from the preview and newly imported booking records.

The importer interprets booking dates using the fiscal-year start in the EXTF header. Leading zeroes in an imported account number are normalized only when the original number is unknown and the corresponding four-digit account exists. Selected bookings are checked for valid dates within the target fiscal period, positive amount and different debit/credit accounts.

### 16.2 DATEV export

OpenBilanz can generate a DATEV EXTF booking batch from a closing/journal.

The generated export contains the program version so the source software state remains traceable.

The DATEV export continues to use UTF-8 with BOM; there is no configurable export encoding in this release. Receipt mapping:

| OpenBilanz booking property | DATEV EXTF field |
|---|---|
| `belegnummer` | `Belegfeld 1` |
| `belegposition` + `text` | `Buchungstext`: `12. ABC` for position `12` and text `ABC`; plain text if position is empty |

The exporter rejects booking texts longer than 60 characters (including the position prefix), multiline texts, and receipt numbers exceeding 36 characters rather than silently truncating them. The EXTF column layout is fixed: `Belegfeld 1` remains present but empty when receipt number is disabled. A position prefix is emitted only when receipt position is effective. Length validation applies to the actual emitted values. Existing hidden metadata is not exported and is not changed in storage.

Regression tests cover the original roundtrip, receipt mapping, preservation of leading zeroes and dates in a non-calendar fiscal year. Real-world compatibility with the user's Lexware and tax-adviser files remains to be verified.

### 16.3 Export comparison

The application can remember a hash of the previous DATEV output and report whether a later export is identical or differs in record count/state.

---

## 17. Import history and duplicate detection

OpenBilanz maintains an import protocol for supported import formats.

An import-log entry can contain:

- format;
- number of imported entries;
- date range;
- skipped duplicate count;
- source filename;
- source-file hash.

Known source-file hashes can be detected as repeated imports.

The log is maintained newest-first and bounded to a maximum length.

`Importierte Daten verwerfen` clears the selected source file and its preview without importing any entries or modifying previously accepted bookings. This applies to DATEV, bank/broker and e-invoice previews. Stale asynchronous file reads do not recreate a discarded preview.

---

## 18. VAT advance return (UStVA) preparation

The UStVA module derives VAT-relevant figures from journal accounts and period filters.

Implemented areas include:

- standard output VAT and input VAT;
- 19% and reduced-rate account handling;
- period filtering;
- debit (`Soll`) versus cash (`Ist`) taxation guidance/checks;
- small-business (§ 19 UStG) handling;
- reverse-charge transactions under § 13b UStG;
- tax-free transactions;
- automatic mapping of selected reverse-charge accounts to official key figures;
- intra-community acquisition tax and deductible acquisition input VAT;
- consistency warnings for mismatched tax/input-tax account balances;
- warnings where generic accounts prevent a reliable automatic assignment;
- protection against potential manual + booked double recording.

For small businesses, § 13b and intra-community acquisition tax remain reportable where the implemented statutory special rule requires it.

A readiness checklist checks journal fixation and VAT/account consistency for the selected period.

---

## 19. Tax estimation

The tax module estimates corporation tax, solidarity surcharge, and trade tax based on the configured/derived tax basis.

Implemented concepts include:

- year-dependent corporation-tax rates;
- solidarity surcharge;
- trade-tax calculation;
- § 8b KStG participation/dividend treatment;
- special treatment for trading stock under § 8b(7) KStG;
- participation threshold handling for dividend treatment;
- extended trade-tax reduction for qualifying real-estate companies;
- simple trade-tax real-estate reduction based on property tax;
- corporation-tax loss carryforward;
- trade-tax loss carryforward;
- minimum taxation with year-dependent rates;
- trade-tax additions under § 8 GewStG;
- hidden profit distribution adjustments;
- credit for qualifying foreign withholding tax under § 26 KStG with a cap.

The application labels these values as estimates/supporting calculations rather than a replacement for a tax return or professional advice.

---

## 20. Foreign-currency valuation

The foreign-exchange helper supports year-end valuation logic for receivables and liabilities.

It distinguishes short-term and long-term items and applies the implemented HGB lower-/higher-value principles appropriately.

---

## 21. Annual-closing readiness checklist

The closing module provides a structured annual-closing checklist.

It checks, depending on available data, areas such as:

- beginning balances/opening entries;
- depreciation postings;
- tax provisions;
- prepaid/deferred items;
- fixation of journal entries;
- balanced balance sheet.

Checklist entries have status semantics such as OK, open, and informational.

---

## 22. BWA

OpenBilanz can derive a business-management analysis (BWA) with key figures from the accounting data.

A free-text BWA comment can be stored with an annual closing.

The balance-list UI can display monthly trend sparklines per account.

---

## 23. Capital-yield-tax assistant

The project contains an assistant for distributions, including calculation of 25% capital-yield tax plus solidarity surcharge according to the implemented workflow.

---

## 24. E-Bilanz and XBRL

### 24.1 Taxonomy mapping

HGB positions are mapped to the E-Bilanz taxonomy in `public/shared/taxonomie.js`.

The project targets taxonomy 6.9 in the analyzed version.

### 24.2 Generated formats

The XBRL module can generate:

- a pure XBRL instance;
- an `EBilanz` container intended for ELSTER-oriented transmission workflows.

The generated data includes balance/P&L facts and reporting-period context.

### 24.3 Account evidence

When bookkeeping data is available, account balances can be grouped by HGB position and emitted as account evidence (`Kontennachweis`).

For direct-entry cases without a journal, the implementation can mark/use the corresponding hardship/direct-entry handling defined by the project.

### 24.4 Validation

The application contains browser-side consistency checks and supports deeper validation against the official taxonomy with Arelle.

Arelle/Pyodide support requires the relevant setup resources and is treated as an additional validation layer rather than part of the core arithmetic.

For self-hosting, `lib/validate.js` reads the configured Python executable, taxonomy directory/package, enable flag and validation timeout. Python availability is checked using `execFileSync` with separate arguments; validation uses `spawn` without a shell. An explicit taxonomy package takes precedence over directory discovery. Disabled validation returns an informational result instead of running Arelle. The existing browser/Pyodide path remains separate. These changes do not constitute an ERiC transmission implementation.

---

## 25. Printable financial statements and PDFs

The application provides printable views for:

- balance sheet;
- P&L;
- notes/appendix.

It can also generate PDFs using `pdf-lib` when that optional dependency/resource is available.

The balance-sheet PDF code supports:

- HGB position extraction;
- annual result/capital special cases;
- P&L rendering;
- notes paragraphs;
- managing-director names;
- interactive/accompanying form fields where configured.

There is also a signature-PDF function with fillable fields when the PDF dependency is available.

---

## 26. Disclosure / Unternehmensregister support

The application contains an Offenlegung workflow for the German Unternehmensregister context and corresponding deadlines/help text.

It prepares the relevant closing information/output for the user. The project does not represent itself as an authenticated automatic Unternehmensregister submission gateway.

---

## 27. Deadlines dashboard

The deadlines module derives deadlines from company and closing data and presents them with traffic-light status.

Covered categories include:

- preparation of annual financial statements;
- disclosure;
- retention periods;
- VAT advance returns.

It distinguishes entity size where the statutory preparation period differs and includes special handling for small businesses that nevertheless have VAT filing duties due to § 13b/intra-community acquisition scenarios.

The dashboard associates known transmission channels such as ELSTER or Unternehmensregister where relevant.

---

## 28. Health check

The start-page health check evaluates operational completeness/status, including:

- completeness of master data;
- closing state;
- age of the last backup in website mode.

The website-mode backup age check is intentionally not shown in self-hosting mode because storage/backup semantics differ there.

---

## 29. Backup and restore

### 29.1 `.obz` snapshot

The browser mode supports a complete OpenBilanz snapshot in `.obz` format.

A snapshot contains all clients and their associated company/closing data, not merely the currently selected client.

### 29.2 Optional encryption

`.obz` backups can be encrypted with a password using:

- PBKDF2-derived key material;
- AES-GCM authenticated encryption.

A wrong password is rejected through GCM integrity checking.

### 29.3 Restore

Restore accepts both current multi-client snapshots and older single-company forms, migrates them through the tested migration layer, and atomically replaces the browser stores.

The UI warns that import replaces current data.

### 29.4 Backup-age/change tracking

IndexedDB metadata tracks:

- time of the last export;
- number of modifications since that export.

---

## 30. Self-hosted disk persistence

In self-hosting mode the application persists data as readable JSON files in the configured data directory (`data/` by default).

The store supports:

- per-client company data;
- per-client closings;
- client listing/creation;
- safe filename/client-ID normalization;
- migration from the old layout;
- pre-migration backup;
- guarded client isolation on load.

The project explicitly treats Git history or ordinary file backups as operational history/backup mechanisms, not automatically as a legally certified immutable archive.


### 30.1 Booking and account persistence fields

Company-level fields: `eigeneKonten` (custom account classification snapshots), `kontenNamen` (account-number-to-name map). Closing-level field: `letztesErfassungsdatum` (ISO date of the last recorded booking). Booking-level fields: `belegnummer` and `belegposition` (digit strings or empty/absent). These are additive JSON/IndexedDB fields; older data need not be rewritten. Original backups include the stored properties.

### 30.2 Protection against stale closing writes

`lib/store.js` updates the closing's `geaendertAm` timestamp monotonically on save. `PUT /api/abschluss` compares the supplied timestamp with the currently stored value and rejects an obsolete closing snapshot with HTTP 409. This prevents a stale browser closing from silently overwriting a more recent API booking change. The UI surfaces a reload instruction. Reload the current closing before continuing manual work after external updates. This is closing-level optimistic concurrency protection, not a general database transaction or multi-server locking facility. Multiple Node server processes must not write to the same data directory.

### 30.3 External booking API

This REST/JSON API is available only in self-hosting mode and is implemented in `lib/booking-api.js`, dispatched by `server.js`. It is disabled by default. To enable it, set `api.enabled = true` and a secret of at least 24 characters in `api.token` or `OPENBILANZ_API_TOKEN`, then restart the server. Both endpoints require `Authorization: Bearer <token>`; comparison uses `crypto.timingSafeEqual` for equal-length inputs. Do not commit the secret. The remaining original UI routes are not authenticated.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/buchungen?mandant=standard&jahr=2025` | Retrieve all entries in the selected annual closing |
| POST | `/api/buchungen/upsert?mandant=standard&jahr=2025` | Insert or update one open booking |

`mandant` defaults to `standard`; `jahr` is a four-digit year of the closing date, not necessarily the year of every booking in a non-calendar fiscal year. An existing client and exactly one annual closing must match. No automatic creation of years, clients or accounts takes place. Multiple matching annual closings are a conflict.

#### 30.3.1 Booking upsert contract

The POST body uses UTF-8 JSON:

```json
{
  "datum": "2025-03-15",
  "soll": "6855",
  "haben": "1830",
  "text": "Kontoführungsgebühr",
  "betrag": 12.34,
  "belegnummer": "0017",
  "belegposition": "12"
}
```

The exact composite identity is `(datum, soll, haben, text)`, including case and whitespace. The amount is not part of the identity. Changing a key field can insert a different booking instead of updating the old one; the endpoint does not accept a replacement key or perform deletion. The API validates the ISO date and fiscal-period bounds, positive cent-precision amount, string accounts and text, effective account existence, and the original booking validator. Accounts must differ. Receipt metadata is optional; omit a field to retain its old value on update, or supply `""` to clear it. Use digit strings to preserve leading zeroes. The server also accepts null as an empty receipt value and safe integer numeric values where they satisfy digit validation. For disabled receipt fields, nonempty input is rejected with HTTP 400 and empty input is ignored, including on updates (stored receipt metadata is preserved). Client-supplied ID, fixation/hash and other unsupported fields are ignored.

- Insert: generates `B-API-<UUID>` and returns HTTP 201.
- Update: retains the existing ID, updates permitted fields and returns HTTP 200.
- Fixed matching bookings, reversal-related matches, multiple matches or finalized closings cannot be changed through this endpoint.
- Both successful operations update `letztesErfassungsdatum`, append an audit/protocol entry and save the closing without fixing the booking.

Response shape: `{ "aktion": "inserted" | "updated", "buchung": {...}, "warnungen": [...] }`. Soft booking-validation warnings are returned for the caller to review. Disabled receipt properties are omitted from the returned booking projection.

#### 30.3.2 Booking retrieval contract

GET returns HTTP 200 and a JSON object with `mandant`, numeric `jahr`, `abschlussId` and `buchungen`. The array contains all stored bookings in stored order, including open, fixed and reversal entries. Disabled receipt properties are omitted from the external response; the internal persistence API and backups retain the original records. An external projection is not a complete audit-chain verification input if metadata is hidden. No pagination or date/status filter is implemented. An absent `fest` property in historical/open records means not fixed. Dates use ISO format regardless of the display preference.

#### 30.3.3 Errors and integration constraints

| HTTP status | Meaning |
|---|---|
| 400 | Invalid JSON, year, date, accounts, amount or booking fields |
| 401 | Missing or invalid Bearer token |
| 404 | API disabled, unknown client or missing annual closing |
| 405 | Unsupported HTTP method |
| 409 | Fixed/reversal-related booking, ambiguous booking key/year, or finalized closing on upsert |
| 500 | Unexpected internal error |

Errors use `{ "fehler": "..." }`. The existing server body-size limit applies. Calls are local; the token is not a substitute for application-wide authentication or transport security. See `doc/BOOKING-API.md` for detailed examples.

### 30.4 Separate Java client artifact

The separately delivered Maven project `OpenBilanz_Java_Client.zip` provides `pas.openbilanz:openbilanz-client:1.0.0` for Java 21+ (including Java 23). It is not a runtime dependency of the Node server.

| Java component | Function |
|---|---|
| `OpenBilanzClient` | Typed input/result records, `getBuchungen`, `upsertBuchung`, API exceptions |
| `OpenBilanzHttp` | JDK `HttpClient`, UTF-8 GET/POST and Bearer authentication |
| `Beispiel` | Read-only example by default, explicit `--upsert` for a test write |
| `TransportSmokeTest` | Standalone JDK HTTP transport test |

The typed client uses Jackson Databind, `LocalDate` and `BigDecimal`. Its README documents Maven installation, token environment variable, warnings and HTTP errors. The transport was previously tested with JDK 21; a complete Jackson/Maven build was not verified in the delivery environment. This separate artifact is documented here to describe the integration contract, not as code bundled in OpenBilanz itself.

---

## 31. Booking exports (Buchungen-Export)

### 31.1 Machine-readable journal exports

The former `Journal-Export` UI section is renamed `Buchungen-Export`. Existing CSV and JSON exports remain available and include the program version for traceability. The exports include receipt number and position as separate fields only when each respective feature is effective; disabled CSV columns and JSON keys are absent. Older bookings export empty values for enabled fields. GDPdU CSV and index.xml have matching dynamic schemas; if stored metadata is omitted, the UI warns before exporting. Tax-adviser package journal/DATEV files follow the same configuration. Enable all used receipt fields for a complete audit handover. The configured display date format does not alter CSV/JSON dates.

### 31.2 Journal PDF

The feature-controlled `Journal als PDF` button opens a two-tab settings dialog (`Einstellungen`, `Seitenränder`). It downloads the selected annual closing's booking rows as a local PDF. The settings groups are stacked vertically, with radio buttons to the left of their labels.

| Setting | Options / defaults |
|---|---|
| Period | Month, quarter, fiscal year (default) |
| Scope | `Stapel` = open; `Journal` = fixed; all bookings (default) |
| Page format | A4 portrait or landscape (default) |
| Margins in cm | Top 3.7, bottom 3.2, left/right 2.0, header 1.5, footer 2.0; reset action |

Month/quarter selections use the closing-date calendar year, intersected with the selected fiscal period; full-year uses the fiscal period itself. Invalid ranges and insufficient page space are rejected. Margins must be within 0–10 cm, with header/footer distances smaller than top/bottom margins.

Rows are sorted chronologically. The journal includes the booking date, report row number, combined receipt number/position (only effective fields; the column is omitted if neither is enabled), booking text, original booking amount, debit account/amount, credit account/amount, and separate USt debit/credit columns. The USt columns remain empty because the booking model does not retain a separate per-entry tax allocation; actual tax postings are shown as ordinary bookings. The original amount is denominated in EUR as in the booking model, not an additional foreign-currency amount.

Pages include the company name and available address components, report period, scope, repeated table headings, cumulative subtotals at page breaks, final totals, creation date, and global `Seite x / y` pagination. Long booking texts wrap; overly long rows that cannot fit a page produce an error.

### 31.3 Account PDF

`Sachkonten als PDF` uses the same two tabs, period, scope, orientation and margins as the journal. Both dialogs currently default to landscape. The account report adds the choice between all posted accounts and an inclusive numeric account range (`von/bis`). All means accounts occurring in the selected closing's bookings up to the report end, subject to the selected scope, not every unused SKR04 account.

The report groups entries by account number (numeric ascending), with each account beginning on a new page. Rows are chronological and contain date, optional receipt number/position (same policy as journal), booking text, counter-account, debit amount, credit amount and running balance. The opening balance is derived from earlier stored bookings in the closing before the selected period, using the same scope filter. It is not derived from manually entered balance-sheet values or automatically from prior-year closing balances; opening/carry-forward bookings must be present. Balance = opening + debit − credit. Amounts and running totals are accumulated in integer cents. Continuation pages carry the running balance; subtotals and final totals are cumulative per account.

On every page the header includes company name, street, postal code and town where present, and global page numbering. The account title is `Sachkonto <number> – <effective account name>` (e.g. `Sachkonto 1830 – Kraken EUR`), using the precedence in section 8.5. If the account is unavailable, the retained alias is used if present; if no effective name is available only `Sachkonto <number>` is printed. No artificial `Konto <number>` fallback is appended by the report. The period and creation date use the configured display format.

### 31.4 PDF engine and printing boundary

`public/shared/booking-reports.js` implements selection, grouping and a standalone PDF 1.4 generator, using built-in Helvetica/Helvetica-Bold with WinAnsi encoding, font metrics, wrapping, table borders and page layout. Column headers, widths, cells, numeric alignment and total rows are recalculated when the receipt column is omitted. It returns PDF bytes directly in the browser without `pdf-lib` or server-side PDF generation. German umlauts and euro symbols are supported; unsupported Unicode characters cause an explicit error rather than silent substitution. The journal and account report are separate from the optional original financial-statement PDF engine (section 25).

PDF export downloads a file. There is no separate target/printer option; printing is performed by opening the downloaded PDF in a viewer. The existing configuration keys `features.journal-print` and `features.accounts-print` retain their names for compatibility and control visibility of the PDF actions.

---

## 32. GDPdU / audit export

OpenBilanz can create a GDPdU-style data-carrier handover package for tax-audit purposes.

The generated content includes:

- machine-readable CSV journal data, including receipt number and position;
- a descriptive `index.xml`, including the two new receipt-field definitions.

---

## 33. Steuerberater package

The application can create a one-click ZIP package intended for a tax adviser.

The package may contain, according to available closing data:

- balance sheet/P&L/notes as HTML;
- balance list;
- journal CSV;
- journal JSON;
- DATEV EXTF;
- manifest.

The ZIP implementation is self-contained and includes its own CRC/ZIP generation logic. The included journal and DATEV exports carry the receipt metadata; the new PDF booking reports are separate user-triggered exports, not automatically added to this package.

---

## 34. Receipt-number analysis

The receipt-number helper parses receipt-number sequences, identifies the final numeric run as the sequence number, and analyzes numbering continuity.

It can detect:

- missing numbers;
- duplicates;
- separate year/series sequences;
- unparseable numbers.

Very large gaps are abbreviated in display while preserving the exact missing-count calculation. This original sequence-analysis helper is distinct from the booking receipt fields; the latter are optional digit strings and do not enforce sequence continuity or uniqueness.

---

## 35. E-invoice import

### 35.1 Supported input

OpenBilanz can import electronic invoices from:

- XML-based invoices;
- ZUGFeRD/Factur-X PDF files containing embedded invoice XML.

The XML parser supports both major EN-16931 syntaxes used by the project:

- UBL invoice structures, including XRechnung;
- UN/CEFACT CII structures, including Factur-X/ZUGFeRD.

### 35.2 PDF extraction

For ZUGFeRD/Factur-X PDF input, OpenBilanz can locate and extract the embedded XML attachment, including deflate-compressed embedded XML in the tested case.

PDF input without an embedded invoice file produces a clear error.

### 35.3 Parsed data and checks

The parser extracts invoice header/profile information, monetary totals, tax data, and invoice positions.

Implemented plausibility checks include at least:

- gross amount equals net plus VAT;
- sum of positions matches invoice net amount;
- mandatory-field/presence checks represented by the parser.

### 35.4 Duplicate protection

Imported e-invoices can be hashed with SHA-256. A repeated file hash can be recognized and the user can be warned about an earlier import/booking.

### 35.5 Booking an incoming invoice

The e-invoice workflow can transfer a recognized incoming invoice into bookkeeping, normally against trade payables account 3300 according to the implemented booking flow.

---

## 36. Outgoing invoices

### 36.1 Customer master data

Users can maintain customers with fields such as:

- name;
- address;
- country;
- VAT-ID;
- e-mail.

### 36.2 Own invoice data

Invoice sender data can override/generalize company master data for invoice presentation, including address, tax identifiers, register data, contact data, IBAN/BIC.

### 36.3 Invoice number series

The invoice-number generator supports a configurable schema with year and padded sequence placeholders, e.g.:

```text
RE-{JAHR}-{NR:04}
```

The number preview does not mutate state. Final assignment advances the number without gaps within the application flow and resets appropriately across a year change.

### 36.4 Draft and finalization

Outgoing invoices can be saved as drafts without invoice number or booking.

Finalizing/sending:

- assigns the next invoice number;
- freezes the invoice according to the workflow;
- generates accounting entries;
- integrates invoice/booking fixation with the audit chain.

### 36.5 Tax modes

Outgoing invoices support tax modes including:

- normal domestic VAT;
- § 13b reverse charge;
- intra-community tax-free supply;
- EU service reverse charge;
- § 19 small-business treatment;
- § 4 tax-free transactions.

The selected mode influences XML tax category, exemption/reverse-charge text, VAT calculation, and accounting entries.

### 36.6 Automatic postings

For a standard 19% invoice, the implementation creates separate receivable-to-revenue and receivable-to-VAT entries.

Reduced-rate invoices use the configured reduced-rate revenue/VAT accounts.

Reverse-charge and tax-free scenarios use dedicated revenue accounts without ordinary output-VAT postings.

Invoices containing mixed VAT rates produce separate entries per VAT rate.

---

## 37. XRechnung generation

OpenBilanz can generate XRechnung-compatible XML in both:

- UBL syntax;
- UN/CEFACT CII syntax.

The implementation supplies the XRechnung customization/guideline identifiers expected by the project.

Generated invoices can include:

- seller and buyer information;
- invoice number and dates;
- service date/period;
- order/reference data;
- Leitweg-ID where applicable;
- invoice lines with UN/ECE unit codes;
- tax category and exemption/reverse-charge reason;
- totals;
- SEPA payment information derived from IBAN.

The test suite verifies a roundtrip where generated UBL/CII XML is parsed back into corresponding invoice values.

External KoSIT validation remains recommended for production use because the project itself does not embed the full Java/XSLT Schematron validator in the browser.

---

## 38. ZUGFeRD / Factur-X hybrid PDF generation

With the optional PDF resources installed, OpenBilanz can generate a hybrid PDF containing:

- a human-readable invoice layout;
- embedded Factur-X/CII XML named `factur-x.xml`;
- `AFRelationship=Alternative` association;
- PDF metadata.

The embedded XML can be read back by OpenBilanz’s own parser.

The source documentation explicitly states that strict PDF/A-3 conformance has not been externally proven by Mustang for the analyzed implementation. Therefore the function should be understood as implemented hybrid-PDF generation, not a guaranteed external PDF/A-3 certification.

---

## 39. VAT-ID validation

### 39.1 Offline structural validation

The application validates EU VAT-ID formats locally.

For selected countries it also implements check-digit algorithms, including at least:

- Germany;
- Austria;
- Netherlands;
- Italy.

Other supported country formats can pass structural validation with a notice if no check-digit algorithm is implemented.

### 39.2 VIES online validation

In self-hosting mode, the user can explicitly initiate an online VIES check.

The operation:

- is opt-in per click;
- sends the VAT-ID to the EU VIES service;
- can archive the validation result/date and returned name information with the customer record.

---

## 40. Shareholder resolutions

The application contains a generator for shareholder resolutions, including use cases such as:

- adoption/approval of annual accounts;
- allocation/use of result;
- related GmbH resolution texts represented by the UI.

The generated content uses figures from the selected annual closing where relevant.

---

## 41. GoBD procedure documentation

OpenBilanz includes a guided questionnaire/workflow for producing a GoBD procedure-documentation document from user-entered process information.

---

## 42. Bookkeeping help and glossary

A help area explains common bookkeeping cases with concrete SKR04 posting examples.

Covered themes include standard GmbH bookkeeping and specialized scenarios represented in the current source, such as:

- capital and opening entries;
- investments/securities;
- bank and broker transactions;
- VAT/reverse charge;
- e-invoice workflows;
- trading-company cases;
- options/futures/CFD-related accounting guidance;
- foreign-currency valuation;
- mining and other specialized examples added by the project.

The help content is guidance embedded in the application and not a substitute for professional advice.

---

## 43. Command palette / navigation search

The application provides a fuzzy command search activated through the documented keyboard shortcut (Cmd/Ctrl+K).

Search targets can include:

- application tabs/pages;
- closings;
- SKR04 accounts;
- glossary entries.

The fuzzy scorer prefers compact matches over widely scattered subsequences.

---

## 44. Onboarding

On first use, the UI can display a short guided tour covering core concepts such as:

- the two entry modes;
- fixation;
- command/search navigation.

The user can disable future display through browser local storage.

---

## 45. Data interchange formats

The project supports or generates the following principal interchange/storage formats:

- OpenBilanz `.obz` complete snapshot;
- JSON disk storage in self-hosting mode;
- journal CSV;
- journal JSON;
- DATEV EXTF;
- GDPdU CSV + `index.xml`;
- CAMT.053 XML import;
- MT940 import;
- Interactive Brokers Flex XML import;
- XRechnung UBL XML;
- XRechnung CII XML;
- ZUGFeRD/Factur-X hybrid PDF;
- E-Bilanz/XBRL XML;
- tax-adviser ZIP package;
- generated financial-statement/invoice PDFs where the optional PDF library is installed;
- standalone journal and account PDF 1.4 exports;
- UTF-8 JSON via the optional external booking REST API;
- local HOCON-subset configuration files (configuration, not accounting data).

`DATENFORMATE.md` contains the project-level format details and should remain consistent with this functional specification when formats change.

---

## 46. Security-relevant behavior

### 46.1 Localhost default

The Node server binds to loopback by default and intentionally does not expose bookkeeping data to the LAN unless explicitly configured.

### 46.2 Authentication boundaries

The original self-hosted UI/API routes do not implement general user authentication. Only the optional external booking endpoints require the configured Bearer token. They default to disabled. The frontend configuration endpoint does not disclose secrets. Network exposure remains unsafe without external protection and requires explicit opt-in; enabling the booking API does not secure the original routes. Keep the installation on loopback and protect the local config, data and backups using filesystem access controls.

### 46.3 Static-file path protection

Static-file serving normalizes requested paths and enforces the `public/` directory boundary.

### 46.4 HTTP response hardening

The server sends headers such as:

- `X-Frame-Options: DENY`;
- `X-Content-Type-Options: nosniff`.

Filename values used in download headers are sanitized against header injection.

### 46.5 Request-size limit

JSON request bodies are capped at approximately 5 MB by the server body reader.

### 46.6 Local-data philosophy

Bookkeeping data stays local unless the user explicitly invokes an external function such as VIES. External setup tools may download software/taxonomy dependencies but are separate from routine bookkeeping data flow.

---

## 47. Version traceability

The project version is maintained in `package.json` and stamped into `public/shared/version.js` through `npm run stamp`.

Exports such as XBRL, DATEV, and journal outputs include or can include the program version so that an exported result can be associated with the generating software version.

---

## 48. Automated tests

The project uses the original custom Node-based runner (`tests/run.js`) plus Node’s built-in test runner for additional bookkeeping features (`tests/bookkeeping.test.js`), both invoked with:

```text
npm test
```

On 2026-12-15, `npm test` was rerun against the current OpenBilanz source tree for this specification update. Results:

```text
Original runner: 290 reported OK, 0 failures (includes 3 explicitly skipped optional cases)
Bookkeeping regression runner: 35 passed, 0 failed, 0 skipped
```

The original runner labels the skipped cases as OK; they are not evidence of executed integration coverage. The module-name refactoring was additionally checked using JavaScript syntax validation and browser-global/module-reference smoke tests; a full interactive browser test was not repeated for this refactoring.

The persistent-context browser flow was also verified with Chromium using an injected HTTP bridge to the Node server: client/closing navigation, refresh, server restart, missing closing, disabled feature, malformed and semantically invalid context.

The suite covers, among other things:

- balance-sheet/P&L calculations;
- capital special cases;
- SKR04 completeness/mapping;
- closing from journal balances;
- tax calculations;
- VAT advance-return calculations;
- XBRL generation;
- DATEV import/export and roundtrip;
- CAMT/MT940/IBKR imports;
- journal/GDPdU export;
- SHA-256 audit chain;
- e-invoice parsing;
- XRechnung UBL/CII generation and roundtrip;
- outgoing-invoice numbering/postings;
- VAT-ID format/check-digit validation;
- FX valuation;
- templates/autocomplete;
- receipt-number analysis;
- client migration/isolation;
- `.obz` backup encryption/restore;
- deadlines, health checks, and closing readiness;
- PDF extraction/calculation helpers.

Some optional dependency-dependent tests report themselves as skipped when `fake-indexeddb` or `pdf-lib` is not installed in the current environment. This does not indicate a failing core test; it means those optional integration paths were not executed in that run.


### 48.1 Additional bookkeeping regression coverage

The 31 additional regression tests cover HOCON parsing, priority and validation; persistent account overrides and collisions with standard chart updates; cross-year search algorithm and date construction; numeric receipt metadata; ANSI/UTF-8 decoding; DATEV receipt and non-calendar-year roundtrips; journal/GDPdU fields; backward-compatible hash input and tamper detection; API upsert, ambiguity, fixed-entry protection and client isolation; PDF filters, account range, opening balances and pagination; calendar parsing, configurable display formats and effective account names in the account report; UTF-8 disk roundtrips and rejection of malformed files, UTF-8 configuration defaults, optional button styling configuration, draft-only copy behavior, and all four receipt feature combinations across HOCON, CSV/JSON/GDPdU, DATEV, multipage PDF (both orientations), external API and preservation of historical data. Chromium UI smoke checks with an injected HTTP bridge to the Node server verified all four combinations for the form, DATEV preview, journal and CSV/JSON/PDF downloads. The booking-template switch was additionally tested for configuration validation, preservation of persisted templates and independence of booking search; Chromium smoke checks verified enabled, disabled and re-enabled states, including selection of a template into the booking form. The three new tests cover the independent bulk-deletion and pink-button switches, exact draft selection, preservation of fixed entries and the hash chain, and reversal-marker handling. Chromium smoke checks with an injected HTTP bridge verified all four switch combinations, button placement, cancellation, persisted deletion, individual deletion, and computed CSS colors with the blue-button option enabled. Direct browser navigation was blocked by the test environment.

Earlier delivery checks (not repeated as part of this documentation-only update) included local HTTP integration, a Chromium UI test using an injected test-fetch connection, PDF rendering with Poppler, and an English-language Chromium date-widget test. The complete Windows-browser/production workflow, real tax-adviser DATEV files, live Arelle/ERiC and physical printer behavior were not verified. The Java transport smoke test was previously run independently; the full Jackson client build remains unverified.

---

## 49. Explicit implementation limitations in the analyzed source

The following limitations are explicitly represented by source documentation or implementation boundaries and therefore form part of the current functional specification:

1. **No application-wide user authentication in self-hosted mode.** Only the optional booking API is token-protected. Network exposure is unsafe unless protected externally.
2. **Strict ZUGFeRD PDF/A-3 conformance is not claimed as externally Mustang-validated** by the project documentation.
3. **Full external XRechnung conformance should be checked with KoSIT** for production use; OpenBilanz does not embed the complete KoSIT Java/Schematron validator in the browser.
4. **Deep E-Bilanz validation depends on Arelle/taxonomy setup.** The internal calculation and XBRL creation are separate from that external validator layer.
5. **GoBD-compliant long-term retention is the user’s operational responsibility.** OpenBilanz provides fixation, hashes, backups, audit structures, and exports but does not itself constitute a certified immutable archive.
6. **Website storage is not a backup.** `.obz` exports must be saved independently.
7. **Some functions are marked by project documentation as implemented but not yet operationally/externally verified.** This does not mean they are absent; it means the project itself distinguishes implementation from real-world validation.
8. **Restricted HOCON parser.** No includes, substitutions, arrays or string concatenation; no automatic reload or all-in-one installer.
9. **DATEV compatibility boundary.** Import encoding is selectable, export remains UTF-8 with BOM. Numeric receipt-number rules and leading numeric text prefixes require care with third-party files. Actual Lexware/tax-adviser exchange has not been validated.
10. **PDF/printing boundary.** Booking reports use WinAnsi fonts and browser-mediated printing, not arbitrary Unicode or direct printer integration. Separate per-booking VAT splits are not stored. Account opening balances depend on stored journal entries.
11. **Historical account handling.** Standard-chart replacement preserves aliases and custom snapshots but does not restore deleted standard-account mappings automatically. Name overrides are company-wide, not time-versioned.
12. **External API scope.** No automatic closing/account creation, pagination, deletion endpoint or key-changing update. The concurrency check is closing-level, not a general transactional multi-process storage mechanism.
13. **Display-format scope.** The native calendar popup remains browser-dependent; stored free text and interchange formats are not reformatted. Date construction for copying uses the closing-date year and may reject dates for non-calendar fiscal years.
14. **Verification boundary.** Optional IndexedDB/PDF integration cases were skipped; full Java client build, real DATEV exchange, physical printing and live Arelle/ERiC validation remain unverified. No GoBD certification is claimed.

---

## 50. Functional invariants to preserve in future changes

The following behavior is fundamental to the current implementation and should be treated as compatibility-sensitive:

1. Existing stored company/closing data must remain readable across additive storage changes.
2. Older single-company data and backups must remain migratable into the multi-client format.
3. Client isolation must prevent a closing belonging to one client from being returned under another client.
4. Fixed bookings must not silently become editable; corrections must preserve the cancellation/audit concept.
5. The SHA-256 chain must continue detecting post-fixation content changes.
6. Existing SKR04 mappings must continue closing into the same HGB/P&L positions unless a deliberate accounting-rule change is made.
7. Custom accounts must remain part of account lookup and retain their inherited accounting classification.
8. Existing historical exports/imports and `.obz` snapshots must remain readable where a migration path exists.
9. DATEV, XRechnung, journal, GDPdU, and XBRL export formats must not be changed incompatibly without explicit format/version handling.
10. Direct-entry and bookkeeping-driven closing modes must remain logically separate.
11. Storno/reversal handling must continue to prevent canceled booking pairs from distorting balances.
12. A complete backup in website mode must include all clients, not just the active client.
13. Network operation must not silently become enabled by default while the application lacks application-wide authentication.
14. Any feature affecting tax/accounting calculations should receive regression coverage in `tests/run.js` and/or `tests/bookkeeping.test.js`.
15. Chart updates must not overwrite company-specific aliases or custom-account classification snapshots. Custom-number collisions must preserve the custom mapping and remain visible to the user.
16. Receipt metadata must preserve leading zeroes, round-trip through supported exports/imports and remain part of the audit hash when nonempty. Historical hashes without metadata must remain valid.
17. Cross-year search must stay client-isolated and read-only with respect to source entries. Copies must create new open identities without old document/fixation/reversal metadata.
18. Display-format changes must not alter stored calendar dates, hash inputs or machine-readable date formats.
19. The external API must default to disabled, require authentication when enabled, reject changes to fixed entries, and preserve the exact documented identity semantics and stale-write checks.
20. The account report must resolve the effective company account name, retain company-address header and global page numbering, and use journal-derived opening balances. Optional UI features must not delete existing data.

---

## 51. Main implementation map

| Area | Main implementation |
|---|---|
| UI/application orchestration | `public/app.js` |
| HGB positions | `public/shared/positionen.js` |
| Calculation/plausibility | `public/shared/berechnung.js` |
| SKR04 curated/full | `public/shared/skr04.js`, `skr04-voll.js` |
| Account closing | `public/shared/kontenabschluss.js` |
| Booking validation | `public/shared/buchungspruefung.js` |
| Opening/reclassification | `public/shared/umbuchung.js`, app workflow |
| Tax | `public/shared/steuer.js` |
| VAT advance return | `public/shared/ustva.js` |
| Assets/AfA | application asset workflow |
| DATEV | `public/shared/datev.js` |
| CAMT/IBKR/e-invoice import | `public/shared/importe.js` |
| MT940 | `public/shared/mt940.js` |
| XBRL/E-Bilanz | `public/shared/xbrl.js`, `taxonomie.js` |
| E-invoice generation | `xrechnung-ubl.js`, `xrechnung-cii.js`, `zugferd-pdf.js`, `pdfa3.js` |
| Outgoing invoices | `public/shared/ausgangsrechnung.js` |
| VAT-ID | `public/shared/ustid.js`, server VIES API |
| Audit chain | `public/shared/pruefkette.js` |
| Receipt hashes | `public/shared/belege.js` |
| Optional receipt field policy | `public/shared/receipt-fields.js`, `lib/config.js` |
| Journal/GDPdU exports | `journalexport.js`, `gdpdu.js` |
| Tax-adviser package | `public/shared/stbpaket.js` |
| Deadlines | `public/shared/fristen.js` |
| Health check | `public/shared/healthcheck.js` |
| Backup format | `public/shared/obz.js` |
| Browser persistence | `public/shared/store-idb.js` |
| Storage abstraction | `public/shared/store-adapter.js` |
| Persistent navigation context | `public/shared/navigation-context.js`, `lib/navigation-context.js`, `public/app.js`, `server.js` |
| Self-hosted persistence | `lib/store.js` |
| Local HTTP server | `server.js` |
| Configuration | `lib/config.js`, `config/reference.conf`, `config/openbilanz.conf.example` |
| Frontend configuration | `server.js` (`GET /api/config`), `public/app.js` (`AppConfig`) |
| Effective account lookup / account management | `public/shared/skr04.js` (`setEigene`, `kontoFinden`, `alleKonten`), `public/app.js` |
| Search, copy date, receipt validation, DATEV decoding | `public/shared/booking-utils.js`, `public/app.js` (`loadAllClientBookings`, `bindBookingSearch`) |
| Configurable calendar display/input | `public/shared/date-ui.js`, `public/app.js`, `public/styles.css` |
| Journal/account PDF | `public/shared/booking-reports.js`, `public/app.js` (`showBookingReportDialog`) |
| Server-side Arelle configuration | `lib/validate.js`, `lib/config.js` |
| External booking API | `lib/booking-api.js`, `server.js` |
| Closing optimistic concurrency | `server.js`, `lib/store.js`, `public/shared/store-adapter.js` |
| Configuration, bookkeeping and API documentation | `doc/CONFIGURATION.md`, `doc/BUCHHALTUNGSFUNKTIONEN.md`, `doc/BOOKING-API.md` |
| Separate Java client | `OpenBilanz_Java_Client.zip` (Maven project, package `pas.openbilanz`) |
| Regression tests | `tests/run.js`, `tests/bookkeeping.test.js` |

---

## 52. Change-management rule for this specification

`doc/FUNCTIONALITY.md` describes the observed functionality of the analyzed OpenBilanz project state. When functionality is intentionally changed, this document should be updated before or together with the implementation so that it remains the authoritative functional specification.

Changes unrelated to the requested feature should not be folded into feature work, and existing persisted data and documented exchange formats should remain backward compatible unless a change explicitly requires otherwise. Keep the configuration and API reference documents, `DATENFORMATE.md`, tests, and this specification synchronized with future changes. Keep feature changes modular to simplify maintenance and upstream integration. Do not introduce dependencies on a particular external application or organization into OpenBilanz. Do not overwrite local configuration or company data during a chart/software update.
