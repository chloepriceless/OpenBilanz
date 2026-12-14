import type { Store } from '../core/index.ts'
import { schema, type State } from '../core/schema.ts'
export function browserStore(
  name = 'openbilanz-preview-v3'
): Store & { keys(): Promise<string[]>; rescue(key: string): Promise<unknown> } {
  const ready = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('workspaces')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return {
    async keys() {
      const db = await ready
      return new Promise<string[]>((resolve, reject) => {
        const req = db.transaction('workspaces').objectStore('workspaces').getAllKeys()
        req.onerror = () => reject(req.error)
        req.onsuccess = () => resolve(req.result.filter((k): k is string => typeof k === 'string'))
      })
    },
    async rescue(key) {
      const db = await ready
      return new Promise((resolve, reject) => {
        const req = db.transaction('workspaces').objectStore('workspaces').get(key)
        req.onerror = () => reject(req.error)
        req.onsuccess = () => resolve(req.result)
      })
    },
    async read(tenant) {
      const db = await ready
      return new Promise<State | null>((resolve, reject) => {
        const r = db.transaction('workspaces').objectStore('workspaces').get(tenant)
        r.onerror = () => reject(r.error)
        r.onsuccess = () => {
          try {
            resolve(r.result ? schema.parse(r.result) : null)
          } catch (e) {
            reject(e)
          }
        }
      })
    },
    async save(tenant, previous, s, source) {
      const checked = schema.parse(s)
      const db = await ready
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction('workspaces', 'readwrite'),
          os = tx.objectStore('workspaces')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error || Error('Daten geändert – bitte aktualisieren'))
        if (source) {
          const from = os.get(source.tenant)
          from.onsuccess = () => {
            if (previous !== null || from.result?.revision !== source.revision) tx.abort()
          }
        }
        const r = os.get(tenant)
        r.onsuccess = () => {
          if ((r.result?.revision ?? null) !== previous) tx.abort()
          else os.put(checked, tenant)
        }
      })
    },
  }
}
