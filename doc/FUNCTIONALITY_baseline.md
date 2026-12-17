# OpenBilanz v2.21.0 – Functionality Baseline

## 1. Purpose and scope

This document describes the functionality present in the unmodified OpenBilanz release **v2.21.0** at Git tag `v2.21.0`, commit `d64162d` (`chore(release): v2.21.0 — SKR04-Glossar Etappe 3 (76→120 Konten)`).

It is intended as a **baseline reference** for later changes and pull requests. It documents functionality that already existed in the upstream v2.21.0 code base and therefore must not be attributed to later extensions.

The description is derived from the source code, `README.md`, `DATENFORMATE.md`, the shared browser/server modules and the v2.21.0 test suite.

Unless explicitly stated otherwise, this document describes implemented program behaviour, not a legal, tax or accounting correctness guarantee.

---

## 2. Application modes and architecture

OpenBilanz uses one browser application with two persistence modes.

### 2.1 Self-hosting mode

The application is started with Node.js (`node server.js` or `npm start`). `server.js` serves the static frontend and exposes a local JSON API. The frontend mode is switched to `selfhost` by the server when `index.html` is delivered.

Data is stored as readable UTF-8 JSON files below the local `data/` directory. The store is multi-client capable and uses this layout:

```text
data/
  mandanten.json
  mandanten/
    <mandantId>/
      unternehmen.json
      abschluesse/
        <abschlussId>.json
```

Writes are performed atomically by writing a temporary file and renaming it.

### 2.2 Website / browser-only mode

The same frontend can run as a static website. In this mode all persistent business data is stored locally in the browser in IndexedDB and is not sent to an OpenBilanz application server.

The IndexedDB database contains separate stores for companies/clients, annual statements and metadata. The browser store supports complete snapshots for backup/import.

### 2.3 Shared persistence abstraction

`public/shared/store-adapter.js` provides one asynchronous contract for both modes. The rest of the UI can load and save companies and annual statements without depending on the concrete persistence backend.

The adapter provides, among other operations:

- load application state;
- select the active client;
- list/create clients;
- save company master data;
- load/save/delete an annual statement;
- generate XBRL;
- validate XBRL;
- in website mode, create/restore complete snapshots and maintain backup metadata.

---

## 3. Multi-client support

OpenBilanz v2.21.0 supports multiple clients/companies.

The default client ID is `standard`. The active client is selected in the UI and is passed transparently through the persistence adapter.

### 3.1 Self-hosted migration

On startup, a legacy single-company filesystem layout is detected and migrated to `data/mandanten/standard/`.

The migration is designed to be lossless and idempotent. It performs a pre-backup, copies instead of destructively moving source data, and verifies the result before completion.

### 3.2 Browser migration

IndexedDB v1 data is migrated to the v2 multi-client schema. Existing data is associated with the default client without changing the historical business values.

---

## 4. Company master data

The application maintains company data needed for accounting, annual statements, invoices, taxes and disclosure. Persisted master data includes, among other fields:

- company name and legal form;
- address;
- register court and commercial-register number;
- tax number and business identification number;
- founding date;
- share capital;
- managing directors;
- company/activity type;
- VAT taxation method (accrual/cash);
- small-business status under § 19 UStG;
- customer and outgoing-invoice master data.

The activity/company type supports at least:

- `operativ`;
- `immobilien`;
- `trading`;
- `hybrid`;
- `vermögensverwaltend`.

The company data has an audit/change log with timestamps so changes to important master data remain traceable.

---

## 5. Annual statements and opening balance sheets

The application supports two principal statement types:

- `EROEFFNUNGSBILANZ`;
- `JAHRESABSCHLUSS`.

An annual statement stores its ID, description, reporting date, fiscal-year range, size class, P&L method, capital block, balance/P&L values, bookings, tax inputs and outgoing invoices.

### 5.1 Opening balance sheet

An opening balance sheet can be entered directly. The application handles the capital structure including:

- subscribed capital;
- paid-in capital;
- called but not yet paid capital;
- treatment under § 272 HGB;
- recognition of a deficit not covered by equity under § 268(3) HGB.

The balance equation is checked continuously.

### 5.2 Guided opening-balance assistant

