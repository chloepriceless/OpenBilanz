import type { State } from '../core/schema.ts'
import { journalEntries, documentHash as fileHash } from '../accounting/seal.ts'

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

// Both export routes resolve links identically. A file name is never a match.
export function bookingDocuments(s: State) {
  const legacy = legacyHashes(s)
  const byHash = new Map(s.documents.map((d) => [d.hash, d.id]))
  const parent = new Map(s.entries.map((e) => [e.id, e]))
  const old = s.original?.closing.buchungen
  function hashOf(e: State['entries'][number]) {
    const original = e.legacyIndex !== undefined && Array.isArray(old) ? old[e.legacyIndex] : undefined
    return fileHash(e.fileRow) ?? (e.legacyId ? legacy.get(e.legacyId) : fileHash(original))
  }
  return (e: State['entries'][number]) => {
    const own = hashOf(e)
    const base = e.taxOf ? parent.get(e.taxOf) : undefined
    const hash = own ?? (base && hashOf(base))
    const document =
      e.document ?? (!own ? base?.document : undefined) ?? (hash ? byHash.get(hash) : undefined)
    return { hash, document }
  }
}

// Resolved display links are never written back into an older monthly proof.
export function displayEntries(s: State) {
  const resolve = bookingDocuments(s)
  return journalEntries(s).map((e) => {
    const { document } = resolve(e)
    return document && !e.document ? { ...e, document } : e
  })
}
