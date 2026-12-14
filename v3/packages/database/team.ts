import type { Member } from '../permissions/team.ts'
import type { DatabaseSync } from 'node:sqlite'
import type { Sql } from 'postgres'

// Keys and grants live outside accounting data and its backup/restore lifecycle.
export const teamDDL =
  'CREATE TABLE IF NOT EXISTS ob_members(id TEXT PRIMARY KEY, tenant TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, channel TEXT NOT NULL, digest TEXT UNIQUE NOT NULL, created TEXT NOT NULL, expires TEXT, revoked TEXT)'
const columns = 'id,tenant,name,role,channel,created,expires,revoked'
export interface Directory {
  list(tenant: string): Promise<Member[]>
  find(digest: string): Promise<Member | undefined>
  add(m: Member, digest: string): Promise<void>
  edit(
    tenant: string,
    id: string,
    value: { role: Member['role'] } | { revoked: string }
  ): Promise<boolean>
}
export function sqliteDirectory(db: DatabaseSync): Directory {
  db.exec(teamDDL)
  return {
    async list(tenant) {
      return db
        .prepare('SELECT ' + columns + ' FROM ob_members WHERE tenant=? ORDER BY created DESC')
        .all(tenant) as unknown as Member[]
    },
    async find(hash) {
      return db
        .prepare('SELECT ' + columns + ' FROM ob_members WHERE digest=?')
        .get(hash) as unknown as Member | undefined
    },
    async add(m, hash) {
      db.prepare(
        'INSERT INTO ob_members (id,tenant,name,role,channel,digest,created,expires) VALUES (?,?,?,?,?,?,?,?)'
      ).run(m.id, m.tenant, m.name, m.role, m.channel, hash, m.created, m.expires ?? null)
    },
    async edit(tenant, id, v) {
      const role = 'role' in v
      return (
        db
          .prepare(
            'UPDATE ob_members SET ' +
              (role ? 'role' : 'revoked') +
              '=? WHERE tenant=? AND id=? AND revoked IS NULL'
          )
          .run(role ? v.role : v.revoked, tenant, id).changes === 1
      )
    },
  }
}
export function pgDirectory(db: Sql): Directory {
  return {
    async list(tenant) {
      return db<
        Member[]
      >`SELECT id,tenant,name,role,channel,created,expires,revoked FROM ob_members WHERE tenant=${tenant} ORDER BY created DESC`
    },
    async find(hash) {
      const [row] = await db<
        Member[]
      >`SELECT id,tenant,name,role,channel,created,expires,revoked FROM ob_members WHERE digest=${hash}`
      return row
    },
    async add(m, hash) {
      await db`INSERT INTO ob_members (id,tenant,name,role,channel,digest,created,expires) VALUES (${m.id},${m.tenant},${m.name},${m.role},${m.channel},${hash},${m.created},${m.expires ?? null})`
    },
    async edit(tenant, id, v) {
      const result =
        'role' in v
          ? await db`UPDATE ob_members SET role=${v.role} WHERE id=${id} AND tenant=${tenant} AND revoked IS NULL`
          : await db`UPDATE ob_members SET revoked=${v.revoked} WHERE id=${id} AND tenant=${tenant} AND revoked IS NULL`
      return result.count === 1
    },
  }
}
