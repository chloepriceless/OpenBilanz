import { it, expect } from 'vitest'
import { randomBytes } from 'node:crypto'
import { Storage, organization } from '../apps/hosting/storage.ts'
import { hosting } from '../apps/hosting/server.ts'
import { reviewSignups, signup } from '../apps/hosting/signup.ts'
import { edgeConfig } from '../apps/hosting/network.ts'
const edge = edgeConfig('portal.example.org', '192.0.2.3', '172.19.0.5')
const host = 'kunden.example.org',
  name = 'anmelden.' + host
const request = { action: 'request' }
const ip = '192.0.2.77'
it('keeps an optional, unverified name in the approval queue only', () => {
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const ask = (name: string) => signup(db, host, ip, { ...request, name }, 10)
    for (const invalid of ['a'.repeat(101), 'Firma\nFreigeschaltet', 'A\u202eB'])
      expect(() => ask(invalid)).toThrow()
    const first = ask('  Jörg   Weiß & Co.  ')
    if (!('id' in first)) throw Error()
    expect(first).not.toHaveProperty('name')
    const rows = reviewSignups(db, { id: first.id, approve: true }, 11)
    expect(rows[0].name).toBe('Jörg Weiß & Co.')
    const result = signup(db, host, ip, { action: 'collect', secret: first.secret }, 12)
    if (!('domain' in result)) throw Error()
    expect(result).not.toHaveProperty('name')
    expect(JSON.stringify(db.get(result.domain))).not.toContain('Jörg')
    expect(db.signups()).toEqual([])
    ask('    ')
    expect(db.signups()[0].name).toBeUndefined()
  } finally {
    db.close()
  }
})
it('limits signup to its own host and origin and requires provider approval plus the original source address', async () => {
  const db = new Storage(':memory:', randomBytes(32))
  db.save(organization(edge.portal, { status: 'active', paidThrough: '', cents: 0 }).org)
  const app = await hosting({ db, host, edge, registration: true })
  const post = (payload: object, origin = name, source = ip, domain = name, url = '/_signup') =>
    app.inject({
      method: 'POST',
      url,
      remoteAddress: edge.proxyIP,
      headers: { host: domain, origin: 'https://' + origin, 'x-openbilanz-ip': source },
      payload,
    })
  try {
    expect((await post(request, 'other.example.org')).statusCode).toBe(403)
    expect((await post(request, edge.portal, edge.adminIP, edge.portal)).statusCode).toBe(404)
    expect((await post({ op: 'customers' }, name, ip, name, '/_vault')).statusCode).toBe(403)
    expect((await post({ ...request, ip: '192.0.2.1' })).statusCode).toBe(400)
    const { id, secret, expires } = (await post(request)).json()
    expect(id).toHaveLength(16)
    const status = { action: 'status', secret }
    expect((await post(status)).json()).toEqual({ approved: false, expires })
    expect((await post({ ...status, approve: true })).statusCode).toBe(400)
    expect((await post(status, name, '192.0.2.78')).statusCode).toBe(404)
    const collect = { action: 'collect', secret }
    expect((await post(collect)).json()).toEqual({ pending: true })
    expect(db.domains()).toEqual([edge.portal])
    expect(JSON.stringify(reviewSignups(db, {}))).not.toContain(secret)
    reviewSignups(db, { id, approve: true })
    for (let i = 0; i < 2; i++) expect((await post(status)).json()).toEqual({ approved: true, expires })
    expect(db.domains()).toEqual([edge.portal])
    expect((await post(collect, name, '192.0.2.78')).statusCode).toBe(404)
    const result = await Promise.all([post(collect), post(collect)])
    expect(result.map((r) => r.statusCode).sort()).toEqual([200, 404])
    const { domain, code } = result.find((r) => r.statusCode === 200)!.json()
    expect(domain).toMatch(/^k-[0-9a-f]{32}\.kunden\.example\.org$/)
    expect(code).toHaveLength(43)
    expect(db.get(domain)?.network?.rules).toEqual([ip])
    expect(db.get(domain)?.plan.cents).toBe(0)
    expect(db.signups()).toEqual([])
    expect((await post(status)).statusCode).toBe(404)
  } finally {
    await app.close()
    db.close()
  }
})
it('expires requests, bounds the queue and supports withdrawing approval before redemption', () => {
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const ask = () => signup(db, host, ip, request, 10)
    const first = ask()
    if (!('id' in first)) throw Error()
    ask()
    ask()
    expect(ask).toThrow()
    reviewSignups(db, { id: first.id, approve: true }, 11)
    reviewSignups(db, { id: first.id, approve: false }, 11)
    expect(() => signup(db, host, ip, { action: 'collect', secret: first.secret }, 12)).toThrow()
    expect(reviewSignups(db, {}, 10 + 7 * 86400000)).toEqual([])
  } finally {
    db.close()
  }
})

