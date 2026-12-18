import { z } from 'zod'
import legacy from '../fachlogik/index.cjs'
import { check } from '../core/schema.ts'

const raw = z.record(z.string(), z.unknown())
const wire = z.object({
  version: z.literal(2).or(z.literal(1)).optional(),
  schemaVersion: z.literal(1).optional(),
  unternehmen: z.union([raw, z.array(raw)]).nullish(),
  abschluesse: z.array(raw),
  mandanten: z.array(raw).optional(),
})
export type V2Book = ReturnType<typeof legacy.migrate.migriere>
export type V2Record = Record<string, unknown>
export function fileCount(book: V2Book) {
  const firms = book.mandanten.length
  const years = book.abschluesse.length
  return (
    (firms === 1 ? '1 Mandant' : firms + ' Mandanten') +
    ' · ' +
    (years === 1 ? '1 Abschluss' : years + ' Abschlüsse')
  )
}
export function v2Book(value: unknown) {
  const one = raw.parse(value)
  const data = one.art && !one.abschluesse ? { unternehmen: null, abschluesse: [one] } : one
  const parsed = wire.parse(data)
  check(
    parsed.abschluesse.length ||
      (Array.isArray(parsed.unternehmen) ? parsed.unternehmen.length : parsed.unternehmen) ||
      parsed.mandanten?.length,
    'Bestand ist leer.'
  )
  const book = legacy.migrate.migriere(parsed)
  for (const item of [...book.unternehmen, ...book.abschluesse]) {
    check(typeof item.mandantId === 'string' && !!item.mandantId.trim(), 'Mandantenkennung prüfen.')
  }
  return book
}

export async function decodeFile(bytes: Uint8Array, password = '') {
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (value?.format !== 'obz') return value
  check(
    !value.verschluesselt ||
      (value.kdf?.iterations === legacy.backup.ITERATIONEN &&
        value.kdf.name === 'PBKDF2' &&
        value.kdf.hash === 'SHA-256' &&
        value.cipher?.name === 'AES-GCM'),
    'Unbekannte Verschlüsselungsparameter'
  )
  return legacy.backup.entpacken(bytes, () => password)
}
export async function openV2(bytes: Uint8Array, password = '') {
  return nativeBook(v2Book(await decodeFile(bytes, password)))
}
export function firmOf(book: V2Book, a: V2Record): V2Record {
  const firms = book.unternehmen.filter((u) => u.mandantId === a.mandantId)
  check(firms.length <= 1, 'Mehrdeutige Mandanten-ID')
  return firms[0] ?? { mandantId: a.mandantId }
}
export async function saveV2(book: V2Book, password: string) {
  check(password.trim().length >= 14, 'Mindestens 14 Zeichen verwenden.')
  return legacy.backup.packen(nativeBook(book), password)
}

// Read all stores in one snapshot. Do not initialize, migrate or write to the V2 database.
export async function browserV2(factory: IDBFactory = indexedDB) {
  const missing = 'Keine V2-Daten in diesem Browserprofil gefunden. Öffne eine OBZ-Datei.'
  if (factory.databases)
    check(
      (await factory.databases()).some((db) => db.name === 'openbilanz'),
      missing
    )
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open('openbilanz')
    let blocked = false
    req.onupgradeneeded = () => {
      req.transaction?.abort()
      reject(Error(missing))
    }
    req.onerror = () => reject(Error('V2-Speicher nicht verfügbar.'))
    req.onblocked = () => {
      blocked = true
      reject(Error('Bitte andere OpenBilanz-Tabs schließen.'))
    }
    req.onsuccess = () => (blocked ? req.result.close() : resolve(req.result))
  })
  try {
    check(db.version === 1 || db.version === 2, 'Diese Datenbankversion wird noch nicht unterstützt.')
    const data = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const stores = ['unternehmen', 'abschluesse']
      if (db.objectStoreNames.contains('mandanten')) stores.push('mandanten')
      const tx = db.transaction(stores, 'readonly')
      const result: Record<string, unknown> = {}
      for (const name of stores) {
        const rows = tx.objectStore(name).getAll()
        rows.onsuccess = () => {
          result[name] =
            name === 'unternehmen'
              ? rows.result.map(({ _id, ...u }) => ({
                  ...u,
                  mandantId: u.mandantId || (_id === 'singleton' ? 'standard' : _id),
                }))
              : rows.result
        }
      }
      tx.onabort = () => reject(Error('Lesen der V2-Daten abgebrochen.'))
      tx.oncomplete = () => resolve(result)
    })
    check(Array.isArray(data.abschluesse), missing)
    return nativeBook(v2Book(data))
  } finally {
    db.close()
  }
}

export function nativeBook(book: V2Book) {
  function unique(rows: V2Record[], field: string) {
    const ids = new Set<string>()
    for (const row of rows) {
      const key = row[field]
      check(typeof key === 'string' && !!key.trim() && !ids.has(key), 'Fehlende oder doppelte Kennung.')
      ids.add(key)
    }
  }
  unique(book.mandanten, 'id')
  unique(book.unternehmen, 'mandantId')
  for (const a of book.abschluesse) {
    check(
      a.art === 'JAHRESABSCHLUSS' || a.art === 'EROEFFNUNGSBILANZ',
      'Abschlussart nicht unterstützt.'
    )
    if (a.id == null) a.id = 'A-' + crypto.randomUUID()
  }
  unique(book.abschluesse, 'id')
  legacy.audit.pruefeImport(book)
  // Older annual files may contain localized amounts. Keep the original value
  // (including its spelling in a hash chain) but fail before a report can lose it.
  for (const a of book.abschluesse) {
    if (!Array.isArray(a.buchungen)) continue
    for (const [i, row] of a.buchungen.entries())
      for (const key of ['betrag', 'euNetto', 'steuerbetrag']) {
        const raw = row[key]
        if (key !== 'betrag' && (raw == null || raw === '')) continue
        try {
          legacy.calc.buchungsbetrag(raw)
        } catch {
          throw Error(
            'Betrag in der Jahresakte prüfen · Buchung ' + String(row.id || i + 1) + ' · ' + key
          )
        }
      }
  }
  return book
}
