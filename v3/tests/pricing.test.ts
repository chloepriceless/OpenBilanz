import { expect, it } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema } from '../packages/core/schema.ts'
import { material, saleCents, travel, tripCost, type Travel } from '../packages/invoices/pricing.ts'
import { totals, travelNet, laborSummary, type Line } from '../packages/invoices/ledger.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import { open } from '../packages/invoices/index.ts'
import { inputLine, parseLines } from '../apps/web/invoice-lines.tsx'
import { parseTravel, travelInput, parseRule } from '../apps/web/pricing.tsx'

const margin = { method: 'margin', bps: 2000 } as const
const trip: Travel = {
  baseCents: 1200,
  oneWayMeters: 25000,
  oneWayMinutes: 30,
  kmCents: 75,
  hourlyCents: 4500,
  includedMeters: 10000,
  people: 2,
  roundTrip: true,
  minimumCents: 0,
  extrasCents: 400,
}
const line: Line = {
  text: 'Anfahrt',
  quantity: 2,
  rate: 19,
  unitCents: 13600,
  travel: trip,
  measure: 'C62',
}
const actor = { name: 'Lena', tenant: 'probe', role: 'approve' } as const

it('distinguishes target gross margin from markup and rounds once per unit', () => {
  expect(saleCents(80, margin)).toBe(10000)
  expect(saleCents(80, { method: 'markup', bps: 2000 })).toBe(9600)
  expect(saleCents(2.4, margin)).toBe(300)
  expect(saleCents(1.005, { method: 'markup', bps: 0 })).toBe(101)
  expect(saleCents(80, { method: 'margin', bps: 0 })).toBe(8000)
  expect(saleCents(1e9, { method: 'margin', bps: 9999 })).toBeNull()
  expect(material.safeParse({ method: 'margin', bps: 10000 }).success).toBe(false)
  for (const percent of ['100', '-1', '1,234', 'e', ''])
    expect(parseRule({ method: 'margin', percent })).toBeUndefined()
  expect(parseRule({ method: 'margin', percent: '19,75' })?.bps).toBe(1975)
})
it('computes time per person, fees per visit and free distance once for both legs', () => {
  expect(tripCost(trip)).toEqual({
    billed: 40000,
    distance: 50000,
    minutes: 60,
    mileage: 3000,
    time: 9000,
    minimumExtra: 0,
    total: 13600,
  })
  expect(tripCost({ ...trip, roundTrip: false })).toMatchObject({
    billed: 15000,
    mileage: 1125,
    time: 4500,
    total: 7225,
  })
  expect(tripCost({ ...trip, people: 1 })).toMatchObject({ time: 4500, mileage: 3000 })
  expect(tripCost({ ...trip, oneWayMeters: 500, minimumCents: 12000 })).toMatchObject({
    billed: 0,
    minimumExtra: 1800,
    total: 12400,
  })
  expect(tripCost({ ...trip, oneWayMinutes: 0, oneWayMeters: 0, extrasCents: 0 }).total).toBe(1200)
  expect(
    tripCost({ ...trip, oneWayMinutes: 1, hourlyCents: 30, roundTrip: false, people: 1 }).time
  ).toBe(1)
})
it('validates travel snapshots and keeps travel out of labor and MCP details', () => {
  expect(totals([line])).toEqual({ net: 27200, tax: 5168, gross: 32368 })
  expect(travelNet([line])).toBe(27200)
  expect(laborSummary([line])).toEqual({ net: 0, hours: 0 })
  for (const bad of [
    { unitCents: 1200 },
    { measure: 'KMT' as const },
    { quantity: 0.5 },
    { quantity: 1001 },
    { labor: true },
  ]) {
    expect(totals([{ ...line, ...bad }])).toBeNull()
  }
  const s = empty('Lena', 2026, 'solo')
  s.invoices.push({
    id: 'i',
    direction: 'out',
    description: 'Reparatur',
    due: '2026-03-15',
    customer: 'Markt',
    lines: [line],
    cents: 32368,
  })
  expect(open(s)[0].lines![0]).not.toHaveProperty('travel')
  s.invoices[0].lines![0] = { ...line, travel: { ...trip, people: 3 } }
  expect(schema.safeParse(s).success).toBe(false)
})
it('recalculates from edited travel variables and rejects invalid input', () => {
  const input = inputLine(line)
  expect(parseLines([input])?.gross).toBe(32368)
  input.travel!.oneWayMeters = '20,5'
  expect(parseLines([input])?.net).toBe(25850)
  input.travel!.oneWayMinutes = '-1'
  expect(parseLines([input])).toBeNull()
  expect(parseTravel(travelInput(trip))).toEqual(trip)
  expect(travel.safeParse({ ...trip, people: 0 }).success).toBe(false)
})
it('persists workspace pricing, restricts edits and carries defaults without altering older documents', () => {
  const action = { type: 'pricing', payload: { material: margin, travel: trip, rate: 19 } } as const
  const s = empty('Lena', 2026, 'solo')
  expect(() => change(s, action, { ...actor, role: 'draft' })).toThrow()
  const first = change(s, action, actor)
  expect(nextYear(first, 'Lena').pricing).toEqual(action.payload)
  expect(s.pricing).toBeUndefined()
  const changed = change(first, { type: 'pricing', payload: { travel: { ...trip, people: 1 } } }, actor)
  expect(changed.pricing?.material).toBeUndefined()
  expect(first.pricing?.travel.people).toBe(2)
  expect(schema.parse(JSON.parse(JSON.stringify(changed))).pricing).toEqual(changed.pricing)
})
