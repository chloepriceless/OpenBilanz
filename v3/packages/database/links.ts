import type { DatabaseSync } from 'node:sqlite'
import type { Sql } from 'postgres'
import type { Scope, Listing } from '../sdk/services.ts'
export type Grant = Listing & { tenant: string; scope: Scope; signature: string }
export const linkDDL =
  'CREATE TABLE IF NOT EXISTS ob_links(id TEXT PRIMARY KEY,tenant TEXT NOT NULL,digest TEXT UNIQUE NOT NULL,body TEXT NOT NULL)'
export interface Links {
  add(g: Grant, digest: string): Promise<void>
  find(digest: string): Promise<Grant | undefined>
  list(tenant: string): Promise<Grant[]>
  revoke(tenant: string, id: string): Promise<boolean>
}
export function sqliteLinks(db: DatabaseSync): Links {
  db.exec(linkDDL)
  return {
    async add(g, digest) {
      db.prepare('INSERT INTO ob_links VALUES(?,?,?,?)').run(g.id, g.tenant, digest, JSON.stringify(g))
    },
    async find(digest) {
      const row = db.prepare('SELECT body FROM ob_links WHERE digest=?').get(digest)
      return row && JSON.parse(String(row.body))
    },
    async list(tenant) {
      return db
        .prepare('SELECT body FROM ob_links WHERE tenant=?')
        .all(tenant)
        .map((r) => JSON.parse(String(r.body)))
    },
    async revoke(tenant, id) {
      return db.prepare('DELETE FROM ob_links WHERE tenant=? AND id=?').run(tenant, id).changes === 1
    },
  }
}
export function pgLinks(db: Sql): Links {
  return {
    async add(g, digest) {
      await db`INSERT INTO ob_links VALUES(${g.id},${g.tenant},${digest},${JSON.stringify(g)})`
    },
    async find(digest) {
      const [row] = await db`SELECT body FROM ob_links WHERE digest=${digest}`
      return row && JSON.parse(row.body)
    },
    async list(tenant) {
      return (await db`SELECT body FROM ob_links WHERE tenant=${tenant}`).map((r) => JSON.parse(r.body))
    },
    async revoke(tenant, id) {
      return (await db`DELETE FROM ob_links WHERE tenant=${tenant} AND id=${id}`).count === 1
    },
  }
}
