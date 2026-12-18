import { securityEvent } from '../security-log.ts'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import type { Directory } from '../../packages/database/team.ts'
import { active, type Member, type TeamAction, type TeamView } from '../../packages/permissions/team.ts'
import { check } from '../../packages/core/schema.ts'
import { accessId, type Users } from './auth.ts'
import type { Actor } from '../../packages/permissions/index.ts'

const digest = (token: string) => createHash('sha256').update(token).digest('hex')
export async function managed(
  directory: Directory | undefined,
  token: string,
  mcp = false
): Promise<Actor[]> {
  if (!directory || !token.startsWith('ob3_')) return []
  const m = await directory.find(digest(token))
  if (!m || !active(m) || m.channel !== (mcp ? 'MCP' : 'Web')) return []
  return [{ tenant: m.tenant, name: m.name, role: m.role, accessId: m.id }]
}
export async function team(
  directory: Directory,
  tenant: string,
  accounts: Users,
  external: boolean
): Promise<TeamView> {
  const configured = accounts.flatMap<TeamView['configured'][number]>((a) => {
    if (a.role === 'advisor')
      return a.tenant === tenant
        ? [
            {
              name: a.name,
              channel: 'Kanzlei',
              role: 'advisor',
              accessId: accessId(tenant, a.token),
              advisorPeriods: [...a.advisorPeriods],
            },
          ]
        : []
    const role = a.tenant === tenant ? a.role : a.workspaces?.find((x) => x.tenant === tenant)?.role
    return role
      ? [
          {
            name: a.name,
            accessId: accessId(tenant, a.token),
            role,
            channel: a.mcpOnly ? 'MCP' : 'Web',
          },
        ]
      : []
  })
  return {
    configured,
    tenant,
    ...(await directory.snapshot(tenant)),
    created: new Date().toISOString(),
    external,
  }
}
export async function modifyTeam(
  directory: Directory,
  input: TeamAction,
  external: boolean,
  actor?: string
) {
  if (input.type === 'create') {
    const { tenant, name, channel, role, expires } = input
    check(channel !== 'MCP' || (!external && role !== 'approve'), 'MCP-Freigabe prüfen')
    const m: Member = {
      id: randomUUID(),
      tenant,
      name,
      role,
      channel,
      expires,
      created: new Date().toISOString(),
    }
    check(active(m), 'Ablaufdatum liegt in der Vergangenheit')
    const token = 'ob3_' + randomBytes(32).toString('base64url')
    await directory.add(m, digest(token), actor)
    securityEvent('private', 'member-created-' + role, 200, tenant, actor, m.id)
    return { token }
  }
  const m = (await directory.list(input.tenant)).find((m) => m.id === input.id)
  check(m && !m.revoked, 'Zugang nicht verfügbar')
  if (input.type === 'role')
    check(active(m) && (m.channel !== 'MCP' || input.role !== 'approve'), 'Rolle prüfen')
  check(
    await directory.edit(
      m,
      input.type === 'role' ? { role: input.role } : { revoked: new Date().toISOString() },
      actor
    ),
    'Zugang nicht verfügbar'
  )
  securityEvent(
    'private',
    input.type === 'role' ? 'role-' + m.role + '-to-' + input.role : 'revoked-' + m.role,
    200,
    input.tenant,
    actor,
    m.id
  )
  return { ok: true }
}
