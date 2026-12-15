import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { z } from 'zod'
import { priceLines, monthly, type Tariff } from '../../packages/vault/tariff.ts'

import { createSession, catalogTariffs, checkCatalog, stripeHeaders } from './stripe-api.ts'

export async function testCheckout(
  tariff: Tariff,
  ids: Record<string, string>,
  key: string,
  request = fetch
) {
  const session = await createSession(
    tariff,
    ids,
    key,
    randomUUID(),
    'https://localhost:4242/success',
    'https://localhost:4242/cancel',
    request
  )
  return session.url
}

function catalog() {
  return catalogTariffs.flatMap((t) =>
    priceLines(t).map((line) => ({
      code: line.code,
      unit: line.unit,
      name: 'OpenBilanz ' + t.tier + (line.code === t.tier ? '' : ' · ' + line.label),
    }))
  )
}
// Separate provisioning credentials from the server. No product mutations on retries.
export async function provisionCatalog(taxCode: string, key: string, request = fetch) {
  const headers = stripeHeaders(key)
  z.string()
    .regex(/^txcd_[0-9]{8}$/)
    .parse(taxCode)
  const prices: Record<string, string> = {}
  for (const { name, code, unit } of catalog()) {
    const id = 'obtest_' + code + '_' + unit + '_' + taxCode
    const endpoint = 'https://api.stripe.com/v1/products'
    let response = await request(endpoint + '/' + id, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    if (response.status === 404) {
      const body = new URLSearchParams({
        id,
        name,
        tax_code: taxCode,
        'default_price_data[currency]': 'eur',
        'default_price_data[unit_amount]': String(unit),
        'default_price_data[recurring][interval]': 'month',
        'default_price_data[tax_behavior]': 'exclusive',
      })
      response = await request(endpoint, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': id },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
    }
    if (!response.ok) throw Error('Stripe-Testprodukt prüfen.')
    const product = z
      .object({
        id: z.literal(id),
        active: z.literal(true),
        livemode: z.literal(false),
        tax_code: z.literal(taxCode),
        default_price: z.string().regex(/^price_[a-zA-Z0-9]+$/),
      })
      .parse(await response.json())
    prices[code] = product.default_price
  }
  await checkCatalog(prices, key, request)
  return prices
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv[2] === '--catalog') {
      console.table(catalog())
    } else if (process.argv[2] === '--create-test-catalog') {
      const prices = await provisionCatalog(
        process.env.OB_STRIPE_TAX_CODE ?? '',
        process.env.OB_STRIPE_TEST_KEY ?? ''
      )
      console.log(JSON.stringify(prices, null, 2))
    } else {
      const example: Tariff = { tier: 'Professional', users: 5, companies: 4 }
      const lines = priceLines(example)
      console.table(lines)
      console.log('Monatsbetrag netto in Cent', monthly(example))
      if (process.argv[2] === '--sandbox') {
        const ids = z
          .record(z.string(), z.string())
          .parse(JSON.parse(process.env.OB_STRIPE_TEST_PRICES ?? '{}'))
        console.log(await testCheckout(example, ids, process.env.OB_STRIPE_TEST_KEY ?? ''))
      }
    }
  } catch {
    console.error(
      'Test abgebrochen. Sandbox-Schlüssel, Preise und Freigabe für Managed Payments prüfen.'
    )
    process.exitCode = 1
  }
}
