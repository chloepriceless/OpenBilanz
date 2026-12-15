import { createHmac, randomBytes } from 'node:crypto'
import type { Sandbox } from '../apps/hosting/stripe.ts'

export function mockStripe() {
  const prices = {
    Solo: 'price_S',
    SoloUser: 'price_SU',
    Business: 'price_B',
    BusinessUser: 'price_BU',
    Professional: 'price_P',
    ProfessionalUser: 'price_PU',
    ProfessionalCompany: 'price_PC',
  }
  const cents: Record<string, number> = {
    price_S: 999,
    price_SU: 299,
    price_B: 1999,
    price_BU: 399,
    price_P: 2999,
    price_PU: 499,
    price_PC: 999,
  }
  const session = {
    id: 'cs_test_OpenBilanz',
    livemode: false,
    managed_payments: { enabled: true },
    mode: 'subscription',
    currency: 'eur',
    amount_subtotal: 0,
    client_reference_id: '',
    url: 'https://checkout.stripe.com/c/pay/cs_test_OpenBilanz',
    status: 'open',
  }
  const sub = {
    id: 'sub_OpenBilanz',
    livemode: false,
    status: 'active',
    cancel_at_period_end: false,
    items: { has_more: false, data: [] as { price: { id: string }; quantity: number }[] },
    latest_invoice: {
      id: 'in_Test',
      status: 'paid',
      currency: 'eur',
      livemode: false,
      amount_paid: 0,
      subtotal: 0,
      amount_remaining: 0,
    },
  }
  const calls: { url: string; key: string | null; body: string }[] = []
  const config: Sandbox = {
    key: ['rk', 'test', randomBytes(18).toString('hex')].join('_'),
    webhook: 'whsec_' + randomBytes(20).toString('hex'),
    tenants: [],
    prices,
    request: async (input, init) => {
      const url = new URL(String(input))
      if (url.origin !== 'https://api.stripe.com' || init?.redirect !== 'error')
        throw Error('Unerwartetes Ziel')
      const headers = new Headers(init.headers)
      if (headers.get('Authorization') !== 'Bearer ' + config.key) throw Error('Kein Testschlüssel')
      calls.push({ url: url.href, key: headers.get('Idempotency-Key'), body: String(init.body ?? '') })
      if (url.pathname.startsWith('/v1/invoices')) {
        const invoice = {
          ...sub.latest_invoice,
          number: 'TEST-1001',
          created: 1797334110,
          total: sub.latest_invoice.subtotal,
          status_transitions: { paid_at: 1797334110 },
          parent: { type: 'subscription_details', subscription_details: { subscription: sub.id } },
          invoice_pdf: 'https://pay.stripe.com/example',
          lines: { data: [{ pricing: { price_details: { price: prices.Business } } }] },
        }
        return Response.json(url.pathname === '/v1/invoices' ? { data: [invoice] } : invoice)
      }
      if (url.pathname.startsWith('/v1/prices/')) {
        const id = url.pathname.split('/').at(-1)!
        return Response.json({
          id,
          active: true,
          livemode: false,
          currency: 'eur',
          tax_behavior: 'exclusive',
          unit_amount: cents[id],
          billing_scheme: 'per_unit',
          transform_quantity: null,
          recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
        })
      }
      if (url.pathname === '/v1/checkout/sessions' && init.method === 'POST') {
        session.status = 'open'
        const params = init.body as URLSearchParams
        session.client_reference_id = params.get('client_reference_id')!
        session.amount_subtotal = 0
        sub.items.data = []
        for (let i = 0; params.has('line_items[' + i + '][price]'); i++) {
          const id = params.get('line_items[' + i + '][price]')!
          const quantity = Number(params.get('line_items[' + i + '][quantity]'))
          session.amount_subtotal += cents[id] * quantity
          sub.items.data.push({ price: { id }, quantity })
        }
        sub.latest_invoice.subtotal = sub.latest_invoice.amount_paid = session.amount_subtotal
        return Response.json(session)
      }
      if (
        url.pathname === '/v1/checkout/sessions/' + session.id + '/expire' &&
        init.method === 'POST'
      ) {
        session.status = 'expired'
        return Response.json({ ...session, url: null, subscription: null })
      }
      if (
        url.pathname === '/v1/checkout/sessions/' + session.id &&
        url.searchParams.get('expand[]') === 'subscription.latest_invoice'
      ) {
        return Response.json({
          ...session,
          url: session.status === 'open' ? session.url : null,
          subscription: session.status === 'complete' ? sub : null,
        })
      }
      throw Error('Unerwartete API')
    },
  }
  function sign(body: string, stamp = Math.floor(Date.now() / 1000)) {
    const digest = createHmac('sha256', config.webhook)
      .update(stamp + '.' + body)
      .digest('hex')
    return 't=' + stamp + ',v1=' + digest
  }
  return { config, session, sub, sign, calls }
}