In addition to the direct form, v2.21.0 includes a guided multi-step assistant for the opening balance sheet. It walks the user through company capital, assets, liabilities/reserves and a final review.

### 5.3 Annual financial statements

Annual statements provide:

- balance sheet according to § 266 HGB;
- profit and loss account according to § 275 HGB;
- notes/appendix fields;
- prior-year comparison;
- statement-readiness checklist;
- plausibility checking;
- print/PDF-oriented output;
- disclosure output;
- E-Bilanz/XBRL output.

### 5.4 P&L procedures

The persisted model supports `GKV`, `UKV` and `KLEINST` as P&L procedure values. The application contains the corresponding statement logic and reduced presentation for micro entities where applicable.

### 5.5 Size-class calculation

The application determines HGB size class from the statutory thresholds and supports the threshold changes applicable from 2024. The resulting class influences presentation and disclosure scope.

---

## 6. Balance-sheet and P&L calculation

`public/shared/berechnung.js`, `positionen.js`, `closing.js` and related modules calculate the presentation values from direct entries and/or bookings.

The application supports:

- balance-sheet hierarchy and automatic subtotaling;
- P&L hierarchy;
- annual surplus/deficit transfer to equity;
- correct handling of contra accounts such as discounts;
- opening-balance capital mappings;
- special § 272 treatment for unpaid contributions;
- prior-year values;
- balance-equation validation.

Directly entered parent values and explicitly entered child values are handled consistently; explicit zero child values can override parent-derived data.

---

## 7. Plausibility and statement checks

The application contains numerous non-blocking plausibility checks, including:

- balance sheet not balanced;
- low equity ratio;
- profit without apparent tax provision;
- depreciation expense without corresponding fixed assets;
- participation income without financial assets;
- securities in current assets and reminder about the strict lower-of-cost-or-market principle;
- material prior-year deviations;
- upper-level values entered while detailed child positions are also populated;
- accounting-specific warnings for unusual account use.

The annual-statement checklist includes checks such as opening balances, depreciation, tax provisions, prepaid/deferred items, booking fixation and balanced balance sheet.

---

## 8. SKR04 bookkeeping

Annual financial statements can use ongoing double-entry bookkeeping based on SKR04.

The bookkeeping view provides:

- booking-entry form;
- booking journal;
- sums and balances list;
- guided transfer between own money accounts;
- opening entries;
- booking fixation and cancellation;
- audit log;
- SHA-256 integrity chain;
- DATEV import/export;
- journal CSV/JSON export;
- GDPdU export;
- custom accounts;
- bank allocation rules;
- booking templates;
- bank/broker imports;
- e-invoice import;
- import protocol.

### 8.1 Booking data

A normal booking contains at least:

- ID;
- date;
- debit account;
- credit account;
- positive amount;
- booking text;
- fixation state;
- optional document metadata/hash;
- optional integrity-chain fields.

### 8.2 Entry workflow

The booking form contains date, amount, text, debit/credit account selection, optional booking template and optional document attachment/hash.

Keyboard workflow:

- Enter moves to the next field;
- Shift+Enter submits the booking;
- Escape clears amount/text while leaving the date.

### 8.3 Booking validation

Before a booking is added, the application checks required values and detects/warns about conditions such as:

- identical debit and credit account;
- invalid or zero amount;
- posting outside the fiscal period;
- unusual expense-to-expense posting;
- use of opening-balance account 9000 outside the opening-entry workflow.

### 8.4 Autocomplete

Booking text autocomplete learns from the existing journal. Previous matching bookings can suggest debit and credit accounts. Storno bookings are excluded from learning.

---

## 9. SKR04 chart of accounts

The chart of accounts combines a curated SKR04 mapping with a generated full coverage list.

The account model maps every selectable account to a valid balance-sheet or P&L destination, preventing postings from silently disappearing during closing.

The curated mappings take precedence over generated mappings for special cases.

The chart includes, among other areas:

- standard operating accounts;
- banking and cash accounts;
- asset/liability accounts;
- accounts for asset-management companies;
- securities and trading-specific accounts;
- foreign withholding tax;
- multiple bank accounts;
- opening-balance account 9000;
- bank charges account 6855.

### 9.1 SKR04 glossary

