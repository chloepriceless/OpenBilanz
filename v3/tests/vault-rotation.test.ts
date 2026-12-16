import { randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { Storage, organization, type Account } from '../apps/hosting/storage.ts'
import { Access } from '../apps/hosting/access.ts'
import { tenant } from '../apps/hosting/routes.ts'
import { Vault } from '../apps/web/vault/client.ts'
import { memberKey, randomKey, signer } from '../packages/vault/crypto.ts'
import { empty, type State } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { receiptBytes } from './receipt.ts'

const domain = 'rotation.kunden.example.org'
const dbs: Storage[] = []
afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
  vi.unstubAllGlobals()
})
const MB = 1_000_000
async function setup(limit?: number) {
  const mem = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
  })
  const db = new Storage(':memory:', randomBytes(32), limit)
  dbs.push(db)
  const access = new Access(db, 'admin.example.org')
  const { org } = organization(domain, {
    status: 'active',
    paidThrough: '',
    cents: 1999,
    tariff: { tier: 'Business', users: 3 },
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
          const current = latest.users.find((u) => u.uid === user.uid)!
          return tenant(db, access, latest, current, op, JSON.parse(JSON.stringify(args))) as T
        })
    )
  const holder = make(owner, root)
  const uid = crypto.randomUUID()
  const key = await memberKey(root, domain, uid)
  await holder.call('invite', { uid, verifier: (await signer(key, domain, uid)).verifier })
  let state: State = empty('Rotation GmbH', 2026)
  for (const n of [1, 2])
    state = change(
      state,
      {
        type: 'document',
        payload: {
          name: 'Beleg ' + n + '.pdf',
          mime: 'application/pdf',
          text: '',
          ...receiptBytes(Buffer.concat([Buffer.from('%PDF-1.6 '), randomBytes(700_000)])),
        },
      },
      { role: 'owner', tenant: 't', name: 'Test' }
    )
  const head = await holder.commit(state)
  return { db, holder, uid, state, head, mem }
}

it('gibt nach dem Entfernen alte Schlüsselgenerationen frei, statt weitere Speicherungen zu sperren', async () => {
  // 32 MB: two generations plus the fixed snapshot reserve of 25 MB no longer fit.
  const { db, holder, uid, state, head, mem } = await setup(32 * MB)
  const before = db.bytes(domain)
  await holder.disableMember(uid, true)
  const rotated = (await holder.list()).files[0]
  expect(rotated.generation).not.toBe(head.generation)
  expect(rotated.grants).toEqual([])
  expect(db.bytes(domain)).toBeGreaterThan(1.8 * before)
  // Previously: 413 on every later save, because the old generation never aged out.
  await holder.commit(state, rotated)
  expect(db.bytes(domain)).toBeLessThan(1.2 * before)
  const current = (await holder.list()).files[0]
  expect(current.seq).toBe(rotated.seq + 1)
  expect(current.floor).toBe(rotated.seq)
  expect(db.read(domain, head.box, head.seq)).toBeUndefined()
  db.verify()
  // Nothing current is lost, also not on a fresh device or in the retained version.
  mem.clear()
  const loaded = await holder.load(current)
  expect(loaded).toEqual(state)
  expect(loaded.documents).toHaveLength(2)
  expect(await holder.load(current, rotated.seq)).toEqual(state)
  await expect(holder.load(current, head.seq)).rejects.toThrow()
})

it('behält ältere Generationen, solange der Speicher reicht', async () => {
  const { db, holder, uid, state, head } = await setup()
  await holder.disableMember(uid, true)
  const rotated = (await holder.list()).files[0]
  await holder.commit(state, rotated)
  const current = (await holder.list()).files[0]
  expect(current.floor).toBeUndefined()
  expect(await holder.load(current, head.seq)).toEqual(state)
  db.verify()
})

it('prüft die Reserve vor der Rotation und lässt Firmenschlüssel bei Platzmangel unverändert', async () => {
  const { db, holder, uid, head } = await setup(32 * MB)
  // Occupy the free space with uploads that are not yet linked to a version.
  for (let n = 0; n < 4; n++)
    await holder.call('uploadObject', { data: randomBytes(5_200_000).toString('base64url') })
  const used = db.bytes(domain)
  expect(used).toBeLessThanOrEqual(32 * MB)
  await expect(holder.disableMember(uid, true)).rejects.toMatchObject({ status: 413 })
  expect(db.bytes(domain)).toBe(used)
  const after = await holder.list()
  expect(after.files[0].generation).toBe(head.generation)
  expect(after.users.find((u) => u.uid === uid)?.blocked).toBe(true)
  db.verify()
})
