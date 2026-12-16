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
export const group = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  name: z.string().trim().min(1).max(64),
  prefix: z.string().trim().min(1).max(40).optional(),
  rule: material,
})
export type Group = z.infer<typeof group>
export const groups = z
  .array(group)
  .max(50)
  .refine((rows) => {
    const prefixes = rows.flatMap((r) => (r.prefix ? [r.prefix.toLowerCase()] : []))
    return (
      new Set(rows.map((r) => r.id)).size === rows.length &&
      new Set(rows.map((r) => r.name.toLowerCase())).size === rows.length &&
      new Set(prefixes).size === prefixes.length
    )
  }, 'Warengruppen und Präfixe müssen eindeutig sein.')
export const pricing = z.strictObject({
  groups: groups.optional(),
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

// A catalogue assignment takes precedence over the longest matching SKU prefix.
export function matchGroup(
  groups: Group[],
  sku: string,
  articles: { sku?: string; groupId?: string; archived?: boolean }[]
) {
  if (!groups.length) return
  const code = sku.trim().toLowerCase()
  if (!code) return
  const assigned = articles.find((a) => !a.archived && a.sku?.toLowerCase() === code)?.groupId
  return (
    groups.find((g) => g.id === assigned) ??
    groups
      .filter((g) => g.prefix && code.startsWith(g.prefix.toLowerCase()))
      .sort((a, b) => b.prefix!.length - a.prefix!.length)[0]
  )
}
export function discountedCents(listCents: number, bps: number) {
  return Math.floor((listCents * (10000 - bps) + 5000) / 10000)
}
// Net unit price after discount in 1/10000 EUR. Line totals use this instead of the rounded cent price.
export function discountedTenThousandths(listCents: number, bps: number) {
  return Math.floor((listCents * (10000 - bps) + 50) / 100)
}
// Stored unit price fields for a discounted line: exact cents where possible, otherwise four decimals.
export function discountedPrice(listCents: number, bps: number) {
  const exact = discountedTenThousandths(listCents, bps)
  return exact % 100
    ? { unitCents: Math.round(exact / 100), unitTenThousandths: exact }
    : { unitCents: exact / 100, unitTenThousandths: undefined }
}
// List price of a discounted line in 1/10000 EUR.
export const listPrice = (d: { listCents: number; listTenThousandths?: number }) =>
  d.listTenThousandths ?? d.listCents * 100
// Discounted line in the exact form: the list price keeps its four decimals and the line total
// rounds once after multiplying the quantity with the exact net price. The unit price fields only
// show the net price rounded to four decimals.
export function discountLine(listTenThousandths: number, bps: number) {
  const shown = Math.floor((listTenThousandths * (10000 - bps) + 5000) / 10000)
  return {
    discount: {
      listCents: Math.round(listTenThousandths / 100),
      bps,
      ...(listTenThousandths % 100 ? { listTenThousandths } : {}),
      exact: true as const,
    },
    unitCents: Math.max(1, Math.round(shown / 100)),
    unitTenThousandths: shown % 100 ? shown : undefined,
  }
}
export function discountRate(s: string) {
  const raw = s.trim().replace(',', '.')
  if (!raw) return 0
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(raw)) throw Error('Rabatt zwischen 0 und 99,99 % eingeben.')
  return Math.round(Number(raw) * 100)
}
