import { it, expect, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { mkdtemp, writeFile, rm, chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { Storage, organization } from '../apps/hosting/storage.ts'
import { Access } from '../apps/hosting/access.ts'
import { availableDomain, records } from '../apps/hosting/customer-dns.ts'
import { accrue } from '../apps/hosting/billing.ts'
import { rates, monthly } from '../packages/vault/tariff.ts'
import { tenant, provider } from '../apps/hosting/routes.ts'
import { Vault } from '../apps/web/vault/client.ts'
import { memberKey, randomKey, signer } from '../packages/vault/crypto.ts'
import { empty } from '../packages/core/schema.ts'
import { encryptBackup } from '../packages/database/encrypted-backup.ts'
import { backupReader } from '../apps/mcp/backup.ts'
import { receiptBytes } from './receipt.ts'
import { automatic } from '../packages/automation/auto.ts'
import { change } from '../packages/core/index.ts'

const name = 'k-' + 'c'.repeat(20) + 'a1b2c3d4e5f6.kunden.example.org'
const plan = { status: 'active', cents: 1490, paidThrough: '' } as const
it('binds individual DNS records, reserves infrastructure addresses and rejects collisions', () => {
  const db = new Storage(':memory:', randomBytes(32))
  try {
    expect(availableDomain(db, name)).toBe(true)
    expect(records(name, '192.0.2.22', '2001:db8:0:1:b13:')?.ipv6).toBe(
      '2001:db8:0:1:b13:a1b2:c3d4:e5f6'
    )
    db.save(organization(name, plan).org)
    expect(availableDomain(db, name.replace('k-c', 'k-d'))).toBe(false)
    expect(availableDomain(db, name.replace('a1b2c3d4e5f6', '000000000001'))).toBe(false)
  } finally {
    db.close()
  }
})
it('generates one draft per active enrolled customer per month without altering payment status', () => {
  const { org } = organization(name, plan)
  expect(accrue(org)).toBe(false)
  org.users[0].credentials.push({ id: 'id', key: 'key', created: 1, counter: 0 })
  const time = new Date('2026-03-15T10:00:00Z')
  expect(accrue(org, time)).toBe(true)
  org.plan = { ...org.plan, cents: 10000 }
  expect(accrue(org, time)).toBe(false)
  expect(org.charges).toEqual([{ month: '2026-03', cents: 1490 }])
  expect(org.plan.paidThrough).toBe('')
  org.plan.status = 'paused'
  expect(accrue(org, new Date('2026-04-15'))).toBe(false)
})
it('restores encrypted receipt objects, isolates tenants and keeps proposals separate until owner approval', async () => {
  const mem = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
  })
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const access = new Access(db, 'admin.example.org')
    const { org } = organization(name, { ...plan, tariff: { tier: 'Professional', users: 3 } })
    const root = randomKey(),
      owner = org.users[0]
    owner.verifier = (await signer(root, name, owner.uid)).verifier
    const member = { uid: crypto.randomUUID(), credentials: [], owner: false, proof: '' }
    org.users.push(member)
    db.save(org)
    const make = (user: typeof owner, key: string) =>
      new Vault(
        { org: name, key, owner: user.owner, uid: user.uid, author: owner.verifier },
        async <T>(op: string, args = {}) =>
          db.atomic(
            () => tenant(db, access, db.get(name)!, user, op, JSON.parse(JSON.stringify(args))) as T
          )
      )
    const holder = make(owner, root)
    const reader = make(member, await memberKey(root, name, member.uid))
    const state = empty('Test', 2026)
    state.documents.push({
      id: 'd',
      name: 'Test.pdf',
      mime: 'application/pdf',
      text: '',
      ...receiptBytes('beleg'),
    })
    const f = await holder.commit(state)
    const a = db.read(name, f.box, 1)!
    const ref = a.refs![0]
    expect(db.object(name, ref)).not.toContain(state.documents[0].base64)
    expect(db.object('other', ref)).toBeUndefined()
    expect(await holder.load(f)).toEqual(state)
    const b = await holder.commit(state, f)
    expect(db.read(name, f.box, 2)?.refs).toEqual([ref])
    await expect(reader.call('readObject', { box: b.box, ref, version: 2 })).rejects.toThrow()
    const d = await holder.commit(state, b, [{ uid: member.uid, access: 'draft' }])
    expect(db.read(name, d.box, 3)?.refs).not.toEqual([ref])
    const v = await reader.open(
      (await reader.list()).files[0],
      () => {},
      () => {}
    )
    expect(v.actor.role).toBe('draft')
    expect(v.initial).toEqual(state)
    await v.save(v.initial, {
      type: 'booking',
      payload: { debit: '6310', credit: '1800', date: '2026-03-14', cents: 1030, text: 'Beispiel' },
    })
    expect((await holder.load(d)).drafts).toHaveLength(0)
    const proposal = (await holder.list()).suggestions![0]
    expect(proposal.data).not.toContain('Beispiel')
    await expect(holder.proposal({ ...proposal, id: crypto.randomUUID() })).rejects.toThrow()
    const after = await holder.accept(proposal, d)
    expect((await holder.load(after)).drafts).toHaveLength(1)
    expect((await holder.list()).suggestions).toHaveLength(0)
    await expect(holder.accept(proposal, after)).rejects.toThrow()
    await holder.commit(await holder.load(after), after, [])
    await expect(reader.load(after)).rejects.toThrow()
    db.verify()
  } finally {
    db.close()
    vi.unstubAllGlobals()
  }
})
it('opens one local encrypted OB3 snapshot read-only, with separate password file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ob-mcp-'))
  try {
    const path = join(dir, 'sample.ob3'),
      file = join(dir, 'secret')
    const pass = randomKey()
    await writeFile(file, pass, { mode: 0o600 })
    const state = empty('Beispiel', 2026)
    await writeFile(path, await encryptBackup(state, pass))
    const store = await backupReader(path, file)
    expect(await store.read('backup')).toEqual(state)
    expect(await store.read('else')).toBeNull()
    await expect(store.save('backup', null, state)).rejects.toThrow()
    if (process.platform !== 'win32') {
      await chmod(file, 0o644)
      await expect(backupReader(path, file)).rejects.toThrow()
    }
  } finally {
    await rm(dir, { recursive: true })
  }
})
it('reconciles exact text and amount only with an unambiguous counterparty and fresh revision', () => {
  const s = empty('Test', 2026)
  const r = { date: '2026-01-03', text: 'Büromiete', cents: 2334 }
  s.entries.push({ ...r, debit: '6310', credit: '1800', locked: false, id: 'e' })
  s.bank.push({ ...r, incoming: false, id: 'b' })
  const owner = { role: 'owner', tenant: 't', name: 'test' } as const
  const action = { type: 'autoReconcile', month: 1, revision: s.revision } as const
  expect(change(s, action, owner).bank[0].entry).toBe('e')
  expect(() => change(s, { ...action, revision: s.revision + 1 }, owner)).toThrow()
  s.bank.push({ ...s.bank[0], id: 'b2' })
  expect(automatic(s, 1).matches).toHaveLength(0)
})
it('lists a 1301-receipt company without loading originals and batches transfers', async () => {
  const mem = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
  })
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const access = new Access(db, 'admin.example.org')
    const { org } = organization(name, plan)
    const key = randomKey(),
      owner = org.users[0]
    owner.verifier = (await signer(key, name, owner.uid)).verifier
    db.save(org)
    const calls: string[] = []
    const vault = new Vault(
      { org: name, key, owner: true, uid: owner.uid, author: owner.verifier },
      async <T>(op: string, args = {}) => {
        calls.push(op)
        return db.atomic(
          () => tenant(db, access, db.get(name)!, owner, op, JSON.parse(JSON.stringify(args))) as T
        )
      }
    )
    const s = empty('Viele Belege', 2026)
    for (let i = 0; i < 1301; i++)
      s.documents.push({
        id: 'doc-' + i,
        name: 'Test.pdf',
        mime: 'application/pdf',
        text: '',
        ...receiptBytes('beleg' + i),
      })
    const head = await vault.commit(s)
    expect(calls.filter((c) => c === 'uploadObjects')).toHaveLength(21)
    expect(await vault.describe(head)).toEqual({ company: s.company, year: s.year })
    expect(calls).not.toContain('readObjects')
    expect((await vault.load(head)).documents).toEqual(s.documents)
    expect(calls.filter((c) => c === 'readObjects')).toHaveLength(21)
    db.verify()
  } finally {
    db.close()
    vi.unstubAllGlobals()
  }
}, 60000)

