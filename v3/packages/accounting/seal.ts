import { intactSplits } from './split.ts'
import legacy from '../fachlogik/index.cjs'
import type { Entry, State } from '../core/schema.ts'

type Seal = State['seals'][number]
export const monthOf = (date: string) => Number(date.slice(5, 7))
export const period = (year: number, month: number) => year + '-' + String(month).padStart(2, '0')

// A single V2 import keeps its original rows separately until the first edit.
// Use the same source for display and proof before and after that transition.
export function sourceRow(s: State) {
  const source = s.original?.closing.buchungen
  const originals = new Map(
    (Array.isArray(source) ? source : []).map((b: Record<string, unknown>) => [b.id, b])
  )
  return (e: Entry): Record<string, unknown> | undefined => {
    if (e.fileRow) return e.fileRow
    if (e.legacyId) return originals.get(e.legacyId)
    if (e.legacyIndex !== undefined && Array.isArray(source)) return source[e.legacyIndex]
  }
}

// Database JSON (notably jsonb) may reorder keys. Hash the entire pre-seal
// history without disclosing unrelated events in the downloadable evidence.
function history(s: State, id: string) {
  const end = s.log.findIndex((l) => l.ref === id && l.action.startsWith('Festschreibung '))
  const prefix = end < 0 ? s.log : s.log.slice(0, end)
  return legacy.audit.sha256(
    JSON.stringify(prefix, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]])
          )
        : v
    )
  )
}

const sourceFields = [
  'euNetto',
  'leistungsdatum',
  'rechnungsdatum',
  'rechnungseingang',
  'eRechnungHash',
  'steuersatz',
  'steuerbetrag',
  'ustIdNr',
  'belegnummer',
  'belegposition',
]

// Only immutable journal fields. Attachments and payment matches may be added later.
export function evidence(s: State, seal: Omit<Seal, 'hash'>) {
  const { id, previous, at, by, month, revision } = seal
  // Previously issued proofs must still validate with their original list of fields.
  const saved = seal.format ? sourceRow(s) : undefined
  const originals = new Map(s.letters.map((l) => [l.invoice, l.einvoice]))
  const cancellations = new Map(s.invoices.map((i) => [i.id, i.cancelled?.einvoice]))
  const keys = new Map(
    s.entries.map((e) => [e.id, String(e.fileRow?.id || e.legacyId || 'V3-' + e.id)])
  )
  const documents = new Map(s.documents.map((d) => [d.id, d.hash]))
  const later = new Set(
    s.log.flatMap((l) => (l.revision > revision ? (l.links ?? []).map((x) => x.entry) : []))
  )
  const rows = s.entries
    .filter((e) => monthOf(e.date) === month)
    .map((e) => {
      const row = saved?.(e)
      const attached = e.document && documents.get(e.document)
      const embedded = (row?.beleg as { sha256?: unknown } | undefined)?.sha256
      const independent = embedded ?? null
      return [
        e.id,
        e.date,
        e.debit,
        e.credit,
        e.cents,
        e.text,
        e.reversalOf ?? null,
        e.legacyId ?? null,
        ...(seal.format && e.legacyIndex !== undefined ? ['source', e.legacyIndex] : []),
        ...(e.split ? ['split', e.split.rate, e.split.tax] : []),
        ...(e.invoice ? ['invoice', e.invoice] : []),
        ...(e.taxOf ? ['taxOf', e.taxOf] : []),
        ...(e.legacy ? ['legacy'] : []),
        ...(e.depreciation ? [e.depreciation] : []),
        ...(e.series ? ['series', e.series] : []),
        ...(seal.format === 3
          ? [
              'projection',
              e.proof ?? null,
              keys.get(e.id),
              row?.text ?? e.text,
              row?.soll ?? e.debit,
              row?.haben ?? e.credit,
              row?.betrag ?? e.cents / 100,
              e.fileRow?.datum ?? e.date,
              row ? (row.stornoVon ?? null) : ((e.reversalOf && keys.get(e.reversalOf)) ?? null),
              'sourceFields',
              sourceFields.map((k) => row?.[k] ?? null),
              'attachment',
              independent,
              later.has(e.id) || !e.document ? null : [e.document, attached ?? null],
              'invoiceXml',
              e.invoice
                ? legacy.audit.sha256(
                    (e.credit === '1200' ? cancellations : originals).get(e.invoice) ?? ''
                  )
                : null,
            ]
          : []),
        ...(row?.belegnummer || row?.belegposition
          ? ['receipt', row.belegnummer || '', row.belegposition || '']
          : []),
      ]
    })
  return {
    format: 'OpenBilanz-Journal-' + (seal.format ?? 1),
    ...(seal.format === 3 ? { sourceFields, historySHA256: history(s, id) } : {}),
    company: s.company,
    year: s.year,
    month,
    id,
    revision,
    at,
    by,
    previous,
    rows,
  }
}
export const digest = (s: State, seal: Omit<Seal, 'hash'>) =>
  legacy.audit.sha256(JSON.stringify(evidence(s, seal)))

