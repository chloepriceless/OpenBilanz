import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server'
import { z } from 'zod'
import { type Account, type Org, type Storage, hash, token } from './storage.ts'
import { createPublicKey, verify, createHmac, timingSafeEqual } from 'node:crypto'
import { registration, passkeyWrapText } from '../../packages/vault/types.ts'
export const signature = z.string().regex(/^[A-Za-z0-9_-]{86}$/)
export function signed(x: string, message: string, sig: string) {
  return verify(
    null,
    Buffer.from(message),
    createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' }),
    Buffer.from(sig, 'base64url')
  )
}
const mac = (secret: string, value: string) =>
  createHmac('sha256', secret).update(value).digest('base64url')
function legacy(user: Account, value: string, auth?: string) {
  requireThat(
    auth && user.proof && timingSafeEqual(Buffer.from(mac(user.proof, value)), Buffer.from(auth))
  )
}
export class Failure extends Error {
  constructor(readonly status = 403) {
    super('Anfrage abgelehnt.')
  }
}
export function requireThat(value: unknown, status = 403): asserts value {
  if (!value) throw new Failure(status)
}
export const opaque = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
type Session = {
  sid: string
  domain: string
  uid: string
  device: string
  expires: number
  desktop: boolean
  created: number
}
type Ceremony = { domain: string; expires: number; challenge: string; invite?: string }
function lookup(org: Org, invite: string) {
  const user = org.users.find((u) => u.invite?.digest === invite)
  requireThat(user?.invite && user.invite.expires > Date.now())
  return user
}
const duration = 30 * 60_000
const passkeyResponse = z
  .object({
    id: z.string().min(1).max(2048),
    type: z.literal('public-key'),
    rawId: z.string(),
    response: z.record(z.string(), z.unknown()),
    clientExtensionResults: z.strictObject({}),
    authenticatorAttachment: z.string().optional(),
  })
  .strict()
