import { it, expect, vi } from 'vitest'
import { priceLines, monthly, requestedTariff } from '../packages/vault/tariff.ts'
import { testCheckout } from '../apps/hosting/stripe-sandbox.ts'
const pro = { tier: 'Professional', users: 5, companies: 4 } as const
const ids = { Professional: 'price_P', ProfessionalUser: 'price_U', ProfessionalCompany: 'price_C' }
const key = ['rk', 'test', 'placeholder'].join('_')
it('includes one, two or three companies and only charges seats beyond the allowance', () => {
  const solo = { tier: 'Solo', users: 1, companies: 1 } as const
  const business = { tier: 'Business', users: 3, companies: 2 } as const
  expect(monthly(solo)).toBe(999)
  expect(() => monthly({ ...solo, companies: 2 })).toThrow()
  expect(monthly({ ...solo, users: 2 })).toBe(1298)
  expect(priceLines(business)).toEqual([
    { code: 'Business', label: 'Business', unit: 1999, quantity: 1 },
  ])
  expect(monthly({ ...business, users: 1, companies: 1 })).toBe(1999)
  expect(monthly({ ...business, users: 4 })).toBe(2398)
  expect(() => monthly({ ...business, companies: 3 })).toThrow()
  expect(monthly({ ...pro, users: 3, companies: 3 })).toBe(2999)
  expect(monthly({ ...pro, users: 4, companies: 3 })).toBe(3498)
  expect(monthly({ ...pro, users: 3, companies: 4 })).toBe(3998)
})
it('bills each extra user once regardless of company count and preserves previous agreements', () => {
  expect(monthly(requestedTariff({ name: 'Professional', requested: '', users: 3 }))).toBe(2999)
  expect(priceLines({ ...pro, users: 1, companies: 1 })).toHaveLength(1)
  for (const companies of [1, 2, 3, 4, 5, 50, 200]) {
    const basic = monthly({ ...pro, companies, users: 1 })
    expect(basic).toBe(2999 + Math.max(companies - 3, 0) * 999)
    expect(monthly({ ...pro, companies }) - basic).toBe(998)
    expect(monthly({ ...pro, companies, users: 100 }) - basic).toBe(97 * 499)
  }
  expect(monthly(pro)).toBe(4996)
  expect(monthly({ ...pro, companies: 5, users: 5 })).toBe(5995)
  expect(() => priceLines({ ...pro, tier: 'Business' })).toThrow()
})
it('prepares one managed monthly checkout with only an opaque reference and sandbox prices', async () => {
  const units = new Map([
    ['price_P', 2999],
    ['price_U', 499],
    ['price_C', 999],
  ])
  let posted = 0
  const mock: typeof fetch = async (input, init) => {
    expect(init?.redirect).toBe('error')
    const url = String(input)
    if (url.startsWith('https://api.stripe.com/v1/prices/')) {
      const id = url.split('/').at(-1)!
      return Response.json({
        id,
        active: true,
        livemode: false,
        currency: 'eur',
        tax_behavior: 'exclusive',
        unit_amount: units.get(id),
        billing_scheme: 'per_unit',
        transform_quantity: null,
        recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
      })
    }
    posted++
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions')
    const fields = init?.body as URLSearchParams
    const reference = fields.get('client_reference_id')
    expect(reference).toMatch(/^[a-f0-9-]{36}$/)
    expect(Object.fromEntries(fields)).toEqual({
      client_reference_id: reference,
      mode: 'subscription',
      'managed_payments[enabled]': 'true',
      success_url: 'https://localhost:4242/success',
      cancel_url: 'https://localhost:4242/cancel',
      'line_items[0][price]': 'price_P',
      'line_items[0][quantity]': '1',
      'line_items[1][price]': 'price_U',
      'line_items[1][quantity]': '2',
      'line_items[2][price]': 'price_C',
      'line_items[2][quantity]': '1',
    })
    return Response.json({
      client_reference_id: reference,
      livemode: false,
      mode: 'subscription',
      currency: 'eur',
      amount_subtotal: 4996,
      id: 'cs_test_abc',
      managed_payments: { enabled: true },
      url: 'https://checkout.stripe.com/example',
    })
  }
  await expect(testCheckout(pro, ids, key, mock)).resolves.toBe('https://checkout.stripe.com/example')
  units.set('price_U', 599)
  await expect(testCheckout(pro, ids, key, mock)).rejects.toThrow()
  expect(posted).toBe(1)
})
it('rejects live keys and ambiguous price lists before making any request', async () => {
  const mock = vi.fn()
  await expect(testCheckout(pro, ids, key.replace('test', 'live'), mock)).rejects.toThrow()
  await expect(testCheckout(pro, {}, key, mock)).rejects.toThrow()
  await expect(testCheckout(pro, { ...ids, ProfessionalUser: 'price_P' }, key, mock)).rejects.toThrow()
  expect(mock).not.toHaveBeenCalled()
})