The application contains a searchable SKR04 glossary with explanatory text for a curated set of accounts. v2.21.0 expands the glossary coverage to 120 accounts.

---

## 10. Custom accounts

The bookkeeping UI already supports company-specific additional accounts in v2.21.0.

A custom account is entered with:

- account number;
- account name;
- template/base account.

The new account inherits the balance-sheet/P&L mapping from the selected template account and then appears in account-selection lists.

Existing custom accounts can be listed and deleted. The original v2.21.0 implementation does not provide the later separate alternative-name/alias management for standard SKR04 accounts.

---

## 11. Guided transfers between own accounts

The bookkeeping view provides a user-friendly transfer workflow between own bank/cash accounts without requiring the user to reason directly in debit/credit terminology.

Transfers can be posted:

- directly as asset-to-asset booking; or
- in two steps through account 1460 (money in transit).

A custom transit-account override is supported by the underlying transfer logic.

---

## 12. Opening entries / balance carryforward

A new fiscal year can receive opening balances from a selected source statement.

The application creates opening postings against account 9000, preserving the balance identity. Capital-block data is also carried forward appropriately.

Account 9000 is treated as a special clearing/opening account rather than a normal balance-sheet destination.

---

## 13. GoBD-oriented booking fixation and cancellation

Bookings can be fixed (`festgeschrieben`). A fixed booking can no longer be deleted or directly edited through the normal workflow.

Correction is performed by a reversal/storno posting with debit and credit exchanged.

The application records fixation and reversal actions in an audit/change protocol for the statement.

### 13.1 SHA-256 chain

Fixed bookings are connected by a SHA-256 hash chain. Each booking hash incorporates predecessor information so a later modification becomes detectable.

The application can verify the chain and report integrity failures.

The source documentation explicitly notes that for stronger evidential value the final chain hash should additionally be secured externally.

---

## 14. Booking document hashes

The booking form can accept a local file as supporting document.

OpenBilanz does **not** archive the file itself in this workflow. Instead it stores metadata including file name, size and SHA-256 hash. The original document remains in the user's own filesystem/document archive.

The hash can later be used to verify that a file corresponds to the document originally associated with the booking.

---

## 15. Booking templates and recurring bookings

Company-specific booking templates can store:

- name;
- booking text;
- debit account;
- credit account;
- optional default amount.

Templates can be applied to the booking-entry form.

A template can additionally be marked recurring with monthly, quarterly or yearly cadence. The application computes the next due date, lists due templates and tracks the last execution date.

---

## 16. Bank allocation rules

Users can maintain their own keyword-to-account allocation rules for bank imports.

A rule maps a search term found in payment partner/purpose text to a counter-account. User rules take precedence over built-in suggestions.

---

## 17. DATEV import and export

### 17.1 DATEV export

The booking journal can be exported as a DATEV EXTF booking batch (format 700/category 21, version line 13) for exchange with a tax adviser.

The export supports optional adviser and client numbers.

The application tracks the previous DATEV export state/hash and can indicate whether a later export is identical or changed.

### 17.2 DATEV import

EXTF booking batches can be read and previewed before selected rows are transferred into the journal.

The import validates the EXTF structure and maps debit/credit direction and amounts to OpenBilanz bookings.

### 17.3 Roundtrip

The test suite verifies that a booking exported to DATEV can be imported again with equivalent accounting content.

---

## 18. Journal export

The journal can be exported in machine-readable formats:

### 18.1 CSV

- UTF-8;
- semicolon separated;
- BOM;
- one row per booking;
- standard columns for date, debit, credit, amount, text and fixation state.

### 18.2 JSON

The JSON export identifies itself as `openbilanz-journal`, version 1, and contains statement metadata plus bookings.

---

## 19. GDPdU export

For tax-audit data transfer the application produces:

- booking-journal CSV data;
- an `index.xml` description following the GDPdU description standard.

The output is designed for Z3 data-carrier transfer/import into tax-audit software.

---

## 20. Bank imports

### 20.1 CAMT.053

ISO 20022 CAMT.053 account statements can be parsed. Transactions include date, amount, direction, partner and purpose. The UI provides account suggestions and lets the user review entries before booking.

### 20.2 MT940

