import { pointer, proof } from '../../../packages/vault/crypto.ts'
import type { Pointer, Snapshot, Call, Identity, Index } from '../../../packages/vault/types.ts'
import type { Login } from './client.ts'

const org = 'local'
type LocalState = { verification: string; files: Pointer[] }
const db = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('ob-encrypted-local-v1', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('encrypted')
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
async function transaction<T>(id: string, fn: (v: T | undefined, store: IDBObjectStore) => void) {
  const database = await db()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction('encrypted', 'readwrite')
      const store = tx.objectStore('encrypted')
      const r = store.get(id)
      r.onsuccess = () => {
        try {
          fn(r.result, store)
        } catch (e) {
          tx.abort()
          reject(e)
        }
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? Error('Speicherung nicht möglich.'))
    })
  } finally {
    database.close()
  }
}
export async function localExists() {
  let found = false
  await transaction<LocalState>('index', (state) => {
    found = !!state
  })
  return found
}
export async function localLogin(key: string, create: boolean): Promise<Login> {
  const verification = await proof(key, org)
  await transaction<LocalState>('index', (state, store) => {
    if (create && !state) store.add({ verification, files: [] }, 'index')
    else if (create || !state || state.verification !== verification)
      throw Error('Lokalen Schlüssel prüfen.')
  })
  const session: Identity = {
    token: '',
    uid: 'local',
    proof: verification,
    owner: true,
    provider: false,
  }
  const call: Call = async <T>(op: string, args: Record<string, unknown> = {}) => {
    let result: unknown = {}
    if (op === 'read') {
      const seq =
        args.version ?? (await call<Index>('index')).files.find((f) => f.box === args.box)?.seq
      await transaction<Snapshot>(args.box + ':' + seq, (f) => {
        if (!f) throw Error('Stand fehlt.')
        result = f
      })
    } else if (op === 'index' || op === 'write') {
      const f = args.snapshot as Snapshot
      const next = op === 'write' ? await pointer(f, []) : undefined
      await transaction<LocalState>('index', (state, store) => {
        if (!state || state.verification !== verification) throw Error('Speicher geändert.')
        if (!next) {
          result = { files: state.files, users: [], tickets: [], devices: [] }
          return
        }
        const source = args.source as { box: string; seq: number; digest: string } | undefined
        if (source) {
          if (state.files.some((p) => p.fromBox === source.box))
            throw Error('Folgejahr existiert bereits.')
          next.fromBox = source.box
        }
        if (
          source &&
          !state.files.some(
            (p) => p.box === source.box && p.seq === source.seq && p.digest === source.digest
          )
        )
          throw Error('Ausgangsjahr geändert. Bitte neu öffnen.')
        const p = state.files.find((s) => s.box === f.box)
        if (p?.fromBox) next.fromBox = p.fromBox
        if ((p?.seq ?? 0) + 1 !== f.seq || (p?.digest ?? '') !== f.prior)
          throw Error('Anderer Stand gespeichert. Neu öffnen.')
        store.add(f, f.box + ':' + f.seq)
        if (f.seq > 20) store.delete(f.box + ':' + (f.seq - 20))
        store.put({ verification, files: state.files.filter((s) => s !== p).concat(next) }, 'index')
        result = { digest: next.digest }
      })
    } else if (op !== 'logout') throw Error('Nur im Hosting verfügbar.')
    return result as T
  }
  return { org, session, call }
}
