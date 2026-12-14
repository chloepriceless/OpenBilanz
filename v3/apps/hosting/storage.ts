import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto'
import { DatabaseSync, backup } from 'node:sqlite'
import type { Pointer, Plan, Snapshot, Ticket } from '../../packages/vault/types.ts'
export const hash = (s: string) => createHash('sha256').update(s).digest('base64url')
export const token = () => randomBytes(32).toString('base64url')
export type Credential = { id: string; key: string; counter: number; created: number }
export type Account = {
  uid: string
  owner: boolean
  credentials: Credential[]
  blocked?: boolean
  verifier?: string
  proof: string
  invite?: { digest: string; expires: number; extra?: boolean }
}
export type Org = {
  domain: string
  created: number
  plan: Plan
  users: Account[]
  files: Pointer[]
  tickets: Ticket[]
  alias?: import('./aliases.ts').Alias
  network?: { revision: number; rules: string[] }
}
export function issue(user: Account) {
  const code = token()
  user.invite = { digest: hash(code), expires: Date.now() + 86400000 }
  return code
}
export function organization(domain: string, plan: Plan) {
  const owner: Account = { uid: crypto.randomUUID(), owner: true, proof: '', credentials: [] }
  const org: Org = { domain, plan, created: Date.now(), users: [owner], files: [], tickets: [] }
  return { org, code: issue(owner) }
}
// A single process serializes synchronous SQLite mutations. All async ceremonies
// must re-read their account after verification, before entering this transaction.
export class Storage {
  private db: DatabaseSync
  constructor(
    file: string,
    private key: Buffer
  ) {
    if (key.length !== 32) throw Error('Ungültiger Betriebsschlüssel')
    this.db = new DatabaseSync(file)
    this.db.exec(
      'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS orgs(domain TEXT PRIMARY KEY, body BLOB NOT NULL); CREATE TABLE IF NOT EXISTS snapshots(domain TEXT REFERENCES orgs(domain) ON DELETE CASCADE,box TEXT,seq INTEGER,body BLOB NOT NULL, PRIMARY KEY(domain,box,seq))'
    )
    for (const name of this.domains()) this.get(name)
  }
  async backup(path: string) {
    await backup(this.db, path)
  }
  close() {
    this.db.close()
  }
  atomic<T>(fn: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      this.db.exec('COMMIT')
      return value
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  private encrypt(context: string, value: unknown) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(context))
    return Buffer.concat([
      iv,
      cipher.update(JSON.stringify(value)),
      cipher.final(),
      cipher.getAuthTag(),
    ])
  }
  private decrypt(context: string, row?: Record<string, unknown>) {
    if (!row) return
    const body = row.body as Uint8Array
    const cipher = createDecipheriv('aes-256-gcm', this.key, body.slice(0, 12))
    cipher.setAAD(Buffer.from(context))
    cipher.setAuthTag(body.slice(-16))
    return JSON.parse(Buffer.concat([cipher.update(body.slice(12, -16)), cipher.final()]).toString())
  }
  verify() {
    if (
      this.db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      this.db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('Datenbankprüfung fehlgeschlagen.')
    for (const domain of this.domains()) {
      const org = this.get(domain)!
      let count = 0
      for (const h of org.files) {
        let expected = h.digest
        for (let i = h.seq; i > Math.max(0, h.seq - 20); i--) {
          const f = this.read(domain, h.box, i)
          if (
            !f ||
            f.box !== h.box ||
            f.seq !== i ||
            hash(f.data) !== expected ||
            (i === h.seq && (f.prior !== h.prior || f.generation !== h.generation)) ||
            (i === 1 && f.prior !== '')
          )
            throw Error('Versionskette unvollständig.')
          expected = f.prior
          count++
        }
      }
      if (
        this.db.prepare('SELECT count(*) AS n FROM snapshots WHERE domain=?').get(domain)?.n !== count
      )
        throw Error('Versionsanzahl weicht ab.')
    }
  }
  domains() {
    return this.db
      .prepare('SELECT domain FROM orgs')
      .all()
      .map((row) => String(row.domain))
  }
  get(domain: string): Org | undefined {
    return this.decrypt(domain, this.db.prepare('SELECT body FROM orgs WHERE domain=?').get(domain))
  }
  save(org: Org) {
    this.db
      .prepare('INSERT INTO orgs VALUES (?,?) ON CONFLICT(domain) DO UPDATE SET body=excluded.body')
      .run(org.domain, this.encrypt(org.domain, org))
  }
  remove(domain: string) {
    this.db.prepare('DELETE FROM orgs WHERE domain=?').run(domain)
  }
  bytes(domain: string) {
    return Number(
      this.db
        .prepare('SELECT coalesce(sum(length(body)),0) AS size FROM snapshots WHERE domain=?')
        .get(domain)?.size
    )
  }
  put(domain: string, s: Snapshot) {
    this.db
      .prepare('INSERT INTO snapshots VALUES (?,?,?,?)')
      .run(domain, s.box, s.seq, this.encrypt([domain, s.box, s.seq].join('/'), s))
    this.db
      .prepare('DELETE FROM snapshots WHERE domain=? AND box=? AND seq<=?')
      .run(domain, s.box, s.seq - 20)
  }
  read(domain: string, box: string, seq: number): Snapshot | undefined {
    return this.decrypt(
      [domain, box, seq].join('/'),
      this.db
        .prepare('SELECT body FROM snapshots WHERE domain=? AND box=? AND seq=?')
        .get(domain, box, seq)
    )
  }
}
