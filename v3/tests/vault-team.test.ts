import { randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { Storage, organization, type Account } from '../apps/hosting/storage.ts'
import { Access } from '../apps/hosting/access.ts'
import { tenant } from '../apps/hosting/routes.ts'
import { Vault, pendingShares, teamGrants, passkeyOutput } from '../apps/web/vault/client.ts'
import {
  memberKey,
  randomKey,
  signer,
  snapshot,
  pointer,
  checkHistory,
} from '../packages/vault/crypto.ts'
import { message } from '../packages/vault/types.ts'
import { empty } from '../packages/core/schema.ts'
import { receiptBytes } from './receipt.ts'
import type { Tier } from '../packages/vault/tariff.ts'

const domain = 'team.kunden.example.org'
const dbs: Storage[] = []
afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
  vi.unstubAllGlobals()
})
async function setup(tier: Tier) {
  const mem = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
  })
  const db = new Storage(':memory:', randomBytes(32))
  dbs.push(db)
  const access = new Access(db, 'admin.example.org')
  const { org } = organization(domain, {
    status: 'active',
    paidThrough: '',
    cents: 1298,
    tariff: { tier, users: 2 },
  })
  const root = randomKey(),
    owner = org.users[0]
  owner.verifier = (await signer(root, domain, owner.uid)).verifier
  db.save(org)
  const make = (user: Account, key: string) =>
    new Vault(
      { org: domain, key, uid: user.uid, owner: user.owner, author: owner.verifier },
      async <T>(op: string, args = {}) =>
        db.atomic(() => {
          const latest = db.get(domain)!
          const current = latest.users.find((u) => u.uid === user.uid)
          if (!current) throw Error('Kein Zugang')
          return tenant(db, access, latest, current, op, JSON.parse(JSON.stringify(args))) as T
        })
    )
  const holder = make(owner, root)
  const invite = async () => {
    const uid = crypto.randomUUID()
    const key = await memberKey(root, domain, uid)
    await holder.call('invite', { uid, verifier: (await signer(key, domain, uid)).verifier })
    return make(
      db.get(domain)!.users.find((u) => u.uid === uid)!,
      key
    )
  }
  return { holder, invite, db, mem }
}

it.each(['Solo', 'Business'] as const)(
  '%s delegates financial work, keeps account control and authenticates history',
  async (tier) => {
    const { holder, invite, db, mem } = await setup(tier)
    const staff = await invite()
    const uid = staff.principal.uid
    if (tier === 'Business') await invite()
    const initial = await holder.commit(empty('Test', 2026))
    const pin = new Map(mem)
    expect(initial.grants).toHaveLength(tier === 'Solo' ? 1 : 2)
    const view = await staff.list()
    expect(view.users).toEqual([])
    expect(view.files[0].grants).toHaveLength(1)
    expect(view.files[0].grants[0]).toMatchObject({ uid, access: 'write' })
    const job = await staff.open(
      view.files[0],
      () => {},
      () => {}
    )
    const draft = await job.save(job.initial, {
      type: 'booking',
      payload: { debit: '6310', credit: '1800', date: '2026-03-14', cents: 1030, text: 'Beispiel' },
    })
    const posted = await job.save(draft, { type: 'approve', id: draft.drafts[0].id })
    const done = await job.save(posted, {
      type: 'document',
      payload: { name: 'Beleg.pdf', mime: 'application/pdf', text: '', ...receiptBytes('beleg') },
    })
    expect(done.entries).toHaveLength(1)
    expect(done.documents).toHaveLength(1)
    const current = (await holder.list()).files[0]
    expect(current.writer?.uid).toBe(uid)
    expect(current.policy).toBe(initial.policy)
    for (const [k, v] of pin) mem.set(k, v)
    const tampered = structuredClone(current)
    tampered.history!.at(-1)!.writer!.uid = crypto.randomUUID()
    await expect(holder.load(tampered)).rejects.toThrow('Schreibfreigabe')
    expect(await holder.load(current)).toEqual(done)
    await expect(holder.load({ ...current, writer: undefined })).rejects.toThrow('Signatur')
    await expect(
      holder.load({ ...current, writer: { ...current.writer!, certificate: current.signature! } })
    ).rejects.toThrow('Schreibfreigabe')
    await expect(staff.commit(done)).rejects.toThrow()
    for (const [op, args] of [
      ['invite', { uid: crypto.randomUUID(), verifier: randomKey() }],
      ['revoke', { uid }],
      ['block', { uid }],
      ['resetMember', { uid }],
      ['requestTier', { tier: 'Business', users: 3 }],
      ['subscription', {}],
    ] as const) {
      await expect(staff.call(op, args)).rejects.toMatchObject({ status: 403 })
    }
    await expect(holder.commit(done, current, [{ uid, access: 'read' }])).rejects.toThrow()
    await expect(holder.commit(done, current, [])).rejects.toThrow()
    const s = await snapshot(staff.principal, done, (await staff.list()).files[0])
    const sk = await signer(staff.principal.key, domain, uid)
    const sig = await sk.sign(
      message(domain, { ...(await pointer(s, [])), policy: current.policy, writer: current.writer })
    )
    await expect(staff.call('write', { snapshot: s, sig, grants: [] })).rejects.toThrow()
    await expect(
      staff.call('write', {
        snapshot: s,
        sig,
        source: { box: s.box, seq: current.seq, digest: current.digest },
      })
    ).rejects.toThrow()
    await holder.call('block', { uid })
    await expect(staff.call('write', { snapshot: s, sig })).rejects.toThrow()
    await expect(staff.list()).rejects.toThrow()
    const index = await holder.list()
    expect(pendingShares(index)).toHaveLength(1)
    const rotated = await holder.commit(done, current, teamGrants(index))
    expect(rotated.generation).not.toBe(current.generation)
    expect(() =>
      checkHistory(rotated, { ...current, prior: rotated.digest, seq: rotated.seq + 1 })
    ).toThrow()
    await holder.call('revoke', { uid })
    expect(await holder.load(rotated)).toEqual(done)
    db.verify()
  }
)

