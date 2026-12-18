import { sqliteLinks, pgLinks, linkDDL, type Links } from './links.ts'
import { sqliteDirectory, pgDirectory, teamDDL, teamHistoryDDL, type Directory } from './team.ts'
import { DatabaseSync } from 'node:sqlite'
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { sql } from 'drizzle-orm'
import { schema, check } from '../core/schema.ts'
import type { Store } from '../core/index.ts'
export type ServerStore = Store & {
  rescue: (tenant: string) => Promise<string | null>
  links: Links
  directory: Directory
  close(): Promise<void>
}
const ddl =
  'CREATE TABLE IF NOT EXISTS ob_workspaces(tenant TEXT PRIMARY KEY,revision INTEGER NOT NULL,body TEXT NOT NULL)'
const conflict = 'Daten geändert – bitte aktualisieren'
export function sqlite(file: string): ServerStore {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;' + ddl)
  return {
    links: sqliteLinks(db),
    directory: sqliteDirectory(db),
    async rescue(tenant) {
      const r = db.prepare('SELECT body FROM ob_workspaces WHERE tenant=?').get(tenant)
      return r ? String(r.body) : null
    },
    async read(tenant) {
      const r = db.prepare('SELECT body FROM ob_workspaces WHERE tenant=?').get(tenant)
      return r ? schema.parse(JSON.parse(String(r.body))) : null
    },
    async save(tenant, prev, s, source) {
      check(!source || prev === null, conflict)
      const body = JSON.stringify(schema.parse(s))
      const outcome = source
        ? db
            .prepare(
              'INSERT OR IGNORE INTO ob_workspaces SELECT ?,?,? FROM ob_workspaces WHERE tenant=? AND revision=?'
            )
            .run(tenant, s.revision, body, source.tenant, source.revision)
        : prev === null
          ? db
              .prepare('INSERT OR IGNORE INTO ob_workspaces VALUES(?,?,?)')
              .run(tenant, s.revision, body)
          : db
              .prepare('UPDATE ob_workspaces SET revision=?,body=? WHERE tenant=? AND revision=?')
              .run(s.revision, body, tenant, prev)
      check(outcome.changes === 1, conflict)
    },
    async close() {
      db.close()
    },
  }
}
export async function database(): Promise<ServerStore> {
  if (!process.env.DATABASE_URL) return sqlite(process.env.OB_DB || 'openbilanz.sqlite')
  const client = postgres(process.env.DATABASE_URL, { max: 5 })
  const db = drizzle(client)
  try {
    await db.transaction(async (tx) => {
      // Concurrent CREATE IF NOT EXISTS statements can race on pg_type at first startup.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('openbilanz.v3.ob_workspaces'))`)
      await tx.execute(sql.raw(ddl))
      await tx.execute(sql.raw(teamDDL))
      await tx.execute(sql.raw(teamHistoryDDL))
      await tx.execute(sql.raw(linkDDL))
    })
  } catch (error) {
    await client.end()
    throw error
  }
  return {
    links: pgLinks(client),
    directory: pgDirectory(client),
    async rescue(tenant) {
      const [row] = await db.execute(sql`SELECT body FROM ob_workspaces WHERE tenant=${tenant}`)
      return row ? String(row.body) : null
    },
    async read(tenant) {
      const [row] = await db.execute(sql`SELECT body FROM ob_workspaces WHERE tenant=${tenant}`)
      return row ? schema.parse(JSON.parse(String(row.body))) : null
    },
    async save(tenant, prev, s, source) {
      check(!source || prev === null, conflict)
      const body = JSON.stringify(schema.parse(s))
      const outcome = source
        ? await db.execute(
            sql`INSERT INTO ob_workspaces(tenant,revision,body) SELECT ${tenant},${s.revision},${body} FROM ob_workspaces WHERE tenant=${source.tenant} AND revision=${source.revision} ON CONFLICT DO NOTHING RETURNING revision`
          )
        : prev === null
          ? await db.execute(
              sql`INSERT INTO ob_workspaces VALUES(${tenant},${s.revision},${body}) ON CONFLICT DO NOTHING RETURNING revision`
            )
          : await db.execute(
              sql`UPDATE ob_workspaces SET revision=${s.revision},body=${body} WHERE tenant=${tenant} AND revision=${prev} RETURNING revision`
            )
      check(outcome.length === 1, conflict)
    },
    async close() {
      await client.end()
    },
  }
}
