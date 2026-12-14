import { it, expect, afterEach } from 'vitest'
import { randomBytes, generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { empty } from '../packages/core/schema.ts'
import { Storage, organization, type Org, type Account } from '../apps/hosting/storage.ts'
import { Access } from '../apps/hosting/access.ts'
import { tenant, provider } from '../apps/hosting/routes.ts'
import { hosting } from '../apps/hosting/server.ts'
import {
  snapshot,
  memberKey,
  randomKey,
  readSnapshot,
  grants,
  pointer,
  checkHistory,
  seal,
  unseal,
} from '../packages/vault/crypto.ts'
import { openReport, packReport } from '../apps/web/vault/support.tsx'
const plan = { status: 'active', paidThrough: '', cents: 1000 } as const
const state = empty('Nord GmbH', 2026)
const owner = { uid: crypto.randomUUID(), org: 'abc.kunden.example', key: randomKey(), owner: true }
const admin = 'verwaltung.kunden.example'
const databases: Storage[] = []
function storage() {
  const db = new Storage(':memory:', randomBytes(32))
  databases.push(db)
  return db
}
afterEach(() => {
  while (databases.length) databases.pop()!.close()
})
it('authenticates every component and keeps grants scoped to a company and generation', async () => {
  const s = await snapshot(owner, state)
  const uid = crypto.randomUUID()
  const member = { uid, key: await memberKey(owner.key, owner.org, uid), org: owner.org, owner: false }
  const shares = await grants(owner, s, [{ uid, access: 'read' }])
  expect(await readSnapshot(member, s, shares)).toEqual(state)
  for (const change of [
    { box: crypto.randomUUID() },
    { prior: 'other' },
    { generation: crypto.randomUUID() },
    { data: s.data.slice(0, -3) + 'AAA' },
    { seq: 9 },
  ]) {
    await expect(readSnapshot(owner, { ...s, ...change }, [])).rejects.toThrow()
  }
  await expect(readSnapshot({ ...owner, org: 'other' }, s, [])).rejects.toThrow()
  await expect(readSnapshot({ ...member, uid: 'other' }, s, shares)).rejects.toThrow()
  await expect(readSnapshot(member, s, [{ ...shares[0], access: 'write' }])).rejects.toThrow()
  const prev = await pointer(s, shares)
  await expect(snapshot(member, state, prev)).rejects.toThrow()
  const fresh = await snapshot(owner, state, prev, true)
  await expect(readSnapshot(member, fresh, shares)).rejects.toThrow()
  const head = await pointer(fresh, [])
  expect(() => checkHistory(head, prev)).toThrow()
  expect(() => checkHistory(prev, { ...head, prior: '' })).toThrow()
  expect(() => checkHistory(head, { ...head, digest: 'fake' })).toThrow()
  const wrapped = await seal(owner.key, ['local'], member.key)
  await expect(unseal(owner.key, ['other'], wrapped)).rejects.toThrow()
})
it('rejects stale commits, unauthorized cross-company operations, and grants only the current head', async () => {
  const db = storage(),
    access = new Access(db, admin)
  const first = organization(owner.org, plan).org
  const other = organization('other.kunden.example', plan).org
  const person: Account = {
    uid: crypto.randomUUID(),
    owner: false,
    credentials: [],
    proof: randomKey(),
  }
  first.users.push(person)
  db.save(first)
  db.save(other)
  function send(org: Org, u: Account, op: string, args: unknown) {
    return db.atomic(() => tenant(db, access, db.get(org.domain)!, u, op, args))
  }
  const s = await snapshot(owner, state)
  send(first, first.users[0], 'write', { snapshot: s })
  expect(() => send(first, first.users[0], 'write', { snapshot: s })).toThrow()
  expect(() => send(other, other.users[0], 'read', { box: s.box })).toThrow()
  expect(() => send(first, person, 'read', { box: s.box })).toThrow()
  const next = await snapshot(owner, state, await pointer(s, []), true)
  const share = await grants(owner, next, [{ uid: person.uid, access: 'read' }])
  send(first, first.users[0], 'write', { snapshot: next, grants: share })
  expect(send(first, person, 'read', { box: s.box })).toEqual(next)
  expect(() => send(first, person, 'read', { box: s.box, version: 1 })).toThrow()
  const update = await snapshot(owner, state, await pointer(next, share))
  expect(() => send(first, person, 'write', { snapshot: update })).toThrow()
  expect(() =>
    send(first, person, 'invite', { uid: crypto.randomUUID(), proof: randomKey() })
  ).toThrow()
  expect(() => send(first, first.users[0], 'revoke', { uid: person.uid })).toThrow()
  const rotated = await snapshot(owner, state, await pointer(next, share), true)
  send(first, first.users[0], 'write', { snapshot: rotated, grants: [] })
  expect(() => send(first, person, 'read', { box: s.box })).toThrow()
  send(first, first.users[0], 'revoke', { uid: person.uid })
  expect(() => send(first, first.users[0], 'customers', {})).toThrow()
  const control = organization(admin, plan).org
  expect(() => provider(db, access, control, 'kunden.example', 'read', { box: s.box })).toThrow()
  const listing = JSON.stringify(provider(db, access, control, 'kunden.example', 'customers', {}))
  expect(listing).not.toContain('proof')
  expect(listing).not.toContain('credentials')
  expect(listing).not.toContain('grants')
})
it('limits history and keeps encrypted snapshots and login metadata protected on disk', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ob-vault-'))
  try {
    const filename = join(root, 'test.sqlite'),
      key = randomBytes(32)
    const db = new Storage(filename, key)
    const { org, code } = organization(owner.org, plan)
    org.users[0].proof = randomKey()
    db.save(org)
    const s = await snapshot(owner, state)
    for (let seq = 1; seq <= 23; seq++) db.put(owner.org, { ...s, seq })
    expect(db.read(owner.org, s.box, 3)).toBeUndefined()
    expect(db.read(owner.org, s.box, 4)?.seq).toBe(4)
    db.close()
    const bytes = readFileSync(filename)
    for (const secret of [state.company, org.users[0].proof, code, owner.key, s.data])
      expect(bytes.includes(secret)).toBe(false)
    const reopened = new Storage(filename, key)
    expect(reopened.get(owner.org)).toEqual(org)
    reopened.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
it('requires a recognized origin, a session bound to the exact tenant and a fresh pairing', async () => {
  const db = storage()
  const org = organization(owner.org, plan).org
  const other = organization('other.kunden.example', plan).org
  db.save(org)
  db.save(other)
  const app = await hosting({ db, host: 'kunden.example' })
  try {
    const post = (host: string, origin: string, op: string) =>
      app.inject({
        method: 'POST',
        url: '/_vault',
        headers: { host, origin },
        payload: { op, args: {} },
      })
    expect((await post(org.domain, 'https://' + other.domain, 'begin')).statusCode).toBe(403)
    expect((await post(org.domain, 'https://' + org.domain, 'index')).statusCode).toBe(401)
    expect((await post('bad.kunden.example', 'https://bad.kunden.example', 'begin')).statusCode).toBe(
      404
    )
    expect((await post(org.domain, 'https://' + org.domain, 'begin')).statusCode).toBe(200)
    expect((await post(org.domain, 'https://' + org.domain, 'redeem')).statusCode).toBe(403)
    expect((await app.inject({ url: '/api/state', headers: { host: org.domain } })).statusCode).toBe(
      404
    )
  } finally {
    await app.close()
  }
})
it('encrypts the support report solely for its recipient and binds it to the ticket', async () => {
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pub = keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
  const privateKey = keys.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url')
  const id = crypto.randomUUID(),
    org = owner.org
  const cipher = await packReport(pub, org, id, 'Testbericht')
  expect(cipher).not.toContain('Testbericht')
  const ticket = { id, org, cipher, expires: 0 }
  expect(await openReport(privateKey, ticket)).toBe('Testbericht')
  await expect(openReport(privateKey, { ...ticket, org: 'other' })).rejects.toThrow()
})

it('restores independent organizations and encrypted workspaces from a live SQLite backup', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ob-vault-backup-'))
  const key = randomBytes(32)
  const source = new Storage(join(root, 'source.sqlite'), key)
  const rows = []
  try {
    for (let i = 0; i < 3; i++) {
      const { org } = organization('test' + i + '.kunden.example', plan)
      const principal = { owner: true, key: randomKey(), uid: org.users[0].uid, org: org.domain }
      for (let n = 0; n < 2; n++) {
        const current = empty('Beispielbetrieb ' + i, 2025 + n)
        const file = await snapshot(principal, current)
        org.files.push(await pointer(file, []))
        source.save(org)
        source.put(org.domain, file)
        rows.push({ principal, current, box: file.box })
      }
    }
    const path = join(root, 'other.sqlite')
    await source.backup(path)
    const copy = new Storage(path, key)
    try {
      for (const { principal, current, box } of rows) {
        const file = copy.read(principal.org, box, 1)!
        expect(await readSnapshot(principal, file, [])).toEqual(current)
        expect(readFileSync(path).includes(current.company)).toBe(false)
      }
    } finally {
      copy.close()
    }
  } finally {
    source.close()
    rmSync(root, { recursive: true, force: true })
  }
})
