import { securityEvent } from '../apps/security-log.ts'
import { message, policyText, registration, passkeyWrapText } from '../packages/vault/types.ts'
import { hash } from '../apps/hosting/storage.ts'
import { signed } from '../apps/hosting/access.ts'
import { signer } from '../packages/vault/crypto.ts'
import { vi, it, expect, afterEach } from 'vitest'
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
  const first = organization(owner.org, { ...plan, tariff: { tier: 'Professional', users: 3 } }).org
  const other = organization('other.kunden.example', plan).org
  const person: Account = {
    uid: crypto.randomUUID(),
    owner: false,
    credentials: [],
    proof: randomKey(),
  }
  const sk = await signer(owner.key, owner.org, first.users[0].uid)
  first.users[0].verifier = sk.verifier
  async function sign(s: Awaited<ReturnType<typeof snapshot>>, g: Parameters<typeof pointer>[1] = []) {
    const h = await pointer(s, g)
    return sk.sign(message(owner.org, { ...h, policy: hash(policyText(g)) }))
  }
  first.users.push(person)
  db.save(first)
  db.save(other)
  function send(org: Org, u: Account, op: string, args: unknown) {
    return db.atomic(() => tenant(db, access, db.get(org.domain)!, u, op, args))
  }
  const s = await snapshot(owner, state)
  const sig = await sign(s)
  send(first, first.users[0], 'write', { snapshot: s, sig })
  expect(() => send(first, first.users[0], 'write', { snapshot: s, sig })).toThrow()
  expect(() => send(other, other.users[0], 'read', { box: s.box })).toThrow()
  expect(() => send(first, person, 'read', { box: s.box })).toThrow()
  const next = await snapshot(owner, state, await pointer(s, []), true)
  const share = await grants({ ...owner, author: sk.verifier }, next, [
    { uid: person.uid, access: 'read' },
  ])
  send(first, first.users[0], 'write', { snapshot: next, grants: share, sig: await sign(next, share) })
  const year = await snapshot(owner, empty('Nord GmbH', 2027))
  const yearSig = await sign(year)
  const base = { box: s.box, seq: s.seq, digest: hash(s.data) }
  expect(() =>
    send(first, first.users[0], 'write', { snapshot: year, sig: yearSig, source: base })
  ).toThrow()
  expect(db.get(first.domain)!.files).toHaveLength(1)
  expect(send(first, person, 'read', { box: s.box })).toEqual(next)
  expect(() => send(first, person, 'read', { box: s.box, version: 1 })).toThrow()
  const update = await snapshot(owner, state, await pointer(next, share))
  expect(() => send(first, person, 'write', { snapshot: update })).toThrow()
  expect(() =>
    send(first, person, 'invite', { uid: crypto.randomUUID(), proof: randomKey() })
  ).toThrow()
  expect(() => send(first, first.users[0], 'revoke', { uid: person.uid })).toThrow()
  const rotated = await snapshot(owner, state, await pointer(next, share), true)
  send(first, first.users[0], 'block', { uid: person.uid })
  expect(db.get(first.domain)?.users.find((u) => u.uid === person.uid)).toMatchObject({
    blocked: true,
    credentials: [],
  })
  send(first, first.users[0], 'write', { snapshot: rotated, grants: [], sig: await sign(rotated) })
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
it('requires a recognized origin, session and desktop origin for pairing', async () => {
  const db = storage()
  const org = organization(owner.org, plan).org
  const other = organization('other.kunden.example', plan).org
  db.save(org)
  db.save(other)
  const edge = { portal: 'portal.example', adminIP: '192.0.2.3', proxyIP: '127.0.0.1' }
  for (const entry of [org, other]) {
    entry.network = { rules: ['192.0.2.10'], revision: 1 }
    db.save(entry)
  }
  const app = await hosting({ db, host: 'kunden.example', edge })
  try {
    const post = (host: string, origin: string, op: string) =>
      app.inject({
        method: 'POST',
        url: '/_vault',
        headers: { host, origin, 'x-openbilanz-ip': '192.0.2.10' },
        payload: { op, args: {} },
      })
    expect((await post(org.domain, 'https://' + other.domain, 'begin')).statusCode).toBe(403)
    expect((await post(org.domain, 'https://' + org.domain, 'index')).statusCode).toBe(401)
    expect((await post('bad.kunden.example', 'https://bad.kunden.example', 'begin')).statusCode).toBe(
      404
    )
    expect((await post(org.domain, 'https://' + org.domain, 'begin')).statusCode).toBe(200)
    expect((await post(org.domain, 'https://' + org.domain, 'redeem')).statusCode).toBe(403)
    expect(
      (
        await app.inject({
          url: '/api/state',
          headers: { host: org.domain, 'x-openbilanz-ip': '192.0.2.10' },
        })
      ).statusCode
    ).toBe(404)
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

it('binds registration signatures to the exact replacement and tenant', async () => {
  const sk = await signer(owner.key, owner.org, owner.uid)
  const msg = registration(owner.org, owner.uid, randomKey(), 'credential', sk.verifier)
  const sig = await sk.sign(msg)
  expect(signed(sk.verifier, msg, sig)).toBe(true)
  expect(signed(sk.verifier, msg.replace('credential', 'other'), sig)).toBe(false)
  expect(signed(sk.verifier, msg.replace(owner.org, 'elsewhere'), sig)).toBe(false)
})
it('pairs once for the same tenant, inherits expiry and supports revocation', () => {
  const db = storage(),
    access = new Access(db, admin),
    org = organization(owner.org, plan).org
  const user = org.users[0]
  user.credentials.push({ id: 'device', key: 'synthetic', created: Date.now(), counter: 0 })
  const source = access['session'](org, user, 'device')
  const { s } = access.current(org, source.token)
  const secret = randomKey()
  access.pair(org, s, hash(secret))
  expect(() => access.redeem(organization('other.kunden.example', plan).org, secret)).toThrow()
  const paired = access.redeem(org, secret)
  expect(() => access.redeem(org, secret)).toThrow()
  const other = access.current(org, paired.token).s
  expect(other.created).toBe(s.created)
  expect(access.devices(s)).toHaveLength(2)
  access.end(s, other.sid)
  expect(() => access.current(org, paired.token)).toThrow()
  vi.useFakeTimers()
  try {
    access.pair(org, s, hash(secret))
    vi.advanceTimersByTime(90001)
    expect(() => access.redeem(org, secret)).toThrow()
    access.pair(org, s, hash(secret))
    access.logout(source.token)
    expect(() => access.redeem(org, secret)).toThrow()
  } finally {
    vi.useRealTimers()
  }
})

it('schreibt keine Klartextkennungen, Schlüssel oder Belegnamen ins Sicherheitslog', () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    const values = ['Mandant GmbH', randomKey(), 'Lohnbeleg.pdf'] as const
    securityEvent('private', 'share-create', 200, ...values)
    securityEvent('private', 'share-revoke', 200, ...values)
    const [first, second] = log.mock.calls.map((row) => String(row[0]))
    for (const value of values) expect(first + second).not.toContain(value)
    expect(JSON.parse(first).subject).toBeTruthy()
    expect(JSON.parse(first).subject).toBe(JSON.parse(second).subject)
  } finally {
    log.mockRestore()
  }
})
it('limits encrypted passkey copies to the signed browser session and credential', async () => {
  const db = storage()
  const org = organization(owner.org, plan).org
  const user = org.users[0]
  const access = new Access(db, admin)
  const sk = await signer(owner.key, owner.org, user.uid)
  user.verifier = sk.verifier
  user.credentials = ['phone', 'other'].map((id) => ({
    id,
    key: randomKey(),
    counter: 0,
    created: Date.now(),
  }))
  db.save(org)
  const session = (device: string, desktop = false) => access['session'](org, user, device, desktop)
  const { token } = session('phone')
  const context = ['passkey-sync-v1', org.domain, user.uid, 'phone']
  const prf = randomKey()
  const wrap = await seal(prf, context, owner.key)
  const sig = await sk.sign(passkeyWrapText(org.domain, user.uid, 'phone', token, wrap))
  expect(() => access.passkeyWrap(org, token, { wrap: null, sig })).toThrow()
  expect(() => access.passkeyWrap(org, session('phone').token, { wrap, sig })).toThrow()
  expect(() => access.passkeyWrap(org, session('other').token, { wrap, sig })).toThrow()
  access.passkeyWrap(org, token, { wrap, sig })
  expect(session('other').passkeyWrap).toBeUndefined()
  expect(session('phone', true).passkeyWrap).toBeUndefined()
  expect(session('phone').passkeyWrap).toBe(wrap)
  expect(JSON.stringify(db.get(org.domain))).not.toContain(owner.key)
  expect(JSON.stringify(db.get(org.domain))).not.toContain(prf)
  await expect(unseal(prf, [...context.slice(0, -1), 'other'], wrap)).rejects.toThrow()
  await expect(unseal(randomKey(), context, wrap)).rejects.toThrow()
  const desktop = session('phone', true)
  const remove = async (id: string) => ({
    wrap: null,
    sig: await sk.sign(passkeyWrapText(org.domain, user.uid, 'phone', id, null)),
  })
  const request = await remove(desktop.token)
  expect(() => access.passkeyWrap(org, desktop.token, request)).toThrow()
  access.passkeyWrap(org, token, await remove(token))
  expect(session('phone').passkeyWrap).toBeUndefined()
})
