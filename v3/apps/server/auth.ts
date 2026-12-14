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
export const users = z
  .array(principal.extend({ token: z.string().min(32).max(256), mcpOnly: z.boolean().optional() }))
  .min(1)
export type Users = z.infer<typeof users>
const digest = (token: string) => createHash('sha256').update(token).digest()
export function authenticate(token: string, credentials: Users, mcp = false): Actor | undefined {
  const user = credentials.find((u) => timingSafeEqual(digest(u.token), digest(token)))
  if (user && (mcp || !user.mcpOnly)) return { role: user.role, tenant: user.tenant, name: user.name }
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
        role: local.role !== 'read' && granted.includes('ob:draft') ? 'draft' : 'read',
      }
    },
  }
}
