import type { RequestRoute } from '../invoices/distance.ts'
import type { TeamView, TeamAction } from '../permissions/team.ts'
import { schema, type Action, type State, check } from '../core/schema.ts'
import type { Actor } from '../permissions/index.ts'
import type { WorkspaceSummary } from '../reporting/index.ts'
import type { Request, Result } from './services.ts'
import {
  preferences,
  navigation,
  type Navigation,
  type Preferences,
} from '../accounting/preferences.ts'
export type FileSettings = { options: Preferences; context?: Navigation }
export interface Client {
  remember?(context: Navigation): Promise<void>
  vies?(ustid: string): Promise<unknown>
  service?(tenant: string, revision: number, request: Request): Promise<Result>
  load(): Promise<{
    actor: Actor
    state: State
    model?: string
    routing?: boolean
    files?: FileSettings
  }>
  route?: RequestRoute
  submit(revision: number, action: Action): Promise<State>
  explain(
    question: string,
    month: number,
    revision: number,
    preview: string,
    model: string
  ): Promise<string>
  team(): Promise<TeamView>
  modify(input: TeamAction): Promise<{ token?: string }>
  list(): Promise<WorkspaceSummary[]>
  select(tenant: string): Client
}
export const api = (token: string, base = '/api', tenant?: string): Client => {
  async function request(url: string, body?: object, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + url, {
      method,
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
    remember: (context) => request('/navigation-context', context, 'PUT'),
    vies: (ustid) => request('/vies', { ustid, confirm: true }),
    service: (tenant, revision, input) => request('/services', { tenant, revision, request: input }),
    route: (from, to) => request('/route', { from, to, tenant, confirm: true }),
    async explain(question, month, revision, preview, model) {
      return (
        await request('/assistant', {
          question,
          month,
          revision,
          tenant,
          confirm: true,
          preview,
          model,
        })
      ).text
    },
    team: () => request('/team'),
    modify: (input) => request('/team', input),
    list: () => request('/workspaces'),
    select: (key) => api(token, base, key),
    async load(): Promise<{
      actor: Actor
      state: State
      model?: string
      routing?: boolean
      files?: FileSettings
    }> {
      const { actor, state, model, routing, files } = await request('/state')
      check(tenant === undefined || actor.tenant === tenant, 'Firma prüfen')
      return {
        actor,
        model,
        routing,
        state: schema.parse(state),
        files: files && {
          options: preferences.parse(files.options),
          context: navigation.optional().parse(files.context),
        },
      }
    },
    async submit(revision: number, action: Action) {
      return schema.parse(await request('/actions', { revision, action, tenant }))
    },
  }
}