export class Access {
  private challenges = new Map<string, Ceremony>()
  private sessions = new Map<string, Session>()
  private pairs = new Map<string, Session>()
  constructor(
    private db: Storage,
    private provider: string
  ) {}
  prune() {
    for (const records of [this.sessions, this.challenges, this.pairs])
      for (const [id, x] of records) if (x.expires <= Date.now()) records.delete(id)
  }
  expire(domain: string, uid?: string) {
    for (const records of [this.sessions, this.pairs])
      for (const [id, s] of records)
        if (s.domain === domain && (!uid || s.uid === uid)) records.delete(id)
  }
  private session(org: Org, user: Account, device: string, desktop = false, created = Date.now()) {
    const key = token()
    this.sessions.set(hash(key), {
      sid: token(),
      uid: user.uid,
      domain: org.domain,
      device,
      desktop,
      created,
      expires: Math.min(created + 8 * 3600000, Date.now() + duration),
    })
    return {
      uid: user.uid,
      owner: user.owner,
      provider: org.domain === this.provider,
      proof: user.proof ? mac(user.proof, 'session:' + key) : '',
      verifier: user.verifier,
      author: org.users.find((u) => u.owner)?.verifier,
      passkeyWrap:
        desktop || org.domain === this.provider
          ? undefined
          : user.credentials.find((c) => c.id === device)?.passkeyWrap,
      token: key,
    }
  }
  current(org: Org, bearer: string) {
    const s = this.sessions.get(hash(bearer))
    requireThat(
      s &&
        s.domain === org.domain &&
        s.created + 8 * 3600000 > Date.now() &&
        s.expires > Date.now() &&
        org.plan.status === 'active',
      401
    )
    const user = org.users.find((u) => u.uid === s.uid)
    requireThat(user && user.credentials.some((c) => c.id === s.device), 401)
    s.expires = Math.min(s.created + 8 * 3600000, Date.now() + duration)
    return { s, user }
  }
  passkeyWrap(org: Org, bearer: string, input: unknown) {
    const { user, s } = this.current(org, bearer)
    const credential = user.credentials.find((c) => c.id === s.device)
    requireThat(!s.desktop && org.domain !== this.provider && credential && user.verifier)
    // 12-byte IV and an authenticated 43-byte key with a 16-byte tag, base64url without padding.
    const { wrap, sig } = z
      .strictObject({
        wrap: z
          .string()
          .regex(/^[A-Za-z0-9_-]{95}$/)
          .nullable(),
        sig: signature,
      })
      .parse(input)
    requireThat(
      signed(user.verifier, passkeyWrapText(org.domain, user.uid, s.device, bearer, wrap), sig)
    )
    if (wrap === null) delete credential.passkeyWrap
    else credential.passkeyWrap = wrap
    this.db.save(org)
    return {}
  }
  logout(bearer: string) {
    const session = this.sessions.get(hash(bearer))
    if (session) this.end(session, session.sid)
  }
  devices(s: Session) {
    return [...this.sessions.values()]
      .filter((x) => x.domain === s.domain && x.uid === s.uid && x.expires > Date.now())
      .map((x) => ({
        sid: x.sid,
        current: s.sid === x.sid,
        desktop: x.desktop,
        created: x.created,
        expires: x.expires,
      }))
  }
  end(s: Session, sid: string) {
    for (const map of [this.sessions, this.pairs])
      for (const [k, x] of map)
        if (x.sid === sid && x.uid === s.uid && x.domain === s.domain) map.delete(k)
  }
  upgrade(org: Org, user: Account, bearer: string, input: unknown) {
    const { verifier, auth, sig } = z
      .strictObject({ verifier: opaque, auth: opaque, sig: signature })
      .parse(input)
    requireThat(!user.verifier && user.proof)
    const value = registration(org.domain, user.uid, bearer, 'migration', verifier)
    legacy(user, value, auth)
    requireThat(signed(verifier, value, sig))
    user.verifier = verifier
    user.proof = ''
    this.db.save(org)
    return {}
  }
  pair(org: Org, s: Session, challenge: string) {
    requireThat(!s.desktop && org.domain !== this.provider)
    this.pairs.set(org.domain + ':' + challenge, {
      ...s,
      expires: Math.min(s.expires, Date.now() + 90000),
    })
  }
  redeem(org: Org, secret: string) {
    const id = org.domain + ':' + hash(secret)
    const s = this.pairs.get(id)
    this.pairs.delete(id)
    const user = org.users.find((u) => u.uid === s?.uid)
    requireThat(
      s &&
        s.expires > Date.now() &&
        user &&
        user.credentials.some((c) => c.id === s.device) &&
        org.plan.status === 'active'
    )
    return this.session(org, user, s.device, true, s.created)
  }
  async begin(org: Org, origin: string, input: unknown) {
    const { code } = z.object({ code: opaque.optional() }).strict().parse(input)
    const invite = code ? hash(code) : undefined
    const user = invite ? lookup(org, invite) : undefined
    const rpID = new URL(origin).hostname
    const options = user
      ? await generateRegistrationOptions({
          rpID,
          rpName: 'OpenBilanz',
          userName: 'OB-' + user.uid.slice(0, 8),
          userID: new TextEncoder().encode(user.uid),
          attestationType: 'none',
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          excludeCredentials: user.credentials.map((c) => ({ id: c.id })),
        })
      : await generateAuthenticationOptions({ rpID, userVerification: 'required' })
    const flow = token()
    this.challenges.set(flow, {
      domain: org.domain,
      expires: Date.now() + 120000,
      challenge: options.challenge,
      invite,
    })
    return {
      flow,
      options,
      uid: user?.uid,
      legacy: !!user?.proof,
      newOwner: !!user?.owner && !user.proof && !user.verifier,
      provider: org.domain === this.provider,
    }
  }
  // Passkey management needs a fresh assertion of the same account, not only a bearer token.
  async confirm(org: Org, origin: string, uid: string, input: unknown) {
    const { flow, response } = z.strictObject({ flow: opaque, response: passkeyResponse }).parse(input)
    const pending = this.challenges.get(flow)
    this.challenges.delete(flow)
    requireThat(pending?.domain === org.domain && !pending.invite && pending.expires > Date.now())
    const c = org.users.find((u) => u.uid === uid)?.credentials.find((c) => c.id === response.id)
    requireThat(c)
    const result = await verifyAuthenticationResponse({
      expectedChallenge: pending.challenge,
      expectedOrigin: origin,
      expectedRPID: new URL(origin).hostname,
      requireUserVerification: true,
      response: response as unknown as AuthenticationResponseJSON,
      credential: {
        id: c.id,
        counter: c.counter,
        publicKey: new Uint8Array(Buffer.from(c.key, 'base64url')),
      },
    })
    requireThat(result.verified && result.authenticationInfo.userVerified)
    const now = this.db.get(org.domain)
    const user = now?.users.find((u) => u.uid === uid)
    const key = user?.credentials.find((k) => k.id === c.id)
    requireThat(
      now?.plan.status === 'active' &&
        pending.expires > Date.now() &&
        user &&
        key &&
        key.counter === c.counter &&
        key.key === c.key
    )
    key.counter = result.authenticationInfo.newCounter
    return now
  }
  async finish(org: Org, origin: string, input: unknown) {
    const { flow, response, verifier, sig, auth } = z
      .object({
        flow: opaque,
        response: passkeyResponse,
        verifier: opaque.optional(),
        sig: signature.optional(),
        auth: opaque.optional(),
      })
      .strict()
      .parse(input)
    const pending = this.challenges.get(flow)
    this.challenges.delete(flow)
    requireThat(pending?.domain === org.domain && pending.expires > Date.now())
    const expected = {
      expectedChallenge: pending.challenge,
      expectedOrigin: origin,
      expectedRPID: new URL(origin).hostname,
      requireUserVerification: true,
    }
    const current = () => {
      const now = this.db.get(org.domain)
      requireThat(now?.plan.status === 'active' && pending.expires > Date.now())
      return now
    }
    if (pending.invite) {
      const { verified, registrationInfo: info } = await verifyRegistrationResponse({
        ...expected,
        response: response as unknown as RegistrationResponseJSON,
        requireUserPresence: true,
      })
      requireThat(verified && info.userVerified)
      const { credential: c } = info
      const now = current(),
        user = lookup(now, pending.invite)
      requireThat(!now.users.some((u) => u.credentials.some((k) => k.id === c.id)))
      if (now.domain !== this.provider) {
        requireThat(verifier && sig && (!user.verifier || user.verifier === verifier))
        const msg = registration(now.domain, user.uid, flow, c.id, verifier)
        requireThat(signed(verifier, msg, sig))
        if (user.proof) legacy(user, msg, auth)
        else requireThat(user.verifier || (user.owner && !user.credentials.length))
        user.verifier = verifier
        user.proof = ''
      }
      if (!user.invite?.extra) user.credentials = []
      requireThat(user.credentials.length < 8)
      user.credentials.push({
        id: c.id,
        key: Buffer.from(c.publicKey).toString('base64url'),
        counter: c.counter,
        created: Date.now(),
      })
      delete user.invite
      this.db.save(now)
      this.expire(now.domain, user.uid)
      return this.session(now, user, c.id)
    }
    const user = org.users.find((u) => u.credentials.some((c) => c.id === response.id))
    const c = user?.credentials.find((c) => c.id === response.id)
    requireThat(user && c)
    const result = await verifyAuthenticationResponse({
      ...expected,
      response: response as unknown as AuthenticationResponseJSON,
      credential: {
        id: c.id,
        counter: c.counter,
        publicKey: new Uint8Array(Buffer.from(c.key, 'base64url')),
      },
    })
    requireThat(result.verified && result.authenticationInfo.userVerified)
    const now = current(),
      fresh = now.users.find((u) => u.uid === user.uid)
    const key = fresh?.credentials.find((k) => k.id === c.id)
    requireThat(fresh && key && key.counter === c.counter && key.key === c.key)
    key.counter = result.authenticationInfo.newCounter
    this.db.save(now)
    return this.session(now, fresh, c.id)
  }
}
