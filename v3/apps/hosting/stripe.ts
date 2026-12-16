import { queueInvoice } from './owner-mail.ts'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { z } from 'zod'
import { StripeRejected, checkoutUrl, createSession, stripeHeaders, testKey } from './stripe-api.ts'
import { type Storage } from './storage.ts'
import { Failure, requireThat } from './access.ts'
import { monthly, priceLines, validTariff, type Tariff } from '../../packages/vault/tariff.ts'
import type { StripeTestStatus, TestInvoice } from '../../packages/vault/types.ts'

const price = z.string().regex(/^price_[a-zA-Z0-9]+$/)
const settings = z.strictObject({
  key: testKey,
  sharedInvoices: z
    .array(
      z.strictObject({
        domain: z.hostname(),
        invoice: z.string().regex(/^in_[A-Za-z0-9]+$/),
        subscription: z.string().regex(/^sub_[A-Za-z0-9]+$/),
      })
    )
    .max(25)
    .optional(),
  webhook: z.string().regex(/^whsec_[A-Za-z0-9]{16,}$/),
  tenants: z.array(z.hostname()).min(1).max(100),
  prices: z
    .strictObject({
      Solo: price,
      SoloUser: price,
      Business: price,
      BusinessUser: price,
      Professional: price,
      ProfessionalUser: price,
      ProfessionalCompany: price,
    })
    .refine((p) => new Set(Object.values(p)).size === 7),
})
export type Sandbox = z.infer<typeof settings> & { request?: typeof fetch }
export function readSandbox(path: string): Sandbox | undefined {
  if (!existsSync(path)) return
  try {
    return settings.parse(JSON.parse(readFileSync(path, 'utf8')))
  } catch {
    // Never log a rejected config, including validation input.
    throw Error('Stripe-Testkonfiguration ungültig.')
  }
}
export type Attempt = {
  reference: string
  started: number
  session?: string
  lastInvoice?: string
  subscription?: string
  summary: StripeTestStatus
  events: string[]
}
const sessionId = z.string().regex(/^cs_test_[a-zA-Z0-9]+$/)
const subscriptionId = z.string().regex(/^sub_[a-zA-Z0-9]+$/)
const completeSubscription = z.object({
  id: subscriptionId,
  livemode: z.literal(false),
  status: z.enum([
    'incomplete',
    'incomplete_expired',
    'trialing',
    'active',
    'past_due',
    'canceled',
    'unpaid',
    'paused',
  ]),
  cancel_at_period_end: z.boolean(),
  items: z.object({
    has_more: z.literal(false),
    data: z.array(
      z.object({
        price: z.object({ id: price }),
        quantity: z.int().positive(),
      })
    ),
  }),
  latest_invoice: z
    .object({
      id: z.string().regex(/^in_[a-zA-Z0-9]+$/),
      livemode: z.literal(false),
      currency: z.literal('eur'),
      status: z.string().nullable(),
      subtotal: z.int(),
      amount_remaining: z.int(),
      amount_paid: z.int(),
    })
    .nullable(),
})
const remoteSession = z.object({
  id: sessionId,
  client_reference_id: z.uuid(),
  currency: z.literal('eur'),
  livemode: z.literal(false),
  mode: z.literal('subscription'),
  managed_payments: z.object({ enabled: z.literal(true) }),
  amount_subtotal: z.int(),
  status: z.enum(['open', 'complete', 'expired']),
  subscription: completeSubscription.nullable(),
  url: checkoutUrl.nullable(),
})

function subscriptionStatus(
  attempt: Attempt,
  sub: z.infer<typeof completeSubscription>,
  prices: Sandbox['prices']
): StripeTestStatus['status'] {
  requireThat(!attempt.subscription || attempt.subscription === sub.id, 502)
  const expected = priceLines(attempt.summary.tariff)
  requireThat(
    sub.items.data.length === expected.length &&
      expected.every((line) =>
        sub.items.data.some(
          (item) =>
            item.price.id === prices[line.code as keyof typeof prices] &&
            item.quantity === line.quantity
        )
      ),
    502
  )
  if (sub.status === 'canceled' || sub.status === 'incomplete_expired') return 'ended'
  if (['past_due', 'unpaid', 'paused'].includes(sub.status)) return 'overdue'
  const invoice = sub.latest_invoice
  if (sub.status !== 'active' || !invoice || invoice.status !== 'paid') return 'processing'
  requireThat(
    invoice.subtotal === monthly(attempt.summary.tariff) &&
      invoice.amount_remaining === 0 &&
      invoice.amount_paid >= invoice.subtotal,
    502
  )
  return sub.cancel_at_period_end ? 'canceling' : 'paid'
}