// Old backups may predate the reversalOf field, so consult their preserved source.
// Both halves of such a pair arrive together with the import, so skipping them is stable.
export function legacyCorrections(s: State) {
  const ids = new Set<string>()
  const source = s.original?.closing.buchungen
  if (Array.isArray(source)) {
    const old = new Set(source.filter((b) => b?.storniert || b?.stornoVon).map((b) => b.id))
    for (const e of s.entries) {
      if (e.legacyId && old.has(e.legacyId)) ids.add(e.id)
      if (e.legacyIndex !== undefined) {
        const original = source[e.legacyIndex]
        if (original?.storniert || original?.stornoVon) ids.add(e.id)
      }
    }
  }
  return ids
}
export function corrections(s: State) {
  const ids = legacyCorrections(s)
  for (const e of s.entries) {
    if (e.reversalOf) {
      ids.add(e.reversalOf)
      ids.add(e.id)
    }
  }
  return ids
}

export function intact(s: State) {
  const entries = new Map(s.entries.map((e) => [e.id, e]))
  if (entries.size !== s.entries.length || !intactSplits(entries)) return false
  const documents = new Map(s.documents.map((d) => [d.id, d.hash]))
  if (documents.size !== s.documents.length) return false
  for (const event of s.log)
    for (const link of event.links ?? []) {
      if (
        entries.get(link.entry)?.document !== link.document ||
        documents.get(link.document) !== link.hash
      )
        return false
    }
  const reversed = new Set<string>()
  for (const e of s.entries) {
    if (!e.reversalOf) continue
    const base = entries.get(e.reversalOf)
    if (
      !base ||
      base.reversalOf ||
      base.invoice !== e.invoice ||
      reversed.has(base.id) ||
      e.date < base.date ||
      e.cents !== base.cents ||
      e.debit !== base.credit ||
      e.credit !== base.debit ||
      !e.date.startsWith(s.year + '-')
    )
      return false
    reversed.add(base.id)
  }
  const logs = s.log.filter((l) => l.action.startsWith('Festschreibung '))
  if (logs.length !== s.seals.length) return false
  let previous = ''
  const months = new Set<number>()
  for (const [i, seal] of s.seals.entries()) {
    const l = logs[i],
      m = seal.month
    if (
      months.has(m) ||
      !s.closed.includes(m) ||
      previous !== seal.previous ||
      l.ref !== seal.id ||
      l.by !== seal.by ||
      l.at !== seal.at ||
      l.revision !== seal.revision ||
      l.revision > s.revision ||
      l.action !== 'Festschreibung ' + period(s.year, m) ||
      digest(s, seal) !== seal.hash
    )
      return false
    const rows = s.entries.filter((e) => monthOf(e.date) === m)
    if (!rows.length || rows.some((e) => !e.locked || !e.date.startsWith(s.year + '-'))) return false
    months.add(m)
    previous = seal.hash
  }
  return true
}
