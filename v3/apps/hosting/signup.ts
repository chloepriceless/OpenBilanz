import { z } from 'zod'
import { requireThat, opaque } from './access.ts'
import { hash, token, organization, type Storage } from './storage.ts'
import { availableDomain } from './customer-dns.ts'
import { randomBytes } from 'node:crypto'
import ipaddr from 'ipaddr.js'
import { networks } from './network.ts'

export type Signup = {
  id: string
  name?: string
  ip: string
  created: number
  expires: number
  approved?: boolean
  issued?: string
}
const day = 86400000
const displayName = z
  .string()
  .max(100)
  .refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value))
  .transform((value) => value.trim().replace(/\s+/gu, ' ') || undefined)
const input = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('register'), name: displayName.optional() }),
  z.strictObject({ action: z.literal('request'), name: displayName.optional() }),
  z.strictObject({ action: z.literal('status'), secret: opaque }),
  z.strictObject({ action: z.literal('collect'), secret: opaque }),
])

function quotaNetwork(ip: string) {
  const parsed = ipaddr.process(ip)
  return parsed instanceof ipaddr.IPv6
    ? ipaddr.IPv6.networkAddressFromCIDR(ip + '/64').toString()
    : parsed.toString()
}

function activate(db: Storage, host: string, ip: string) {
  const domain = 'k-' + randomBytes(16).toString('hex') + '.' + host
  requireThat(availableDomain(db, domain), 409)
  const { org, code } = organization(domain, { cents: 0, status: 'active', paidThrough: '' })
  org.network = { revision: 1, rules: networks.parse([ip]) }
  db.save(org)
  return { domain, code }
}

// Called inside the same transaction as the quota check and one-time pickup.
export function signup(
  db: Storage,
  host: string,
  ip: string,
  body: unknown,
  now = Date.now(),
  direct = false
) {
  const args = input.parse(body)
  db.purgeSignups(now)
  if (args.action === 'request' || args.action === 'register') {
    requireThat(direct || args.action === 'request', 403)
    const recent = db.signups()
    const network = quotaNetwork(ip)
    requireThat(
      recent.length < 200 && recent.filter((r) => quotaNetwork(r.ip) === network).length < 3,
      429
    )
    const secret = token()
    const request: Signup = {
      id: randomBytes(8).toString('hex'),
      name: args.name,
      ip,
      created: now,
      expires: now + 7 * day,
    }
    if (args.action === 'register') {
      const result = activate(db, host, ip)
      // No pickup secret leaves the server. Keep the encrypted registration for rate limits.
      db.storeSignup(hash(secret), { ...request, issued: result.domain })
      return result
    }
    db.storeSignup(hash(secret), request)
    return { id: request.id, secret, expires: request.expires }
  }
  const digest = hash(args.secret)
  const request = db.signup(digest)
  requireThat(request && !request.issued && request.ip === ip && request.expires > now, 404)
  const approved = direct || !!request.approved
  if (args.action === 'status') return { approved, expires: request.expires }
  if (!approved) return { pending: true }
  const result = activate(db, host, ip)
  db.removeSignup(digest)
  if (direct) db.storeSignup(hash(token()), { ...request, name: undefined, issued: result.domain })
  return result
}

export function reviewSignups(db: Storage, body: unknown, now = Date.now()) {
  const args = z
    .union([
      z.strictObject({}),
      z.strictObject({ id: z.string().regex(/^[a-f0-9]{16}$/), approve: z.boolean() }),
    ])
    .parse(body)
  db.purgeSignups(now)
  if ('id' in args) {
    const row = db.findSignup(args.id)
    requireThat(row && !row.item.issued, 409)
    if (args.approve) {
      requireThat(!row.item.approved, 409)
      db.storeSignup(row.digest, { ...row.item, approved: true })
    } else db.removeSignup(row.digest)
  }
  return db.signups().filter((r) => !r.issued)
}