Classic SWIFT MT940 text statements are supported. The parser handles transaction direction, amount, purpose and two-digit-year interpretation.

### 20.3 Import protocol

File imports are logged in an import protocol containing, where available:

- import time;
- format;
- number of recognized and accepted entries;
- date range;
- file name/hash;
- duplicate/skipped information.

The protocol is displayed newest first and is bounded in size.

---

## 21. Interactive Brokers import

Interactive Brokers Flex XML reports can be imported.

The importer recognizes financial events including:

- trades;
- dividends;
- withholding tax;
- interest-related entries where supported by the source mapping.

The resulting entries are previewed and can be posted against the selected bank/settlement account.

---

## 22. Fixed assets and depreciation

The `Anlagenverzeichnis & AfA` area maintains fixed assets and depreciation schedules.

Supported behaviour includes:

- asset registration;
- linear depreciation;
- declining-balance depreciation for the supported acquisition period;
- annual depreciation schedule;
- fixed-asset movement schedule under § 284(3) HGB;
- generation/transfer of annual depreciation postings to bookkeeping.

### 22.1 Disposals and impairment

v2.21.0 already supports:

- asset disposals;
- disposal postings;
- extraordinary/partial-value depreciation;
- disposal values in the fixed-asset movement schedule.

---

## 23. VAT advance-return preparation

The application prepares VAT advance-return (`UStVA`) figures from SKR04 postings for a selectable reporting period.

It includes normal output VAT and input VAT and special workflows such as:

- accrual (`Soll`) and cash (`Ist`) taxation;
- small-business treatment under § 19 UStG;
- reverse charge under § 13b UStG;
- tax-free transactions;
- EU/foreign transaction indicators;
- intra-Community acquisitions;
- booked reverse-charge and acquisition tax accounts;
- input-tax separation;
- warnings for inconsistencies/double counting.

The calculation includes relevant official indicator numbers such as 81, 86, 66, 67, 83, 84, 85, 45, 46, 47, 48, 61 and 89 where applicable.

The application prepares the values; filing itself remains outside OpenBilanz.

---

## 24. Corporate and trade tax estimate

The tax module estimates corporate/trade tax for an annual statement.

The implemented logic includes, among other topics:

- corporate tax rate by assessment year;
- solidarity surcharge;
- municipal trade-tax multiplier;
- § 8b KStG participation/dividend treatment;
- small-shareholding treatment;
- § 8b(7) trading-stock treatment;
- real-estate trade-tax reduction under § 9 GewStG;
- loss carryforwards under § 10d EStG / § 10a GewStG;
- minimum taxation and year-dependent percentages;
- trade-tax add-backs under § 8 GewStG;
- hidden profit distributions;
- foreign withholding-tax credit under § 26 KStG;
- separate corporate-tax and trade-tax loss logic.

The module is an estimate/preparation aid and not a tax filing engine.

---

## 25. Capital gains tax assistant

The application contains a capital-gains-tax assistant for shareholder distributions. It calculates the standard capital gains tax and solidarity surcharge and provides a prepared calculation view.

---

## 26. BWA

The application provides a BWA (business management evaluation / short-term income statement) for annual statements.

It displays a short-term earnings analysis and key figures. A free-text BWA comment/note can be stored with the statement.

---

## 27. E-Bilanz / XBRL

OpenBilanz generates XBRL based on the German E-Bilanz taxonomy (taxonomy 6.9 in the v2.21.0 documentation) with GCD and GAAP content.

Two forms are available:

- pure XBRL instance for validation;
- ELSTER `EBilanz` container for transmission via external ERiC-capable software.

### 27.1 Kontennachweis

When bookings are available, account balances can be grouped by HGB/E-Bilanz position as account evidence (`Kontennachweis`).

### 27.2 Direct-entry hardship indication

The XBRL logic contains handling for direct-entry situations without bookkeeping data, including the corresponding hardship-related field logic.

---

## 28. E-Bilanz validation

### 28.1 Self-hosting

The Node server can validate generated XBRL through `lib/validate.js`, using Arelle when installed. The official taxonomy package can be prepared with `tools/setup-taxonomie.sh`.

### 28.2 Website mode

