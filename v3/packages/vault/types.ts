export type Access = 'read' | 'write'
export type Grant = { uid: string; access: Access; wrap: string }
export type Header = { box: string; generation: string; seq: number; prior: string }
export type Snapshot = Header & { data: string }
export type Pointer = Header & { digest: string; grants: Grant[] }
export type Plan = { cents: number; paidThrough: string; status: 'active' | 'paused' }
export type Customer = Plan & { domain: string; bytes: number; created: number }
export type User = { uid: string; owner: boolean; enrolled: boolean }
export type Identity = { uid: string; owner: boolean; provider: boolean; proof: string; token: string }
export type Index = {
  files: Pointer[]
  users: User[]
  devices: { id: string; created: number }[]
  tickets: Ticket[]
}
export type Ticket = { id: string; org: string; expires: number; cipher: string }
export type Call = <T>(op: string, args?: Record<string, unknown>) => Promise<T>
