import { byokWorker, workerPolicy } from '../../packages/reporting/byok.ts'
import { securityEvent } from '../security-log.ts'
import { services } from './services.ts'
import type { Links } from '../../packages/database/links.ts'
import { serviceInput } from '../../packages/sdk/services.ts'
import { drivingRoute, routeRequest } from './routes.ts'
import { managed, team, modifyTeam } from './team.ts'
import { teamAction } from '../../packages/permissions/team.ts'
import type { Directory } from '../../packages/database/team.ts'
import { modelConfig, explain } from './assistant.ts'
import { answer, askSchema } from '../../packages/reporting/assistant.ts'
import { version } from '../../packages/core/version.ts'
import Fastify from 'fastify'
import { readFile, readdir } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { execute, type Store } from '../../packages/core/index.ts'
import { action, schema, check, key } from '../../packages/core/schema.ts'
import { tools } from '../mcp/tools.ts'
import { workspaceSummary } from '../../packages/reporting/index.ts'
import { advisorZip } from '../../packages/reporting/advisor.ts'
import { grants, advisorTenant, oauth, users, type Users } from './auth.ts'
import { serverConfig, contextStore } from './config.ts'
import { bookingAccess, bookingRoutes } from './bookings.ts'
import { navigation } from '../../packages/accounting/preferences.ts'
const tenantHeader = {
  name: 'X-OpenBilanz-Tenant',
  in: 'header',
  required: false,
  schema: { type: 'string' },
}
const body = z.strictObject({ revision: z.int().nonnegative(), action, tenant: key.optional() })
export async function checkVies(input: unknown, send = fetch) {
  const { ustid } = z.strictObject({ ustid: z.string().max(40), confirm: z.literal(true) }).parse(input)
  const raw = ustid.toUpperCase().replace(/[\s.\-/]+/g, '')
  check(/^[A-Z]{2}[A-Z0-9]{2,16}$/.test(raw), 'Format der USt-IdNr. prüfen.')
  const land = raw.slice(0, 2)
  const response = await send(
    'https://ec.europa.eu/taxation_customs/vies/rest-api/ms/' + land + '/vat/' + raw.slice(2),
    { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }
  )
  check(response.ok, 'VIES ist nicht erreichbar.')
  const d = z
    .object({
      isValid: z.boolean(),
      name: z.string().nullish(),
      address: z.string().nullish(),
      requestDate: z.string().nullish(),
    })
    .parse(await response.json())
  return {
    gueltig: d.isValid,
    land,
    ustid: raw,
    name: d.name || '',
    adresse: d.address || '',
    quelle: 'VIES',
    antwortAm: new Date().toISOString(),
    requestDate: d.requestDate || '',
  }
}
export async function createServer(
  db: Store & { directory?: Directory; links?: Links },
  accounts: Users,
  web = true,
  config = serverConfig()
) {
  const auth = users.parse(accounts)
  check(new Set(auth.map((a) => a.token)).size === auth.length, 'Doppelte Zugangsschlüssel')
  const app = Fastify({ bodyLimit: 9_000_000 })
  const allowance = new Map<string, number>()
  const reset = setInterval(() => allowance.clear(), 60_000)
  reset.unref()
  app.addHook('onClose', async () => {
    clearInterval(reset)
  })
  app.addHook('onResponse', async (req, reply) => {
    if (reply.statusCode >= 400 || (req.method === 'POST' && req.routeOptions.url === '/api/:route')) {
      const route = (req.params as { route?: string })?.route
      const event =
        route && ['team', 'services', 'route', 'assistant', 'actions'].includes(route)
          ? route
          : reply.statusCode >= 400
            ? 'rejected'
            : 'api'
      const action = (req.body as { type?: string } | undefined)?.type
      securityEvent(
        'private',
        event === 'team' && action && ['create', 'role', 'revoke'].includes(action)
          ? 'team-' + action
          : event,
        reply.statusCode
      )
    }
  })
  const external = oauth()
  const model = modelConfig()
  const routeToken = process.env.OB_GRAPHHOPPER_KEY?.trim(),
    routeTenant = process.env.OB_GRAPHHOPPER_TENANT
  const canRoute = (tenant: string, role: string) =>
    !!routeToken && tenant === routeTenant && role !== 'read'
  const explainRequest = askSchema.extend({
    tenant: key,
    revision: z.int().nonnegative(),
    confirm: z.literal(true),
    model: z.string(),
    preview: z.string().max(4096),
  })
  app.addHook('onRequest', async (req, reply) => {
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
    )
    reply
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header('Cache-Control', 'no-store')
    if (
      req.headers.origin &&
      req.headers.origin !== (process.env.OB_ORIGIN || 'http://' + req.headers.host)
    )
      return reply.code(403).send({ error: 'Origin abgelehnt' })
  })
  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof z.ZodError)
      return reply
        .code(400)
        .send({ error: 'Eingabedaten prüfen', fields: error.issues.map((i) => i.path.join('.')) })
    return reply.code(400).send({ error: 'Anfrage nicht verarbeitet' })
  })
  check(
    !auth.some((a) => a.token === config.api?.token),
    'Separaten Schlüssel für die Buchungs-API verwenden.'
  )
  bookingRoutes(app, db, config)
  const integration = services(db)
  if (integration.minutes) {
    let timer: ReturnType<typeof setInterval>
    app.addHook('onReady', async () => {
      timer = setInterval(() => {
        void integration.poll()
      }, integration.minutes * 60000)
      timer.unref()
    })
    app.addHook('onClose', async () => {
      clearInterval(timer)
    })
  }
  app.post('/exchange', { bodyLimit: 1024 }, async (req, reply) => {
    const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
    if (token)
      try {
        const data = await integration.exchange(token, req.body)
        if (data.data)
          return reply
            .type(data.zip ? 'application/zip' : 'application/pdf')
            .header(
              'Content-Disposition',
              data.zip ? 'attachment; filename="Kanzlei.zip"' : 'attachment; filename="Dokument.pdf"'
            )
            .send(data.data)
        return data.info
      } catch {}
    return reply.code(403).send({ error: 'Freigabe ungültig, geändert oder abgelaufen.' })
  })
  if (external)
    app.get('/.well-known/oauth-protected-resource/mcp', async () => ({
      resource: external.audience,
      authorization_servers: [external.issuer],
      scopes_supported: ['ob:read', 'ob:draft'],
    }))
  app.get('/openapi.json', async () => ({
    openapi: '3.1.0',
    info: { title: 'OpenBilanz', version },
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
    security: [{ bearer: [] }],
    paths: {
      '/api/workspaces': {
        get: { responses: { 200: { description: 'Freigegebene Firmen und Kennzahlen' } } },
      },
      '/api/advisor/{period}': {
        get: {
          parameters: [
            {
              name: 'period',
              in: 'path',
              required: true,
              schema: { type: 'string', example: '2026-04' },
            },
          ],
          responses: {
            200: { description: 'Kanzlei-ZIP ohne Belegdateien', content: { 'application/zip': {} } },
            403: { description: 'Keine Monatsfreigabe' },
          },
        },
      },
      '/api/route': {
        parameters: [tenantHeader],
        post: {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: z.toJSONSchema(routeRequest) } },
          },
          responses: {
            200: { description: 'Einfache Strecke in Metern und Fahrzeit in Minuten' },
            403: { description: 'Keine Routenfreigabe' },
          },
        },
      },
      '/api/assistant': {
        parameters: [tenantHeader],
        post: {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: z.toJSONSchema(explainRequest) } },
          },
          responses: {
            200: { description: 'Erklärung durch das konfigurierte Modell' },
            403: { description: 'Kein Modell freigegeben' },
          },
        },
      },
      '/api/services': {
        parameters: [tenantHeader],
        post: {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: z.toJSONSchema(serviceInput) } },
          },
          responses: {
            200: { description: 'Dienste und Freigaben' },
            403: { description: 'Nur für Inhaber' },
          },
        },
      },
      '/api/team': {
        parameters: [tenantHeader],
        get: { responses: { 200: { description: 'Zugänge der aktiven Firma für Inhaber' } } },
        post: {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: z.toJSONSchema(teamAction) } },
          },
          responses: {
            200: { description: 'Zugang geändert oder einmaliger Schlüssel' },
            403: { description: 'Keine Berechtigung' },
          },
        },
      },
      '/api/state': {
        parameters: [tenantHeader],
        get: {
          responses: {
            200: {
              description: 'Mandant, Rolle und Daten',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { state: z.toJSONSchema(schema), actor: { type: 'object' } },
                  },
                },
              },
            },
          },
        },
      },
      '/api/actions': {
        parameters: [tenantHeader],
        post: {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: z.toJSONSchema(body, { io: 'input' }) } },
          },
          responses: { 200: { description: 'Gespeicherter Stand' }, 409: { description: 'Konflikt' } },
        },
      },
    },
  }))
  app.get<{ Params: { period: string } }>('/api/advisor/:period', async (req, reply) => {
    const { period } = req.params
    const tenant = advisorTenant(
      req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] || '',
      auth,
      period
    )
    if (!tenant || req.headers['x-openbilanz-tenant'] !== undefined)
      return reply.code(403).send({ error: 'Keine Monatsfreigabe' })
    const s = await db.read(tenant)
    if (!s || String(s.year) !== period.slice(0, 4))
      return reply.code(404).send({ error: 'Zeitraum fehlt' })
    const bytes = await advisorZip(s, Number(period.slice(5)))
    securityEvent('private', 'advisor-download', 200, tenant)
    return reply
      .type('application/zip')
      .header('Content-Disposition', 'attachment; filename="Kanzlei-' + period + '.zip"')
      .send(Buffer.from(bytes))
  })
  app.route({
    method: ['GET', 'POST', 'PUT'],
    url: '/api/:route',
    handler: async (req, reply) => {
      const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] || ''
      const { route } = req.params as { route: string }
      if (
        route === 'config' &&
        req.method === 'GET' &&
        bookingAccess(config.api, req.headers.authorization)
      )
        return config.options
      const configured = grants(token, auth)
      const access = configured.length ? configured : await managed(db.directory, token)
      if (!access.length) return reply.code(401).send({ error: 'Zugang verweigert' })
      const tenant = req.headers['x-openbilanz-tenant']
      const actor = tenant === undefined ? access[0] : access.find((a) => a.tenant === tenant)
      if (!actor) return reply.code(403).send({ error: 'Zugang verweigert' })
      if (route === 'config' && req.method === 'GET') return config.options
      const context =
        actor.role === 'owner' && config.options.features['persistent-context']
          ? contextStore(config.directory, token, actor.tenant)
          : undefined
      if (route === 'navigation-context') {
        if (!context) return reply.code(404).send({ error: 'Kontext deaktiviert' })
        if (req.method === 'GET') return { context: context.read() ?? null }
        if (req.method === 'PUT') {
          const value = navigation.parse(req.body)
          context.write(value)
          return { context: value }
        }
        return reply.code(405).send({ error: 'Methode nicht erlaubt' })
      }
      if (req.method === 'PUT') return reply.code(405).send({ error: 'Methode nicht erlaubt' })
      if (route === 'vies' && req.method === 'POST') {
        if (actor.role !== 'owner') return reply.code(403).send({ error: 'Nur für Inhaber der Firma' })
        try {
          return await checkVies(req.body)
        } catch {
          return reply.code(400).send({ error: 'Nummer prüfen oder VIES später erneut aufrufen.' })
        }
      }
      if (route === 'services' && req.method === 'POST') {
        const data = serviceInput.parse(req.body)
        if (actor.role !== 'owner' || data.tenant !== actor.tenant)
          return reply.code(403).send({ error: 'Nur für Inhaber der Firma' })
        try {
          return await integration.owner(actor, data)
        } catch {
          return reply.code(409).send({
            error:
              data.request.type === 'send'
                ? 'Versand unbestätigt. Vor erneutem Versand Postausgang und Protokoll prüfen.'
                : 'Vorgang fehlgeschlagen. Daten aktualisieren und Einrichtung, Zeitraum und Dokument prüfen.',
          })
        }
      }
      if (route === 'team') {
        if (!db.directory || actor.role !== 'owner' || !(await db.read(actor.tenant)))
          return reply.code(403).send({ error: 'Nur für Inhaber' })
        if (req.method === 'GET') return team(db.directory, actor.tenant, auth, !!external)
        const input = teamAction.parse(req.body)
        if (input.tenant !== actor.tenant) return reply.code(403).send({ error: 'Firma prüfen' })
        return modifyTeam(db.directory, input, !!external, actor.accessId)
      }
      if (route === 'workspaces' && req.method === 'GET') {
        const results = []
        for (const a of access) {
          try {
            const state = await db.read(a.tenant)
            if (state) results.push(workspaceSummary(state, a))
          } catch {
            securityEvent('private', 'workspace-unavailable', 500, a.tenant)
          }
        }
        return results
      }
      if (route === 'route' && req.method === 'POST') {
        if (!routeToken || !canRoute(actor.tenant, actor.role))
          return reply.code(403).send({ error: 'Routenberechnung nicht freigegeben.' })
        const r = routeRequest.parse(req.body)
        if (r.tenant !== actor.tenant) return reply.code(403).send({ error: 'Firma prüfen.' })
        const s = await db.read(actor.tenant)
        if (!s?.stationery || JSON.stringify(s.stationery.address) !== JSON.stringify(r.from))
          return reply.code(409).send({ error: 'Startadresse im Briefpapier prüfen.' })
        try {
          const known = [
            ...s.contacts.filter((c) => !c.archived).map((c) => c.address),
            ...s.quotes.map((q) => q.address),
          ]
          if (
            !known.some(
              (d) => d && d.street === r.to.street && d.zip === r.to.zip && d.city === r.to.city
            )
          )
            return reply.code(409).send({ error: 'Ziel zuerst als Kontakt oder Angebot speichern.' })
          const calls = allowance.get(actor.tenant) ?? 0
          if (calls >= 20)
            return reply.code(429).send({ error: 'Routenlimit erreicht. Bitte kurz warten.' })
          allowance.set(actor.tenant, calls + 1)
          return await drivingRoute(routeToken, r.from, r.to)
        } catch {
          return reply.code(502).send({
            error: 'Keine eindeutige Route verfügbar. Adressen prüfen oder manuell eintragen.',
          })
        }
      }
      if (route === 'assistant' && req.method === 'POST') {
        if (!model || model.tenant !== actor.tenant)
          return reply.code(403).send({ error: 'Kein Modell freigegeben' })
        const data = explainRequest.parse(req.body)
        if (data.model !== model.label || data.tenant !== actor.tenant)
          return reply.code(403).send({ error: 'Firma prüfen' })
        const state = await db.read(actor.tenant)
        if (!state || data.revision !== state.revision)
          return reply.code(409).send({ error: 'Daten geändert. Bitte aktualisieren.' })
        const report = answer(state, data.question, data.month)
        if (
          report.topic === 'unknown' ||
          JSON.stringify({ title: report.title, scope: report.scope, facts: report.facts }) !==
            data.preview
        )
          return reply.code(409).send({ error: 'Vorschau nicht mehr aktuell' })
        try {
          const key = 'assistant:' + actor.tenant
          const calls = allowance.get(key) ?? 0
          if (calls >= 10)
            return reply.code(429).send({ error: 'Modelllimit erreicht. Bitte kurz warten.' })
          allowance.set(key, calls + 1)
          return { text: await explain(model, report) }
        } catch {
          return reply.code(502).send({ error: 'Modell nicht erreichbar oder Antwort ungültig.' })
        }
      }
      if (route === 'state' && req.method === 'GET') {
        const state = await db.read(actor.tenant)
        return state
          ? {
              state,
              actor,
              files:
                actor.role === 'owner'
                  ? { options: config.options, context: context?.read() }
                  : undefined,
              routing: canRoute(actor.tenant, actor.role) || undefined,
              model: model?.tenant === actor.tenant ? model.label : undefined,
            }
          : reply.code(404).send({ error: 'Mandant fehlt' })
      }
      if (route === 'actions' && req.method === 'POST') {
        const data = body.parse(req.body)
        if (data.tenant !== undefined && data.tenant !== actor.tenant)
          return reply.code(409).send({ error: 'Firma prüfen' })
        try {
          return await execute(db, actor, data.revision, data.action)
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Fehler'
          return reply.code(msg === 'Keine Berechtigung' ? 403 : 409).send({ error: msg.slice(0, 180) })
        }
      }
      return reply.code(404).send({ error: 'Unbekannter Pfad' })
    },
  })
  app.post('/mcp', async (req, reply) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] || ''
    const actor = external
      ? await external.verify(token).catch(() => undefined)
      : (grants(token, auth, true)[0] ?? (await managed(db.directory, token, true))[0])
    if (!actor) {
      const meta = external
        ? new URL('/.well-known/oauth-protected-resource/mcp', external.audience)
        : null
      return reply
        .header('WWW-Authenticate', meta ? 'Bearer resource_metadata="' + meta + '"' : 'Bearer')
        .code(401)
        .send({ error: 'Zugang verweigert' })
    }
    if (
      req.headers['x-openbilanz-tenant'] !== undefined &&
      req.headers['x-openbilanz-tenant'] !== actor.tenant
    )
      return reply.code(403).send({ error: 'MCP-Zugang ist an eine Firma gebunden' })
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    const server = tools(db, {
      ...actor,
      role: actor.role === 'read' ? 'read' : 'draft',
      name: 'MCP · ' + actor.name,
    })
    await server.connect(transport)
    reply.hijack()
    reply.raw.on('close', () => {
      void server.close()
    })
    await transport.handleRequest(req.raw, reply.raw, req.body)
  })
  // Only exact build artifacts have routes. No request path enters the filesystem.
  if (web) {
    const root = fileURLToPath(new URL('../web/dist/', import.meta.url))
    const mime: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.webmanifest': 'application/manifest+json',
      '.css': 'text/css',
      '.js': 'text/javascript',
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
      '.wasm': 'application/wasm',
      '.zip': 'application/zip',
      '.whl': 'application/octet-stream',
      '.metadata': 'application/octet-stream',
      '.json': 'application/json',
      '.ttf': 'font/ttf',
      '.gz': 'application/gzip',
      '.txt': 'text/plain; charset=utf-8',
    }
    for (const name of await readdir(root, { recursive: true })) {
      const type = mime[extname(name)]
      if (!type) continue
      const file = join(root, name)
      app.get('/' + name.replaceAll('\\', '/'), async (_, reply) => {
        if (byokWorker.test(name.replaceAll('\\', '/')))
          reply.header('Content-Security-Policy', workerPolicy)
        return reply.type(type).send(await readFile(file))
      })
    }
    app.get('/', async (_, reply) =>
      reply.type(mime['.html']).send(await readFile(join(root, 'index.html')))
    )
  }
  return app
}