it('prices additional users per tier and keeps requests separate from contractual terms', () => {
  expect(2 * rates.Solo + 2 * rates.Business + rates.Professional).toBe(8995)
  for (const [tier, base, extra, included] of [
    ['Solo', 999, 299, 1],
    ['Business', 1999, 399, 3],
    ['Professional', 2999, 499, 3],
  ] as const) {
    expect(monthly({ tier, users: 1 })).toBe(base)
    if (tier === 'Solo') {
      expect(() => monthly({ tier, users: 3 })).toThrow()
      expect(() => monthly({ tier, users: 100 })).toThrow()
      continue
    }
    expect(monthly({ tier, users: 3 })).toBe(base + (3 - included) * extra)
    expect(monthly({ tier, users: 100 })).toBe(base + (100 - included) * extra)
  }
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const admin = organization('admin.example.org', plan).org
    const access = new Access(db, admin.domain)
    const { org } = organization(name, plan)
    db.save(org)
    const request = (args: unknown) => tenant(db, access, org, org.users[0], 'requestTier', args)
    const tariff = { tier: 'Business', users: 3 }
    for (const users of [0, 1.2, -1, 101, '3', null])
      expect(() => request({ ...tariff, users })).toThrow()
    request({ tier: 'Solo' })
    expect(db.get(name)?.request?.users).toBe(1)
    const pro = { tier: 'Professional', users: 3, companies: 4 }
    for (const companies of [0, 201, -1, 1.1, null, '3'])
      expect(() => request({ ...pro, companies })).toThrow()
    expect(() => request({ ...tariff, companies: 4 })).toThrow()
    request({ tier: 'Business', companies: 2 })
    expect(db.get(name)?.request).toMatchObject({ name: 'Business', users: 3, companies: 2 })
    expect(() => request({ ...tariff, companies: 3 })).toThrow()
    request(pro)
    expect(db.get(name)?.request).toMatchObject({ name: 'Professional', users: 3, companies: 4 })
    expect(db.get(name)?.plan).toEqual(plan)
    request(tariff)
    expect(db.get(name)?.request?.companies).toBeUndefined()
    expect(db.get(name)?.request?.users).toBe(3)
    expect(db.get(name)?.plan).toEqual(plan)
    const save = (cents: number) =>
      provider(db, access, admin, 'kunden.example.org', 'billing', {
        domain: name,
        plan: { ...plan, tariff, cents },
      })
    expect(() => save(2797)).toThrow()
    save(1999)
    expect(db.get(name)?.plan).toEqual({ ...plan, cents: 1999, tariff })
    const savePro = (cents: number) =>
      provider(db, access, admin, 'kunden.example.org', 'billing', {
        domain: name,
        plan: { ...plan, tariff: pro, cents },
      })
    expect(() => savePro(4996)).toThrow()
    savePro(3998)
    expect(db.get(name)?.plan).toEqual({ ...plan, cents: 3998, tariff: pro })
  } finally {
    db.close()
  }
})

