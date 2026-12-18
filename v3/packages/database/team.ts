import type { Member, AccessEvent } from '../permissions/team.ts'
import type { DatabaseSync } from 'node:sqlite'
import type { Sql } from 'postgres'

// Keys and grants live outside accounting data and its backup/restore lifecycle.
export const teamDDL =
  'CREATE TABLE IF NOT EXISTS ob_members(id TEXT PRIMARY KEY, tenant TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, channel TEXT NOT NULL, digest TEXT UNIQUE NOT NULL, created TEXT NOT NULL, expires TEXT, revoked TEXT)'
// No keys or digests in this journal. Step numbers are per member and keep
// concurrent changes ordered even when two timestamps are identical.
export const teamHistoryDDL =
  'CREATE TABLE IF NOT EXISTS ob_member_events(member TEXT NOT NULL REFERENCES ob_members(id), step INTEGER NOT NULL, at TEXT NOT NULL, actor TEXT, previous TEXT, role TEXT, PRIMARY KEY(member,step))'
const columns = 'id,tenant,name,role,channel,created,expires,revoked'
export interface Directory {
  list(tenant: string): Promise<Member[]>
  find(digest: string): Promise<Member | undefined>
  snapshot(tenant: string): Promise<{ members: Member[]; history: AccessEvent[] }>
  add(m: Member, digest: string, actor?: string): Promise<void>
  edit(
    member: Member,
    value: { role: Member['role'] } | { revoked: string },
    actor?: string
  ): Promise<boolean>
}
export function sqliteDirectory(db: DatabaseSync): Directory {
  db.exec(teamDDL)
  db.exec(teamHistoryDDL)
  function transaction<T>(change: () => T, read = false) {
    db.exec(read ? 'BEGIN' : 'BEGIN IMMEDIATE')
    try {
      const result = change()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function record(
    member: string,
    at: string,
    actor: string | undefined,
    previous: string | null,
    role: string | null
  ) {
    db.prepare(
      'INSERT INTO ob_member_events (member,step,at,actor,previous,role) SELECT ?,COALESCE(MAX(step),0)+1,?,?,?,? FROM ob_member_events WHERE member=?'
    ).run(member, at, actor ?? null, previous, role, member)
  }
  const members = (tenant: string) =>
    db
      .prepare('SELECT ' + columns + ' FROM ob_members WHERE tenant=? ORDER BY created DESC')
      .all(tenant) as unknown as Member[]
  return {
    async snapshot(tenant) {
      return transaction(
        () => ({
          members: members(tenant),
          history: db
            .prepare(
              'SELECT e.member,e.step,e.at,e.actor,e.previous,e.role FROM ob_member_events e JOIN ob_members m ON m.id=e.member WHERE m.tenant=? ORDER BY e.member,e.step'
            )
            .all(tenant) as unknown as AccessEvent[],
        }),
        true
      )
    },
    async list(tenant) {
      return members(tenant)
    },
    async find(hash) {
      return db
        .prepare('SELECT ' + columns + ' FROM ob_members WHERE digest=?')
        .get(hash) as unknown as Member | undefined
    },
    async add(m, hash, actor) {
      transaction(() => {
        db.prepare(
          'INSERT INTO ob_members (id,tenant,name,role,channel,digest,created,expires) VALUES (?,?,?,?,?,?,?,?)'
        ).run(m.id, m.tenant, m.name, m.role, m.channel, hash, m.created, m.expires ?? null)
        record(m.id, m.created, actor, null, m.role)
      })
    },
    async edit(m, v, actor) {
      return transaction(() => {
        const role = 'role' in v
        const update = db
          .prepare(
            'UPDATE ob_members SET ' +
              (role ? 'role' : 'revoked') +
              '=? WHERE tenant=? AND id=? AND role=? AND revoked IS NULL'
          )
          .run(role ? v.role : v.revoked, m.tenant, m.id, m.role)
        if (update.changes !== 1) return false
        record(m.id, role ? new Date().toISOString() : v.revoked, actor, m.role, role ? v.role : null)
        return true
      })
    },
  }
}
export function pgDirectory(db: Sql): Directory {
  return {
    async snapshot(tenant) {
      return db.begin('isolation level repeatable read read only', async (tx) => ({
        members: await tx<
          Member[]
        >`SELECT id,tenant,name,role,channel,created,expires,revoked FROM ob_members WHERE tenant=${tenant} ORDER BY created DESC`,
        history: await tx<
          AccessEvent[]
        >`SELECT e.member,e.step,e.at,e.actor,e.previous,e.role FROM ob_member_events e JOIN ob_members m ON m.id=e.member WHERE m.tenant=${tenant} ORDER BY e.member,e.step`,
      }))
    },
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
    async add(m, hash, actor) {
      await db.begin(async (tx) => {
        await tx`INSERT INTO ob_members (id,tenant,name,role,channel,digest,created,expires) VALUES (${m.id},${m.tenant},${m.name},${m.role},${m.channel},${hash},${m.created},${m.expires ?? null})`
        await tx`INSERT INTO ob_member_events (member,step,at,actor,previous,role) VALUES (${m.id},1,${m.created},${actor ?? null},NULL,${m.role})`
      })
    },
    async edit(m, v, actor) {
      return db.begin(async (tx) => {
        const role = 'role' in v
        const result = role
          ? await tx`UPDATE ob_members SET role=${v.role} WHERE id=${m.id} AND tenant=${m.tenant} AND role=${m.role} AND revoked IS NULL`
          : await tx`UPDATE ob_members SET revoked=${v.revoked} WHERE id=${m.id} AND tenant=${m.tenant} AND role=${m.role} AND revoked IS NULL`
        if (result.count !== 1) return false
        const at = role ? new Date().toISOString() : v.revoked
        await tx`INSERT INTO ob_member_events (member,step,at,actor,previous,role)
          SELECT ${m.id},COALESCE(MAX(step),0)+1,${at},${actor ?? null},${m.role},${role ? v.role : null}
          FROM ob_member_events WHERE member=${m.id}`
        return true
      })
    },
  }
}
