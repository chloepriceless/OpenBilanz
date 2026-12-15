import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { z } from 'zod'
import { priceLines, monthly, type Tariff } from '../../packages/vault/tariff.ts'

// Standalone sandbox check. No access to vaults, customer domains or production keys.
export async function testCheckout(
  tariff: Tariff,
  ids: Record<string, string>,
  key: string,
  request = fetch
) {
  if (!/^(?:sk|rk)_test_[a-zA-Z0-9]+$/.test(key)) throw Error('Stripe-Testschlüssel erforderlich.')
  const reference = randomUUID()
  const params = new URLSearchParams({
    mode: 'subscription',
    'managed_payments[enabled]': 'true',
    client_reference_id: reference,
    success_url: 'https://localhost:4242/success',
    cancel_url: 'https://localhost:4242/cancel',
  })
  const headers = { Authorization: 'Bearer ' + key }
  const lines = priceLines(tariff)
  const prices = lines.map((line) => ids[line.code])
  if (
    prices.some((id) => !id || !/^price_[A-Za-z0-9]+$/.test(id)) ||
    new Set(prices).size !== prices.length
  )
    throw Error('Fehlende oder doppelte Stripe-Testpreis-ID.')
  for (const [i, line] of lines.entries()) {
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
    params.set('line_items[' + i + '][price]', price)
    params.set('line_items[' + i + '][quantity]', String(line.quantity))
  }
  const result = await request('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': reference },
    body: params,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!result.ok) throw Error('Test-Checkout mit Managed Payments abgelehnt.')
  const session = z
    .object({
      livemode: z.literal(false),
      mode: z.literal('subscription'),
      currency: z.literal('eur'),
      client_reference_id: z.literal(reference),
      amount_subtotal: z.literal(monthly(tariff)),
      url: z.string().startsWith('https://checkout.stripe.com/'),
    })
    .parse(await result.json())
  return session.url
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const example: Tariff = { tier: 'Professional', users: 3, companies: 4 }
    const lines = priceLines(example)
    console.table(lines)
    console.log('Monatsbetrag netto in Cent', monthly(example))
    if (process.argv[2] === '--sandbox') {
      const ids = z
        .record(z.string(), z.string())
        .parse(JSON.parse(process.env.OB_STRIPE_TEST_PRICES ?? '{}'))
      console.log(await testCheckout(example, ids, process.env.OB_STRIPE_TEST_KEY ?? ''))
    }
  } catch {
    console.error(
      'Test abgebrochen. Sandbox-Schlüssel, Preise und Freigabe für Managed Payments prüfen.'
    )
    process.exitCode = 1
  }
}