it('preserves existing contracts for status updates and only reprices explicitly', () => {
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const admin = organization('admin.example.org', plan).org
    const access = new Access(db, admin.domain)
    const previous = { ...plan, cents: 2797, tariff: { tier: 'Business' as const, users: 3 } }
    const { org } = organization(name, previous)
    db.save(org)
    const save = (value: unknown) =>
      provider(db, access, admin, 'kunden.example.org', 'billing', { domain: name, plan: value })
    save({ ...previous, status: 'paused' })
    save({ ...previous, paidThrough: '2027-01-31' })
    expect(db.get(name)?.plan).toEqual({ ...previous, paidThrough: '2027-01-31' })
    expect(() => save({ ...previous, cents: 2597 })).toThrow()
    expect(() => save({ ...previous, tariff: { tier: 'Business', users: 2 } })).toThrow()
    save({ ...previous, cents: 1999 })
    expect(db.get(name)?.plan.cents).toBe(1999)
    expect(() => save(previous)).toThrow()
  } finally {
    db.close()
  }
})

it('reserves Solo places for the owner and invited member, with no silent downgrade or loss of access', () => {
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const admin = organization('admin.example.org', plan).org
    const access = new Access(db, admin.domain)
    const { org } = organization(name, plan)
    const owner = org.users[0]
    owner.credentials.push(...['a', 'b'].map((id) => ({ id, key: 'key', created: 1, counter: 0 })))
    db.save(org)
    const asOwner = (op: string, args: unknown = {}) => {
      const current = db.get(name)!
      return tenant(db, access, current, current.users[0], op, args)
    }
    const invite = () => {
      const uid = crypto.randomUUID()
      asOwner('invite', { uid, verifier: randomKey() })
      return uid
    }
    const assign = (users: number, cents: number) =>
      provider(db, access, admin, 'kunden.example.org', 'billing', {
        domain: name,
        plan: { ...plan, cents, tariff: { tier: 'Solo', users } },
      })
    expect(() => asOwner('requestTier', { tier: 'Solo', users: 3 })).toThrow()
    expect(() => assign(3, 1597)).toThrow()
    assign(1, 999)
    expect(() => invite()).toThrow()
    assign(2, 1298)
    expect(asOwner('index')).toMatchObject({ soloSeats: 2 })
    const uid = invite()
    expect(() => invite()).toThrow()
    expect(() => assign(1, 999)).toThrow()
    expect(asOwner('resetMember', { uid })).toHaveProperty('code')
    expect(db.get(name)?.users).toHaveLength(2)
    asOwner('block', { uid })
    const next = invite()
    expect(() => invite()).toThrow()
    asOwner('revoke', { uid: next })
    assign(1, 999)
    expect(() => invite()).toThrow()
    provider(db, access, admin, 'kunden.example.org', 'billing', { domain: name, plan })
    invite()
    invite()
    expect(() => asOwner('requestTier', { tier: 'Solo', users: 2 })).toThrow()
    expect(() => assign(2, 1298)).toThrow()
    expect(db.get(name)?.plan).toEqual(plan)
  } finally {
    db.close()
  }
})

