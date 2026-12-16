import { byokWorker, workerPolicy } from '../../packages/reporting/byok.ts'
import { MailQueue, mailAction, requestAddress, address, type SendMail } from './owner-mail.ts'
import { deliver } from './intake.ts'
import { signup, reviewSignups } from './signup.ts'
import { inspectDNS } from './customer-dns.ts'
import { activateAlias, confirmed, requestedAlias } from './aliases.ts'
import { DynamicDNS } from './dyndns.ts'
import { changeRules, clientIP, enforce, type Edge } from './network.ts'
import { securityEvent } from '../security-log.ts'
import Fastify from 'fastify'
import { readFile, readdir } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { z } from 'zod'
import { Access, Failure, opaque, requireThat } from './access.ts'
import { type Storage, issue } from './storage.ts'
import { checkCatalog } from './stripe-api.ts'
import { StripeSandbox, type Sandbox } from './stripe.ts'
import { provider, tenant, tariff } from './routes.ts'
export const desktopOrigin = 'obdesktop://local'
type Options = {
  db: Storage
  host: string
  assets?: string
  supportKey?: string
  testPort?: number
  edge?: Edge
  dns?: DynamicDNS
  registration?: boolean | 'direct'
  sendMail?: SendMail
  sandbox?: Sandbox
  checkAlias?: typeof confirmed
}
export async function hosting({
  db,
  host,
  assets,
  supportKey,
  testPort,
  edge,
  dns = new DynamicDNS(),
  registration = false,
  checkAlias = confirmed,
  sandbox,
  sendMail,
}: Options) {
  const local = host === 'localhost' && !!testPort
  requireThat(local || (!testPort && /^(?:[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.)+[a-z]{2,24}$/.test(host)))
  requireThat(local ? !edge : !!edge && !edge.portal.endsWith('.' + host))
  const signupHost = 'anmelden.' + host
  const admin = edge?.portal ?? 'verwaltung.' + host
  const ipOf = (req: import('fastify').FastifyRequest) =>
    clientIP(edge, req.ip, req.headers['x-openbilanz-ip'])
  const api = Fastify({ logger: false, bodyLimit: 25000000, requestTimeout: 30000 })
  const access = new Access(db, admin)
  const signupAuthority = signupHost + (local ? ':' + testPort : '')
  const stripe = sandbox
    ? new StripeSandbox(
        db,
        sandbox,
        (local ? 'http://' : 'https://') + signupAuthority + '/_stripe/return'
      )
    : undefined
  const queue = sendMail ? new MailQueue(db, sendMail) : undefined
  const sendPending = (domain: string) => {
    void queue?.deliver(domain).catch(() => console.warn('E-Mail-Warteschlange prüfen.'))
  }
  const checked = new WeakMap<import('fastify').FastifyRequest, number>()
  const aliases = new Map<string, string>()
  for (const domain of db.domains()) {
    const item = db.get(domain)?.alias
    if (item?.active && domain !== admin && domain.endsWith('.' + host)) aliases.set(item.name, domain)
  }
  const attempts = new Map<string, number>()
  function throttle(bucket: string, max: number) {
    const n = 1 + (attempts.get(bucket) ?? 0)
    requireThat(n <= max, 429)
    if (!attempts.has(bucket) && attempts.size >= 25000) attempts.delete(attempts.keys().next().value!)
    attempts.set(bucket, n)
  }
  function cleanup() {
    attempts.clear()
    if (registration) db.purgeSignups(Date.now())
    access.prune()
    for (const name of db.domains()) {
      const org = db.get(name)!
      if (org.mail?.challenge && org.mail.challenge.expires + 86400000 < Date.now()) {
        delete org.mail
        db.save(org)
      }
      if (org.mail?.pending) sendPending(name)
      if (org.tickets.some((t) => t.expires <= Date.now())) {
        org.tickets = org.tickets.filter((t) => t.expires > Date.now())
        db.save(org)
      }
    }
  }
  const timer = setInterval(cleanup, 60000)
  timer.unref()
  api.addHook('onClose', async () => {
    clearInterval(timer)
  })
  const audited = new Set([
    'inboxSetup',
    'inboxStop',
    'inboxRemove',
    'deliver',
    'finish',
    'redeem',
    'pair',
    'upgrade',
    'end',
    'endAll',
    'logout',
    'extra',
    'forget',
    'create',
    'reviewSignups',
    'billing',
    'stripeCheckout',
    'stripeRefresh',
    'stripeExpire',
    'remove',
    'resetOwner',
    'closeTicket',
    'invite',
    'resetMember',
    'block',
    'revoke',
    'write',
    'report',
    'withdraw',
    'setNetworks',
    'requestAlias',
    'verifyAlias',
    'removeAlias',
  ])
  api.addHook('onResponse', async (req, reply) => {
    const op = (req.body as { op?: string } | undefined)?.op
    if (reply.statusCode >= 400 || (op && audited.has(op)))
      securityEvent(
        'vault',
        reply.statusCode >= 500 ? 'service-error' : op && audited.has(op) ? op : 'rejected',
        reply.statusCode,
        req.hostname
      )
  })
  api.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Permissions-Policy':
        'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    })
    const origin = (local ? 'http://' : 'https://') + req.headers.host
    const ip = ipOf(req)
    if (req.url.startsWith('/_stripe/')) {
      requireThat(stripe && req.headers.host === signupAuthority, 404)
      if (req.method === 'GET' && req.url === '/_stripe/return') return
      requireThat(
        req.method === 'POST' &&
          req.url === '/_stripe/webhook' &&
          !req.headers.authorization &&
          !req.headers.origin,
        403
      )
      throttle('stripe-hook:' + ip, 120)
      return
    }
    if (registration && req.hostname === signupHost) {
      requireThat(req.headers.host === signupHost + (local ? ':' + testPort : ''), 404)
      if (req.method === 'GET') return
      requireThat(
        req.method === 'POST' &&
          req.url === '/_signup' &&
          req.headers.origin === origin &&
          req.headers['content-type'] === 'application/json' &&
          !req.headers.authorization,
        403
      )
      throttle('signup:' + ip, 15)
      throttle('signup:global', 200)
      return
    }
    const target = aliases.get(req.hostname)
    if (target && edge) {
      // The alias is a landing address only. Never serve JavaScript, API calls,
      // cookies or a WebAuthn ceremony there. Never forward a path or a query.
      requireThat(req.headers.host === req.hostname && req.method === 'GET' && req.url === '/', 404)
      const tenant = db.get(target)
      requireThat(
        tenant &&
          tenant.domain === target &&
          tenant.alias?.active &&
          tenant.alias.name === req.hostname &&
          tenant.plan.status === 'active',
        404
      )
      await enforce(tenant, ip, dns, edge)
      throttle('alias-visit:' + target + ':' + ip, 90)
      requireThat(await checkAlias(tenant.alias, target), 404)
      const latest = db.get(target)
      requireThat(
        latest?.plan.status === 'active' &&
          latest.alias?.active &&
          latest.alias.challenge === tenant.alias.challenge &&
          latest.network?.revision === tenant.network?.revision,
        404
      )
      return reply
        .code(302)
        .header('Location', 'https://' + target + '/#')
        .send()
    }
    requireThat(
      req.headers.host === req.hostname + (local ? ':' + testPort : '') &&
        (req.hostname === admin || req.hostname.endsWith('.' + host)),
      404
    )
    const org = db.get(req.hostname)
    requireThat(org && org.domain === req.hostname, 404)
    await enforce(org, ip, dns, edge)
    const revision = org.network?.revision ?? 0
    const latest = db.get(req.hostname)
    requireThat(latest && (latest.network?.revision ?? 0) === revision)
    checked.set(req, revision)
    if (req.method !== 'GET') {
      const desktop = req.headers.origin === desktopOrigin && req.hostname !== admin
      requireThat(req.headers.origin === origin || desktop)
      if (desktop)
        reply.headers({
          'Access-Control-Allow-Origin': desktopOrigin,
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Allow-Methods': 'POST',
          Vary: 'Origin',
        })
      if (req.method === 'OPTIONS') throttle('preflight:' + req.hostname, 1800)
    }
  })
  api.setErrorHandler((e, _, reply) => {
    const status =
      e instanceof Failure
        ? e.status
        : e instanceof z.ZodError
          ? 400
          : typeof e === 'object' &&
              e &&
              'statusCode' in e &&
              typeof e.statusCode === 'number' &&
              e.statusCode >= 400 &&
              e.statusCode < 500
            ? e.statusCode
            : 500
    reply.code(status).send({ status })
  })
  if (stripe) {
    api.get('/_stripe/return', async (_, reply) =>
      reply
        .type('text/plain; charset=utf-8')
        .send(
          'OpenBilanz · Stripe-Testumgebung\nDu kannst diesen Tab schließen. Prüfe den Teststatus in OpenBilanz unter „Hosting und Tarif“. Der Hostingvertrag bleibt unverändert.'
        )
    )
    // Use a scoped raw parser so normal API requests retain their standard JSON handling.
    api.register(async (hooks) => {
      hooks.removeContentTypeParser('application/json')
      hooks.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_, body, done) =>
        done(null, body)
      )
      hooks.post('/_stripe/webhook', { bodyLimit: 262144 }, async (req, reply) => {
        requireThat(Buffer.isBuffer(req.body), 400)
        try {
          await stripe.webhook(req.body, req.headers['stripe-signature'])
        } catch (e) {
          // Only rejected signatures count globally. Forged traffic must not block real events.
          if (e instanceof Failure && e.status === 400) throttle('stripe-hook-invalid', 600)
          throw e
        }
        return reply.code(204).send()
      })
    })
  }
  api.post('/_signup', { bodyLimit: 1024 }, async (req) => {
    requireThat(registration && req.hostname === signupHost, 404)
    const body = z.record(z.string(), z.unknown()).parse(req.body)
    const { email, ...args } = body
    const to = email === undefined ? undefined : address.parse(email)
    if (to) {
      requireThat(queue && registration === 'direct' && args.action === 'register', 400)
      throttle('signup-email:' + to.toLowerCase(), 1)
    }
    const result = db.atomic(() => {
      const created = signup(db, host, ipOf(req), args, Date.now(), registration === 'direct')
      if (to && 'domain' in created) {
        const org = db.get(created.domain)!
        requestAddress(org, to)
        db.save(org)
      }
      return created
    })
    if (to && 'domain' in result) sendPending(result.domain)
    return result
  })
  api.options('/_vault', async (_, r) => r.code(204).send())
  api.post('/_vault', async (req, reply) => {
    requireThat(req.headers['content-type'] === 'application/json' && !req.url.includes('?'))
    const { op, args } = z
      .strictObject({ op: z.string().max(32), args: z.record(z.string(), z.unknown()) })
      .parse(req.body)
    const org = db.get(req.hostname)
    requireThat(org && checked.get(req) === (org.network?.revision ?? 0))
    const ip = ipOf(req)
    requireThat(org.plan.status === 'active')
    const origin = (local ? 'http://' : 'https://') + req.headers.host
    const desktop = req.headers.origin === desktopOrigin
    if (['begin', 'finish', 'redeem'].includes(op)) {
      throttle('login:' + org.domain + ':' + ip, 40)
      throttle('domain:' + org.domain, 50)
      requireThat(
        Number(req.headers['content-length'] ?? 0) < 64000 && JSON.stringify(args).length < 64000
      )
      if (op === 'redeem') {
        requireThat(desktop)
        return access.redeem(org, opaque.parse(args.secret))
      }
      requireThat(!desktop)
      return op === 'begin' ? access.begin(org, origin, args) : access.finish(org, origin, args)
    }

    const bearer = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1] ?? ''
    if (op === 'deliver' || op === 'checkDelivery') {
      requireThat(!desktop && org.domain !== admin)
      throttle('delivery:' + org.domain + ':' + ip, 90)
      throttle('delivery:' + org.domain, 180)
      return db.atomic(() => deliver(db, org, bearer, args, op === 'checkDelivery'))
    }
    const { s, user } = access.current(org, bearer)
    requireThat(s.desktop === desktop)
    if (!['heartbeat', 'logout', 'end', 'endAll'].includes(op)) throttle('requests:' + org.domain, 1200)
    if (op === 'passkeyWrap') return access.passkeyWrap(org, bearer, args)
    if (op === 'ownerMail') {
      requireThat(user.owner && !desktop && org.domain !== admin)
      if (['request', 'login'].includes(String(args.action))) {
        throttle('mail:' + org.domain, 2)
        throttle('mailglobal', 30)
      }
      const result = db.atomic(() => mailAction(db, org, args, !!queue))
      if (result.pending) sendPending(org.domain)
      return result
    }
    if (op === 'stripeCatalog') {
      requireThat(sandbox && org.domain === admin && user.owner && !desktop)
      throttle('stripe-catalog', 4)
      try {
        await checkCatalog(sandbox.prices, sandbox.key, sandbox.request)
      } catch {
        throw new Failure(502)
      }
      return { ok: true }
    }
    if (op === 'stripeSetup') {
      requireThat(org.domain === admin && user.owner && !desktop)
      return { enabled: !!stripe, portal: stripe?.enabled(admin), summary: org.stripeTest?.summary }
    }
    if (op === 'stripeInvoices') {
      requireThat(stripe && stripe.enabled(org.domain) && user.owner && !desktop)
      throttle('receipts:' + org.domain, 24)
      const invoices = await stripe.invoices(org.domain)
      const current = db.get(org.domain)
      requireThat(
        current &&
          access.current(current, bearer).user.owner &&
          (current.network?.revision ?? 0) === checked.get(req),
        403
      )
      return invoices
    }
    if (op === 'stripeCheckout' || op === 'stripeRefresh' || op === 'stripeExpire') {
      requireThat(stripe && stripe.enabled(org.domain) && !desktop && user.owner)
      throttle('stripe:' + org.domain, 12)
      const selected = op === 'stripeCheckout' ? tariff.parse(args) : undefined
      if (op === 'stripeRefresh') z.strictObject({}).parse(args)
      const expire =
        op === 'stripeExpire'
          ? z.strictObject({ checked: z.int().positive() }).parse(args).checked
          : undefined
      const result = await stripe.run(org.domain, selected, undefined, expire)
      const current = db.get(org.domain)
      requireThat(
        current &&
          access.current(current, bearer).user.owner &&
          (current.network?.revision ?? 0) === checked.get(req),
        403
      )
      return result
    }
    if (op === 'subscription' && stripe?.enabled(org.domain) && org.domain !== admin && !desktop) {
      requireThat(user.owner)
      return {
        plan: org.plan,
        request: org.request,
        sandbox: true,
        stripeTest: org.stripeTest?.summary,
      }
    }
    if (op === 'reviewSignups') {
      requireThat(org.domain === admin && user.owner && !desktop)
      if (registration !== true) return null
      return db.atomic(() => reviewSignups(db, args))
    }
    if (op === 'inspectDNS') {
      requireThat(org.domain === admin && user.owner && !desktop)
      throttle('dns-check:' + org.domain, 30)
      const { domain } = z.strictObject({ domain: z.string().max(253) }).parse(args)
      return inspectDNS(db, domain)
    }
    if (['alias', 'requestAlias', 'verifyAlias', 'removeAlias'].includes(op)) {
      requireThat(org.domain !== admin && user.owner && !desktop && edge)
      if (op === 'alias') return { alias: org.alias ?? null }
      throttle('alias:' + org.domain, 10)
      if (op === 'requestAlias') {
        org.alias = requestedAlias(org, args, host, admin)
        db.save(org)
        return { alias: org.alias }
      }
      const { challenge } = z.strictObject({ challenge: opaque }).parse(args)
      requireThat(org.alias?.challenge === challenge, 409)
      if (op === 'removeAlias') {
        const name = org.alias.name
        delete org.alias
        db.save(org)
        if (aliases.get(name) === org.domain) aliases.delete(name)
        return { alias: null }
      }
      requireThat(await checkAlias(org.alias, org.domain), 422)
      const current = db.get(org.domain)
      requireThat(
        current?.plan.status === 'active' && current.network?.revision === checked.get(req),
        409
      )
      const actor = access.current(current, bearer)
      requireThat(actor.user.owner && !actor.s.desktop)
      activateAlias(db, current, challenge)
      aliases.set(org.alias.name, org.domain)
      return { alias: current.alias }
    }
    if (op === 'networks' || op === 'setNetworks') {
      requireThat(org.domain !== admin && user.owner && !desktop)
      if (op === 'setNetworks') {
        throttle('policy:' + org.domain, 15)
        await changeRules(org, ip, args, dns)
        // DNS can yield. Never save an older copy of the account or journal metadata.
        const current = db.get(req.hostname)
        requireThat(
          current &&
            current.plan.status === 'active' &&
            (current.network?.revision ?? 0) === checked.get(req),
          409
        )
        const actor = access.current(current, bearer)
        requireThat(actor.user.owner && !actor.s.desktop)
        current.network = org.network
        db.save(current)
      }
      return { ip, revision: org.network?.revision ?? 0, rules: org.network?.rules ?? [] }
    }
    if (op === 'upgrade') return access.upgrade(org, user, bearer, args)
    if (op === 'endAll') {
      access.expire(org.domain, user.uid)
      return {}
    }
    if (op === 'end') {
      access.end(s, opaque.parse(args.sid))
      return {}
    }
    if (op === 'logout') {
      access.logout(bearer)
      return {}
    }
    if (op === 'heartbeat') {
      throttle('heartbeat:' + s.sid, 12)
      const head = org.files.find((f) => f.box === args.box)
      if (args.box) requireThat(head && (user.owner || head.grants.some((g) => g.uid === user.uid)))
      const channel =
        user.owner && head ? org.receivers?.find((r) => r.box === head.box)?.channel : undefined
      return {
        remaining: s.expires - Date.now(),
        seq: head?.seq,
        pending: channel ? db.pending(org.domain, channel).length : undefined,
      }
    }
    if (op === 'pair') {
      access.pair(org, s, opaque.parse(args.challenge))
      return {}
    }
    if (op === 'extra' || op === 'forget') {
      requireThat(!desktop)
      const { id, confirm } = z
        .strictObject({ id: z.string().max(2048).optional(), confirm: z.unknown() })
        .parse(args)
      requireThat(op === 'forget' ? id !== undefined : id === undefined, 400)
      // A stolen session alone must not add or remove passkeys.
      const now = await access.confirm(org, origin, user.uid, confirm)
      const actor = access.current(now, bearer)
      requireThat(actor.user.uid === user.uid && !actor.s.desktop)
      if (op === 'extra') {
        const code = issue(actor.user)
        actor.user.invite!.extra = true
        db.save(now)
        return { code }
      }
      requireThat(id !== actor.s.device && actor.user.credentials.some((c) => c.id === id))
      actor.user.credentials = actor.user.credentials.filter((c) => c.id !== id)
      delete actor.user.invite
      db.save(now)
      access.expire(now.domain, user.uid)
      return {}
    }
    if (op === 'devices')
      return {
        sessions: access.devices(s),
        devices: user.credentials.map((c) => ({
          id: c.id,
          created: c.created,
          current: c.id === s.device,
        })),
      }
    if (op === 'supportKey') {
      requireThat(!!supportKey)
      return { key: supportKey }
    }
    if (op === 'write') throttle('write:' + s.domain, 250)
    reply.header('Vary', 'Origin')
    return db.atomic(() =>
      org.domain === admin
        ? provider(db, access, org, host, op, args)
        : tenant(db, access, org, user, op, args)
    )
  })
  if (assets) {
    const mime: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css',
      '.js': 'text/javascript',
      '.png': 'image/png',
      '.gz': 'application/gzip',
      '.webmanifest': 'application/manifest+json',
      '.svg': 'image/svg+xml',
      '.wasm': 'application/wasm',
      '.zip': 'application/zip',
      '.whl': 'application/octet-stream',
      '.metadata': 'application/octet-stream',
      '.json': 'application/json',
      '.ttf': 'font/ttf',
      '.txt': 'text/plain; charset=utf-8',
    }
    for (const name of await readdir(assets, { recursive: true })) {
      const type = mime[extname(name)]
      if (!type || name === 'sw.js') continue
      const path = join(assets, name)
      if (name === 'index.html') {
        const html = (await readFile(path, 'utf8')).replace(
          '<head>',
          '<head><meta name="ob-vault" content="hosted">'
        )
        for (const url of ['/', '/index.html'])
          api.get(url, async (req, r) =>
            r
              .type(type)
              .send(
                registration && req.hostname === signupHost
                  ? html.replace(
                      'name="ob-vault" content="hosted"',
                      registration === 'direct'
                        ? 'name="ob-vault" content="signup" data-direct' + (queue ? ' data-email' : '')
                        : 'name="ob-vault" content="signup"'
                    )
                  : html
              )
          )
      } else
        api.get('/' + name.replaceAll('\\', '/'), async (_, r) => {
          if (byokWorker.test(name.replaceAll('\\', '/')))
            r.header('Content-Security-Policy', workerPolicy)
          return r.type(type).send(await readFile(path))
        })
    }
  }
  return api
}
