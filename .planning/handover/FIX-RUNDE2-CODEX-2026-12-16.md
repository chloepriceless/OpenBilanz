# Codex-Review der Fixes (codex review --base origin/main, Stand 74a0131), 16.12.2026


- [P1] Exclude cancellation documents from migrated receivables — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/database/migration.ts:293-293
  V2 cancellation marks the original invoice `STORNIERT` but creates a separate `art: 'STORNO'` document with status `VERSENDET` and a positive gross amount (`public/ui/faktura.js:799-814`). This filter excludes the original and imports its cancellation as a new unpaid outgoing invoice. The journal is balanced, but V3 shows a collectible receivable that can enter dunning. Exclude both documents from active receivables while preserving their numbers and cancellation relationship.

- [P1] Match complete invoice references during payment migration — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/database/migration.ts:321-326
  With two €119 invoices numbered `R-1` and `R-10`, a transfer described as `Zahlung R-10` matches both references. If `R-1` is processed first, it consumes the payment and leaves `R-10` unpaid. The account reconciliation cannot detect this because the outstanding total is unchanged. Match complete references across all candidate invoices before consuming a payment, and leave ambiguous matches unassigned.

- [P1] Restrict balance-sheet reclassification to eligible accounts — /Users/christin/Projects/GmbH-Verwaltung/public/shared/kontenabschluss.js:34-38
  Using the balance-sheet position alone reclassifies legitimate contra-asset accounts. For example, €1,000 debit on 1200 and €100 credit on 1248 (Einzelwertberichtigungen auf Forderungen) now produce €1,000 of assets and a fictitious €100 liability instead of €900 net receivables. The same blanket rule treats a negative cash balance on 1600 as bank debt. Restrict reclassification to accounts for which the opposite balance actually represents a different balance-sheet item.

- [P1] Block cash-basis VAT periods containing receivable payments — /Users/christin/Projects/GmbH-Verwaltung/public/shared/ustva.js:246-250
  The new blocking condition only detects sales credited against receivables inside the selected period. For a January invoice of €100 plus €19 VAT paid in February through `1800 an 1200`, February returns `gesperrt: false` and `kz83: 0`, although the €19 becomes due then. This is also the new default bank-import posting. Detect settlements of earlier receivables and block the affected payment period whenever their tax allocation cannot be established.

- [P1] Preserve DATEV tax-key rates in VAT reporting — /Users/christin/Projects/GmbH-Verwaltung/public/shared/datev.js:226-228
  The importer splits BU 2 into 7% VAT but leaves the net revenue on the original account. For a €107 payment against account 4000 with BU 2, this produces €100 on 4000 and €7 on 3801, yet `Ustva.berechne` always treats 4000 as 19% revenue and reports €19 due. Preserve the tax-key classification through reporting, map the net amount to a compatible account, or reject combinations that cannot be represented correctly.

- [P1] Include depreciation reversals in the income report — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/reporting/business.ts:30-30
  Changing the exclusion set to `legacyCorrections` retains the original depreciation expense, but `reverseEntry` creates its opposite with only `reversalOf`, not `depreciation`. The non-cash filter on line 42 consequently drops the reversal. Posting and reversing €100 of depreciation on 6220/0650 still reports €100 of expenses. Resolve the original entry when classifying non-cash reversals and apply the opposite amount in the reversal period.

- [P1] Reconcile skonto settlements with the accounting journal — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/cancel.ts:83-86
  Settlement only changes invoice metadata. For an already journalized €119 receivable with a €116.62 bank payment, accepting 2% skonto closes the outstanding item but leaves €2.38 on account 1200 and €0.38 excess VAT in the journal, DATEV export and closing balances. Generate the corresponding adjustment booking or require an explicit reconciled adjustment before closing the item, and handle its reversal when the payment assignment is undone.

- [P1] Prevent reissuing invoices already finalized in V2 — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/database/migration.ts:330-341
  Every imported item here comes from a finalized V2 invoice, but the new V3 record has neither an issued-letter snapshot nor an issued marker. For an unpaid invoice, `PrintInvoice` and `prepareLetter` therefore allow issuing another document under the same number with a different date, tax rate, address or payment terms, without changing the original journal. Preserve finalized status and prohibit reissuance unless a faithful original snapshot is available.

