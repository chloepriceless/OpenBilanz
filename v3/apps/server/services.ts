import { recordChanges } from '../../packages/accounting/history.ts'
import {
  collectMail,
  collectPaperless,
  mailbox,
  paperless as paperlessConfig,
  type Progress,
} from '../intake/sources.ts'
import { securityEvent } from '../security-log.ts'
import { randomBytes, createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { execute, type Store } from '../../packages/core/index.ts'
import { check, id, type State } from '../../packages/core/schema.ts'
import type { Links } from '../../packages/database/links.ts'
import type { Actor } from '../../packages/permissions/index.ts'
import { advisorZip, selection } from '../../packages/reporting/advisor.ts'
import { makePDF, quotePDF } from '../../packages/invoices/pdf.ts'
import {
  papers,
  serviceInput,
  type PortalView,
  type Scope,
  type Result,
} from '../../packages/sdk/services.ts'
import { incoming, outgoing, qontoRows } from './connectors.ts'

const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' })
const fonts = () =>
  Promise.all(
    ['regular', 'bold'].map((k) =>
      // A local rebuild can replace dist while the portal is generating a PDF.
      // Packaged installations only include the bundled copy.
      readFile(
        new URL(
          '../web/fonts/LiberationSans-' + (k === 'regular' ? 'Regular' : 'Bold') + '.ttf',
          import.meta.url
        )
      ).catch(() => readFile(new URL('../web/dist/fonts/' + k + '.ttf', import.meta.url)))
    )
  )
const portalAction = z.union([
  z.strictObject({ type: z.enum(['view', 'download']) }),
  z.strictObject({
    type: z.literal('decision'),
    name: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .regex(/^[^\r\n]+$/),
    status: z.enum(['Angenommen', 'Abgelehnt']),
  }),
])
function document(s: State, p: Scope) {
  const sign = (payload: unknown) => digest(JSON.stringify([s.company, s.year, payload]))
  if (p.kind === 'advisor') {
    const period = selection(s, p.month)
    return {
      title: 'Kanzlei · ' + period.scope + (p.attachments ? ' · inkl. Belege' : ''),
      signature: sign([period.entries, period.seals]),
      file: () => advisorZip(s, p.month, { datev: p, attachments: p.attachments }),
    }
  }
  if (p.kind === 'quote') {
    const q = s.quotes.find((q) => q.id === p.id)
    check(q?.paper, 'Kein gesichertes Briefpapier')
    const { history, invoice, ...saved } = q
    const status = history?.at(-1)?.status ?? 'Offen'
    const day = clock.format(new Date())
    const decision =
      !invoice &&
      !s.jobs.some((j) => j.quoteId === p.id) &&
      q.date <= day &&
      day <= q.validUntil &&
      ['Offen', 'Versendet'].includes(status)
    return {
      title: 'Angebot ' + q.number,
      signature: sign(saved),
      decision,
      status,
      until: q.validUntil,
      file: async () => quotePDF(q, s, await fonts()),
    }
  }
  const i = s.invoices.find((i) => i.id === p.id),
    l = s.letters.find((l) => l.invoice === p.id)
  check(i?.direction === 'out' && l, 'Ausgestellte Rechnung fehlt')
  return {
    title: 'Rechnung ' + l.number,
    signature: sign([l, i.description, i.lines, i.cents, i.due]),
    file: async () => makePDF(i, l, await fonts()),
  }
}
import { permittedSenders } from './connectors.ts'
const transports = { incoming, outgoing, qontoRows }
export function services(
  db: Store & { links?: Links },
  env: NodeJS.ProcessEnv = process.env,
  io = transports
) {
  const tenant = env.OB_CONNECT_TENANT
  const imap = !!(
    tenant &&
    permittedSenders(env).length &&
    env.OB_IMAP_HOST &&
    env.OB_IMAP_USER &&
    env.OB_IMAP_PASS
  )
  const paperless = !!(tenant && env.OB_PAPERLESS_URL && env.OB_PAPERLESS_TOKEN && env.OB_PAPERLESS_TAG)
  const smtp = !!(
    tenant &&
    env.OB_SMTP_HOST &&
    env.OB_SMTP_USER &&
    env.OB_SMTP_PASS &&
    z.email().safeParse(env.OB_SMTP_FROM).success &&
    ['465', '587'].includes(env.OB_SMTP_PORT || '465')
  )
  const bank = !!(tenant && env.OB_QONTO_ACCOUNT && env.OB_QONTO_TOKEN)
  const interval = Number(env.OB_MAIL_INTERVAL)
  const minutes =
    (imap || paperless) && Number.isInteger(interval) && interval >= 5 && interval <= 1440
      ? interval
      : 0
  let progress = new Map<string, string>()
  let running = false
  async function inbox(revision?: number, archive = false) {
    check(tenant && (archive ? paperless : imap) && !running, 'Postfach nicht bereit')
    running = true
    try {
      const s = await db.read(tenant)
      check(s && (revision === undefined || revision === s.revision), 'Stand prüfen')
      const payload: Awaited<ReturnType<typeof io.incoming>> = []
      let skipped = 0,
        more = false
      const next = new Map(progress)
      if (!archive && !env.OB_IMAP_SINCE) payload.push(...(await io.incoming(env, s)))
      else {
        const seen = new Set(s.documents.map((d) => d.hash))
        const full = Error('Stapel voll')
        let size = 0
        const batch: Progress = {
          get: (key) => next.get(key),
          put: (k, v) => next.set(k, v),
          archive: async () => {},
          skip: () => {
            skipped++
          },
          async accept(doc) {
            if (seen.has(doc.hash)) return
            size += doc.base64.length
            if (payload.length === 10 || size > 7000000) throw full
            seen.add(doc.hash)
            payload.push(doc)
          },
        }
        try {
          if (archive)
            await collectPaperless(
              paperlessConfig.parse({
                type: 'paperless',
                url: env.OB_PAPERLESS_URL,
                tag: Number(env.OB_PAPERLESS_TAG),
                since: env.OB_PAPERLESS_SINCE || s.year + '-01-01',
                tokenEnv: 'OB_PAPERLESS_TOKEN',
              }),
              batch,
              env
            )
          else
            await collectMail(
              mailbox.parse({
                type: 'imap',
                host: env.OB_IMAP_HOST,
                user: env.OB_IMAP_USER,
                folder: env.OB_IMAP_FOLDER || 'INBOX',
                passwordEnv: 'OB_IMAP_PASS',
                since: env.OB_IMAP_SINCE,
                senders: permittedSenders(env),
              }),
              batch,
              env
            )
        } catch (e) {
          if (e !== full) throw e
          more = true
        }
      }
      const cap = Number(env.OB_IMAP_LIMIT_MB ?? 100)
      check(Number.isSafeInteger(cap) && cap >= 1 && cap <= 1024, 'Postfachlimit prüfen')
      check(
        [...s.documents, ...payload].reduce((n, d) => n + d.base64.length, 0) <= cap * 1_000_000,
        'Belegkontingent ausgeschöpft'
      )
      if (payload.length)
        await execute(
          db,
          { name: archive ? 'Paperless-ngx' : 'IMAP', tenant, role: 'approve' },
          s.revision,
          {
            type: 'documents',
            payload,
          }
        )
      progress = next
      return {
        message:
          payload.length +
          ' neue Belege übernommen.' +
          (skipped ? ' ' + skipped + ' Hinweise zu Dateiformat oder Größe.' : '') +
          (more ? ' Weiterer Abruf nötig.' : ''),
      }
    } finally {
      running = false
    }
  }
  async function owner(actor: Actor, input: unknown): Promise<Result> {
    const data = serviceInput.parse(input),
      r = data.request
    check(actor.role === 'owner' && data.tenant === actor.tenant, 'Keine Berechtigung')
    const s = await db.read(actor.tenant)
    check(s, 'Firma prüfen')
    const enabled = actor.tenant === tenant
    if (r.type === 'status') {
      const grants = await db.links?.list(actor.tenant)
      return {
        links: grants?.map(({ id, title, expires }) => ({ id, title, expires })),
        bank: enabled && bank,
        imap: enabled && imap,
        historical: enabled && imap && !!env.OB_IMAP_SINCE,
        paperless: enabled && paperless,
        smtp: enabled && smtp,
        minutes: enabled ? minutes : 0,
      }
    }
    if (r.type === 'revoke') {
      check(await db.links?.revoke(actor.tenant, r.id), 'Freigabe fehlt')
      securityEvent('private', 'share-revoke', 200, actor.tenant, actor.name, r.id)
      return { message: 'Zugang widerrufen.' }
    }
    check(s.revision === data.revision, 'Stand prüfen')
    if (r.type === 'share') {
      check(db.links, 'Freigaben fehlen')
      const { title, signature, file } = document(s, r.scope)
      await file()
      const token = randomBytes(32).toString('base64url')
      const grantId = id()
      await db.links.add(
        {
          id: grantId,
          tenant: actor.tenant,
          title,
          signature,
          scope: r.scope,
          expires: new Date(Date.now() + r.days * 86400000).toISOString(),
        },
        digest(token)
      )
      securityEvent('private', 'share-create', 200, actor.tenant, actor.name, grantId)
      return { token }
    }
    check(enabled, 'Anbindung fehlt')
    if (r.type === 'paperless') return inbox(s.revision, true)
    if (r.type === 'mailbox') return inbox(s.revision)
    if (r.type === 'bank') {
      check(bank && !s.closed.includes(r.month), 'Verbindung und Monat prüfen')
      const payload = await io.qontoRows(s, r.month, env.OB_QONTO_ACCOUNT!, env.OB_QONTO_TOKEN!)
      if (payload.length) await execute(db, actor, s.revision, { type: 'bank', payload })
      return {
        message: payload.length
          ? payload.length + ' Umsätze im Posteingang zur Prüfung.'
          : 'Keine neuen Umsätze.',
      }
    }
    const preview = papers(s).find((p) => p.scope.kind === r.paper.kind && p.scope.id === r.paper.id)
    check(smtp && preview?.email === r.email, 'Empfänger prüfen')
    const previous = s.log.findLast((x) => x.ref === r.paper.id && x.action.startsWith('E-Mail · '))
    check(
      !previous ||
        previous.action.endsWith('an Mailserver übergeben') ||
        r.acknowledge === previous.revision,
      'Versandstatus prüfen'
    )
    const bytes = await document(s, r.paper).file()
    // Reserve this revision before SMTP so a double click cannot send twice.
    const record = async (state: State, result: string) => {
      const next = structuredClone(state)
      next.log.push({
        at: new Date().toISOString(),
        by: actor.name,
        role: actor.role,
        ...(actor.accessId ? { accessId: actor.accessId } : {}),
        ref: r.paper.id,
        revision: ++next.revision,
        action: 'E-Mail · ' + preview.title + ' · ' + r.email + ' · ' + result,
      })
      recordChanges(next, state)
      await db.save(actor.tenant, state.revision, next)
    }
    await record(s, 'angefordert')
    let outcome = 'SMTP-Status unklar'
    try {
      await io.outgoing(env, r.email, preview.subject, preview.body, bytes)
      outcome = 'an Mailserver übergeben'
    } finally {
      for (let attempt = 0; attempt < 3; attempt++) {
        const latest = await db.read(actor.tenant)
        check(latest, 'Versandstand prüfen')
        try {
          await record(latest, outcome)
          break
        } catch (error) {
          if (attempt === 2) throw error
        }
      }
    }
    return { message: 'PDF an den Mailserver übergeben.' }
  }
  async function exchange(token: string, input: unknown) {
    const r = portalAction.parse(input)
    const g = await db.links?.find(digest(token))
    check(g && Date.parse(g.expires) > Date.now(), 'Freigabe fehlt')
    const s = await db.read(g.tenant)
    check(s, 'Firma fehlt')
    const d = document(s, g.scope)
    check(d.signature === g.signature, 'Stand geändert')
    const info: PortalView = {
      company: s.company,
      expires: g.expires,
      title: g.title,
      advisor: g.scope.kind === 'advisor',
      decision: d.decision,
      status: d.status,
      until: d.until,
    }
    if (r.type === 'download') {
      const data = Buffer.from(await d.file())
      securityEvent('private', 'share-download', 200, g.tenant, undefined, g.id)
      return { data, zip: info.advisor }
    }
    if (r.type === 'decision') {
      check(d.decision && g.scope.kind === 'quote', 'Angebot nicht offen')
      await execute(db, { name: 'Kundenportal', tenant: g.tenant, role: 'approve' }, s.revision, {
        type: 'quoteStatus',
        id: g.scope.id,
        payload: { status: r.status, date: clock.format(new Date()), note: 'Kundenportal · ' + r.name },
      })
      info.decision = false
      info.status = r.status
    }
    securityEvent(
      'private',
      r.type === 'decision' ? 'share-decision' : 'share-preview',
      200,
      g.tenant,
      undefined,
      g.id
    )
    return { info }
  }
  async function poll() {
    if (imap) await inbox().catch(() => securityEvent('private', 'imap-failed', 500))
    if (paperless)
      await inbox(undefined, true).catch(() => securityEvent('private', 'paperless-failed', 500))
  }
  return { owner, exchange, inbox, minutes, poll }
}
