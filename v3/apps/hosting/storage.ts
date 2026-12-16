import type { Delivery } from '../../packages/vault/intake.ts'
import type { Signup } from './signup.ts'
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto'
import { DatabaseSync, backup } from 'node:sqlite'
import type { Pointer, Plan, Snapshot, Ticket } from '../../packages/vault/types.ts'
export const hash = (s: string) => createHash('sha256').update(s).digest('base64url')
export const token = () => randomBytes(32).toString('base64url')
export type Credential = {
  passkeyWrap?: string
  id: string
  key: string
  counter: number
  created: number
}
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
  mail?: import('./owner-mail.ts').MailSettings
  stripeTest?: import('./stripe.ts').Attempt
  domain: string
  created: number
  plan: Plan
  users: Account[]
  files: Pointer[]
  receivers?: { box: string; channel: string; generation: string; verifier?: string }[]
  tickets: Ticket[]
  suggestions?: import('../../packages/vault/types.ts').Suggestion[]
  request?: import('../../packages/vault/types.ts').TierRequest
  charges?: import('../../packages/vault/types.ts').Charge[]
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
    private key: Buffer,
    // Encrypted bytes per customer, including receipts and the invoice inbox.
    readonly limit = 1024 ** 3
  ) {
    if (key.length !== 32) throw Error('Ungültiger Betriebsschlüssel')
    this.db = new DatabaseSync(file)
    this.db.exec(
      'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS orgs(domain TEXT PRIMARY KEY, body BLOB NOT NULL); CREATE TABLE IF NOT EXISTS snapshots(domain TEXT REFERENCES orgs(domain) ON DELETE CASCADE,box TEXT,seq INTEGER,body BLOB NOT NULL, PRIMARY KEY(domain,box,seq))'
    )
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS deliveries(
        domain TEXT REFERENCES orgs(domain) ON DELETE CASCADE,
        channel TEXT, id TEXT, created INTEGER, body BLOB NOT NULL, PRIMARY KEY(domain,channel,id));
      CREATE TABLE IF NOT EXISTS signups(digest TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL,body BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS objects(
        domain TEXT REFERENCES orgs(domain) ON DELETE CASCADE,
        id TEXT, body BLOB NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(domain,id));
      CREATE TABLE IF NOT EXISTS object_links(
        domain TEXT, box TEXT, seq INTEGER, id TEXT,
        PRIMARY KEY(domain,box,seq,id),
        FOREIGN KEY(domain,box,seq) REFERENCES snapshots(domain,box,seq) ON DELETE CASCADE,
        FOREIGN KEY(domain,id) REFERENCES objects(domain,id));
      CREATE INDEX IF NOT EXISTS objects_in_use ON object_links(domain,id)`)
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
    this.signups()
    if (
      this.db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      this.db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('Datenbankprüfung fehlgeschlagen.')
    for (const domain of this.domains()) {
      for (const row of this.db.prepare('SELECT id FROM objects WHERE domain=?').all(domain)) {
        if (hash(this.object(domain, String(row.id)) ?? '') !== row.id)
          throw Error('Belegspeicher beschädigt.')
      }
      const org = this.get(domain)!
      for (const r of org.receivers ?? [])
        for (const { id } of this.pending(domain, r.channel)) {
          const packet = this.delivery(domain, r.channel, id)
          if (packet?.id !== id || packet.channel !== r.channel)
            throw Error('Rechnungseingang beschädigt.')
        }
      let count = 0
      for (const h of org.files) {
        let expected = h.digest
        // Older key generations may have been released after a rotation. See dropSuperseded.
        for (let i = h.seq; i > Math.max(0, h.seq - 20, (h.floor ?? 1) - 1); i--) {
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
          const links = this.db
            .prepare('SELECT id FROM object_links WHERE domain=? AND box=? AND seq=? ORDER BY id')
            .all(domain, h.box, i)
            .map((r) => r.id)
          if (JSON.stringify(links) !== JSON.stringify([...(f.refs ?? [])].sort()))
            throw Error('Belegverweis fehlt.')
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
  storeSignup(digest: string, item: Signup) {
    this.db
      .prepare(
        'INSERT INTO signups VALUES (?,?,?,?) ON CONFLICT(digest) DO UPDATE SET body=excluded.body'
      )
      .run(digest, item.id, item.expires, this.encrypt('signup:' + digest, item))
  }
  signup(digest: string): Signup | undefined {
    return this.decrypt(
      'signup:' + digest,
      this.db.prepare('SELECT body FROM signups WHERE digest=?').get(digest)
    )
  }
  findSignup(id: string) {
    const row = this.db.prepare('SELECT digest,body FROM signups WHERE id=?').get(id)
    if (row)
      return { digest: String(row.digest), item: this.decrypt('signup:' + row.digest, row) as Signup }
  }
  signups(): Signup[] {
    return this.db
      .prepare('SELECT digest,body FROM signups ORDER BY expires')
      .all()
      .map((row) => this.decrypt('signup:' + row.digest, row))
  }
  removeSignup(digest: string) {
    this.db.prepare('DELETE FROM signups WHERE digest=?').run(digest)
  }
  purgeSignups(now: number) {
    this.db.prepare('DELETE FROM signups WHERE expires<=?').run(now)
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
  pending(domain: string, channel: string) {
    return this.db
      .prepare('SELECT id,created FROM deliveries WHERE domain=? AND channel=? ORDER BY created,id')
      .all(domain, channel) as { id: string; created: number }[]
  }
  enqueue(domain: string, item: Delivery) {
    const { channel, id } = item
    this.db
      .prepare('INSERT INTO deliveries VALUES(?,?,?,?,?)')
      .run(
        domain,
        channel,
        id,
        Date.now(),
        this.encrypt([domain, 'inbox', channel, id].join('/'), item)
      )
  }
  delivery(domain: string, channel: string, id: string): Delivery | undefined {
    return this.decrypt(
      [domain, 'inbox', channel, id].join('/'),
      this.db
        .prepare('SELECT body FROM deliveries WHERE domain=? AND channel=? AND id=?')
        .get(domain, channel, id)
    )
  }
  removeDelivery(domain: string, channel: string, id: string) {
    this.db
      .prepare('DELETE FROM deliveries WHERE domain=? AND channel=? AND id=?')
      .run(domain, channel, id)
  }
  inboxBytes(domain: string) {
    return Number(
      this.db
        .prepare('SELECT coalesce(sum(length(body)),0) AS size FROM deliveries WHERE domain=?')
        .get(domain)?.size
    )
  }
  bytes(domain: string) {
    return (
      this.inboxBytes(domain) +
      Number(
        this.db
          .prepare(
            'SELECT (SELECT coalesce(sum(length(body)),0) FROM snapshots WHERE domain=?)+(SELECT coalesce(sum(length(body)),0) FROM objects WHERE domain=?) AS size'
          )
          .get(domain, domain)?.size
      )
    )
  }
  linked(domain: string, box: string, seq: number, id: string) {
    return !!this.db
      .prepare('SELECT 1 FROM object_links WHERE domain=? AND box=? AND seq=? AND id=?')
      .get(domain, box, seq, id)
  }
  // Highest stored version of a box that still uses an older key generation than its head.
  private superseded(domain: string, head: Pointer) {
    for (let seq = head.seq - 1; seq > Math.max(0, head.seq - 20); seq--) {
      const f = this.read(domain, head.box, seq)
      if (!f) return 0
      if (f.generation !== head.generation) return seq
    }
    return 0
  }
  // Objects referenced only by the superseded versions of this box.
  private releasable(domain: string, box: string, upto: number) {
    return this.db
      .prepare(
        'SELECT o.id AS id, length(o.body) AS size FROM objects o WHERE o.domain=? AND EXISTS(SELECT 1 FROM object_links l WHERE l.domain=o.domain AND l.id=o.id AND l.box=? AND l.seq<=?) AND NOT EXISTS(SELECT 1 FROM object_links l WHERE l.domain=o.domain AND l.id=o.id AND NOT (l.box=? AND l.seq<=?))'
      )
      .all(domain, box, upto, box, upto)
      .map((r) => ({ id: String(r.id), size: Number(r.size) }))
  }
  supersededBytes(domain: string, head: Pointer) {
    const upto = this.superseded(domain, head)
    if (!upto) return 0
    const snapshots = Number(
      this.db
        .prepare(
          'SELECT coalesce(sum(length(body)),0) AS size FROM snapshots WHERE domain=? AND box=? AND seq<=?'
        )
        .get(domain, head.box, upto)?.size
    )
    return snapshots + this.releasable(domain, head.box, upto).reduce((a, r) => a + r.size, 0)
  }
  // Releases backups from older key generations. The head and its generation always stay complete.
  // Returns the lowest version that remains, or undefined if nothing was released.
  dropSuperseded(domain: string, head: Pointer) {
    const upto = this.superseded(domain, head)
    if (!upto) return
    const current = this.read(domain, head.box, head.seq)
    if (!current || current.generation !== head.generation || hash(current.data) !== head.digest)
      throw Error('Aktueller Stand fehlt')
    for (const id of current.refs ?? [])
      if (!this.linked(domain, head.box, head.seq, id)) throw Error('Beleg fehlt')
    const objects = this.releasable(domain, head.box, upto)
    this.db
      .prepare('DELETE FROM snapshots WHERE domain=? AND box=? AND seq<=?')
      .run(domain, head.box, upto)
    const unused = this.db.prepare(
      'DELETE FROM objects WHERE domain=? AND id=? AND NOT EXISTS(SELECT 1 FROM object_links l WHERE l.domain=objects.domain AND l.id=objects.id)'
    )
    for (const { id } of objects) unused.run(domain, id)
    return upto + 1
  }
  // Space for re-encrypting one head with all its receipts during a key rotation.
  rotationSize(domain: string, head: Pointer) {
    const row = this.db
      .prepare(
        'SELECT (SELECT coalesce(sum(length(o.body)),0) FROM object_links l JOIN objects o ON o.domain=l.domain AND o.id=l.id WHERE l.domain=? AND l.box=? AND l.seq=?)+(SELECT coalesce(sum(length(body)),0) FROM snapshots WHERE domain=? AND box=? AND seq=?) AS size'
      )
      .get(domain, head.box, head.seq, domain, head.box, head.seq)
    return Number(row?.size)
  }
  rotationSpace(domain: string, files: Pointer[]) {
    const q = this.db.prepare(
      'SELECT coalesce(sum(length(o.body)),0) AS size FROM object_links l JOIN objects o ON o.domain=l.domain AND o.id=l.id WHERE l.domain=? AND l.box=? AND l.seq=?'
    )
    return Math.max(0, ...files.map((p) => Number(q.get(domain, p.box, p.seq)?.size))) + 25000000
  }
  upload(domain: string, data: string) {
    const id = hash(data)
    this.db
      .prepare(
        'INSERT INTO objects VALUES(?,?,?,?) ON CONFLICT(domain,id) DO UPDATE SET created=excluded.created'
      )
      .run(domain, id, this.encrypt([domain, 'object', id].join('/'), data), Date.now())
    this.db
      .prepare(
        'DELETE FROM objects WHERE domain=? AND created<? AND NOT EXISTS(SELECT 1 FROM object_links l WHERE l.domain=objects.domain AND l.id=objects.id)'
      )
      .run(domain, Date.now() - 86400000)
    return id
  }
  object(domain: string, id: string): string | undefined {
    return this.decrypt(
      [domain, 'object', id].join('/'),
      this.db.prepare('SELECT body FROM objects WHERE domain=? AND id=?').get(domain, id)
    )
  }
  put(domain: string, s: Snapshot) {
    this.db
      .prepare('INSERT INTO snapshots VALUES (?,?,?,?)')
      .run(domain, s.box, s.seq, this.encrypt([domain, s.box, s.seq].join('/'), s))
    for (const id of s.refs ?? []) {
      if (!this.db.prepare('SELECT 1 FROM objects WHERE domain=? AND id=?').get(domain, id))
        throw Error('Beleg fehlt')
      this.db.prepare('INSERT INTO object_links VALUES(?,?,?,?)').run(domain, s.box, s.seq, id)
    }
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
