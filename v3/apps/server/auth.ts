import { createHash, timingSafeEqual } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'
import { key, label } from '../../packages/core/schema.ts'
import { type Actor } from '../../packages/permissions/index.ts'
const principal = z.strictObject({
  tenant: key,
  name: label,
  role: z.enum(['read', 'draft', 'approve', 'owner']),
})
const tokenSchema = z.string().min(32).max(256)
const advisorCredential = principal.extend({
  token: tokenSchema,
  role: z.literal('advisor'),
  advisorPeriods: z.array(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)).min(1),
})
const credential = principal
  .extend({
    token: tokenSchema,
    mcpOnly: z.boolean().optional(),
    workspaces: z.array(principal.pick({ tenant: true, role: true })).optional(),
  })
  .refine((u) => {
    if (u.mcpOnly && !['read', 'draft'].includes(u.role)) return false
    if (!u.workspaces) return true
    return (
      !u.mcpOnly &&
      new Set([u.tenant, ...u.workspaces.map((w) => w.tenant)]).size === u.workspaces.length + 1
    )
  }, 'Zugänge und Firmenfreigaben prüfen')
export const users = z.array(z.discriminatedUnion('role', [credential, advisorCredential])).min(1)
export type Users = z.infer<typeof users>
const digest = (token: string) => createHash('sha256').update(token).digest()
function identify(token: string, credentials: Users) {
  const hash = digest(token)
  return credentials.find((u) => timingSafeEqual(digest(u.token), hash))
}
// Distinguish same-name users without logging a credential. Scope the public
// reference to one workspace. A replacement credential gets its own reference.
export function accessId(tenant: string, credential: string) {
  return (
    'config-' +
    createHash('sha256')
      .update(JSON.stringify(['OpenBilanz Zugang', tenant, credential]))
      .digest('hex')
      .slice(0, 24)
  )
}
export function grants(token: string, credentials: Users, mcp = false): Actor[] {
  const u = identify(token, credentials)
  if (!u || u.role === 'advisor' || !!u.mcpOnly !== mcp || (mcp && !['read', 'draft'].includes(u.role)))
    return []
  const primary = { name: u.name, tenant: u.tenant, role: u.role, accessId: accessId(u.tenant, token) }
  return mcp
    ? [primary]
    : [
        primary,
        ...(u.workspaces ?? []).map((w) => ({
          ...w,
          name: u.name,
          accessId: accessId(w.tenant, token),
        })),
      ]
}
export function advisorTenant(token: string, credentials: Users, period: string) {
  const u = identify(token, credentials)
  return u?.role === 'advisor' && u.advisorPeriods.includes(period) ? u.tenant : undefined
}
// External OAuth resource server. Grants are capped by local subject mappings.
export function oauth() {
  if (!process.env.OB_ISSUER) return
  const https = z.url({ protocol: /^https$/ })
  const issuer = https.parse(process.env.OB_ISSUER)
  const audience = https.parse(process.env.OB_RESOURCE)
  const jwks = createRemoteJWKSet(new URL(https.parse(process.env.OB_JWKS)))
  const subjects = z.record(z.string(), principal).parse(JSON.parse(process.env.OB_SUBJECTS || '{}'))
  return {
    issuer,
    audience,
    async verify(token: string): Promise<Actor | undefined> {
      const { payload } = await jwtVerify(token, jwks, {
        issuer,
        audience,
        algorithms: ['RS256', 'ES256'],
        requiredClaims: ['sub', 'exp', 'iat'],
      })
      const sub = payload.sub!
      if (!Object.hasOwn(subjects, sub) || typeof payload.scope !== 'string') return
      const granted = payload.scope.split(' ')
      if (!granted.includes('ob:read')) return
      const local = subjects[sub]
      return {
        ...local,
        accessId: accessId(local.tenant, JSON.stringify([issuer, sub])),
        role: local.role !== 'read' && granted.includes('ob:draft') ? 'draft' : 'read',
      }
    },
  }
}
