import { displayEntries } from '../documents/links.ts'
import { journalDate, journalMonth } from './company.ts'
import { payments } from '../invoices/ledger.ts'
import { annualRegister, assetRegister, importedAssetLinks } from './assets.ts'
import { check, today, sum, type State, type Entry, type Row } from '../core/schema.ts'
import { finder, missing } from './index.ts'
import { monthOf, corrections, period } from './seal.ts'

export function pending(s: State, month: number) {
  const here = (r: { date: string }) => monthOf(r.date) === month
  return {
    rows: s.bank.filter((r) => here(r) && !r.entry),
    drafts: s.drafts.filter(({ value: v }) =>
      v.type === 'booking' ? here(v.payload) : v.type === 'bank' && v.payload.some(here)
    ),
  }
}

export function monthStatus(s: State, month: number) {
  const entries = displayEntries(s).filter((e) => monthOf(e.date) === month)
  const { rows, drafts: proposals } = pending(s, month)
  const unmatched = rows.length,
    drafts = proposals.length
  const lookup = finder(s)
  const invalid = entries.filter(
    (e) => !journalDate(s, e.date) || !lookup(e.debit) || !lookup(e.credit) || e.debit === e.credit
  ).length
  const seal = s.seals.find((x) => x.month === month)
  const closed = s.closed.includes(month)
  const depreciationDue =
    month === 12 &&
    (annualRegister(s).some((a) => a.issue) ||
      assetRegister(s).some((a) => a.conflict || (!a.posted && !!a.booking.cents)))
  const ended = period(s.year, month) < today().slice(0, 7)
  const inYear = journalMonth(s, month)
  const clear = inYear && !unmatched && !drafts && !invalid
  return {
    month,
    inYear,
    period: period(s.year, month),
    entries: entries.length,
    turnover: sum(entries.map((e) => e.cents)),
    unmatched,
    drafts,
    invalid,
    missing: entries.filter(missing).length,
    closed,
    hash: seal?.hash,
    canClose: clear && !closed,
    ended,
    depreciationDue,
    canFinalize: clear && ended && !depreciationDue && !seal && entries.length > 0,
  }
}

export function validateBank(s: State, rows: Omit<Row, 'id'>[]) {
  for (const r of rows) {
    check(
      !/[\u0000\ufffd]/.test(r.text) && !/[\u0000\ufffd]/.test(r.sourceId ?? ''),
      'Unlesbare Zeichen in Banktext oder Referenz. Entwurf und Original prüfen und neu importieren.'
    )
    check(journalDate(s, r.date), 'Bankdatum außerhalb des Geschäftsjahres')
    check(!s.closed.includes(monthOf(r.date)), 'Bankdatum liegt in einem gesperrten Monat')
  }
}
export function reversalBlock(s: State, e: Entry) {
  if (String(e.fileRow?.id ?? e.legacyId ?? '').startsWith('B-AR-'))
    return 'Rechnungsbuchungen in den Jahresakten über die Stornorechnung aufheben.'
  if (e.invoice) return 'Rechnungsbuchungen nur gemeinsam über die Stornorechnung aufheben.'
  if (e.taxOf) return 'Steuer und Nettobetrag gemeinsam über die Nettobuchung stornieren.'
  if (e.debit === '9000' || e.credit === '9000') return 'Eröffnungsbuchungen im Vorjahr prüfen.'
  if (corrections(s).has(e.id)) return 'Diese Buchung gehört bereits zu einem Storno.'
  if (s.assets.some((a) => a.entry === e.id) || importedAssetLinks(s).acquisition.has(e.id))
    return 'Diese Anschaffung ist mit dem Anlagenverzeichnis verknüpft.'
  if (
    (e.bank
      ? !s.bank.some(
          (r) => r.id === e.bank && r.entry === e.id && !s.closed.includes(monthOf(r.date))
        ) ||
        s.closed.includes(monthOf(e.date)) ||
        e.locked
      : s.bank.some((r) => r.entry === e.id)) ||
    s.invoices.some((i) => payments(i).includes(e.id) || i.allowance?.entries?.includes(e.id))
  )
    return 'Bei verknüpften Bankumsätzen oder Zahlungen ist ein direktes Storno gesperrt.'
  if (!journalDate(s, e.date)) return 'Buchung liegt außerhalb des Geschäftsjahres.'
}