Browser validation is handled by the browser validation module and the vendored/browser-side validation setup.

Validation results and generation warnings are shown in the E-Bilanz UI.

---

## 29. Disclosure / Unternehmensregister preparation

The disclosure view prepares the annual-statement scope for publication according to the entity size class.

It supports a printable disclosure document and XBRL-oriented output and informs the user about statutory disclosure deadlines and potential sanctions.

The application prepares files/content; actual submission to the Unternehmensregister is external.

---

## 30. Print and PDF-oriented output

The application has a dedicated print view for balance sheet, P&L and notes. Browser print can be used to save a PDF.

There are also modules for more structured PDF output, including balance-sheet extraction/rendering and signature-related PDF handling when the optional `pdf-lib` runtime dependency/vendor resource is available.

---

## 31. E-invoice import

OpenBilanz v2.21.0 supports incoming electronic invoices.

### 31.1 Supported input

- XRechnung XML;
- CII / UN/CEFACT invoice XML;
- UBL invoice XML;
- ZUGFeRD / Factur-X PDF with embedded invoice XML.

### 31.2 Parsing and profile recognition

The importer reads invoice header data, tax data and line items and recognizes profiles such as MINIMUM, BASIC, EN 16931 and XRechnung where represented by the source document.

### 31.3 Plausibility

Checks include:

- gross = net + VAT;
- sum of line items = invoice net;
- required invoice values;
- usable invoice amounts/XML structure.

### 31.4 Posting

An accepted incoming e-invoice can be transferred into bookkeeping as an incoming invoice against liabilities (standard account 3300 in the workflow).

### 31.5 Deduplication

The imported e-invoice file is hashed with SHA-256. A repeated file can be recognized and the user is warned with reference to the original import/booking.

---

## 32. Customer master data and outgoing invoices

OpenBilanz v2.21.0 includes customer management and outgoing invoice creation.

### 32.1 Own invoice data

Separate invoice-specific issuer details can override corresponding general company fields. Supported data includes address, tax identifiers, register data, contact details and bank/IBAN information.

### 32.2 Customer data

Customers store address/contact data and VAT ID information. Invoice records retain a customer snapshot so later customer-master changes do not silently rewrite the historic invoice identity.

### 32.3 Invoice number sequence

A configurable number pattern such as `RE-{JAHR}-{NR:04}` is supported. The sequence is gap-controlled within the implemented workflow and resets at year change.

### 32.4 Invoice states

Invoices are created as drafts and can be fixed. The record includes totals, positions, due date/payment terms, optional buyer reference/Leitweg-ID, protocol data and bookkeeping linkage.

---

## 33. Outgoing invoice tax cases

The invoice editor supports, among others:

- normal VAT;
- reverse charge under § 13b;
- intra-Community supply;
- intra-Community service;
- § 19 small-business invoice;
- tax-free transaction under § 4 UStG.

The application performs a § 14 UStG-oriented required-field check and computes net, VAT and gross totals from invoice positions.

---

## 34. Automatic posting of outgoing invoices

Outgoing invoices can create accounting postings.

The logic includes standard receivable/revenue/VAT posting and special posting behaviour for tax cases such as reverse charge and small-business invoices. Mixed 19%/7% position sets are split appropriately by tax rate.

---

## 35. XRechnung generation

The application can generate XRechnung-compatible structured invoices in both:

- UBL;
- CII / UN/CEFACT CrossIndustryInvoice.

The generated documents contain profile/customization identifiers and invoice data. Payment means can include SEPA/IBAN data.

The test suite verifies parser/generator roundtrips for UBL and CII.

---

## 36. ZUGFeRD / Factur-X hybrid PDF generation

OpenBilanz can generate a hybrid PDF containing:

- human-readable invoice layout;
- embedded Factur-X CII XML;
- `AFRelationship=Alternative` embedding relationship.

The original v2.21.0 documentation explicitly states that strict PDF/A-3 conformity had not yet been externally validated with Mustang at that point.

The PDF generation setup uses locally vendored resources installed via `tools/setup-pdf-lib.sh`.

---

## 37. VAT-ID validation

### 37.1 Offline structural checks

