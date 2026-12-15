import { z } from 'zod'
import { requireThat, opaque } from './access.ts'
import { hash, token, organization, type Storage } from './storage.ts'
import { availableDomain } from './customer-dns.ts'
import { randomBytes } from 'node:crypto'
import { networks } from './network.ts'

export type Signup = {
  id: string
  name?: string
  ip: string
  created: number
  expires: number
  approved?: boolean
}
const day = 86400000
const displayName = z
  .string()
  .max(100)
  .refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value))
  .transform((value) => value.trim().replace(/\s+/gu, ' ') || undefined)
const input = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('request'), name: displayName.optional() }),
  z.strictObject({ action: z.literal('status'), secret: opaque }),
  z.strictObject({ action: z.literal('collect'), secret: opaque }),
])

// No public access to the provider account or tenant API. Only a one-time digest is persisted.
export function signup(db: Storage, host: string, ip: string, body: unknown, now = Date.now()) {
  const args = input.parse(body)
  db.purgeSignups(now)
  if (args.action === 'request') {
    const pending = db.signups()
    requireThat(pending.length < 200 && pending.filter((r) => r.ip === ip).length < 3, 429)
    const secret = token()
    const request: Signup = {
      id: randomBytes(8).toString('hex'),
      name: args.name,
      ip,
      created: now,
      expires: now + 7 * day,
    }
    db.storeSignup(hash(secret), request)
    return { id: request.id, secret, expires: request.expires }
  }
  const digest = hash(args.secret)
  const request = db.signup(digest)
  requireThat(request && request.ip === ip && request.expires > now, 404)
  // Checking approval must never issue an owner code or consume the registration.
  if (args.action === 'status') return { approved: !!request.approved, expires: request.expires }
  if (!request.approved) return { pending: true }
  const domain = 'k-' + randomBytes(16).toString('hex') + '.' + host
  requireThat(availableDomain(db, domain), 409)
  const { org, code } = organization(domain, { cents: 0, status: 'active', paidThrough: '' })
  org.network = { revision: 1, rules: networks.parse([ip]) }
  db.save(org)
  db.removeSignup(digest)
  return { domain, code }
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
    requireThat(row, 409)
    if (args.approve) {
      requireThat(!row.item.approved, 409)
      db.storeSignup(row.digest, { ...row.item, approved: true })
    } else db.removeSignup(row.digest)
  }
  return db.signups()
}
