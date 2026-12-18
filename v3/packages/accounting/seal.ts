import {
  canonicalHash,
  issuedHash,
  creditHash,
  intactLetters,
  intactSettlements,
} from '../invoices/evidence.ts'
import { intactHistory } from './history.ts'
import { receiptFields } from './receipt.ts'
import { fileClosing, journalDate } from './company.ts'
import { intactSplits, matches } from './split.ts'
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

// Only exact original bytes may satisfy a recorded file fingerprint.
export function documentHash(row?: Record<string, unknown>) {
  const sha = (row?.beleg as { sha256?: unknown } | undefined)?.sha256 ?? row?.eRechnungHash
  return typeof sha === 'string' && /^[a-f0-9]{64}$/i.test(sha) ? sha.toLowerCase() : undefined
}

// Database JSON (notably jsonb) may reorder keys. Hash the entire pre-seal
// history without disclosing unrelated events in the downloadable evidence.
function history(s: State, id: string) {
  const end = s.log.findIndex((l) => l.ref === id && l.action.startsWith('Festschreibung '))
  const prefix = end < 0 ? s.log : s.log.slice(0, end)
  return canonicalHash(prefix)
}

const originalFields = [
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
const extendedFields = [...originalFields, 'belegdatum', 'belegreferenz', 'afaQuelle', 'importFp']

// Only immutable journal fields. Attachments and payment matches may be added later.
export function annualDocuments(s: State) {
  const docs = fileClosing(s)?.ausgangsrechnungen
  return Array.isArray(docs)
    ? (docs.filter((r) => r?.fest && r.nummer) as Record<string, unknown>[])
    : []
}

export function archivedXml(r: Record<string, unknown>) {
  const a = r.xmlArchiv as Record<string, unknown> | undefined
  if (!a) return
  if (
    typeof a.ubl !== 'string' ||
    typeof a.cii !== 'string' ||
    !a.ubl ||
    !a.cii ||
    legacy.audit.sha256(a.ubl) !== a.ublSHA256 ||
    legacy.audit.sha256(a.cii) !== a.ciiSHA256
  )
    throw Error('Gespeichertes Ausgangs-XML prüfen · ' + r.nummer)
  return { ubl: a.ubl, cii: a.cii, ublSHA256: a.ublSHA256, ciiSHA256: a.ciiSHA256 }
}

function annualProof(s: State, month: number) {
  const source = sourceRow(s)
  const keys = new Set(s.entries.filter((e) => monthOf(e.date) === month).map((e) => source(e)?.id))
  const prefix = period(s.year, month)
  return annualDocuments(s).flatMap((r) => {
    if (!String(r.datum).startsWith(prefix) && (!r.buchungId || !keys.has(r.buchungId))) return []
    const { status, stornoDurch, protokoll, xmlArchiv, ...fixed } = r
    const xml = archivedXml(r)
    return [[String(r.nummer), canonicalHash(fixed), xml?.ublSHA256 ?? '', xml?.ciiSHA256 ?? '']]
  })
}

export function evidence(s: State, seal: Omit<Seal, 'hash'>) {
  const { id, previous, at, by, month, revision } = seal
  const invoicesBound = seal.format === 4 || seal.format === 5
  const sourceFields = seal.format === 5 ? extendedFields : originalFields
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
      const metadata: Record<string, unknown> = { ...row, ...receiptFields(e) }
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
        ...(seal.format === 5 ? ['bank', e.bank ?? null] : []),
        ...(invoicesBound && e.settlementHash ? ['settlement', e.settlementHash] : []),
        ...(e.taxOf ? ['taxOf', e.taxOf] : []),
        ...(e.legacy ? ['legacy'] : []),
        ...(e.depreciation ? [e.depreciation] : []),
        ...(e.series ? ['series', e.series] : []),
        ...((seal.format ?? 1) >= 3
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
              sourceFields.map((k) => metadata[k] ?? null),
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
  // A service may be booked before the invoice date. Protect the issue
  // with both the posting and issue months, including manually booked letters.
  const issued: string[][] = []
  if (invoicesBound) {
    const invoices = new Map(s.invoices.map((i) => [i.id, i]))
    const posted = new Set(s.entries.filter((e) => monthOf(e.date) === month).map((e) => e.invoice))
    const prefix = period(s.year, month)
    for (const l of s.letters) {
      const i = invoices.get(l.invoice)
      if (!i) continue
      const credit = i.cancelled?.date.startsWith(prefix)
      if (posted.has(i.id) || l.date.startsWith(prefix) || credit)
        issued.push([
          i.id,
          issuedHash(i, l),
          l.issuedHash ?? '',
          ...(credit ? [creditHash(i), i.cancelled!.issuedHash ?? ''] : []),
        ])
    }
  }
  return {
    ...(seal.format === 5
      ? {
          annualIssued: annualProof(s, month),
          bankSHA256: canonicalHash(s.bank.filter((b) => monthOf(b.date) === month)),
        }
      : {}),
    ...(invoicesBound ? { issued } : {}),
    ...(invoicesBound && month === 12
      ? { assetsSHA256: canonicalHash([s.assets, s.original?.firm.anlagen ?? []]) }
      : {}),
    format: 'OpenBilanz-Journal-' + (seal.format ?? 1),
    ...((seal.format ?? 1) >= 3 ? { sourceFields, historySHA256: history(s, id) } : {}),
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

// A prior import may have retained a reversal only in the source row.
// Use both entries for period totals and keep their original, sealed IDs.
export function reversalLinks(s: State) {
  const source = sourceRow(s)
  const byID = new Map<string, string>()
  const repeated = new Set<string>()
  for (const entry of s.entries) {
    const id = source(entry)?.id
    if (typeof id !== 'string' || !id) continue
    if (byID.has(id)) repeated.add(id)
    byID.set(id, entry.id)
  }
  const pairs = new Map<string, string>()
  for (const entry of s.entries) {
    const old = source(entry)?.stornoVon
    const base =
      entry.reversalOf ?? (typeof old === 'string' && !repeated.has(old) ? byID.get(old) : undefined)
    if (base) pairs.set(entry.id, base)
  }
  return pairs
}

// Read-only views resolve historical references without rewriting the signed rows.
export function journalEntries(s: State) {
  if (!s.original && !s.yearFiles) return s.entries
  const links = reversalLinks(s)
  return s.entries.map((e) => {
    const reversalOf = links.get(e.id)
    return !e.reversalOf && reversalOf ? { ...e, reversalOf } : e
  })
}

export function legacyCorrections(s: State) {
  const ids = new Set<string>()
  const source = s.original?.closing.buchungen
  if (Array.isArray(source)) {
    const old = new Set(
      source.flatMap((b) => (b?.stornoVon ? [b.id, b.stornoVon] : b?.storniert ? [b.id] : []))
    )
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
  for (const [id, base] of reversalLinks(s)) {
    ids.add(id)
    ids.add(base)
  }
  return ids
}

export function intact(s: State) {
  if (s.log.length !== s.revision || s.log.some((event, i) => event.revision !== i + 1)) return false
  if (!intactHistory(s) || !intactLetters(s)) return false
  for (const doc of s.documents) {
    let previous = 0
    for (const [i, text] of (doc.verifiedTexts ?? []).entries()) {
      const event = s.log[text.revision - 1]
      if (
        text.revision <= previous ||
        event?.ref !== doc.id ||
        event.action !== 'Belegtext bestätigt · Fassung ' + (i + 1) ||
        !event.changes?.some(
          (c) =>
            c.area === 'Beleg' &&
            c.id === doc.id &&
            c.after?.verified === text.hash &&
            c.after?.hash === doc.hash
        )
      )
        return false
      previous = text.revision
    }
  }
  if (
    new Set(s.invoices.map((i) => i.id)).size !== s.invoices.length ||
    new Set(s.seals.map((x) => x.id)).size !== s.seals.length ||
    new Set(s.closed).size !== s.closed.length
  )
    return false
  if (s.sealHead !== undefined || s.seals.some((x) => x.format === 4 || x.format === 5)) {
    if (!s.sealHead || s.sealHead !== s.seals.at(-1)?.hash) return false
  }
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
  const reversals = reversalLinks(s)
  for (const e of s.entries) {
    const original = reversals.get(e.id)
    if (!original) continue
    const base = entries.get(original)
    if (
      !base ||
      reversals.has(base.id) ||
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
  // A reversal frees its bank line for a new posting. Keep the original bank
  // reference, but permit only one live assignment for each transaction.
  const bank = new Map(s.bank.map((b) => [b.id, b]))
  const assigned = new Set<string>()
  if (bank.size !== s.bank.length) return false
  for (const b of bank.values()) {
    if (!journalDate(s, b.date)) return false
    if (!b.entry) {
      if (s.seals.some((x) => x.month === monthOf(b.date))) return false
      continue
    }
    const e = entries.get(b.entry)
    if (
      !e ||
      assigned.has(e.id) ||
      reversed.has(e.id) ||
      reversals.has(e.id) ||
      (e.bank && e.bank !== b.id) ||
      !matches(b, e)
    )
      return false
    assigned.add(e.id)
  }
  for (const e of entries.values()) {
    if (e.document && !documents.has(e.document)) return false
    if (!e.bank) continue
    const b = bank.get(e.bank)
    if (!b || !matches(b, e) || (!reversed.has(e.id) && b.entry !== e.id)) return false
  }
  if (!intactSettlements(s, reversed)) return false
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

// A separately retained proof can detect replacement of the entire local chain.
export function matchesProof(s: State, proof: unknown, expected?: Seal) {
  if (!proof || typeof proof !== 'object') return false
  // The monthly download wraps the proof. The audit ZIP stores the journal as-is.
  const wrapped = 'journal' in proof
  const journal = JSON.stringify(wrapped ? proof.journal : proof)
  if (!journal) return false
  const hash = legacy.audit.sha256(journal)
  if (wrapped && (!('hash' in proof) || proof.hash !== hash)) return false
  const seal = s.seals.find((x) => x.hash === hash)
  return (
    !!seal &&
    (!expected || expected.hash === seal.hash) &&
    intact(s) &&
    journal === JSON.stringify(evidence(s, seal))
  )
}
