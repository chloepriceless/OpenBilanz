import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { change } from '../packages/core/index.ts'
import { empty, schema } from '../packages/core/schema.ts'
import { discountRate, discountedCents, groups, matchGroup } from '../packages/invoices/pricing.ts'
import { totals, lineLabel } from '../packages/invoices/ledger.ts'
import { inputLine, parseLines, newLine } from '../apps/web/invoice-lines.tsx'
import { postalEstimate } from '../packages/invoices/distance.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import { sqlite } from '../packages/database/server.ts'
import { createServer } from '../apps/server/server.ts'
import { parseTravel, travelInput } from '../apps/web/pricing.tsx'

const owner = { name: 'Admin', role: 'owner', tenant: 'betrieb' } as const
const discount = { bps: 1000, labor: false }
const base = { ...newLine(), unit: '24', rate: '19', text: 'Ventil' }
const rate = { method: 'margin', bps: 3000 } as const
const catalog = [
  { id: 'one', name: 'Ventile', prefix: 'V-', rule: rate },
  { id: 'two', name: 'Pumpen', prefix: 'V-P', rule: rate },
]

it('prioritizes explicit catalogue groups then the longest matching prefix', () => {
  expect(matchGroup(catalog, 'v-p2', [])?.id).toBe('two')
  expect(matchGroup(catalog, 'v-p2', [{ sku: 'V-P2', groupId: 'one' }])?.id).toBe('one')
  expect(matchGroup(catalog, 'x', [])).toBeUndefined()
  expect(
    groups.safeParse([...catalog, { id: 'three', name: 'Anderes', prefix: 'v-p', rule: rate }]).success
  ).toBe(false)
})
it('prevents orphaned article groups on save, restore and rollover', () => {
  const pricing = { groups: catalog, travel: parseTravel(travelInput())! }
  let s = change(empty('Lena', 2026), { type: 'pricing', payload: pricing }, owner)
  s = change(
    s,
    {
      type: 'article',
      payload: {
        kind: 'Artikel',
        name: 'Ventil',
        text: 'Ventil',
        sku: 'P42',
        groupId: 'one',
        rate: 19,
        quantity: 1,
        unitCents: 1000,
      },
    },
    owner
  )
  expect(() => change(s, { type: 'pricing', payload: { ...pricing, groups: [] } }, owner)).toThrow()
  expect(schema.safeParse({ ...s, pricing: undefined }).success).toBe(false)
  const next = nextYear(s, 'Lena')
  expect(next.articles[0].groupId).toBe(next.pricing?.groups?.[0].id)
})
it('persists discounted unit prices without applying the customer rate twice', () => {
  const labor = { ...base, labor: true, measure: 'HUR' as const }
  const result = parseLines([base, labor], discount)!
  expect(result.net).toBe(4560)
  const original = result.items[0]
  expect(original.unitCents).toBe(2160)
  expect(lineLabel(original)).toContain('10 % Rabatt')
  expect(parseLines(result.items.map(inputLine), { bps: 2000, labor: true })?.net).toBe(result.net)
  expect(parseLines([base, labor], { ...discount, labor: true })?.net).toBe(4320)
  expect(parseLines([base], discount, false)?.net).toBe(2400)
  expect(parseLines([{ ...base, rebate: '0' }], discount)?.net).toBe(2400)
  expect(parseLines([{ ...base, rebate: '100' }], discount)).toBeNull()
  expect(totals([{ ...original, unitCents: 100 }])).toBeNull()
  expect(discountedCents(101, 5000)).toBe(51)
  expect(discountRate('2,75')).toBe(275)
})
it('calculates an offline estimate with explicit assumptions, rejecting identical and unknown codes', () => {
  const data = readFileSync('packages/invoices/de-postcodes.tsv', 'utf8')
  const r = postalEstimate(data, '20457', '24103', 1.25, 50)
  expect(r.meters).toBeGreaterThan(100000)
  expect(r.meters).toBeLessThan(115000)
  expect(r.minutes).toBeGreaterThan(120)
  expect(postalEstimate(data, '24103', '20457', 1.25, 50)).toEqual(r)
  expect(() => postalEstimate(data, '24103', '24103', 1.25, 50)).toThrow()
  for (const code of ['20083', '04160', '47789', '60647', '03075', '10910', '22033'])
    expect(() => postalEstimate(data, code, '24103', 1.25, 50)).toThrow()
  expect(() => postalEstimate(data, '00000', '24103', 1.25, 50)).toThrow()
  expect(() => postalEstimate(data, '20457', '24103', 1.25, 0)).toThrow()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
it('only sends confirmed German routes for a configured team, returning distance and minutes', async () => {
  const db = sqlite(':memory:')
  const s = empty('Lena', 2026)
  const from = { street: 'Weg 1', city: 'Hamburg', zip: '20457' },
    to = { street: 'Markt 2', city: 'Kiel', zip: '24103' }
  s.stationery = {
    address: from,
    phone: '',
    email: '',
    iban: 'DE00',
    tax: 'TEST',
    footer: '',
    accent: '#108779',
  }
  s.contacts.push({
    id: 'c',
    kind: 'Kunde',
    name: 'Test',
    address: to,
    email: 'kunde@example.org',
    phone: '',
    notes: '',
  })
  await db.save('betrieb', null, s)
  const admin = 'a'.repeat(48),
    guest = 'b'.repeat(48)
  const headers = { authorization: 'Bearer ' + admin }
  vi.stubEnv('OB_GRAPHHOPPER_KEY', 'only-a-test').stubEnv('OB_GRAPHHOPPER_TENANT', 'betrieb')
  const mock = vi.fn(async (url: string) => {
    const u = new URL(url)
    if (u.pathname.endsWith('/route'))
      return Response.json({ paths: [{ distance: 105123.4, time: 4780000 }] })
    const first = u.searchParams.get('q')?.includes('Hamburg')
    return Response.json({
      hits: [
        {
          ...(first ? from : to),
          countrycode: 'DE',
          postcode: first ? from.zip : to.zip,
          point: { lat: first ? 53.5 : 54.3, lng: 10 },
        },
      ],
    })
  })
  vi.stubGlobal('fetch', mock)
  const app = await createServer(
    db,
    [
      { ...owner, token: admin },
      { ...owner, name: 'Gast', token: guest, role: 'read' },
    ],
    false
  )
  const body = { tenant: 'betrieb', confirm: true, from, to }
  const req = { method: 'POST' as const, url: '/api/route', headers, payload: body }
  try {
    expect((await app.inject({ ...req, payload: { ...body, confirm: false } })).statusCode).toBe(400)
    expect(
      (await app.inject({ ...req, headers: { authorization: 'Bearer ' + guest } })).statusCode
    ).toBe(403)
    expect((await app.inject({ ...req, payload: { ...body, tenant: 'andere' } })).statusCode).toBe(403)
    expect((await app.inject({ ...req, payload: { ...body, from: to } })).statusCode).toBe(409)
    expect((await app.inject({ ...req, payload: { ...body, to: from } })).statusCode).toBe(409)
    expect(mock).not.toHaveBeenCalled()
    const result = await app.inject(req)
    expect(result.json()).toMatchObject({ meters: 105123, minutes: 80 })
    expect(mock).toHaveBeenCalledTimes(3)
    expect(result.body).not.toContain('only-a-test')
    expect(mock.mock.calls.every(([u]) => !u.includes('Lena'))).toBe(true)
  } finally {
    await app.close()
    await db.close()
  }
})
