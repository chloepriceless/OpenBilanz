import type { Tariff, TierRequest } from './tariff.ts'
export type { Tariff, TierRequest } from './tariff.ts'
export type Access = 'read' | 'draft' | 'write'
export type Suggestion = {
  id: string
  box: string
  generation: string
  seq: number
  uid: string
  data: string
}
export type Grant = { uid: string; access: Access; wrap: string; author?: string; certificate?: string }
export type Header = { box: string; generation: string; seq: number; prior: string }
export type Snapshot = Header & { data: string; refs?: string[] }
export type Link = Header & {
  digest: string
  signature?: string
  policy?: string
  writer?: { uid: string; verifier: string; certificate: string }
}
// floor: lowest stored version after older key generations were released on the server.
export type Pointer = Link & { grants: Grant[]; history?: Link[]; fromBox?: string; floor?: number }
export const message = (org: string, h: Link) =>
  JSON.stringify([
    'ob-write-1',
    org,
    h.box,
    h.generation,
    h.seq,
    h.prior,
    h.digest,
    h.policy,
    ...(h.writer ? [h.writer.uid, h.writer.verifier] : []),
  ])
export const authorizationText = (
  org: string,
  h: Pick<Header, 'box' | 'generation'>,
  policy: string,
  uid: string,
  verifier: string
) => JSON.stringify(['ob-team-write-1', org, h.box, h.generation, policy, uid, verifier])
// Certificates sign this hash and must not be part of their own input.
export const policyText = (grants: Grant[]) =>
  JSON.stringify(grants.map((g) => [g.uid, g.access, g.wrap, ...(g.author ? [g.author] : [])]))
export const passkeyWrapText = (
  org: string,
  uid: string,
  credential: string,
  session: string,
  wrap: string | null
) => JSON.stringify(['ob-passkey-wrap-1', org, uid, credential, session, wrap])
export const registration = (org: string, uid: string, flow: string, id: string, x: string) =>
  JSON.stringify(['ob-register-1', org, uid, flow, id, x])
export type Plan = { cents: number; paidThrough: string; status: 'active' | 'paused'; tariff?: Tariff }
export type Charge = { month: string; cents: number }
export type StripeTestStatus = {
  tariff: Tariff
  status: 'preparing' | 'open' | 'processing' | 'paid' | 'overdue' | 'canceling' | 'ended' | 'expired'
  checked: number
}
export type Customer = Plan & {
  stripeTest?: StripeTestStatus
  signupName?: string
  domain: string
  bytes: number
  created: number
  dns?: { domain: string; ipv4: string; ipv6: string }
  enrolled?: boolean
  request?: TierRequest
  charges?: Charge[]
}
export type User = { uid: string; owner: boolean; enrolled: boolean; blocked?: boolean }
export type Identity = {
  passkeyWrap?: string
  uid: string
  owner: boolean
  provider: boolean
  proof: string
  token: string
  verifier?: string
  author?: string
}
export type Index = {
  sharedTeam?: boolean
  soloSeats?: number
  seats?: number
  files: Pointer[]
  suggestions?: Suggestion[]
  users: User[]
  devices: { id: string; created: number }[]
  tickets: Ticket[]
}
export type Ticket = { id: string; org: string; expires: number; cipher: string }
export type Call = <T>(op: string, args?: Record<string, unknown>) => Promise<T>

export type TestInvoice = {
  number: string
  issued: number
  paidAt?: number
  subtotal: number
  total: number
  paid: number
  status: 'open' | 'paid' | 'void' | 'uncollectible'
  shared: boolean
  pdf?: string
  tier?: string
}
