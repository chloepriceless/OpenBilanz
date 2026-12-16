import { z } from 'zod'
import { priceLines, monthly, type Tariff } from '../../packages/vault/tariff.ts'

export const checkoutUrl = z.url().refine((value) => {
  const u = new URL(value)
  return (
    u.origin === 'https://checkout.stripe.com' &&
    !u.username &&
    !u.password &&
    value.startsWith('https://checkout.stripe.com/')
  )
})
export const testKey = z.string().regex(/^(?:sk|rk)_test_[a-zA-Z0-9]+$/)
export function stripeHeaders(key: string) {
  if (!testKey.safeParse(key).success) throw Error('Stripe-Testschlüssel erforderlich.')
  return { Authorization: 'Bearer ' + key, 'Stripe-Version': '2025-03-31.basil' }
}

export class StripeRejected extends Error {
  constructor(readonly status: number) {
    super('Test-Checkout mit Managed Payments abgelehnt.')
  }
  // Stripe stores these answers for the idempotency key. Retrying cannot create a session.
  get definitive() {
    return this.status >= 400 && this.status < 500 && this.status !== 409 && this.status !== 429
  }
}
export async function createSession(
  tariff: Tariff,
  ids: Record<string, string>,
  key: string,
  reference: string,
  success_url: string,
  cancel_url: string,
  request = fetch
) {
  z.uuid().parse(reference)
  const params = new URLSearchParams({
    mode: 'subscription',
    'managed_payments[enabled]': 'true',
    client_reference_id: reference,
    success_url,
    cancel_url,
  })
  const headers = stripeHeaders(key)
  const prices = await validatePrices(tariff, ids, key, request)
  for (const [i, { price, quantity }] of prices.entries()) {
    params.set('line_items[' + i + '][price]', price)
    params.set('line_items[' + i + '][quantity]', String(quantity))
  }
  const result = await request('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': reference },
    body: params,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!result.ok) throw new StripeRejected(result.status)
  return z
    .object({
      livemode: z.literal(false),
      mode: z.literal('subscription'),
      currency: z.literal('eur'),
      client_reference_id: z.literal(reference),
      amount_subtotal: z.literal(monthly(tariff)),
      id: z.string().regex(/^cs_test_[a-zA-Z0-9]+$/),
      managed_payments: z.object({ enabled: z.literal(true) }),
      url: checkoutUrl,
    })
    .parse(await result.json())
}

export async function validatePrices(
  tariff: Tariff,
  ids: Record<string, string>,
  key: string,
  request = fetch
) {
  const headers = stripeHeaders(key)
  const lines = priceLines(tariff)
  const prices = lines.map((line) => ids[line.code])
  if (
    prices.some((id) => !id || !/^price_[A-Za-z0-9]+$/.test(id)) ||
    new Set(prices).size !== prices.length
  )
    throw Error('Fehlende oder doppelte Stripe-Testpreis-ID.')
  return Promise.all(
    lines.map(async (line, i) => {
      const price = prices[i]
      const result = await request('https://api.stripe.com/v1/prices/' + price, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
      if (!result.ok) throw Error('Stripe-Testpreis konnte nicht geladen werden.')
      z.object({
        id: z.literal(price),
        active: z.literal(true),
        livemode: z.literal(false),
        currency: z.literal('eur'),
        tax_behavior: z.literal('exclusive'),
        unit_amount: z.literal(line.unit),
        billing_scheme: z.literal('per_unit'),
        transform_quantity: z.null(),
        recurring: z.object({
          interval: z.literal('month'),
          interval_count: z.literal(1),
          usage_type: z.literal('licensed'),
        }),
      }).parse(await result.json())
      return { price, quantity: line.quantity }
    })
  )
}

// These three examples cover every base fee, extra seat and additional company.
export const catalogTariffs: Tariff[] = [
  { tier: 'Solo', users: 2 },
  { tier: 'Business', users: 4 },
  { tier: 'Professional', users: 4, companies: 4 },
]
export async function checkCatalog(prices: Record<string, string>, key: string, request = fetch) {
  await Promise.all(catalogTariffs.map((t) => validatePrices(t, prices, key, request)))
}
