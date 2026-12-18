import { journalStart } from '../accounting/company.ts'
import { bookingDocuments } from '../documents/links.ts'
import {
  annualDocuments,
  sourceRow,
  intact,
  monthOf,
  documentHash as fileHash,
  reversalLinks,
} from '../accounting/seal.ts'
import type { State } from '../core/schema.ts'
import { incomeReport, trips } from './business.ts'

export function auditSelection(s: State, extras: ReadonlySet<string> = new Set()) {
  const year = s.year + '-'
  const entries = s.entries.filter((e) => e.date.startsWith(year))
  const drives = trips(s).filter((d) => d.kind === 'Geschäftlich' && d.date.startsWith(year))
  const resolve = bookingDocuments(s)
  const ids = new Map(s.documents.map((d) => [d.id, d.hash]))
  const sealed = new Set(intact(s) ? s.seals.map((x) => x.month) : [])
  const old = s.original?.closing.buchungen
  const sourceIds = new Set(Array.isArray(old) ? old.map((b) => b?.id) : [])
  const originals = new Set(s.letters.filter((l) => l.einvoice).map((l) => l.invoice))
  const credits = new Set(s.invoices.filter((i) => i.cancelled?.einvoice).map((i) => i.id))
  const reversals = reversalLinks(s)
  const source = sourceRow(s)
  const issued = annualDocuments(s).filter((r) => r.xmlArchiv)
  const annual = new Map(issued.map((r) => [String(r.buchungId), String(r.nummer)]))
  const rows = entries.map((e) => {
    const { hash, document } = resolve(e)
    const origin =
      e.legacy || (e.legacyId && sourceIds.has(e.legacyId))
        ? 'V2'
        : e.debit === '9000' || e.credit === '9000'
          ? 'Eröffnung'
          : 'Journal'
    const xml =
      e.invoice && (e.credit === '1200' ? credits : originals).has(e.invoice) ? e.invoice : undefined
    const annualXml = annual.get(
      String(source(e)?.id ?? '').replace(/^(B-AR-.+-)\d+$/, (_, prefix) => prefix + '0')
    )
    return {
      e,
      reversal: reversals.get(e.id),
      document,
      hash,
      origin,
      xml,
      annualXml,
      sealed: sealed.has(monthOf(e.date)),
    }
  })
  const conflicts = rows.filter(({ document, hash }) => document && hash && ids.get(document) !== hash)
  const linked = new Set<string>()
  for (const row of [...rows, ...drives]) if (row.document) linked.add(row.document)
  for (const invoice of s.invoices) if (invoice.receipt) linked.add(invoice.receipt)
  const broken = Array.from(linked).filter((id) => !ids.has(id))
  const documents = s.documents.filter((d) => linked.has(d.id) || extras.has(d.id))
  const unlinked = s.documents.filter((d) => !linked.has(d.id))
  const missing = rows.filter(
    ({ e, document, xml, annualXml, reversal }) =>
      !document && !xml && !annualXml && !reversal && (!e.taxOf || !!fileHash(e.fileRow))
  )
  const income = s.profile === 'solo' ? incomeReport(s) : undefined
  return {
    rows,
    drives,
    linked,
    broken,
    conflicts,
    documents,
    unlinked,
    unmatchedBank: s.bank.filter((b) => !b.entry).length,
    drafts: s.drafts.length,
    missing,
    annualXml: issued.length * 2,
    outgoingXml: originals.size + credits.size + issued.length * 2,
    income,
    pdfs: documents.filter((d) => d.mime === 'application/pdf').length,
    unlocked: rows.filter((r) => !r.sealed).length,
    lockedOnly: rows.filter((r) => r.e.locked && !r.sealed).length,
  }
}
export type AuditSelection = ReturnType<typeof auditSelection>

// A company can keep its full asset register across many years. Show only
// the relevant records and the events already effective at the cut-off.
export function registerInYear(s: State, value: unknown) {
  const end = s.year + '-12-31'
  const start = journalStart(s)
  if (!Array.isArray(value)) return []
  return value.flatMap((r: Record<string, unknown>, i) => {
    if (!r || typeof r !== 'object') return []
    const date = String(r.anschaffungsdatum || '')
    const sale = String(r.abgangDatum || '')
    if (date > end || (sale && sale < start)) return []
    const keys = [
      'bezeichnung',
      'konto',
      'anschaffungsdatum',
      'anschaffungskosten',
      'nutzungsdauer',
      'methode',
    ]
    if (sale && sale <= end) keys.push('abgangDatum', 'abgangErloes', 'abgangGrund')
    if (r.teilwertDatum && String(r.teilwertDatum) <= end) keys.push('teilwertDatum', 'teilwertBetrag')
    const item: Record<string, unknown> = { id: String(r.id || 'idx' + i) }
    for (const k of keys) if (['string', 'number', 'boolean'].includes(typeof r[k])) item[k] = r[k]
    return [item]
  })
}
