import { manageInbox } from './intake.ts'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { availableDomain, records } from './customer-dns.ts'
import { networks } from './network.ts'
import type { Account, Org, Storage } from './storage.ts'
import { issue, organization, hash } from './storage.ts'
import {
  includedUsers,
  soloSeats,
  seatLimit,
  occupiedSeats,
  maxCompanies,
  maxUsers,
  validTariff,
  monthly,
} from '../../packages/vault/tariff.ts'
import { authorizationText, message, policyText } from '../../packages/vault/types.ts'
import { signature, signed, type Access, requireThat, Failure, opaque } from './access.ts'
import type { Pointer } from '../../packages/vault/types.ts'

const tierName = z.enum(['Solo', 'Business', 'Professional'])
const userCount = z.number().int().min(1).max(maxUsers)
export const tariff = z.strictObject({
  tier: tierName,
  users: userCount,
  companies: z.number().int().min(1).max(maxCompanies).optional(),
})
const request = z.union([
  z.strictObject({ tier: z.literal('cancel') }),
  tariff
    .extend({ users: userCount.optional() })
    .transform((t) => ({ ...t, users: t.users ?? includedUsers[t.tier] }))
    .refine(validTariff),
])
const planFields = z.strictObject({
  cents: z.number().int().min(0).max(10000000),
  status: z.enum(['active', 'paused']),
  paidThrough: z.union([z.literal(''), z.iso.date()]),
  tariff: tariff.optional(),
})
const plan = planFields.refine(
  (p) => !p.tariff || (validTariff(p.tariff) && p.cents === monthly(p.tariff))
)
const id = z.uuid()
const seq = z.number().int().positive().max(2147483647)
const cipher = z
  .string()
  .min(40)
  .max(24000000)
  .regex(/^[A-Za-z0-9_-]+$/)
const file = z.strictObject({
  box: id,
  generation: id,
  seq,
  prior: z.union([z.literal(''), opaque]),
  data: cipher,
  refs: z
    .array(opaque)
    .max(5000)
    .refine((rows) => new Set(rows).size === rows.length)
    .optional(),
})
const grant = z.strictObject({
  uid: id,
  access: z.enum(['read', 'draft', 'write']),
  certificate: signature.optional(),
  wrap: cipher.max(160),
  author: opaque.optional(),
})
const domain = z.string().max(253)
const activeTickets = (org: Org) => org.tickets.filter((t) => t.expires > Date.now())

export function provider(
  db: Storage,
  access: Access,
  admin: Org,
  suffix: string,
  op: string,
  input: unknown
) {
  function customer(name: string) {
    const found = db.get(name)
    requireThat(found && name !== admin.domain)
    return found
  }
  switch (op) {
    case 'customers': {
      const names = new Map(
        db
          .signups()
          .filter((r) => r.issued && r.name && r.expires > Date.now())
          .map((r) => [r.issued, r.name])
      )
      return db
        .domains()
        .filter((d) => d !== admin.domain)
        .map((domain) => {
          const org = customer(domain)
          return {
            domain,
            signupName: names.get(domain),
            created: org.created,
            ...org.plan,
            bytes: db.bytes(domain),
            dns: records(domain),
            enrolled: !!org.users[0].credentials.length,
            request: org.request,
            charges: org.charges,
            stripeTest: org.stripeTest?.summary,
          }
        })
    }
    case 'create': {
      const args = z.strictObject({ plan, rules: networks }).parse(input)
      const name = 'k-' + randomBytes(16).toString('hex') + '.' + suffix
      requireThat(availableDomain(db, name), 409)
      const { org, code } = organization(name, args.plan)
      org.network = { revision: 1, rules: args.rules }
      db.save(org)
      return { domain: name, code }
    }
    case 'resolveRequest': {
      const args = z.strictObject({ domain, requested: z.string().datetime() }).parse(input)
      const org = customer(args.domain)
      requireThat(org.request?.requested === args.requested, 409)
      delete org.request
      db.save(org)
      return {}
    }
    case 'billing': {
      const params = z.strictObject({ domain, plan: planFields }).parse(input)
      const org = customer(params.domain)
      // Preserve an agreed rate when only the payment date or access status changes.
      const before = org.plan.tariff,
        after = params.plan.tariff
      const unchanged =
        org.plan.cents === params.plan.cents &&
        before?.tier === after?.tier &&
        before?.users === after?.users &&
        before?.companies === after?.companies
      const next = unchanged ? params.plan : plan.parse(params.plan)
      const seats = seatLimit(next.tariff)
      if (!unchanged && seats !== undefined) requireThat(occupiedSeats(org.users) <= seats, 422)
      org.plan = next
      if (org.plan.status === 'paused') access.expire(org.domain)
      db.save(org)
      return {}
    }
    case 'remove': {
      const args = z.strictObject({ domain, confirm: domain }).parse(input)
      const org = customer(args.domain)
      requireThat(org.domain === args.confirm && org.plan.status === 'paused')
      access.expire(org.domain)
      db.remove(org.domain)
      return {}
    }
    case 'resetOwner': {
      const org = customer(z.strictObject({ domain }).parse(input).domain)
      const code = issue(org.users.find((u) => u.owner)!)
      db.save(org)
      return { domain: org.domain, code }
    }
    case 'tickets':
      return db
        .domains()
        .filter((d) => d !== admin.domain)
        .flatMap((d) => activeTickets(customer(d)))
    case 'closeTicket': {
      const args = z.strictObject({ domain, id }).parse(input)
      const org = customer(args.domain)
      org.tickets = activeTickets(org).filter((t) => t.id !== args.id)
      db.save(org)
      return {}
    }
    default:
      throw new Failure()
  }
}

