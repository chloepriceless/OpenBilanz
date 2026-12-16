import { randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, afterEach } from 'vitest'
import { provisionCatalog } from '../apps/hosting/stripe-sandbox.ts'
import { mockStripe } from './stripe-fixture.ts'
import { Storage, organization } from '../apps/hosting/storage.ts'
import { StripeSandbox, readSandbox } from '../apps/hosting/stripe.ts'
import { hosting } from '../apps/hosting/server.ts'
import { provider } from '../apps/hosting/routes.ts'
import { Access } from '../apps/hosting/access.ts'

const domain = 'k-' + '1'.repeat(32) + '.kunden.example'
const signup = 'anmelden.kunden.example'
const landing = 'https://' + signup + '/_stripe/return'
const edge = { portal: 'portal.example', adminIP: '192.0.2.3', proxyIP: '127.0.0.1' }
const tariff = { tier: 'Professional', users: 5, companies: 4 } as const
const dbs: Storage[] = []
afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})
function setup() {
  const db = new Storage(':memory:', randomBytes(32))
  dbs.push(db)
  const org = organization(domain, { cents: 0, status: 'active', paidThrough: '' }).org
  org.request = { name: 'Solo', users: 2, requested: new Date().toISOString() }
  db.save(org)
  const stripe = mockStripe()
  stripe.config.tenants.push(domain)
  const service = new StripeSandbox(db, stripe.config, landing)
  return { ...stripe, db, org, service }
}

