import { DynamicDNS } from '../apps/hosting/dyndns.ts'
import { it, expect, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { edgeConfig, networks, matches, changeRules, clientIP } from '../apps/hosting/network.ts'
import { Storage, organization } from '../apps/hosting/storage.ts'
import { hosting } from '../apps/hosting/server.ts'
import { provider } from '../apps/hosting/routes.ts'
import { Access } from '../apps/hosting/access.ts'

const edge = edgeConfig('portal.example.org', '192.0.2.15', '172.19.0.5')
const host = 'kunden.example.org'
const plan = { status: 'active', cents: 1000, paidThrough: '' } as const
it('validates explicit IPv4 / IPv6 ranges, exact addresses and canonical networks', () => {
  const rules = networks.parse(['192.0.2.0/25', '2001:db8:0:1::/64', '192.0.2.193/32', '192.0.2.193'])
  expect(rules).toHaveLength(3)
  for (const ip of ['192.0.2.127', '::ffff:192.0.2.3', '2001:db8:0:1::1', '192.0.2.193'])
    expect(matches(ip, rules)).toBe(true)
  for (const ip of ['192.0.2.128', '2001:db8:0:2::1', '192.0.2.194'])
    expect(matches(ip, rules)).toBe(false)
  for (const value of [
    '',
    '::/0',
    '0.0.0.0/0',
    '192.0.2.4/24',
    '127.1',
    '10.0.0.0/33',
    '::1/129',
    '::ffff:192.0.2.3',
    'fe80::1%1',
    '::/',
    'https://example.org',
    '192.0.2.3,192.0.2.4',
  ])
    expect(networks.safeParse([value]).success).toBe(false)
  expect(networks.safeParse([]).success).toBe(false)
  expect(networks.safeParse(Array(33).fill('192.0.2.3')).success).toBe(false)
  expect(() => edgeConfig('portal.example.org', '', '172.19.0.5')).toThrow()
  expect(() => clientIP(edge, edge.proxyIP, undefined)).toThrow()
  expect(() => clientIP(edge, edge.proxyIP, '192.0.2.1, 192.0.2.2')).toThrow()
})
it('prevents lockout and concurrent overwrites of a customer policy', async () => {
  const { org } = organization('test.' + host, plan)
  const dns = new DynamicDNS(async () => [])
  const ip = '192.0.2.12'
  await changeRules(org, ip, { rules: ['192.0.2.0/24'], revision: 0 }, dns)
  await expect(changeRules(org, ip, { rules: [ip], revision: 0 }, dns)).rejects.toThrow()
  await expect(changeRules(org, ip, { rules: ['198.51.100.1'], revision: 1 }, dns)).rejects.toThrow()
  expect(org.network).toEqual({ rules: ['192.0.2.0/24'], revision: 1 })
})
it('applies network scope to the portal and each tenant before assets, API and desktop preflight', async () => {
  const db = new Storage(':memory:', randomBytes(32))
  const { org: admin } = organization(edge.portal, plan)
  db.save(admin)
  const access = new Access(db, admin.domain)
  const create = (rules: string[]) =>
    (provider(db, access, admin, host, 'create', { plan, rules }) as { domain: string }).domain
  expect(() => create([])).toThrow()
  const a = create(['198.51.100.1']),
    b = create(['203.0.113.0/24'])
  const old = organization('legacy.' + host, plan).org
  db.save(old)
  const app = await hosting({ db, host, edge })
  const request = async (
    domain: string,
    ip: string,
    peer = edge.proxyIP,
    method: 'GET' | 'POST' | 'OPTIONS' = 'POST'
  ) => {
    const response = await app.inject({
      method,
      url: method === 'GET' ? '/index.html' : '/_vault',
      remoteAddress: peer,
      headers: {
        host: domain,
        origin: method === 'OPTIONS' ? 'obdesktop://local' : 'https://' + domain,
        'x-openbilanz-ip': ip,
        'x-forwarded-for': edge.adminIP,
      },
      ...(method === 'POST' ? { payload: { op: 'begin', args: {} } } : {}),
    })
    return response.statusCode
  }
  try {
    expect(await request(admin.domain, edge.adminIP)).toBe(200)
    expect(await request(admin.domain, '192.0.2.16')).toBe(403)
    expect(await request(admin.domain, edge.adminIP, '192.0.2.1')).toBe(403)
    expect(await request(admin.domain, '192.0.2.16', edge.proxyIP, 'GET')).toBe(403)
    expect(await request(a, '198.51.100.1')).toBe(200)
    expect(await request(b, '198.51.100.1')).toBe(403)
    expect(await request(b, '203.0.113.27')).toBe(200)
    expect(await request(a, '203.0.113.27', edge.proxyIP, 'OPTIONS')).toBe(403)
    expect(await request(a, '198.51.100.1', edge.proxyIP, 'OPTIONS')).toBe(204)
    expect(await request(old.domain, edge.adminIP)).toBe(403)
    expect(await request(a, edge.adminIP)).toBe(403)
    expect(await request('verwaltung.' + host, edge.adminIP)).toBe(404)
  } finally {
    await app.close()
    db.close()
  }
})
it('follows a dynamic hostname without changing the tenant domain or falling back to an old address', async () => {
  let now = 0,
    ip = '93.184.216.34',
    calls = 0
  const dns = new DynamicDNS(
    async (name, family) => {
      calls++
      expect(name).toBe('buero.example.org')
      if (!ip) throw Error('DNS unavailable')
      return [{ address: family === 4 ? ip : '2606:4700:4700::1111', ttl: 300 }]
    },
    () => now
  )
  const db = new Storage(':memory:', randomBytes(32))
  const org = organization('firma.' + host, plan).org
  await changeRules(org, ip, { rules: ['Buero.Example.org'], revision: 0 }, dns)
  db.save(org)
  const app = await hosting({ db, host, edge, dns })
  const request = async (value: string) =>
    (
      await app.inject({
        method: 'POST',
        url: '/_vault',
        remoteAddress: edge.proxyIP,
        headers: { host: org.domain, origin: 'https://' + org.domain, 'x-openbilanz-ip': value },
        payload: { op: 'begin', args: {} },
      })
    ).statusCode
  try {
    const old = ip
    expect(await request(old)).toBe(200)
    expect(await request('192.0.2.90')).toBe(403)
    expect(calls).toBe(1)
    expect(await request('2606:4700:4700::1111')).toBe(200)
    now = 60001
    ip = '93.184.216.35'
    expect(await request(old)).toBe(403)
    expect(await request(ip)).toBe(200)
    now += 60001
    const second = ip
    ip = ''
    expect(await request(second)).toBe(403)
    expect(db.get(org.domain)?.network?.rules).toEqual(['buero.example.org'])
  } finally {
    await app.close()
    db.close()
  }
})
it('requires a unique public DNS answer, respects short TTLs and keeps static alternatives independent', async () => {
  const rule = ['buero.example.org']
  for (const entry of [
    'localhost',
    'test.lan',
    'http://host.site',
    'server.local',
    '*.example.org',
    'a.example.org:443',
    'buero.example.org/path',
    'a@b.net',
    'office.example.org/32',
    'a.internal',
  ])
    expect(networks.safeParse([entry]).success).toBe(false)
  expect(
    networks.safeParse(Array.from({ length: 5 }, (_, i) => 'host' + i + '.example.org')).success
  ).toBe(false)
  for (const address of ['127.0.0.1', '169.254.1.1', '192.168.1.12', '::1', 'fd00::1', '224.1.2.3']) {
    const dns = new DynamicDNS(async () => [{ address, ttl: 30 }])
    expect(await dns.allows(address, rule)).toBe(false)
  }
  const ip = '93.184.216.34'
  const dns = new DynamicDNS(async () => [
    { address: ip, ttl: 30 },
    { address: '93.184.216.35', ttl: 30 },
  ])
  expect(await dns.allows(ip, rule)).toBe(false)
  const { org } = organization('test.' + host, plan)
  await changeRules(org, ip, { rules: [...rule, ip], revision: 0 }, dns)
  expect(org.network?.rules).toEqual([...rule, ip])
  let time = 0,
    count = 0
  const short = new DynamicDNS(
    async () => {
      count++
      return [{ address: ip, ttl: 2 }]
    },
    () => time
  )
  await Promise.all([short.allows(ip, rule), short.allows(ip, rule)])
  expect(count).toBe(1)
  time = 2001
  await short.allows(ip, rule)
  expect(count).toBe(2)
})

import { confirmed, requestedAlias, activateAlias } from '../apps/hosting/aliases.ts'
it('requires an exact CNAME and independent TXT proof for each custom hostname', async () => {
  const { org } = organization('test.' + host, plan)
  const name = 'rechnung.example.net'
  const create = (name: string) => requestedAlias(org, { name }, host, edge.portal)
  for (const invalid of [
    'example.net',
    'https://' + name,
    '*.example.net',
    'portal.openbilanz.de',
    org.domain,
    edge.portal,
    'a.' + edge.portal,
    'a.localhost.local',
  ])
    expect(() => create(invalid)).toThrow()
  const alias = create(name.toUpperCase())
  const dns = {
    resolveCname: async (q: string) => (q === name + '.' ? [org.domain + '.'] : []),
    resolveTxt: async (q: string) =>
      q === '_openbilanz.' + name + '.' ? [['openbilanz=', alias.challenge]] : [],
  }
  expect(await confirmed(alias, org.domain, dns)).toBe(true)
  expect(await confirmed(alias, 'other.' + host, dns)).toBe(false)
  expect(await confirmed(create(name), org.domain, dns)).toBe(false)
  expect(
    await confirmed(alias, org.domain, {
      ...dns,
      resolveTxt: async () => [['openbilanz=' + alias.challenge], ['extra']],
    })
  ).toBe(false)
  expect(
    await confirmed(alias, org.domain, {
      ...dns,
      resolveCname: async () => {
        throw Error()
      },
    })
  ).toBe(false)
})
it('limits custom addresses to the owner, checks DNS, and redirects only allowed visits until removal', async () => {
  const db = new Storage(':memory:', randomBytes(32))
  const { org } = organization('test.' + host, plan)
  org.network = { rules: [edge.adminIP], revision: 1 }
  db.save(org)
  let valid = false,
    owner = false
  const app = await hosting({ db, host, edge, checkAlias: async () => valid })
  const name = 'buch.example.org'
  const api = (op: string, args: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url: '/_vault',
      headers: { host: org.domain, origin: 'https://' + org.domain, 'x-openbilanz-ip': edge.adminIP },
      remoteAddress: edge.proxyIP,
      payload: { op, args },
    })
  const visit = (url = '/', ip = edge.adminIP, method: 'GET' | 'POST' = 'GET') =>
    app.inject({
      method,
      url,
      headers: { host: name, 'x-openbilanz-ip': ip },
      remoteAddress: edge.proxyIP,
    })
  try {
    expect((await api('alias')).statusCode).toBe(401)
    vi.spyOn(Access.prototype, 'current').mockImplementation((o) => ({
      user: { ...o.users[0], owner },
      s: {
        domain: o.domain,
        desktop: false,
        sid: '',
        uid: o.users[0].uid,
        created: 0,
        expires: 0,
        device: '',
      },
    }))
    expect((await api('requestAlias', { name })).statusCode).toBe(403)
    owner = true
    const { alias } = (await api('requestAlias', { name })).json()
    expect(alias.active).toBe(false)
    const proof = { challenge: alias.challenge }
    expect((await api('verifyAlias', proof)).statusCode).toBe(422)
    expect((await visit()).statusCode).toBe(404)
    valid = true
    expect((await api('verifyAlias', proof)).json().alias.active).toBe(true)
    const other = organization('other.' + host, plan).org
    other.alias = requestedAlias(other, { name }, host, edge.portal)
    expect(() => activateAlias(db, other, other.alias!.challenge)).toThrow()
    const response = await visit()
    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toBe('https://' + org.domain + '/#')
    expect(response.headers['set-cookie']).toBeUndefined()
    expect((await visit('/', '192.0.2.90')).statusCode).toBe(403)
    for (const path of ['/?token=example', '/_vault', '/index.html'])
      expect((await visit(path)).statusCode).toBe(404)
    expect((await visit('/', edge.adminIP, 'POST')).statusCode).toBe(404)
    valid = false
    expect((await visit()).statusCode).toBe(404)
    valid = true
    expect((await api('removeAlias', proof)).json().alias).toBeNull()
    expect((await visit()).statusCode).toBe(404)
    expect((await api('verifyAlias', proof)).statusCode).toBe(409)
  } finally {
    vi.restoreAllMocks()
    await app.close()
    db.close()
  }
})
