import { z } from 'zod'

// Money in cents, percentages in basis points, distances in meters.
const fee = z.int().min(0).max(100_000_000)
const meters = z.int().min(0).max(10_000_000)
export const travel = z.strictObject({
  baseCents: fee,
  kmCents: fee,
  hourlyCents: fee,
  minimumCents: fee,
  extrasCents: fee,
  oneWayMeters: meters,
  includedMeters: meters,
  oneWayMinutes: z.int().min(0).max(1440),
  people: z.int().min(1).max(100),
  roundTrip: z.boolean(),
})
export const material = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('margin'), bps: z.int().min(0).max(9999) }),
  z.strictObject({ method: z.literal('markup'), bps: z.int().min(0).max(999999) }),
])
export const pricing = z.strictObject({
  material: material.optional(),
  travel,
  rate: z.int().min(0).max(100).optional(),
})
export type Travel = z.infer<typeof travel>
export type Material = z.infer<typeof material>
export type Pricing = z.infer<typeof pricing>

export function saleCents(purchaseEUR: number, rule: Material) {
  const raw =
    rule.method === 'margin'
      ? (purchaseEUR * 1_000_000) / (10_000 - rule.bps)
      : (purchaseEUR * (10_000 + rule.bps)) / 100
  const cents = Math.round(raw + Number.EPSILON * raw * 2)
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 100_000_000_000) return null
  return cents
}

// Round distance and time once per visit. Extras are outside the minimum.
export function tripCost(t: Travel) {
  const legs = t.roundTrip ? 2 : 1
  const distance = t.oneWayMeters * legs,
    minutes = t.oneWayMinutes * legs
  const billed = Math.max(0, distance - t.includedMeters)
  const mileage = Math.floor((billed * t.kmCents + 500) / 1000)
  const time = Math.floor((minutes * t.hourlyCents * t.people + 30) / 60)
  const subtotal = t.baseCents + mileage + time
  const minimumExtra = Math.max(0, t.minimumCents - subtotal)
  const total = subtotal + minimumExtra + t.extrasCents
  return { distance, minutes, billed, mileage, time, minimumExtra, total }
}