// Authenticate the exact bytes before JSON parsing. Support overlapping signing secrets.
export function stripeEvent(raw: Buffer, signature: unknown, secret: string, now = Date.now()) {
  requireThat(typeof signature === 'string' && signature.length < 2048, 400)
  const parts = signature.split(',').map((p) => p.trim())
  const times = parts.filter((p) => /^t=\d{1,12}$/.test(p))
  requireThat(times.length === 1, 400)
  const stamp = times[0].slice(2)
  requireThat(Math.abs(Math.floor(now / 1000) - Number(stamp)) <= 300, 400)
  const digest = createHmac('sha256', secret)
    .update(stamp + '.')
    .update(raw)
    .digest()
  requireThat(
    parts.some(
      (p) => /^v1=[a-f0-9]{64}$/.test(p) && timingSafeEqual(digest, Buffer.from(p.slice(3), 'hex'))
    ),
    400
  )
  try {
    return z
      .object({
        id: z
          .string()
          .regex(/^evt_[a-zA-Z0-9]+$/)
          .max(150),
        livemode: z.literal(false),
        type: z.string(),
        data: z.object({
          object: z.object({
            id: z.string(),
            subscription: z.unknown().optional(),
            parent: z
              .object({ subscription_details: z.object({ subscription: z.unknown() }).nullish() })
              .nullish(),
          }),
        }),
      })
      .parse(JSON.parse(raw.toString('utf8')))
  } catch {
    throw new Failure(400)
  }
}

const supported = new Set([
  'checkout.session.completed',
  'checkout.session.expired',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.payment_action_required',
])
const receipt = z.object({
  id: z.string().regex(/^in_[A-Za-z0-9]+$/),
  livemode: z.literal(false),
  currency: z.literal('eur'),
  number: z.string().max(128).nullable(),
  created: z.int().positive(),
  subtotal: z.int(),
  total: z.int(),
  amount_paid: z.int(),
  status: z.enum(['draft', 'open', 'paid', 'void', 'uncollectible']),
  status_transitions: z.object({ paid_at: z.int().nullable() }),
  parent: z.object({
    type: z.literal('subscription_details'),
    subscription_details: z.object({ subscription: subscriptionId }),
  }),
  lines: z.object({
    data: z.array(
      z.object({
        pricing: z.object({ price_details: z.object({ price: z.string() }).nullish() }).nullish(),
      })
    ),
  }),
  invoice_pdf: z.string().nullable(),
})