it('activates a separate free account immediately, without accepting a plan, IP or role from the client', async () => {
  const db = new Storage(':memory:', randomBytes(32))
  db.save(organization(edge.portal, { status: 'active', paidThrough: '', cents: 0 }).org)
  const app = await hosting({ db, host, edge, registration: 'direct' })
  const post = (payload: object, source = ip) =>
    app.inject({
      method: 'POST',
      url: '/_signup',
      remoteAddress: edge.proxyIP,
      headers: { host: name, origin: 'https://' + name, 'x-openbilanz-ip': source },
      payload,
    })
  const direct = { action: 'register', name: 'Beispiel' }
  try {
    expect(() => signup(db, host, ip, direct)).toThrow()
    for (const field of [
      { ip: '192.0.2.1' },
      { domain: edge.portal },
      { role: 'owner' },
      { plan: { cents: 0 } },
    ])
      expect((await post({ ...direct, ...field })).statusCode).toBe(400)
    expect(db.domains()).toEqual([edge.portal])
    const res = await post(direct)
    expect(res.statusCode).toBe(200)
    const result = res.json()
    expect(result).toEqual({
      domain: expect.stringMatching(/^k-[0-9a-f]{32}\.kunden\.example\.org$/),
      code: expect.stringMatching(/^[\w-]{43}$/),
    })
    const org = db.get(result.domain)!
    expect(org.network?.rules).toEqual([ip])
    expect(org.plan).toEqual({ status: 'active', paidThrough: '', cents: 0 })
    expect(org.users[0].credentials).toEqual([])
    expect(JSON.stringify(org)).not.toContain(result.code)
    expect(JSON.stringify(db.signups())).not.toContain(result.code)
    expect(reviewSignups(db, {})).toEqual([])
    expect(db.signups()[0].issued).toBe(result.domain)
    const old = (await post(request)).json()
    expect((await post({ action: 'status', secret: old.secret })).json().approved).toBe(true)
    const pickup = { action: 'collect', secret: old.secret }
    expect((await post(pickup, '192.0.2.2')).statusCode).toBe(404)
    expect((await post(pickup)).statusCode).toBe(200)
    expect((await post(pickup)).statusCode).toBe(404)
    expect((await post({ action: 'register' })).statusCode).toBe(200)
    expect((await post(direct)).statusCode).toBe(429)
    expect(db.domains()).toHaveLength(4)
    db.verify()
  } finally {
    await app.close()
    db.close()
  }
})

it('allows outstanding pickup codes once and counts rotating IPv6 addresses together', () => {
  const db = new Storage(':memory:', randomBytes(32))
  try {
    const first = signup(db, host, '2001:db8::1', request, 1)
    if (!('secret' in first) || !first.secret) throw Error()
    const pickup = { action: 'collect', secret: first.secret }
    expect(signup(db, host, '2001:db8::1', pickup, 2, true)).toHaveProperty('code.length', 43)
    expect(() => signup(db, host, '2001:db8::1', pickup, 2, true)).toThrow()
    const create = (n: number, time = 3) =>
      signup(db, host, '2001:db8::' + n, { action: 'register' }, time, true)
    create(2)
    create(3)
    expect(() => create(4)).toThrow()
    expect(create(4, 7 * 86400000 + 10)).toHaveProperty('code.length', 43)
    expect(db.signups()).toHaveLength(1)
  } finally {
    db.close()
  }
})