- [P1] Exclude cancelled bills from job settlement and billing totals — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/jobs.ts:63-65
  The new status is only cosmetic: `remaining` returns zero for a cancellation, so `jobReport` counts the entire gross amount as paid, while `lockedItems`, `settled` and `completed` still count the cancelled bill. Cancelling an unpaid final invoice therefore reports payment that never occurred and prevents the work from being rebilled. Keep the historical bill reference but exclude cancelled bills from financial aggregates, settlement checks and active item locks.

- [P1] Prevent duplicate corrections of legacy invoice postings — /Users/christin/Projects/GmbH-Verwaltung/public/shared/ausgangsrechnung.js:300-304
  Earlier V2 versions allowed individual finalized invoice postings to be reversed in the journal without changing the invoice status. `pruefeStorno` checks only the invoice, so an existing reversal of a `B-AR-…` row does not prevent the new cancellation from reversing it again. The generated cancellation rows also lack `stornoVon`, so the duplicate-reversal guard cannot catch this. Check the original posting group for existing reversals before accepting a cancellation and require reconciliation of partially reversed groups.

- [P2] Reserve all finalized V2 invoice numbers after migration — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/database/migration.ts:282-289
  Passing issued numbers to `invoiceSequence` advances the suggested counter but does not reserve the individual identifiers. Cancelled originals omitted from `state.invoices` are consequently invisible to `numberTaken`, which only checks invoices, nested cancellations and drafts. A user can manually assign an already issued V2 number to a new document despite the migration note claiming it remains reserved. Persist and check the complete set of historical issued numbers.

- [P2] Ignore reversed depreciation when migrating legacy assets — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/accounting/assets.ts:145-148
  `quellen` includes every original `afaQuelle`, even when the corresponding depreciation booking was reversed. The `booked` check subsequently defers that asset until rollover or omits it entirely in its final year, although no effective depreciation expense remains. Build the source set from effective, non-reversed journal entries using the correction information already calculated here.

- [P2] Validate legacy asset lifetime before building schedules — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/accounting/assets.ts:164-165
  The imported useful life is unbounded when `schedule` is first called. That function allocates one result per year, so a malformed V2 `nutzungsdauer` containing millions of years can freeze or exhaust memory during migration before the 100-year rejection on line 170 runs. Check the upper bound and finiteness before generating any schedule.

- [P2] Require tax information before splitting payment allowances — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/cancel.ts:50-52
  An invoice without lines or a V3 letter, including the newly migrated V2 receivables, returns an empty split. `settlePayment` still accepts the shortfall and records `davon USt 0 ct`, even for a taxable invoice. Require a rate breakdown when it cannot be derived, or disable this settlement option until the tax information is supplied rather than treating unknown VAT as zero.

- [P2] Support tax categories on zero-rated job time entries — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/index.ts:11-11
  The new outgoing-line validation requires a category for every zero-rated line, but `TimeEditor` in `job-forms.tsx` only supplies a rate when constructing billable time entries. A non-§19 business can save a 0% reverse-charge shift but cannot subsequently bill it because `checkTax` rejects the missing category, and issuance does not allow overriding tax information for line invoices. Collect and preserve the category and reason when recording or editing these shifts.

- [P2] Preserve fractional-cent list prices when applying discounts — /Users/christin/Projects/GmbH-Verwaltung/v3/apps/web/invoice-lines.tsx:146-150
  The editor accepts four-decimal unit prices but rounds them to cents before calculating a discount. For example, 1,000 units at €0.1234 with a 10% discount produce €108.00 instead of €111.06 because the discount is applied to €0.12. Preserve the original precision in the discount calculation and stored list-price fields, or explicitly reject this input combination instead of silently changing the price.

- [P2] Round discounted totals only after multiplying by quantity — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/pricing.ts:95-96
  `discountedTenThousandths` rounds the discounted unit price before `lineNet` multiplies by quantity. Even with a cent-exact list price, 10,000 units at €0.05 with a 12.5% discount become €438.00 rather than €437.50 because €0.04375 is rounded to €0.0438. Carry the integer price and discount ratio through the line-total calculation and use a consistent representation in the electronic invoice.

