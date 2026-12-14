import { it, expect } from 'vitest'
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
    'example.org',
    '192.0.2.3,192.0.2.4',
  ])
    expect(networks.safeParse([value]).success).toBe(false)
  expect(networks.safeParse([]).success).toBe(false)
  expect(networks.safeParse(Array(33).fill('192.0.2.3')).success).toBe(false)
  expect(() => edgeConfig('portal.example.org', '', '172.19.0.5')).toThrow()
  expect(() => clientIP(edge, edge.proxyIP, undefined)).toThrow()
  expect(() => clientIP(edge, edge.proxyIP, '192.0.2.1, 192.0.2.2')).toThrow()
})
it('prevents lockout and concurrent overwrites of a customer policy', () => {
  const { org } = organization('test.' + host, plan)
  const ip = '192.0.2.12'
  changeRules(org, ip, { rules: ['192.0.2.0/24'], revision: 0 })
  expect(() => changeRules(org, ip, { rules: [ip], revision: 0 })).toThrow()
  expect(() => changeRules(org, ip, { rules: ['198.51.100.1'], revision: 1 })).toThrow()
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