The application validates EU VAT-ID formats by country. Full checksum algorithms are implemented for selected countries including Germany, Austria, Netherlands and Italy; other countries receive format-level validation where checksum logic is not implemented.

### 37.2 VIES in self-hosted mode

The Node server exposes an explicit VIES check endpoint. The call is user initiated and uses the European Commission VIES REST service.

Responses include validity, country, VAT ID, name/address where returned, source and timestamps.

Timeouts and VIES/network errors are surfaced to the UI.

---

## 38. Foreign-currency valuation helper

The foreign-currency logic supports balance-sheet-date valuation under § 256a HGB.

It distinguishes short-term and long-term receivables/liabilities and applies the relevant strict/lower/higher-value principle behaviour represented by the implementation.

---

## 39. Trading and financial-instrument bookkeeping aids

The booking-help content contains dedicated guidance for asset-management/trading use cases, including:

- securities purchase/sale;
- trading-company loss account handling;
- option-premium / writer transactions;
- provisions for impending losses;
- futures/CFD / variation margin workflow;
- § 15(4) EStG indication;
- foreign-currency valuation;
- foreign withholding tax;
- bank/depot/order charges.

These are guidance/workflow aids and do not replace professional tax advice.

---

## 40. Business-type-specific guidance

The application adjusts help/tax context for different GmbH types, including operating, real-estate, trading, hybrid and asset-management companies.

For asset-management/real-estate contexts it provides specific financial-asset, participation and rental-income guidance and related tax indications.

---

## 41. Shareholder resolutions

The `Gesellschafterbeschlüsse` area generates printable resolution templates.

Implemented resolution families include:

- adoption/approval of the annual financial statements;
- appropriation of earnings;
- call of outstanding share-capital contributions;
- appointment of managing director;
- removal of managing director;
- discharge of management;
- free-text resolution.

Where possible, values such as balance-sheet total, annual result and share capital are taken from the company/statement data.

The templates are explicitly presented as non-binding aids rather than legal advice.

---

## 42. GoBD procedure documentation

OpenBilanz contains a guided `Verfahrensdokumentation` workflow that creates a document covering areas such as:

1. general information;
2. document handling;
3. bookkeeping procedure;
4. data backup and IT;
5. retention;
6. internal control system.

User-provided answers are turned into a printable procedure-documentation document.

---

## 43. Deadlines dashboard

The `Fristen & Pflichten` area derives deadlines from the available company/statement data.

Supported deadline classes include:

- annual-statement preparation;
- disclosure;
- retention periods;
- VAT advance returns where applicable.

The application distinguishes red/yellow/green urgency/status and sorts urgent deadlines first.

Special handling includes:

- 6-month preparation period for small corporations versus 3 months for medium-sized entities;
- 12-month disclosure deadline;
- 10-year retention for relevant accounting records;
- 8-year retention for booking receipts according to the implemented rule set;
- VAT return deadlines including special cases where a small business nevertheless has § 13b obligations.

The start page can show a threatening/upcoming deadlines status box.

---

## 44. Health check

The start-page health check evaluates the current data state, including:

- completeness of master data;
- annual-statement status;
- backup age in website mode.

In self-hosted mode the website-backup-age item is intentionally not shown because the persistence model differs.

---

## 45. Command palette

Cmd/Ctrl+K opens a fuzzy command palette.

Search targets include:

- application views/tabs;
- annual statements;
- SKR04 accounts;
- glossary entries.

The fuzzy scorer prefers compact matches and searches both labels and supplemental text.

---

## 46. Glossary and booking help

### 46.1 Glossary

A searchable glossary explains HGB, tax and E-Bilanz terminology. SKR04 glossary content is integrated into the same help experience.

### 46.2 Booking help

The booking-help view contains concrete standard posting examples for GmbH workflows, including foundation/opening, assets/depreciation, digital assets/services, operating income/expenses, year-end cases and the financial/trading cases described above.

---

## 47. Demo portal / demo mode

A demo mode can load a sample GmbH with multiple fiscal years through a demo deep link/query mode. It is intended for trying the application without entering the user's own company data.

Demo behaviour is kept separate from normal persisted company data.

---

## 48. Onboarding tour

On first use the UI can display a four-step onboarding walkthrough explaining key concepts such as the two entry methods, fixation and command palette.