function allowed(p: Pointer, user: Account) {
  return user.owner || p.grants.some((g) => g.uid === user.uid)
}
export function tenant(
  db: Storage,
  access: Access,
  org: Org,
  user: Account,
  op: string,
  args: unknown
) {
  const name = org.domain
  requireThat(!user.blocked)
  const sharedTeam = org.plan.tariff?.tier !== 'Professional'
  const own = () => requireThat(user.owner)
  const persist = () => db.save(org)
  // Superseded key generations are only older backups. Release them before refusing a save.
  const room = (reserve = 0) => {
    if (db.bytes(name) + reserve <= db.limit) return true
    let released = false
    for (const p of org.files) {
      const floor = db.dropSuperseded(name, p)
      if (floor) {
        p.floor = floor
        released = true
      }
    }
    if (released) persist()
    return db.bytes(name) + reserve <= db.limit
  }
  switch (op) {
    case 'inboxList':
    case 'inboxSetup':
    case 'inboxRead':
    case 'inboxRemove':
    case 'inboxStop':
      own()
      return manageInbox(db, org, op, args)
    case 'subscription':
      own()
      return { plan: org.plan, request: org.request }
    case 'requestTier': {
      own()
      const data = request.parse(args)
      if (data.tier === 'cancel') delete org.request
      else {
        const seats = seatLimit(data)
        if (seats !== undefined) requireThat(occupiedSeats(org.users) <= seats, 422)
        const { tier, ...counts } = data
        org.request = { name: tier, ...counts, requested: new Date().toISOString() }
      }
      persist()
      return { plan: org.plan, request: org.request }
    }
    case 'index':
      return {
        sharedTeam: user.owner ? sharedTeam : undefined,
        soloSeats: user.owner ? soloSeats(org.plan.tariff) : undefined,
        seats: user.owner ? seatLimit(org.plan.tariff) : undefined,
        suggestions: user.owner
          ? (org.suggestions ?? [])
          : (org.suggestions ?? []).filter((r) => r.uid === user.uid),
        files: org.files
          .filter((p) => allowed(p, user))
          .map((p) => ({ ...p, grants: p.grants.filter((g) => user.owner || g.uid === user.uid) })),
        users: user.owner
          ? org.users.map((u) => ({
              uid: u.uid,
              owner: u.owner,
              enrolled: !!u.credentials.length,
              blocked: u.blocked,
            }))
          : [],
        devices: user.credentials.map((c) => ({ id: c.id, created: c.created })),
        tickets: user.owner ? activeTickets(org) : [],
      }
    case 'invite': {
      own()
      const { uid, verifier } = z.strictObject({ uid: id, verifier: opaque }).parse(args)
      const seats = seatLimit(org.plan.tariff)
      if (seats !== undefined) requireThat(occupiedSeats(org.users) < seats, 422)
      requireThat(!org.users.some((u) => u.uid === uid) && org.users.length < maxUsers)
      const member: Account = { uid, verifier, proof: '', credentials: [], owner: false }
      const code = issue(member)
      org.users.push(member)
      persist()
      return { code }
    }
    case 'block':
    case 'resetMember':
    case 'revoke': {
      own()
      const { uid } = z.strictObject({ uid: id }).parse(args)
      const member = org.users.find((u) => u.uid === uid && !u.owner)
      requireThat(member)
      if (op === 'block') {
        org.suggestions = org.suggestions?.filter((r) => r.uid !== uid)
        member.blocked = true
        member.credentials = []
        delete member.invite
        access.expire(name, uid)
        persist()
        return {}
      }
      if (op === 'resetMember') {
        requireThat(!member.blocked)
        const code = issue(member)
        persist()
        return { code }
      }
      requireThat(!org.files.some((f) => f.grants.some((g) => g.uid === uid)), 409)
      org.users = org.users.filter((u) => u !== member)
      persist()
      access.expire(name, uid)
      return {}
    }
    case 'suggest': {
      const data = z
        .strictObject({ id, box: id, generation: id, seq, data: cipher.max(150000) })
        .parse(args)
      const current = org.files.find((f) => f.box === data.box)
      requireThat(current && current.generation === data.generation && current.seq === data.seq, 409)
      requireThat(
        !user.owner &&
          !user.blocked &&
          current.grants.some((g) => g.uid === user.uid && g.access === 'draft')
      )
      const rows = (org.suggestions ??= [])
      requireThat(rows.length < 50 && !rows.some((r) => r.id === data.id), 409)
      rows.push({ ...data, uid: user.uid })
      persist()
      return {}
    }
    case 'discardSuggestion': {
      const input = z.strictObject({ id }).parse(args)
      requireThat(org.suggestions?.some((r) => r.id === input.id && (user.owner || r.uid === user.uid)))
      org.suggestions = org.suggestions?.filter((r) => r.id !== input.id)
      persist()
      return {}
    }
    case 'uploadObjects': {
      const { items, box } = z
        .strictObject({ box: id.optional(), items: z.array(cipher.max(9000000)).min(1).max(64) })
        .parse(args)
      if (!user.owner)
        requireThat(
          org.files.some(
            (f) =>
              f.box === box &&
              f.grants.some((g) => g.uid === user.uid && g.access === 'write' && g.certificate)
          )
        )
      const ids = items.map((data) => db.upload(name, data))
      requireThat(room(), 413)
      return { ids }
    }
    case 'readObjects': {
      const { box, version, refs } = z
        .strictObject({ box: id, version: seq, refs: z.array(opaque).min(1).max(64) })
        .parse(args)
      const current = org.files.find((f) => f.box === box)
      requireThat(current && allowed(current, user) && (user.owner || version === current.seq))
      const data: string[] = []
      let size = 0
      for (const ref of refs) {
        requireThat(db.linked(name, box, version, ref))
        const body = db.object(name, ref)
        requireThat(body, 404)
        if (size + body.length > 14000000) break
        size += body.length
        data.push(body)
      }
      return { data }
    }
    case 'uploadObject': {
      own()
      const { data } = z.strictObject({ data: cipher.max(9000000) }).parse(args)
      const id = db.upload(name, data)
      requireThat(room(), 413)
      return { id }
    }
    case 'readObject': {
      const { box, version, ref } = z.strictObject({ box: id, version: seq, ref: opaque }).parse(args)
      const current = org.files.find((f) => f.box === box)
      requireThat(current && allowed(current, user) && (user.owner || version === current.seq))
      requireThat(db.linked(name, box, version, ref))
      const data = db.object(name, ref)
      requireThat(data, 404)
      return { data }
    }
    case 'read': {
      const { box, version } = z.strictObject({ box: id, version: seq.optional() }).parse(args)
      const p = org.files.find((f) => f.box === box)
      requireThat(p && allowed(p, user) && (version === undefined || user.owner || version === p.seq))
      const result = db.read(name, box, version ?? p.seq)
      requireThat(result, 404)
      return result
    }
    case 'write': {
      const {
        snapshot: s,
        source,
        consume,
        grants,
        sig,
      } = z
        .strictObject({
          snapshot: file,
          source: z.strictObject({ box: id, seq, digest: opaque }).optional(),
          sig: signature,
          consume: id.optional(),
          grants: z.array(grant).max(99).optional(),
        })
        .parse(args)
      const p = org.files.find((f) => f.box === s.box)
      if (!user.owner) requireThat(p && !source && !consume && !grants)
      if (consume) {
        requireThat(
          p &&
            !grants &&
            org.suggestions?.some(
              (r) => r.id === consume && r.box === p.box && r.generation === p.generation
            ),
          409
        )
        org.suggestions = org.suggestions?.filter((r) => r.id !== consume)
      }
      if (source)
        requireThat(
          !p &&
            !org.files.some((x) => x.fromBox === source.box) &&
            org.files.some(
              (x) => x.box === source.box && x.seq === source.seq && x.digest === source.digest
            ),
          409
        )
      requireThat(user.verifier)
      requireThat(s.seq === (p?.seq ?? 0) + 1 && s.prior === (p?.digest ?? ''), 409)
      const activeTeam = org.users.filter((u) => !u.owner && !u.blocked)
      if (sharedTeam && (!p || grants)) {
        const fullAccess =
          (grants?.length ?? 0) === activeTeam.length && !grants?.some((g) => g.access !== 'write')
        // Revocation must also work during a tariff change, without expanding legacy permissions.
        const retained = p?.grants.filter((g) => activeTeam.some((u) => u.uid === g.uid))
        const revokeOnly =
          p &&
          retained &&
          retained.length < p.grants.length &&
          grants?.length === retained.length &&
          retained.every((old) => grants.some((g) => g.uid === old.uid && g.access === old.access))
        requireThat(fullAccess || revokeOnly, 409)
      }
      if (grants) {
        own()
        requireThat(
          (p ? s.generation !== p.generation : sharedTeam) &&
            new Set(grants.map((g) => g.uid)).size === grants.length
        )
        const policy = hash(policyText(grants))
        for (const g of grants) {
          const member = activeTeam.find((u) => u.uid === g.uid)
          requireThat(g.author === user.verifier && member)
          if (g.access === 'write') {
            requireThat(
              member.verifier &&
                g.certificate &&
                signed(
                  user.verifier,
                  authorizationText(name, s, policy, g.uid, member.verifier),
                  g.certificate
                )
            )
          } else requireThat(!g.certificate)
        }
        org.suggestions = org.suggestions?.filter((r) => r.box !== s.box)
      } else requireThat(!p || s.generation === p.generation)
      requireThat(
        !(grants ?? p?.grants ?? []).some((g) => org.users.some((u) => u.uid === g.uid && u.blocked)),
        409
      )
      requireThat(p || org.files.length < 200)
      const next: Pointer = {
        fromBox: source?.box ?? p?.fromBox,
        box: s.box,
        generation: s.generation,
        seq: s.seq,
        prior: s.prior,
        digest: hash(s.data),
        grants: grants ?? p?.grants ?? [],
      }
      if (p?.floor) next.floor = p.floor
      next.signature = sig
      next.policy = hash(policyText(next.grants))
      if (!user.owner) {
        const author = org.users.find((u) => u.owner)?.verifier
        const grant = p?.grants.find((g) => g.uid === user.uid && g.access === 'write')
        requireThat(
          author &&
            grant?.certificate &&
            grant.author === author &&
            p?.policy === next.policy &&
            signed(
              author,
              authorizationText(name, next, next.policy, user.uid, user.verifier),
              grant.certificate
            )
        )
        next.writer = { uid: user.uid, verifier: user.verifier, certificate: grant.certificate }
      }
      requireThat(signed(user.verifier, message(name, next), sig))
      if (p?.signature) {
        const { grants: _, history = [], floor: __, ...link } = p
        next.history = [...history.slice(-127), link]
      }
      org.files = org.files.filter((f) => f !== p).concat(next)
      db.put(name, s)
      const reserve =
        grants && p && p.grants.some((g) => !grants.some((x) => x.uid === g.uid))
          ? 0
          : db.rotationSpace(name, org.files)
      requireThat(room(reserve), 413)
      persist()
      return { digest: next.digest }
    }
    case 'rotationReserve': {
      // Checked before a key rotation, so a removal never stops halfway for lack of space.
      own()
      const { boxes } = z.strictObject({ boxes: z.array(id).max(200) }).parse(args)
      const free =
        db.limit -
        db.bytes(name) +
        org.files.reduce((total, p) => total + db.supersededBytes(name, p), 0)
      const need = Math.max(
        0,
        ...org.files.filter((p) => boxes.includes(p.box)).map((p) => db.rotationSize(name, p))
      )
      requireThat(need + 65536 <= free, 413)
      return {}
    }
    case 'report': {
      own()
      const ticket = z
        .strictObject({ id, cipher: z.string().regex(/^[A-Za-z0-9_.-]{60,100000}$/) })
        .parse(args)
      org.tickets = activeTickets(org)
      requireThat(org.tickets.length < 10 && !org.tickets.some((t) => t.id === ticket.id))
      org.tickets.push({ ...ticket, org: name, expires: Date.now() + 7 * 86400000 })
      persist()
      return {}
    }
    case 'withdraw': {
      own()
      const argsId = z.strictObject({ id }).parse(args).id
      org.tickets = activeTickets(org).filter((t) => t.id !== argsId)
      persist()
      return {}
    }
    default:
      throw new Failure()
  }
}