- [P2] Store actual buyer and delivery countries for XRechnung — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/xrechnung.ts:76-76
  The generated buyer address defaults to Germany for all categories other than `K` and `AE`, so an export invoice (`G`) to a Swiss customer is emitted with country `DE`. For the other categories, a VAT registration prefix is not necessarily the billing or delivery country either. Capture the actual country in the issued address snapshot and use the explicit delivery country where required, or block issuance when it is unavailable.

- [P2] Capture the buyer reference before issuing XRechnung — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/xrechnung.ts:216-216
  `l.recipient` is the customer's display name, not the buyer-specific routing reference. In particular, a public-sector customer requiring a Leitweg-ID cannot receive a correctly routed document through this issuance flow. The previous `InvoiceExport` form accepts a Kundenreferenz but is now hidden after issuance. Add an explicit buyer reference to the issued snapshot and reuse it for both the invoice and its cancellation.

- [P2] Preserve mandatory reverse-charge wording with custom notes — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/tax.ts:45-46
  `reasonOf` lets arbitrary free text replace the category's mandatory wording. For example, an `AE` line with a custom note, or a stale exemption retained when switching from `E` to `AE` in `TaxFields`, passes `checkTax` but omits “Steuerschuldnerschaft des Leistungsempfängers” from the issued document. Keep the mandatory category wording and append optional notes separately, clearing incompatible reasons when the category changes.

- [P2] Use invoice gross rather than amount due for §19 expenses — /Users/christin/Projects/GmbH-Verwaltung/public/shared/importe.js:442-445
  The UBL parser populates `r.brutto` from `PayableAmount` before `TaxInclusiveAmount`. For a €119 invoice with a €50 advance payment, this new §19 branch therefore posts only €69 of expense instead of the full €119. Use the tax-inclusive invoice total for the expense and account for prepayments separately, or reject invoices with unsupported settlement adjustments.

- [P2] Decode DATEV headers before interpreting automatic tax keys — /Users/christin/Projects/GmbH-Verwaltung/public/shared/datev.js:136-137
  The DATEV file reader uses UTF-8 by default, while Windows-1252 exports encode the umlaut in `BU-Schlüssel` differently. The resulting `BU-Schl�ssel` fails this exact lookup and is silently treated as an absent key. A BU 40 row on an automatic account can consequently be split again despite explicitly disabling automatic tax. Decode the supported DATEV encodings or reject unrecognizable tax-key headers before importing.

- [P2] Prevent VAT splitting on receivable settlement accounts — /Users/christin/Projects/GmbH-Verwaltung/public/shared/importe.js:488-492
  Bank import now defaults unknown receipts to 1200 but permits selecting a VAT rate independently of the counteraccount. Selecting 19% for a €119 invoice payment credits only €100 to 1200 and another €19 to 3806, leaving the receivable partially open and duplicating VAT already posted by the invoice. Disable or reject tax splitting on settlement accounts and validate that the selected rate is compatible with direct revenue postings.

- [P2] Detect lost receipt links before restoring a backup — /Users/christin/Projects/GmbH-Verwaltung/public/shared/pruefkette.js:221-222
  `importVerlust` does not compare the receipt hash or closing-period metadata protected by `pruefeStand`. Restoring a backup taken before a receipt was attached to an already finalized booking therefore removes that attachment without triggering the new loss confirmation: neither `festWerte` nor the chain hash includes it. Apply the same protected-field checks as ordinary finalized-booking persistence when identifying destructive restores.

- [P2] Avoid quadratic reversal checks when rendering the journal — /Users/christin/Projects/GmbH-Verwaltung/public/ui/buchhaltung.js:1633-1633
  `journalAktion` runs for every journal row, and `Pruefkette.istStorniert` performs a full `.some()` scan of the journal for each finalized, non-reversed booking. A 10,000-row finalized journal now requires roughly 100 million comparisons on every render. Build a set of reversed IDs once per render and use constant-time membership checks in the row renderer.

- [P3] Keep cancelled invoices out of paid and overdue filters — /Users/christin/Projects/GmbH-Verwaltung/v3/packages/invoices/ledger.ts:337-337
  Returning zero remaining balance for cancelled invoices is appropriate, but `Receivables` still defines paid as `!due` and overdue as `!i.paidBy && i.due < today()`. A cancelled invoice past its due date consequently appears in both filters despite never being paid. Exclude cancellations from both predicates and expose them through the all-items or a dedicated cancellation filter.
