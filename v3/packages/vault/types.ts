export type Access = 'read' | 'draft' | 'write'
export type Suggestion = {
  id: string
  box: string
  generation: string
  seq: number
  uid: string
  data: string
}
export type Grant = { uid: string; access: Access; wrap: string; author?: string }
export type Header = { box: string; generation: string; seq: number; prior: string }
export type Snapshot = Header & { data: string; refs?: string[] }
export type Link = Header & { digest: string; signature?: string; policy?: string }
export type Pointer = Link & { grants: Grant[]; history?: Link[]; fromBox?: string }
export const message = (org: string, h: Link) =>
  JSON.stringify(['ob-write-1', org, h.box, h.generation, h.seq, h.prior, h.digest, h.policy])
export const policyText = (grants: Grant[]) =>
  JSON.stringify(grants.map((g) => [g.uid, g.access, g.wrap, ...(g.author ? [g.author] : [])]))
export const registration = (org: string, uid: string, flow: string, id: string, x: string) =>
  JSON.stringify(['ob-register-1', org, uid, flow, id, x])
export type Plan = { cents: number; paidThrough: string; status: 'active' | 'paused'; tariff?: Tariff }
export const rates = { Solo: 999, Business: 1999, Professional: 2999 } as const
export type Tier = keyof typeof rates
export const extraRates = { Solo: 299, Business: 399, Professional: 499 } satisfies Record<Tier, number>
export type Tariff = { tier: Tier; users: number }
export function monthly({ tier, users }: Tariff) {
  if (!Object.hasOwn(rates, tier) || !Number.isInteger(users) || users < 1 || users > 100)
    throw Error('1 bis 100 Benutzer auswählen.')
  return rates[tier] + (users - 1) * extraRates[tier]
}
export type TierRequest = { name: Tier; requested: string; users?: number }
export type Charge = { month: string; cents: number }
export type Customer = Plan & {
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
  uid: string
  owner: boolean
  provider: boolean
  proof: string
  token: string
  verifier?: string
  author?: string
}
export type Index = {
  files: Pointer[]
  suggestions?: Suggestion[]
  users: User[]
  devices: { id: string; created: number }[]
  tickets: Ticket[]
}
export type Ticket = { id: string; org: string; expires: number; cipher: string }
export type Call = <T>(op: string, args?: Record<string, unknown>) => Promise<T>
