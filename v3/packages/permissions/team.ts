import { z } from 'zod'
import { key, label, date } from '../core/schema.ts'
const role = z.enum(['read', 'draft', 'approve'])
const channel = z.enum(['Web', 'MCP'])
export const teamAction = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('create'),
    tenant: key,
    name: label.max(80),
    role,
    channel,
    expires: date.optional(),
  }),
  z.strictObject({ type: z.literal('role'), tenant: key, id: key, role }),
  z.strictObject({ type: z.literal('revoke'), tenant: key, id: key }),
])
export type TeamAction = z.infer<typeof teamAction>
export type Member = {
  id: string
  tenant: string
  name: string
  role: z.infer<typeof role>
  channel: z.infer<typeof channel>
  expires?: string
  created: string
  revoked?: string
}
export type AccessEvent = {
  member: string
  step: number
  at: string
  actor: string | null
  previous: Member['role'] | null
  role: Member['role'] | null
}
export type TeamView = {
  tenant: string
  created: string
  history: AccessEvent[]
  members: Member[]
  configured: {
    name: string
    role: string
    channel: string
    accessId?: string
    advisorPeriods?: string[]
  }[]
  external: boolean
}
export function active(member: Member) {
  return !member.revoked && (!member.expires || member.expires >= new Date().toISOString().slice(0, 10))
}