The user can choose not to show it again; this preference is stored in browser local storage.

---

## 49. Mouse-wheel numeric input

Focused amount fields support mouse-wheel adjustment:

- normal wheel: ±1;
- Shift: ±10;
- Alt: ±0.1;
- Ctrl/Cmd: ±100.

The adjustment applies only to the focused numeric field.

---

## 50. Prior-year comparison

The annual-statement editor includes a prior-year comparison table for balance-sheet/P&L positions with:

- previous value;
- current value;
- absolute difference;
- percentage difference;
- trend indication.

Material deviations feed related plausibility warnings.

---

## 51. Sums-and-balances trend sparklines

The sums-and-balances view includes per-account monthly trend visualization using small SVG sparklines over the fiscal year.

---

## 52. Tax adviser package

A one-click tax-adviser package is generated as a ZIP using the built-in zero-dependency ZIP writer.

The package can contain, among other items:

- balance sheet / P&L / notes output;
- sums and balances;
- journal CSV/JSON;
- DATEV EXTF;
- manifest.

The ZIP implementation includes CRC32 and central-directory handling and is covered by tests.

---

## 53. Complete backup / `.obz`

The complete portable backup format is `.obz`.

### 53.1 Unencrypted backup

An unencrypted `.obz` file is formatted UTF-8 JSON and contains a full snapshot of company/client data and statements.

### 53.2 Encrypted backup

Password-protected `.obz` backups use authenticated encryption based on AES-GCM with PBKDF2-derived key material. Wrong passwords are rejected by GCM integrity verification.

### 53.3 Website backup metadata

Website mode tracks backup/export metadata so the health check can warn about stale backups.

---

## 54. Data formats

`DATENFORMATE.md` documents the machine-readable formats used by v2.21.0.

Core formats include:

- `.obz` complete snapshot;
- company/customer/invoice JSON structures;
- annual-statement JSON;
- booking JSON;
- journal CSV/JSON;
- DATEV EXTF;
- GDPdU CSV + `index.xml`;
- CAMT.053;
- MT940;
- Interactive Brokers Flex XML.

Historical data remains JSON-based and readable without a proprietary database engine.

---

## 55. Self-hosted HTTP API

The original v2.21.0 server exposes the following local UI/data endpoints:

- `GET /api/mandanten`;
- `POST /api/mandanten`;
- `GET /api/state`;
- `PUT /api/unternehmen`;
- `DELETE /api/unternehmen`;
- `GET /api/abschluss`;
- `PUT /api/abschluss`;
- `DELETE /api/abschluss`;
- `GET /api/xbrl`;
- `GET /api/ustid/check`;
- `GET /api/validate`.

These endpoints support the built-in frontend. v2.21.0 does **not** contain the later separate token-protected external booking API.

---

## 56. Network/security behaviour

OpenBilanz v2.21.0 is designed primarily for local use.

The self-hosted server includes safeguards such as:

- local loopback binding by default;
- Host-header validation against DNS rebinding in local mode;
- `X-Frame-Options: DENY`;
- `X-Content-Type-Options: nosniff`;
- explicit refusal to start in network-exposed mode unless `OPENBILANZ_UNSAFE_NETWORK=1` is deliberately set.

The server displays a prominent warning when intentionally exposed to a network.

There is no general application authentication in v2.21.0. Network exposure therefore requires external protection and is explicitly discouraged by the application.

---

## 57. PWA / offline website behaviour

The project contains a web manifest and service worker. The website-oriented frontend supports installation/offline-style behaviour for static application assets, subject to browser/service-worker constraints.

Business data remains in IndexedDB in website mode.

---

## 58. Legal/public-site links

The frontend supports optional legal/public-site link configuration through `rechtliche-links.beispiel.json`-style deployment data. This allows deployments to provide links such as imprint/privacy information without hard-coding operator-specific legal data into the application source.

---

## 59. Testing baseline

The v2.21.0 project uses:

```bash
npm test
```

which runs `node tests/run.js`.

In the analysis environment used to create this baseline, the suite completed with:

- **288 passed**;
- **0 failed**;
- 2 environment-dependent groups reported as skipped because optional `fake-indexeddb` / `pdf-lib` packages were not installed in that runtime.

