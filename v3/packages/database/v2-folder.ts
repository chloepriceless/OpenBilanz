import { z } from 'zod'
import { check } from '../core/schema.ts'
import { nativeBook, v2Book, type V2Record } from './v2.ts'

export type FolderEntry = { path: string; read(): Promise<Uint8Array> }
const raw = z.record(z.string(), z.unknown())
const member =
  /^(?:mandanten\/([^/]+)\/)?(unternehmen\.json|abschluesse\/([^/]+)\.json|rechnung\.pending)$/
const decode = async (item: FolderEntry) => {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await item.read()))
  } catch {
    throw Error('Datei im V2-Ordner nicht lesbar. Bitte Sicherung prüfen.')
  }
}

// A V2 server stores one file per closing. The index is authoritative after
// migration, even if the old single-company files and pre-migration backups remain.
export async function folderBook(files: FolderEntry[]) {
  const index = files.find((f) => f.path === 'mandanten.json')
  const multi = files.some((f) => f.path.startsWith('mandanten/'))
  check(index || !multi, 'Mandantenverzeichnis ohne mandanten.json. Vollständigen data-Ordner wählen.')
  const mandanten = index ? z.array(raw).parse(await decode(index)) : undefined
  const ids = new Set(mandanten?.map((m) => m.id))
  const unternehmen: V2Record[] = [],
    abschluesse: V2Record[] = []
  const seen = new Set<string>()
  for (const f of files) {
    const match = member.exec(f.path)
    if (!match || !!index !== !!match[1]) continue
    const [, folder, name, key] = match
    check(!seen.has(f.path), 'Doppelter Pfad im V2-Ordner.')
    seen.add(f.path)
    check(
      name !== 'rechnung.pending',
      'Unvollständige Rechnung. V2-Speicherung abschließen oder vollständige Sicherung wählen.'
    )
    const data = raw.parse(await decode(f))
    if (folder) {
      check(ids.has(folder), 'Mandant fehlt in mandanten.json.')
      check(
        !data.mandantId || data.mandantId === folder,
        'Mandant und Verzeichnis stimmen nicht überein.'
      )
      data.mandantId = folder
    }
    if (key) {
      data.id ??= key
      abschluesse.push(data)
    } else unternehmen.push(data)
  }
  check(seen.size || mandanten?.length, 'Kein V2-Bestand. Bitte den data-Ordner wählen.')
  const book = v2Book({ version: 2, mandanten, unternehmen, abschluesse })
  // File names were unique within one company only. Preserve references to
  // the previous year within that company when two companies share an ID.
  const used = new Set(book.abschluesse.map((a) => a.id))
  const owners = new Map<unknown, Set<unknown>>()
  const renamed = new Map<unknown, Map<unknown, string>>()
  for (const a of book.abschluesse) {
    const group = owners.get(a.id) ?? new Set()
    check(!group.has(a.mandantId), 'Doppelte Abschlusskennung in derselben Firma.')
    group.add(a.mandantId)
    owners.set(a.id, group)
    if (group.size === 1) continue
    const links = renamed.get(a.mandantId) ?? new Map()
    const base = String(a.mandantId) + '-' + String(a.id)
    let id = base,
      n = 2
    while (used.has(id)) id = base + '-' + n++
    used.add(id)
    links.set(a.id, id)
    renamed.set(a.mandantId, links)
    a.id = id
  }
  for (const a of book.abschluesse) {
    const ref = renamed.get(a.mandantId)?.get(a.vorjahrId)
    if (ref) a.vorjahrId = ref
  }
  return nativeBook(book)
}
