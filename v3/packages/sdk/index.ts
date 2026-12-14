import { schema, type Action, type State, check } from '../core/schema.ts'
import type { Actor } from '../permissions/index.ts'
import type { WorkspaceSummary } from '../reporting/index.ts'
export interface Client {
  load(): Promise<{ actor: Actor; state: State }>
  submit(revision: number, action: Action): Promise<State>
  list(): Promise<WorkspaceSummary[]>
  select(tenant: string): Client
}
export const api = (token: string, base = '/api', tenant?: string): Client => {
  async function request(url: string, body?: object) {
    const response = await fetch(base + url, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(tenant !== undefined ? { 'X-OpenBilanz-Tenant': tenant } : {}),
        Authorization: 'Bearer ' + token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      cache: 'no-store',
    })
    check(response.headers.get('content-type')?.includes('application/json'), 'API nicht verfügbar')
    const result = await response.json()
    check(response.ok, result.error || 'Keine Verbindung')
    return result
  }
  return {
    list: () => request('/workspaces'),
    select: (key) => api(token, base, key),
    async load(): Promise<{ actor: Actor; state: State }> {
      const { actor, state } = await request('/state')
      check(tenant === undefined || actor.tenant === tenant, 'Firma prüfen')
      return { actor, state: schema.parse(state) }
    },
    async submit(revision: number, action: Action) {
      return schema.parse(await request('/actions', { revision, action, tenant }))
    },
  }
}