it('isolates the opt-in configuration and refuses live keys, wildcard hosts and reused prices', () => {
  const { config } = setup()
  const dir = mkdtempSync(join(tmpdir(), 'ob-stripe-'))
  const file = join(dir, 'stripe-test.json')
  try {
    expect(readSandbox(file)).toBeUndefined()
    writeFileSync(file, JSON.stringify(config))
    expect(readSandbox(file)?.tenants).toEqual([domain])
    for (const change of [
      { tenants: ['*'] },
      { key: config.key.replace('test', 'live') },
      { webhook: '' },
      { prices: { ...config.prices, Solo: config.prices.Business } },
    ]) {
      writeFileSync(file, JSON.stringify({ ...config, ...change }))
      expect(() => readSandbox(file)).toThrow('Stripe-Testkonfiguration ungültig')
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})

it('preserves the reference across timeouts and restarts without changing a concurrent contract', async () => {
  const { service, db, config, calls, session } = setup()
  await expect(service.run('other.example', tariff)).rejects.toMatchObject({ status: 403 })
  await expect(service.run(domain, { tier: 'Solo', users: 3 })).rejects.toMatchObject({ status: 400 })
  expect(calls).toHaveLength(0)
  const original = config.request!
  config.request = async (input, init) => {
    const response = await original(input, init)
    if (init?.method === 'POST') throw Error('timeout after sending')
    return response
  }
  const first = service.run(domain, tariff)
  await expect(service.run(domain, tariff)).rejects.toMatchObject({ status: 409 })
  await expect(first).rejects.toMatchObject({ status: 502 })
  const retry = new StripeSandbox(db, config, landing)
  config.request = async (input, init) => {
    if (init?.method === 'POST') {
      const latest = db.get(domain)!
      latest.plan.cents = 1234
      db.save(latest)
    }
    return original(input, init)
  }
  expect((await retry.run(domain, tariff)).url).toBe(session.url)
  await expect(retry.run(domain, { tier: 'Business', users: 3 })).rejects.toMatchObject({ status: 409 })
  expect((await retry.run(domain, tariff)).url).toBe(session.url)
  const posts = calls.filter((c) => c.body)
  expect(posts).toHaveLength(2)
  expect(posts[0]).toEqual(posts[1])
  expect(posts[0].key).toBe(db.get(domain)?.stripeTest?.reference)
  expect(db.get(domain)?.plan.cents).toBe(1234)
  expect(JSON.stringify(db.get(domain))).not.toContain(session.url)
  expect(JSON.stringify(calls)).not.toContain(domain)
  expect(session.amount_subtotal).toBe(4996)
  const fields = new URLSearchParams(posts[0].body)
  expect(fields.get('success_url')).toBe(landing)
  expect(fields.get('cancel_url')).toBe(landing)
  expect(fields.get('managed_payments[enabled]')).toBe('true')
})

it('checks raw, signed test events on the public signup host, deduplicates and reconciles out of order', async () => {
  const { service, db, org, config, session, sub, sign, calls } = setup()
  const app = await hosting({
    db,
    host: 'kunden.example',
    registration: 'direct',
    edge,
    sandbox: config,
  })
  const admin = organization(edge.portal, org.plan).org
  db.save(admin)
  const send = (body: string, sig = sign(body), host = signup) =>
    app.inject({
      method: 'POST',
      url: '/_stripe/webhook',
      headers: {
        host,
        'content-type': 'application/json; charset=utf-8',
        'stripe-signature': sig,
        'x-openbilanz-ip': '192.0.2.12',
      },
      payload: body,
    })
  const event = (id: string, type: string, obj: object, live = false) =>
    JSON.stringify({ id: 'evt_' + id, type, livemode: live, data: { object: obj } }, null, 2)
  const checkout = event('a', 'checkout.session.completed', { id: session.id })
  try {
    await service.run(domain, tariff)
    session.status = 'complete'
    expect((await send(checkout, sign(checkout), domain)).statusCode).toBe(404)
    expect((await send(checkout, sign(checkout), edge.portal)).statusCode).toBe(404)
    expect((await send(checkout + ' ', sign(checkout))).statusCode).toBe(400)
    expect((await send(checkout, sign(checkout, Math.floor(Date.now() / 1000) - 400))).statusCode).toBe(
      400
    )
    expect((await send(checkout, 't=1,v1=00')).statusCode).toBe(400)
    expect(
      (await send(event('live', 'checkout.session.completed', { id: session.id }, true))).statusCode
    ).toBe(400)
    const before = calls.length
    expect(
      (await send(event('other', 'checkout.session.completed', { id: 'cs_test_other' }))).statusCode
    ).toBe(204)
    expect(calls).toHaveLength(before)
    expect(db.get(domain)?.stripeTest?.summary.status).toBe('open')
    expect((await send(checkout)).statusCode).toBe(204)
    expect((await send(checkout)).statusCode).toBe(204)
    expect(calls).toHaveLength(before + 1)
    const status = () => db.get(domain)?.stripeTest?.summary.status
    expect(status()).toBe('paid')
    sub.status = 'past_due'
    const invoice = { id: 'in_abc', parent: { subscription_details: { subscription: sub.id } } }
    expect((await send(event('b', 'invoice.payment_failed', invoice))).statusCode).toBe(204)
    expect(status()).toBe('overdue')
    await send(event('c', 'invoice.paid', invoice))
    expect(status()).toBe('overdue')
    sub.status = 'active'
    sub.cancel_at_period_end = true
    await send(event('d', 'customer.subscription.updated', { id: sub.id }))
    expect(status()).toBe('canceling')
    sub.status = 'canceled'
    await send(event('e', 'customer.subscription.deleted', { id: sub.id }))
    expect(status()).toBe('ended')
    const persisted = db.get(domain)!
    expect(persisted.plan).toEqual(org.plan)
    expect(persisted.request).toEqual(org.request)
    expect(persisted.charges).toBeUndefined()
    const exposed = JSON.stringify(
      provider(db, new Access(db, edge.portal), admin, 'kunden.example', 'customers', {})
    )
    expect(exposed).toContain('"ended"')
    for (const value of [session.client_reference_id, session.id, sub.id, config.key, config.webhook])
      expect(exposed).not.toContain(value)
    db.verify()
  } finally {
    await app.close()
  }
})

it('counts only invalid signatures globally so forged webhooks cannot block real events', async () => {
  const { service, db, config, session, sign } = setup()
  const app = await hosting({
    db,
    host: 'kunden.example',
    registration: 'direct',
    edge,
    sandbox: config,
  })
  const send = (body: string, sig: string, n: number) =>
    app.inject({
      method: 'POST',
      url: '/_stripe/webhook',
      headers: {
        host: signup,
        'content-type': 'application/json',
        'stripe-signature': sig,
        'x-openbilanz-ip': '198.51.100.' + (n % 250),
      },
      payload: body,
    })
  const body = JSON.stringify({
    id: 'evt_real',
    type: 'checkout.session.completed',
    livemode: false,
    data: { object: { id: session.id } },
  })
  try {
    await service.run(domain, tariff)
    session.status = 'complete'
    const codes = new Set<number>()
    for (let n = 0; n < 650; n++) codes.add((await send(body, 't=1,v1=00', n)).statusCode)
    expect([...codes].sort()).toEqual([400, 429])
    expect((await send(body, sign(body), 7)).statusCode).toBe(204)
    expect(db.get(domain)?.stripeTest?.summary.status).toBe('paid')
  } finally {
    await app.close()
  }
})
it('requires matching test session, subscription lines, invoice and managed payments', async () => {
  const { service, db, session, sub } = setup()
  await service.run(domain, tariff)
  session.status = 'complete'
  const changes = [
    () => {
      session.livemode = true
    },
    () => {
      session.managed_payments.enabled = false
    },
    () => {
      session.client_reference_id = crypto.randomUUID()
    },
    () => {
      session.amount_subtotal++
    },
    () => {
      sub.items.data[0].quantity++
    },
    () => {
      sub.latest_invoice.amount_paid = 0
    },
    () => {
      sub.latest_invoice.subtotal++
    },
    () => {
      sub.latest_invoice.livemode = true
    },
  ]
  for (const change of changes) {
    const old = structuredClone({ session, sub })
    change()
    await expect(service.run(domain)).rejects.toMatchObject({ status: 502 })
    expect(db.get(domain)?.stripeTest?.summary.status).toBe('open')
    Object.assign(session, old.session)
    Object.assign(sub, old.sub)
  }
  sub.latest_invoice.status = 'open'
  expect((await service.run(domain)).summary.status).toBe('processing')
  sub.latest_invoice.status = 'paid'
  expect((await service.run(domain)).summary.status).toBe('paid')
})

it('creates only missing test products with exact cents and verifies the price catalogue on re-run', async () => {
  const { config } = setup()
  const products = new Map<string, object>()
  let created = 0
  const request: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname
    if (path.startsWith('/v1/prices/')) return config.request!(input, init)
    const id = path.split('/').at(-1)!
    if (init?.method !== 'POST') {
      return products.has(id) ? Response.json(products.get(id)) : new Response(null, { status: 404 })
    }
    expect(path).toBe('/v1/products')
    const fields = init.body as URLSearchParams
    const product = fields.get('id')!
    expect(new Headers(init.headers).get('idempotency-key')).toBe(product)
    expect(fields.get('default_price_data[recurring][interval]')).toBe('month')
    expect(fields.get('default_price_data[tax_behavior]')).toBe('exclusive')
    expect(fields.get('default_price_data[currency]')).toBe('eur')
    const [, code, amount] = product.split('_')
    expect(fields.get('default_price_data[unit_amount]')).toBe(amount)
    const result = {
      id: product,
      default_price: config.prices[code as keyof typeof config.prices],
      active: true,
      livemode: false,
      tax_code: fields.get('tax_code'),
    }
    products.set(product, result)
    created++
    return Response.json(result)
  }
  const code = 'txcd_00000000'
  await expect(provisionCatalog(code, config.key.replace('test', 'live'), request)).rejects.toThrow()
  await expect(provisionCatalog('', config.key, request)).rejects.toThrow()
  expect(created).toBe(0)
  expect(await provisionCatalog(code, config.key, request)).toEqual(config.prices)
  expect(await provisionCatalog(code, config.key, request)).toEqual(config.prices)
  expect(created).toBe(7)
})

it('expires only the confirmed open checkout and permits another tariff afterwards', async () => {
  const { service, session, db } = setup()
  const open = await service.run(domain, tariff)
  const old = db.get(domain)!.stripeTest!.reference
  await expect(
    service.run(domain, undefined, undefined, open.summary.checked - 1)
  ).rejects.toMatchObject({ status: 409 })
  expect(session.status).toBe('open')
  const closed = await service.run(domain, undefined, undefined, open.summary.checked)
  expect(closed.summary.status).toBe('expired')
  expect(closed.url).toBeUndefined()
  const next = await service.run(domain, { tier: 'Solo', users: 2 })
  expect(next.summary.status).toBe('open')
  expect(session.amount_subtotal).toBe(1298)
  expect(db.get(domain)?.stripeTest?.reference).not.toBe(old)
})

it('releases a checkout stuck in preparation after a definitive refusal or once it has lapsed', async () => {
  const { service, db, config } = setup()
  const original = config.request!
  config.request = async (input, init) =>
    init?.method === 'POST'
      ? new Response('{"error":{"type":"invalid_request_error"}}', { status: 400 })
      : original(input, init)
  await expect(service.run(domain, tariff)).rejects.toMatchObject({ status: 502 })
  expect(db.get(domain)?.stripeTest?.summary.status).toBe('expired')
  const refused = db.get(domain)!.stripeTest!.reference
  config.request = async (input, init) => {
    if (init?.method === 'POST') throw Error('timeout after sending')
    return original(input, init)
  }
  await expect(service.run(domain, { tier: 'Solo', users: 2 })).rejects.toMatchObject({
    status: 502,
  })
  const pending = db.get(domain)!.stripeTest!
  expect(pending.reference).not.toBe(refused)
  expect(pending.summary.status).toBe('preparing')
  await expect(service.run(domain, tariff)).rejects.toMatchObject({ status: 409 })
  const org = db.get(domain)!
  org.stripeTest!.started = Date.now() - 26 * 3600000
  db.save(org)
  config.request = original
  expect((await service.run(domain)).summary.status).toBe('expired')
  const next = await service.run(domain, tariff)
  expect(next.summary.status).toBe('open')
  expect(db.get(domain)?.stripeTest?.reference).not.toBe(pending.reference)
})
it('keeps webhook and return routes off when the sandbox is not configured', async () => {
  const { db } = setup()
  const app = await hosting({ db, host: 'kunden.example', registration: 'direct', edge })
  try {
    const headers = { host: signup, 'x-openbilanz-ip': '192.0.2.12' }
    expect((await app.inject({ url: '/_stripe/return', headers })).statusCode).toBe(404)
    expect(
      (await app.inject({ method: 'POST', url: '/_stripe/webhook', headers, payload: {} })).statusCode
    ).toBe(404)
  } finally {
    await app.close()
  }
})

it('shares only a specifically authorized paid invoice without opening its subscription', async () => {
  const { config, service, sub, calls } = setup()
  const grant = { domain, invoice: sub.latest_invoice.id, subscription: sub.id }
  config.sharedInvoices = [{ ...grant, domain: 'other.example' }]
  expect(await service.invoices(domain)).toEqual([])
  expect(calls).toHaveLength(0)
  config.sharedInvoices = [grant]
  const shared = await service.invoices(domain)
  expect(shared).toHaveLength(1)
  expect(shared[0]).toMatchObject({
    number: 'TEST-1001',
    tier: 'Business',
    shared: true,
    pdf: 'https://pay.stripe.com/example',
  })
  expect(calls[0].url).toBe('https://api.stripe.com/v1/invoices/in_Test')
  await expect(service.invoices('other.example')).rejects.toMatchObject({ status: 403 })
  config.sharedInvoices = [{ ...grant, invoice: 'in_Other' }]
  await expect(service.invoices(domain)).rejects.toMatchObject({ status: 502 })
  config.sharedInvoices = [{ ...grant, subscription: 'sub_Other' }]
  await expect(service.invoices(domain)).rejects.toMatchObject({ status: 502 })
  config.sharedInvoices = [grant]
  sub.latest_invoice.status = 'open'
  await expect(service.invoices(domain)).rejects.toMatchObject({ status: 502 })
})
it('queues one login-protected link per paid test invoice, only after confirmation', async () => {
  const { MailQueue, mailAction, requestAddress } = await import('../apps/hosting/owner-mail.ts')
  const { db, org, service, session, sub } = setup()
  requestAddress(org, 'owner@example.org')
  db.save(org)
  const messages: string[] = []
  const queue = new MailQueue(db, async (m) => {
    messages.push(m.text)
  })
  await queue.deliver(domain)
  const code = messages[0].match(/\n(\d{8})\n/)![1]
  const confirm = { action: 'confirm', invoices: true, code }
  expect(messages[0]).not.toContain(org.users[0].invite!.digest)
  expect(mailAction(db, db.get(domain)!, { ...confirm, code: '00000000' }, true).invalid).toBe(true)
  expect(mailAction(db, db.get(domain)!, confirm, true).confirmed).toBe(true)
  expect(() => mailAction(db, db.get(domain)!, confirm, true)).toThrow()
  await service.run(domain, tariff)
  session.status = 'complete'
  await service.run(domain)
  await Promise.all([queue.deliver(domain), queue.deliver(domain)])
  expect(messages).toHaveLength(2)
  expect(messages[1]).toContain('https://' + domain + '/#abrechnung')
  expect(messages[1]).not.toMatch(/stripe.com|4996|@|\.pdf/)
  await service.run(domain)
  await queue.deliver(domain)
  expect(messages).toHaveLength(2)
  sub.latest_invoice.id = 'in_renewal'
  await service.run(domain)
  await queue.deliver(domain)
  expect(messages).toHaveLength(3)
  mailAction(db, db.get(domain)!, { action: 'invoices', enabled: false }, true)
  sub.latest_invoice.id = 'in_after'
  await service.run(domain)
  await queue.deliver(domain)
  expect(messages).toHaveLength(3)
  mailAction(db, db.get(domain)!, { action: 'remove' }, false)
  expect(db.get(domain)?.mail).toBeUndefined()
})

it('limits verification attempts and keeps SMTP errors from affecting registration', async () => {
  const { MailQueue, mailAction, requestAddress } = await import('../apps/hosting/owner-mail.ts')
  const { db, org } = setup()
  requestAddress(org, 'test@example.org')
  db.save(org)
  const queue = new MailQueue(db, async () => {
    throw Error('offline')
  })
  await queue.deliver(domain)
  expect(db.get(domain)?.mail?.pending?.attempts).toBe(1)
  for (let i = 0; i < 5; i++)
    mailAction(db, db.get(domain)!, { action: 'confirm', code: '00000000', invoices: true }, true)
  expect(() =>
    mailAction(
      db,
      db.get(domain)!,
      { action: 'confirm', code: org.mail!.pending!.code, invoices: true },
      true
    )
  ).toThrow()
  expect(() =>
    mailAction(db, db.get(domain)!, { action: 'request', address: 'test@example.org' }, false)
  ).toThrow()
})

it('allows a new login link after delivery retries have been exhausted', async () => {
  const { MailQueue, mailAction } = await import('../apps/hosting/owner-mail.ts')
  const { db, org } = setup()
  org.mail = { address: 'test@example.org', confirmed: true, invoices: true, lastRequest: 0 }
  const login = { action: 'login' }
  mailAction(db, org, login, true)
  const queue = new MailQueue(db, async () => {
    throw Error('offline')
  })
  for (let i = 0; i < 4; i++) {
    const current = db.get(domain)!
    current.mail!.pending!.next = 0
    current.mail!.lastRequest = 0
    db.save(current)
    expect(() => mailAction(db, current, login, true)).toThrow()
    await queue.deliver(domain)
  }
  expect(mailAction(db, db.get(domain)!, login, true)).toMatchObject({ pending: true, failed: false })
})
