import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { networks } from './network.ts'
import type { Account, Org, Storage } from './storage.ts'
import { issue, organization, hash } from './storage.ts'
import { message, policyText } from '../../packages/vault/types.ts'
import { signature, signed, type Access, requireThat, Failure, opaque } from './access.ts'
import type { Pointer } from '../../packages/vault/types.ts'

const plan = z.strictObject({
  cents: z.number().int().min(0).max(10000000),
  status: z.enum(['active', 'paused']),
  paidThrough: z.union([z.literal(''), z.iso.date()]),
})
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
})
const grant = z.strictObject({
  uid: id,
  access: z.literal('read'),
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
    case 'customers':
      return db
        .domains()
        .filter((d) => d !== admin.domain)
        .map((domain) => {
          const org = customer(domain)
          return { domain, created: org.created, ...org.plan, bytes: db.bytes(domain) }
        })
    case 'create': {
      const args = z.strictObject({ plan, rules: networks }).parse(input)
      const name = 'k-' + randomBytes(16).toString('hex') + '.' + suffix
      requireThat(!db.get(name))
      const { org, code } = organization(name, args.plan)
      org.network = { revision: 1, rules: args.rules }
      db.save(org)
      return { domain: name, code }
    }
    case 'billing': {
      const params = z.strictObject({ domain, plan }).parse(input)
      const org = customer(params.domain)
      org.plan = params.plan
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
  const own = () => requireThat(user.owner)
  const persist = () => db.save(org)
  switch (op) {
    case 'index':
      return {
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
      requireThat(!org.users.some((u) => u.uid === uid) && org.users.length < 100)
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
    case 'read': {
      const { box, version } = z.strictObject({ box: id, version: seq.optional() }).parse(args)
      const p = org.files.find((f) => f.box === box)
      requireThat(p && allowed(p, user) && (version === undefined || user.owner || version === p.seq))
      const result = db.read(name, box, version ?? p.seq)
      requireThat(result, 404)
      return result
    }
    case 'write': {
      own()
      const {
        snapshot: s,
        source,
        grants,
        sig,
      } = z
        .strictObject({
          snapshot: file,
          source: z.strictObject({ box: id, seq, digest: opaque }).optional(),
          sig: signature,
          grants: z.array(grant).max(99).optional(),
        })
        .parse(args)
      const p = org.files.find((f) => f.box === s.box)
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
      if (grants) {
        own()
        requireThat(
          p && s.generation !== p.generation && new Set(grants.map((g) => g.uid)).size === grants.length
        )
        for (const g of grants)
          requireThat(
            g.author === user.verifier &&
              org.users.some((u) => !u.owner && !u.blocked && u.uid === g.uid)
          )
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
      next.signature = sig
      next.policy = hash(policyText(next.grants))
      requireThat(signed(user.verifier, message(name, next), sig))
      if (p?.signature) {
        const { grants: _, history = [], ...link } = p
        next.history = [...history.slice(-127), link]
      }
      org.files = org.files.filter((f) => f !== p).concat(next)
      db.put(name, s)
      requireThat(db.bytes(name) <= 1024 ** 3, 413)
      persist()
      return { digest: next.digest }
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
