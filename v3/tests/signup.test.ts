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
    if (!result.domain) throw Error()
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