The covered areas include accounting calculations, § 272/§ 268 treatment, SKR04 mappings, opening entries, transfers, closing logic, taxes, VAT, DATEV, MT940, CAMT, IBKR, XBRL, E-invoicing, outgoing invoices, VAT-ID validation, FX valuation, templates, receipt-number continuity checks, multi-client migration, persistence, autocomplete, booking validation, deadlines, tax-adviser ZIP, document hashing, health checks, import protocol and PDF helper logic.

---

## 60. Important v2.21.0 boundaries

The following later project extensions are **not** part of this v2.21.0 baseline and must not be described as original functionality:

- HOCON-based central configuration with `reference.conf` / `application.conf`;
- optional feature switches such as `features.booking-search`, `features.receipt-number`, `features.receipt-position`, etc.;
- cross-year `Buchung suchen und kopieren` functionality added after this baseline;
- company-specific alternative display names for existing SKR04 accounts;
- later edit/deactivate enhancements for custom accounts;
- selectable DATEV import character encoding added later;
- configurable UI date format added later;
- receipt-number and receipt-position metadata added later to bookings/exports/API;
- later journal/account PDF report features introduced by the extension set;
- external bearer-token booking API (`/api/buchungen`, `/api/buchungen/upsert`);
- persistent navigation context stored by the self-hosted server;
- later configurable bulk-delete/button-color features;
- later PACT-Tools/OpenBilanz integration code.

These boundaries are stated explicitly so this file can serve as a reliable comparison base for the later extension pull request.

---

## 61. Source mapping

Major implementation areas in v2.21.0:

| Area | Primary implementation |
|---|---|
| Main UI/workflows | `public/app.js` |
| Styles | `public/styles.css` |
| HGB positions/calculation | `public/shared/positionen.js`, `berechnung.js`, `closing.js` |
| SKR04 | `public/shared/skr04.js`, `skr04-voll.js`, `skr04-glossar.js` |
| Account closing | `public/shared/kontenabschluss.js` |
| Booking checks | `public/shared/buchungspruefung.js` |
| Transfers | `public/shared/umbuchung.js` |
| Templates | `public/shared/vorlagen.js` |
| Autocomplete | `public/shared/autocomplete.js` |
| Document hashes | `public/shared/belege.js` |
| Integrity chain | `public/shared/pruefkette.js` |
| DATEV | `public/shared/datev.js` |
| Journal export | `public/shared/journalexport.js` |
| GDPdU | `public/shared/gdpdu.js` |
| CAMT/IBKR imports | `public/shared/importe.js` |
| MT940 | `public/shared/mt940.js` |
| Import protocol | `public/shared/import-protokoll.js` |
| VAT | `public/shared/ustva.js` |
| Taxes | `public/shared/steuer.js` |
| FX | `public/shared/fx.js` |
| XBRL/E-Bilanz | `public/shared/xbrl.js`, `taxonomie.js` |
| Self-host validation | `lib/validate.js` |
| E-invoice parsing | `public/shared/xrechnung-ubl.js`, `xrechnung-cii.js`, `pdfa3.js` |
| Outgoing invoices | `public/shared/ausgangsrechnung.js` |
| ZUGFeRD PDF | `public/shared/zugferd-pdf.js` |
| VAT-ID | `public/shared/ustid.js` |
| Deadlines | `public/shared/fristen.js` |
| Health check | `public/shared/healthcheck.js` |
| Tax-adviser package | `public/shared/stbpaket.js` |
| OBZ backup | `public/shared/obz.js` |
| Browser persistence | `public/shared/store-idb.js` |
| Persistence abstraction | `public/shared/store-adapter.js` |
| Self-host persistence | `lib/store.js` |
| Multi-client migration | `lib/mandanten-store-migration.js`, `public/shared/mandanten-migration.js` |
| HTTP server/API | `server.js` |
| Tests | `tests/run.js` |

---

## 62. Baseline identity

This specification belongs to:

```text
OpenBilanz version: 2.21.0
Git tag:            v2.21.0
Git commit:         d64162d
Baseline purpose:   comparison/reference for later extension PRs
```

No functionality introduced after this version is intentionally included as baseline functionality.