it('begrenzt Business- und Professional-Teams auf die gebuchten Plätze einschließlich Inhaber', () => {
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const admin = organization('admin.example.org', plan).org
    const access = new Access(db, admin.domain)
    const name = 'k-' + 'b'.repeat(32) + '.kunden.example.org'
    const tariff = { tier: 'Business', users: 4 } as const
    const { org } = organization(name, { ...plan, cents: monthly(tariff), tariff })
    db.save(org)
    const asOwner = (op: string, args: unknown = {}) => {
      const current = db.get(name)!
      return tenant(db, access, current, current.users[0], op, args)
    }
    const invite = () => asOwner('invite', { uid: crypto.randomUUID(), verifier: randomKey() })
    for (let n = 0; n < 3; n++) invite()
    expect(asOwner('index')).toMatchObject({ seats: 4, soloSeats: undefined })
    expect(() => invite()).toThrow(expect.objectContaining({ status: 422 }))
    expect(() => asOwner('requestTier', { tier: 'Professional', users: 3 })).toThrow(
      expect.objectContaining({ status: 422 })
    )
    const assign = (t: { tier: 'Business' | 'Professional'; users: number }) =>
      provider(db, access, admin, 'kunden.example.org', 'billing', {
        domain: name,
        plan: { ...plan, cents: monthly(t), tariff: t },
      })
    expect(() => assign({ tier: 'Professional', users: 1 })).toThrow()
    assign({ tier: 'Professional', users: 5 })
    invite()
    expect(() => invite()).toThrow(expect.objectContaining({ status: 422 }))
    expect(db.get(name)?.users).toHaveLength(5)
  } finally {
    db.close()
  }
})