// Checkout sessions expire 24 hours after creation. Afterwards no lost session can still be paid.
const abandoned = 25 * 3600000
export class StripeSandbox {
  private busy = new Set<string>()
  constructor(
    private db: Storage,
    private config: Sandbox,
    private landing: string
  ) {}
  enabled(domain: string) {
    return this.config.tenants.includes(domain)
  }
  async invoices(domain: string): Promise<TestInvoice[]> {
    requireThat(this.enabled(domain))
    const { key, request = fetch, prices } = this.config
    const subscription = this.db.get(domain)?.stripeTest?.subscription
    const rows: TestInvoice[] = []
    const seen = new Set<string>()
    async function get(path: string) {
      const res = await request('https://api.stripe.com/v1/invoices' + path, {
        headers: stripeHeaders(key),
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
      })
      requireThat(res.ok, 502)
      return res.json()
    }
    function collect(value: unknown, expected: string, allowedInvoice?: string) {
      const item = receipt.parse(value)
      requireThat(item.parent.subscription_details.subscription === expected, 502)
      // A shared receipt never grants access to the rest of the portal subscription.
      if (allowedInvoice) requireThat(item.id === allowedInvoice && item.status === 'paid', 502)
      if (item.status === 'draft' || !item.number || seen.has(item.id)) return
      seen.add(item.id)
      const tier = (['Solo', 'Business', 'Professional'] as const).find((t) =>
        item.lines.data.some((l) => l.pricing?.price_details?.price === prices[t])
      )
      const pdf = item.invoice_pdf
      if (pdf) requireThat(/^https:\/\/(pay|invoice)\.stripe\.com\//.test(pdf), 502)
      rows.push({
        number: item.number,
        issued: item.created,
        paidAt: item.status_transitions.paid_at ?? undefined,
        subtotal: item.subtotal,
        total: item.total,
        paid: item.amount_paid,
        status: item.status,
        shared: !!allowedInvoice,
        pdf: pdf ?? undefined,
        tier,
      })
    }
    try {
      if (subscription) {
        const list = await get('?subscription=' + subscriptionId.parse(subscription) + '&limit=100')
        for (const row of z.array(z.unknown()).parse(list.data)) collect(row, subscription)
      }
      const shared = this.config.sharedInvoices?.filter((s) => s.domain === domain) ?? []
      await Promise.all(
        shared.map(async (grant) =>
          collect(await get('/' + grant.invoice), grant.subscription, grant.invoice)
        )
      )
      return rows.sort((a, b) => b.issued - a.issued)
    } catch {
      throw new Failure(502)
    }
  }
  async webhook(raw: Buffer, signature: unknown) {
    const event = stripeEvent(raw, signature, this.config.webhook)
    if (!supported.has(event.type)) return
    const obj = event.data.object
    const checkout = event.type.startsWith('checkout.session.')
    const target = event.type.startsWith('invoice.')
      ? (obj.parent?.subscription_details?.subscription ?? obj.subscription)
      : obj.id
    if (typeof target !== 'string') return
    for (const domain of this.config.tenants) {
      const current = this.db.get(domain)?.stripeTest
      if (!current || (checkout ? current.session : current.subscription) !== target) continue
      if (!current.events.includes(event.id)) await this.run(domain, undefined, event.id)
      return
    }
  }
  async run(domain: string, tariff?: Tariff, event?: string, expire?: number) {
    requireThat(this.enabled(domain), 403)
    requireThat(!this.busy.has(domain), event ? 503 : 409)
    this.busy.add(domain)
    try {
      const org = this.db.get(domain)
      requireThat(org, 404)
      let attempt = org.stripeTest
      if (tariff) {
        requireThat(validTariff(tariff), 400)
        const stale =
          attempt &&
          !attempt.session &&
          attempt.summary.status === 'preparing' &&
          Date.now() - attempt.started >= abandoned
        if (!attempt || stale || ['expired', 'ended'].includes(attempt.summary.status)) {
          attempt = {
            reference: randomUUID(),
            started: Date.now(),
            summary: { tariff, status: 'preparing', checked: Date.now() },
            events: [],
          }
          // Persist before the POST so a crash or network retry reuses the same idempotency key.
          org.stripeTest = attempt
          this.db.save(org)
        } else {
          const old = attempt.summary.tariff
          requireThat(
            old.tier === tariff.tier &&
              old.users === tariff.users &&
              old.companies === tariff.companies,
            409
          )
        }
      }
      requireThat(attempt, 409)
      let url: string | undefined
      const { prices, key, request = fetch } = this.config
      // Only merge the sandbox record. Never restore a stale contract, key or vault head after I/O.
      const persist = (a: Attempt) => {
        const current = this.db.get(domain)
        requireThat(current?.stripeTest?.reference === a.reference, 409)
        if (a.lastInvoice && a.lastInvoice !== current.stripeTest.lastInvoice) queueInvoice(current)
        current.stripeTest = a
        this.db.save(current)
      }
      if (!attempt.session && Date.now() - attempt.started >= abandoned) {
        attempt.summary.status = 'expired'
      } else if (!attempt.session) {
        // Stripe can discard an idempotency key after 24 hours. Never blindly retry beyond that.
        requireThat(tariff && Date.now() - attempt.started < 23 * 3600000, 409)
        let result: Awaited<ReturnType<typeof createSession>>
        try {
          result = await createSession(
            attempt.summary.tariff,
            prices,
            key,
            attempt.reference,
            this.landing,
            this.landing,
            request
          )
        } catch (e) {
          if (e instanceof StripeRejected && e.definitive) {
            // A refused request created no session. Release the attempt for a new checkout.
            attempt.summary = { ...attempt.summary, status: 'expired', checked: Date.now() }
            persist(attempt)
          }
          throw e
        }
        attempt.session = result.id
        attempt.summary.status = 'open'
        url = result.url
      } else {
        const path = 'https://api.stripe.com/v1/checkout/sessions/' + sessionId.parse(attempt.session)
        if (expire)
          requireThat(attempt.summary.status === 'open' && attempt.summary.checked === expire, 409)
        const response = await request(
          path + (expire ? '/expire' : '?expand%5B%5D=subscription.latest_invoice'),
          {
            ...(expire ? { method: 'POST', body: new URLSearchParams() } : {}),
            headers: {
              ...stripeHeaders(key),
              ...(expire ? { 'Idempotency-Key': attempt.reference + '-expire' } : {}),
            },
            signal: AbortSignal.timeout(6000),
            redirect: 'error',
          }
        )
        requireThat(response.ok, 502)
        const session = remoteSession.parse(await response.json())
        requireThat(
          session.id === attempt.session &&
            session.client_reference_id === attempt.reference &&
            session.amount_subtotal === monthly(attempt.summary.tariff),
          502
        )
        if (expire) requireThat(session.status === 'expired', 502)
        if (session.status === 'complete') {
          const sub = session.subscription
          requireThat(sub, 502)
          attempt.summary.status = subscriptionStatus(attempt, sub, prices)
          attempt.subscription = sub.id
          if (
            (attempt.summary.status === 'paid' || attempt.summary.status === 'canceling') &&
            sub.latest_invoice
          )
            attempt.lastInvoice = sub.latest_invoice.id
        } else {
          requireThat(!attempt.subscription && !session.subscription, 502)
          attempt.summary.status = session.status
          if (session.status === 'open') {
            requireThat(session.url, 502)
            url = session.url
          }
        }
      }
      if (event) attempt.events = [...attempt.events.slice(-63), event]
      attempt.summary.checked = Date.now()
      persist(attempt)
      return { summary: attempt.summary, url }
    } catch (e) {
      if (e instanceof Failure) throw e
      throw new Failure(502)
    } finally {
      this.busy.delete(domain)
    }
  }
}
