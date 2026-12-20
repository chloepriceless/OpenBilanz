import type { State } from '../core/schema.ts'
import { canonicalHash, canonicalJSON } from '../invoices/evidence.ts'
import { fileFirm } from './company.ts'
import { settings } from '../tax/ustva.ts'

type Event = State['log'][number]
type Change = NonNullable<Event['changes']>[number]
type Area = Change['area']
type RecordData = Record<string, unknown>

// Keep the financial fields needed to reconstruct a change. File bytes, OCR,
// mail headers, credentials and unrelated personal records do not belong in the log.
function facts(s: State) {
  const values = new Map<string, { area: Area; id: string; value: RecordData }>()
  function add(area: Area, id: string, value: RecordData) {
    values.set(area + ':' + id, { area, id, value })
  }
  for (const { fileRow, ...entry } of s.entries) add('Buchung', entry.id, entry)
  for (const row of s.bank) add('Bank', row.id, row)
  for (const { id, name, mime, hash, source, verifiedTexts } of s.documents)
    add('Beleg', id, {
      name,
      mime,
      hash,
      via: source?.via,
      sourceName: source?.filename,
      verified: verifiedTexts?.at(-1)?.hash,
      versions: verifiedTexts?.length,
    })
  for (const i of s.invoices) {
    const {
      id,
      number,
      direction,
      customer,
      description,
      contactId,
      cents,
      due,
      receipt,
      annualVat,
      priorPaid,
      instalments,
      paidBy,
      allowance,
      cancelled,
      journal,
    } = i
    add('Rechnung', id, {
      number,
      direction,
      customer,
      description,
      contactId,
      cents,
      due,
      receipt,
      annualVat,
      priorPaid: cancelled ? undefined : priorPaid,
      instalments,
      paidBy,
      allowance,
      journal,
      cancelled: cancelled && {
        number: cancelled.number,
        date: cancelled.date,
        reason: cancelled.reason,
      },
    })
  }
  for (const a of s.assets) add('Anlage', a.id, a)
  for (const x of s.business?.allocations ?? []) add('EÜR', x.entry, x)
  for (const x of s.business?.filings ?? []) add('UStVA', x.id, x)
  for (const x of s.business?.orders ?? []) add('Bestellung', x.id, x)
  for (const x of s.business?.moves ?? []) add('Lager', x.id, x)
  for (const x of s.business?.drives ?? []) if (x.kind === 'Geschäftlich') add('Fahrt', x.id, x)
  for (const { id, name, kind, address, vatId, discount } of s.contacts)
    add('Kontakt', id, { name, kind, address, vatId, discount })
  for (const x of s.articles) add('Artikel', x.id, x)
  for (const [index, x] of s.rules.entries()) add('Regel', x.id, { ...x, priority: index + 1 })
  if (s.stationery) {
    // The journal report also takes its tax number and address from the letterhead.
    // Keep only identification fields, without payment or communication details.
    const { address, tax, vatId, register } = s.stationery
    add('Einstellungen', 'Briefpapier', { address, tax, vatId, register })
  }
  for (const f of s.yearFiles?.unternehmen ?? (s.original ? [s.original.firm] : [])) {
    const id = String(f.mandantId || 'standard')
    const {
      name,
      steuernummer,
      wirtschaftsidnr,
      registergericht,
      hrNummer,
      ustIdNr,
      strasse,
      plz,
      ort,
      rechtsform,
      eigeneKonten,
      kontenNamen,
      kleinunternehmer,
      versteuerungsart,
    } = f
    add('Stammdaten', id, {
      name,
      steuernummer,
      wirtschaftsidnr,
      registergericht,
      hrNummer,
      ustIdNr,
      strasse,
      plz,
      ort,
      rechtsform,
      eigeneKonten,
      kontenNamen,
      kleinunternehmer,
      versteuerungsart,
    })
    if (f.verfahrensdoku && typeof f.verfahrensdoku === 'object') {
      const fields = Object.entries(f.verfahrensdoku).filter(([, value]) => typeof value === 'string')
      if (fields.length) add('Verfahrensdokumentation', id, Object.fromEntries(fields))
    }
    if (Array.isArray(f.anlagen)) add('Anlagenverzeichnis', id, { anlagen: f.anlagen })
  }
  const closings = s.yearFiles?.abschluesse ?? (s.original ? [s.original.closing] : [])
  for (const c of closings) {
    const {
      mandantId,
      id,
      gjVon,
      gjBis,
      stichtag,
      art,
      status,
      vorjahrId,
      guvVerfahren,
      erfassungsmodus,
    } = c
    const key = JSON.stringify([mandantId, id])
    add('Abschluss', key, {
      mandantId,
      id,
      gjVon,
      gjBis,
      stichtag,
      art,
      status,
      vorjahrId,
      guvVerfahren,
      erfassungsmodus,
    })
    // Keep directly entered amounts and notes separately from the journal.
    // A user may correct them repeatedly without touching a single posting.
    const {
      bezeichnung,
      groessenklasse,
      groessenklasseAuto,
      merkmale,
      kapital,
      werte,
      anhang,
      steuer,
      kapst,
      ebilanz,
      letzterDatevExport,
      bwaKommentar,
    } = c
    add('Abschlussdaten', key, {
      mandantId: mandantId ?? s.original?.firm.mandantId ?? 'standard',
      id: id ?? 'JA-' + s.year,
      bezeichnung,
      groessenklasse,
      groessenklasseAuto,
      merkmale,
      kapital,
      werte,
      anhang,
      steuer,
      kapst,
      ebilanz,
      letzterDatevExport,
      bwaKommentar,
    })
    // New imports are prepended. Numbering from the oldest keeps old entries stable.
    if (Array.isArray(c.importLog))
      for (const [i, x] of c.importLog.entries()) {
        if (!x || typeof x !== 'object') continue
        const {
          format,
          zeit,
          dateiname,
          dateiHash,
          anzahlErkannt,
          anzahlUebernommen,
          anzahlUebersprungen,
        } = x
        add('Import', key + '-' + (c.importLog.length - i), {
          mandantId,
          id,
          format,
          zeit,
          dateiname,
          dateiHash,
          anzahlErkannt,
          anzahlUebernommen,
          anzahlUebersprungen,
        })
      }
  }
  const firm = fileFirm(s)
  add('Einstellungen', 'Steuern', {
    profile: s.profile,
    ...settings(s),
    prior: s.business?.prior,
    current: s.business?.current,
  })
  add('Einstellungen', 'Konten', { eigeneKonten: firm?.eigeneKonten, kontenNamen: firm?.kontenNamen })
  add('Einstellungen', 'Firma', {
    company: s.company,
    year: s.year,
    rechtsform: firm?.rechtsform,
    steuernummer: firm?.steuernummer,
    ustIdNr: firm?.ustIdNr,
    strasse: firm?.strasse,
    plz: firm?.plz,
    ort: firm?.ort,
  })
  return values
}