it('preserves Professional restrictions until owner confirms a change to shared access', async () => {
  const { holder, invite, db } = await setup('Professional')
  const staff = await invite()
  const uid = staff.principal.uid
  const state = empty('Firma', 2026)
  const start = await holder.commit(state)
  expect((await staff.list()).files).toHaveLength(0)
  const limited = await holder.commit(state, start, [{ uid, access: 'read' }])
  const org = db.get(domain)!
  org.plan.tariff = { tier: 'Solo', users: 2 }
  db.save(org)
  const index = await holder.list()
  expect(pendingShares(index)).toHaveLength(1)
  await expect(holder.commit(empty('Firma', 2027))).rejects.toThrow('Teamzugriff')
  await expect(staff.commit(state, limited)).rejects.toThrow()
  await expect(
    staff.call('uploadObjects', { box: limited.box, items: [randomKey()] })
  ).rejects.toThrow()
  const shared = await holder.commit(state, limited, teamGrants(index))
  expect(pendingShares(await holder.list())).toHaveLength(0)
  const fresh = (await staff.list()).files[0]
  expect(fresh.grants[0].access).toBe('write')
  expect(await staff.load(fresh)).toEqual(state)
  const next = await holder.commit(empty('Firma', 2027))
  expect(next.grants[0].certificate).not.toBe(shared.grants[0].certificate)
  expect((await staff.list()).files).toHaveLength(2)
})

it('removes a member without widening inherited restrictions on other accounts', async () => {
  const { holder, invite, db } = await setup('Professional')
  const staff = await invite(),
    reader = await invite()
  const state = empty('Test', 2026)
  const start = await holder.commit(state)
  const old = await holder.commit(state, start, [
    { uid: staff.principal.uid, access: 'write' },
    { uid: reader.principal.uid, access: 'read' },
  ])
  const org = db.get(domain)!
  org.plan.tariff = { tier: 'Business', users: 3 }
  db.save(org)
  await expect(staff.disableMember(reader.principal.uid, true)).rejects.toThrow()
  await holder.disableMember(staff.principal.uid, true)
  const after = await holder.list()
  expect(after.users).toHaveLength(2)
  expect(after.files[0].generation).not.toBe(old.generation)
  expect(after.files[0].grants).toMatchObject([{ uid: reader.principal.uid, access: 'read' }])
  expect(pendingShares(after)).toHaveLength(1)
  await expect(staff.list()).rejects.toThrow()
  expect(await reader.load((await reader.list()).files[0])).toEqual(state)
})

it('accepts 32-byte PRF buffers and only the selected bytes of typed views', () => {
  const full = new Uint8Array(randomBytes(64))
  const expected = Buffer.from(full.slice(8, 40)).toString('base64url')
  expect(passkeyOutput(full.slice(8, 40).buffer)).toBe(expected)
  expect(passkeyOutput(full.subarray(8, 40))).toBe(expected)
  expect(passkeyOutput(new DataView(full.buffer, 8, 32))).toBe(expected)
  for (const wrong of [full, full.subarray(0, 31), expected, undefined, null, {}])
    expect(passkeyOutput(wrong)).toBeUndefined()
})
