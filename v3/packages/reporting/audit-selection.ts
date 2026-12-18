import { intact, monthOf } from '../accounting/seal.ts'
import type { State } from '../core/schema.ts'
import { incomeReport, trips } from './business.ts'

function fileHash(row?: Record<string, unknown>) {
  const sha = (row?.beleg as { sha256?: unknown } | undefined)?.sha256 ?? row?.eRechnungHash
  return typeof sha === 'string' && /^[a-f0-9]{64}$/i.test(sha) ? sha.toLowerCase() : undefined
}

function legacyHashes(s: State) {
  const hashes = new Map<string, string>()
  const seen = new Set<string>()
  const rows = s.original?.closing.buchungen
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const hash = fileHash(row)
      if (typeof row?.id !== 'string') continue
      if (seen.has(row.id)) {
        hashes.delete(row.id)
        continue
      }
      seen.add(row.id)
      if (hash) hashes.set(row.id, hash)
    }
  }
  return hashes
}

export function auditSelection(s: State, extras: ReadonlySet<string> = new Set()) {
  const year = s.year + '-'
  const entries = s.entries.filter((e) => e.date.startsWith(year))
  const drives = trips(s).filter((d) => d.kind === 'Geschäftlich' && d.date.startsWith(year))
  const legacy = legacyHashes(s)
  const byHash = new Map(s.documents.map((d) => [d.hash, d.id]))
  const ids = new Set(s.documents.map((d) => d.id))
  const sealed = new Set(intact(s) ? s.seals.map((x) => x.month) : [])
  const old = s.original?.closing.buchungen
  const sourceIds = new Set(Array.isArray(old) ? old.map((b) => b?.id) : [])
  const originals = new Set(s.letters.filter((l) => l.einvoice).map((l) => l.invoice))
  const credits = new Set(s.invoices.filter((i) => i.cancelled?.einvoice).map((i) => i.id))
  const rows = entries.map((e) => {
    const original = e.legacyIndex !== undefined && Array.isArray(old) ? old[e.legacyIndex] : undefined
    const hash = fileHash(e.fileRow) ?? (e.legacyId ? legacy.get(e.legacyId) : fileHash(original))
    const document = e.document ?? (hash ? byHash.get(hash) : undefined)
    const origin =
      e.legacy || (e.legacyId && sourceIds.has(e.legacyId))
        ? 'V2'
        : e.debit === '9000' || e.credit === '9000'
          ? 'Eröffnung'
          : 'Journal'
    const xml =
      e.invoice && (e.credit === '1200' ? credits : originals).has(e.invoice) ? e.invoice : undefined
    return { e, document, hash, origin, xml, sealed: sealed.has(monthOf(e.date)) }
  })
  const linked = new Set<string>()
  for (const row of [...rows, ...drives]) if (row.document) linked.add(row.document)
  for (const invoice of s.invoices) if (invoice.receipt) linked.add(invoice.receipt)
  const broken = Array.from(linked).filter((id) => !ids.has(id))
  const documents = s.documents.filter((d) => linked.has(d.id) || extras.has(d.id))
  const unlinked = s.documents.filter((d) => !linked.has(d.id))
  const missing = rows.filter(({ e, document, xml }) => !document && !xml && !e.reversalOf)
  const income = s.profile === 'solo' ? incomeReport(s) : undefined
  return {
    rows,
    drives,
    linked,
    broken,
    documents,
    unlinked,
    missing,
    outgoingXml: originals.size + credits.size,
    income,
    pdfs: documents.filter((d) => d.mime === 'application/pdf').length,
    unlocked: rows.filter((r) => !r.sealed).length,
    lockedOnly: rows.filter((r) => r.e.locked && !r.sealed).length,
  }
}
export type AuditSelection = ReturnType<typeof auditSelection>