// Include removed drafts, but never mix their data into another company's file.
export function closingHistory(s: State, tenant: string) {
  return s.log.flatMap(({ revision, at, by, role, accessId, changes }) =>
    (changes ?? []).flatMap(({ area, before, after }) => {
      if (area !== 'Abschluss' && area !== 'Abschlussdaten' && area !== 'Import') return []
      const record = after ?? before
      if (!record || record.mandantId !== tenant || !record.id) return []
      return [{ revision, at, by, role, accessId, area, closing: String(record.id), before, after }]
    })
  )
}

// Stable snapshots distinguish absent records from changes and keep deletions visible.
export function differences(before: State | undefined, after: State) {
  const old = before ? facts(before) : new Map<never, never>()
  const next = facts(after)
  const changes: Change[] = []
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(key),
      b = next.get(key)
    if (a && b && canonicalJSON(a.value) === canonicalJSON(b.value)) continue
    const { area, id } = (a ?? b)!
    changes.push({ area, id, ...(a ? { before: a.value } : {}), ...(b ? { after: b.value } : {}) })
  }
  // An event must never retain live references to a subsequently editable object.
  return structuredClone(changes)
}

// This local checksum detects inconsistent backups. It is not a signature.
// Compare a separately retained monthly proof to detect replacement of the chain.
export function historyHash(s: State) {
  const { historyHash: _, documents, ...snapshot } = s
  // The attachment schema recomputes the SHA-256 of every original from its
  // bytes. Avoid a second copy of all encoded files in the canonical string.
  return canonicalHash({ ...snapshot, documents: documents.map(({ base64, ...metadata }) => metadata) })
}
export function recordChanges(s: State, before?: State, event = s.log.at(-1)!, previousYear?: State) {
  const known = new Set(before?.drafts.map((d) => d.id))
  const prepared = s.drafts
    .filter((d) => d.value.type === 'booking' && !known.has(d.id))
    .map((d) => d.id)
  if (prepared.length) event.prepared = prepared
  event.changes = differences(before, s)
  // Keep the link in the opening event so existing readers can still load
  // the backup. Empty histories cannot distinguish same-named workspaces.
  if (previousYear?.log.length)
    event.changes.push({
      area: 'Einstellungen',
      id: 'Eröffnung',
      after: { logHash: canonicalHash(previousYear.log) },
    })
  s.historyHash = historyHash(s)
}
export function intactHistory(s: State) {
  if (!s.historyHash)
    return (
      !s.log.some((x) => x.changes || x.scope || x.prepared || x.role || x.accessId) &&
      !s.seals.some((x) => x.format === 5)
    )
  return s.historyHash === historyHash(s)
}
