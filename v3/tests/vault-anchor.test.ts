import { randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { Storage, organization, type Account } from '../apps/hosting/storage.ts'
import { Access } from '../apps/hosting/access.ts'
import { tenant } from '../apps/hosting/routes.ts'
import { Vault, Unconfirmed } from '../apps/web/vault/client.ts'
import { randomKey, signer } from '../packages/vault/crypto.ts'
import { empty } from '../packages/core/schema.ts'
import type { Pointer } from '../packages/vault/types.ts'

const domain = 'anker.kunden.example.org'
const dbs: Storage[] = []
afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
  vi.unstubAllGlobals()
})
async function setup() {
  const mem = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
  })
  const db = new Storage(':memory:', randomBytes(32))
  dbs.push(db)
  const access = new Access(db, 'admin.example.org')
  const { org } = organization(domain, { status: 'active', paidThrough: '', cents: 1000 })
  const root = randomKey(),
    owner = org.users[0]
  owner.verifier = (await signer(root, domain, owner.uid)).verifier
  db.save(org)
  // Every instance is a separate device session with the same account.
  const device = (user: Account = owner) =>
    new Vault(
      { org: domain, key: root, uid: user.uid, owner: true, author: owner.verifier },
      async <T>(op: string, args = {}) =>
        db.atomic(() => {
          const latest = db.get(domain)!
          return tenant(db, access, latest, latest.users[0], op, JSON.parse(JSON.stringify(args))) as T
        })
    )
  return { db, mem, device }
}
const reason = async (work: Promise<unknown>) => {
  try {
    await work
  } catch (e) {
    return e instanceof Unconfirmed ? e.kind : String(e)
  }
  return 'accepted'
}

it('lehnt auf einem neuen Gerät unsignierte Stände ab, außer ausdrücklich übernommene Altstände', async () => {
  const { db, mem, device } = await setup()
  const state = empty('Anker GmbH', 2026)
  const signed = await device().commit(state)
  mem.clear()
  // Attack: the server strips signature, policy and writer to pass an unproven head.
  const stripped: Pointer = { ...signed, signature: undefined, policy: undefined, history: undefined }
  const fresh = device()
  expect(await reason(fresh.load(stripped))).toBe('unsigned')
  expect(await reason(fresh.describe(stripped))).toBe('unsigned')
  expect(mem.size).toBe(0)
  // A device that already pinned the signed head never falls back to an unsigned one.
  expect(await device().load(signed)).toEqual(state)
  await expect(device().load(stripped)).rejects.toThrow('Signatur')

  // Real legacy data from before 3.3 has no signature on the server.
  const legacy = db.get(domain)!
  delete legacy.files[0].signature
  delete legacy.files[0].policy
  delete legacy.files[0].history
  db.save(legacy)
  mem.clear()
  const other = device()
  const [head] = (await other.list()).files
  expect(await reason(other.describe(head))).toBe('unsigned')
  other.confirmHead({ ...head, digest: 'abweichend' }, 'unsigned')
  expect(await reason(other.describe(head))).toBe('unsigned')
  other.confirmHead(head, 'unsigned')
  expect(await other.describe(head)).toEqual({ company: 'Anker GmbH', year: 2026 })
  const next = await other.commit(await other.load(head), head)
  expect(next.signature).toBeTruthy()
  mem.clear()
  expect(await device().load((await device().list()).files[0])).toEqual(state)
  // The legacy confirmation is bound to the exact state and does not cover a replay.
  mem.clear()
  const replay = device()
  replay.confirmHead(head, 'unsigned')
  expect(await reason(replay.load({ ...head, seq: head.seq + 1 }))).not.toBe('accepted')
})

it('verankert einen weit vorausgelaufenen Stand nur über eine gültige Signatur und nie rückwärts', async () => {
  const { db, mem, device } = await setup()
  const owner = device()
  const state = empty('Anker GmbH', 2026)
  let head = await owner.commit(state)
  const stale = new Map(mem)
  let near = new Map<string, string>()
  for (let n = 0; n < 131; n++) {
    head = await owner.commit(state, head)
    if (head.seq === 130) near = new Map(mem)
  }
  head = (await owner.list()).files[0]
  expect(head.seq).toBe(132)
  expect(head.history).toHaveLength(128)
  const restore = (pin: Map<string, string>) => {
    mem.clear()
    for (const [k, v] of pin) mem.set(k, v)
  }
  restore(stale)
  const late = device()
  expect(await reason(late.load(head))).toBe('gap')
  late.confirmHead({ ...head, digest: head.prior }, 'gap')
  expect(await reason(late.load(head))).toBe('gap')
  late.confirmHead(head, 'gap')
  // A confirmed re-anchor still needs a valid signature on the head.
  await expect(late.load({ ...head, signature: head.history![0].signature })).rejects.toThrow(
    'Signatur'
  )
  expect(await late.load(head)).toEqual(state)
  // Within the window the history proves the chain without any confirmation.
  restore(near)
  expect(await device().load(head)).toEqual(state)
  // Withheld history no longer locks the device out for good, but needs a confirmation.
  restore(near)
  const withheld = { ...head, history: [] }
  const short = device()
  expect(await reason(short.load(withheld))).toBe('gap')
  short.confirmHead(withheld, 'gap')
  expect(await short.load(withheld)).toEqual(state)
  // Never backwards: an older signed state stays rejected even after confirmation.
  const older = { ...head.history!.at(-1)!, grants: head.grants }
  const replayed = db.get(domain)!
  replayed.files[0] = older
  db.save(replayed)
  const back = device()
  back.confirmHead(older, 'gap')
  expect(await reason(back.load(older))).toMatch(/älterer Stand/)
})
