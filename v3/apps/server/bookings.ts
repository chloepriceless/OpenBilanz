import { createHash, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { z } from 'zod'
import type { Config } from './config.ts'
import { execute, type Store } from '../../packages/core/index.ts'
import { date, id, amount } from '../../packages/core/schema.ts'
import { fileView, inPeriod, protectedRows } from '../../packages/accounting/year-files.ts'
import legacy from '../../packages/fachlogik/index.cjs'
import type { V2Record } from '../../packages/database/v2.ts'

const receipt = z
  .union([z.string().regex(/^\d*$/), z.int().nonnegative()])
  .transform(String)
  .optional()
const row = z.strictObject({
  datum: date,
  soll: z.string().regex(/^\d+$/),
  haben: z.string().regex(/^\d+$/),
  text: z.string().max(400),
  betrag: z
    .number()
    .positive()
    .refine(
      (n) =>
        amount.safeParse(Math.round(n * 100)).success && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6
    ),
  belegnummer: receipt,
  belegposition: receipt,
})
const query = z.strictObject({
  mandant: z.string().min(1).default('standard'),
  jahr: z.string().regex(/^\d{4}$/),
  nurAnlegen: z.literal('true').optional(),
})
const digest = (token: string) => createHash('sha256').update(token).digest()
export function bookingAccess(api: Config['api'], header: string | undefined) {
  return !!api && timingSafeEqual(digest(header || ''), digest('Bearer ' + api.token))
}
export function bookingRoutes(app: FastifyInstance, db: Store, config: Config) {
  const opts = legacy.receipts.fromFeatures(config.options.features)
  const api = config.api
  async function handle(req: FastifyRequest, reply: FastifyReply) {
    const fail = (status: number, fehler: string) => reply.code(status).send({ fehler })
    if (!api) return fail(404, 'API deaktiviert')
    if (!bookingAccess(api, req.headers.authorization)) return fail(401, 'Nicht autorisiert')
    if (req.headers['x-openbilanz-tenant'] && req.headers['x-openbilanz-tenant'] !== api.tenant)
      return fail(403, 'Arbeitsbereich nicht freigegeben')
    const parsed = query.safeParse(req.query)
    if (!parsed.success) return fail(400, 'Mandant und vierstelliges Jahr erforderlich')
    const { mandant, jahr } = parsed.data
    if (parsed.data.nurAnlegen && req.method !== 'POST')
      return fail(400, 'nurAnlegen gilt nur für die Übernahme von Buchungen.')
    const state = await db.read(api.tenant)
    if (!state || state.profile !== 'capital') return fail(404, 'Arbeitsbereich fehlt')
    const book = fileView(state)
    const all = book.abschluesse.filter(
      (a) =>
        a.mandantId === mandant &&
        a.art === 'JAHRESABSCHLUSS' &&
        String(a.stichtag || a.gjBis).slice(0, 4) === jahr
    )
    if (all.length !== 1)
      return fail(
        all.length ? 409 : 404,
        all.length ? 'Mehrere Abschlüsse für dieses Jahr' : 'Jahresabschluss nicht gefunden'
      )
    const closing = all[0]
    const rows: V2Record[] = Array.isArray(closing.buchungen) ? closing.buchungen : []
    if (req.method === 'GET' || req.method === 'HEAD')
      return {
        mandant,
        jahr: Number(jahr),
        abschlussId: closing.id,
        buchungen: rows.map((b) => legacy.receipts.project(b, opts)),
      }
    if (closing.status === 'FESTGESTELLT') return fail(409, 'Abschluss ist festgestellt')
    const input = row.safeParse(req.body)
    if (!input.success || !inPeriod(closing, input.data.datum))
      return fail(400, 'Buchungsdaten und Geschäftsjahr prüfen')
    const b = input.data
    for (const k of ['belegnummer', 'belegposition'] as const) {
      if (k === 'belegnummer' ? opts.receiptNumber : opts.receiptPosition) continue
      if (b[k]) return fail(400, k + ' ist deaktiviert')
      delete b[k]
    }
    const matches = rows.filter(
      (x) =>
        x.datum === b.datum &&
        String(x.soll) === b.soll &&
        String(x.haben) === b.haben &&
        x.text === b.text
    )
    if (matches.length > 1) return fail(409, 'Buchungsschlüssel nicht eindeutig')
    const old = matches[0]
    if (old && parsed.data.nurAnlegen)
      return fail(409, 'Buchungsschlüssel bereits vorhanden. Keine Änderung vorgenommen.')
    if (
      old &&
      (old.fest ||
        old.storniert ||
        old.stornoVon ||
        !old.id ||
        String(old.id).startsWith('B-AR-') ||
        rows.some((r) => r.stornoVon === old.id) ||
        (book.connected === closing.id && protectedRows(state).has(String(old.id))))
    )
      return fail(409, 'Buchung geschützt oder storniert')
    const firm = book.unternehmen.find((u) => u.mandantId === mandant)
    const lookup = legacy.accounts.kontoFinderMit(
      Array.isArray(firm?.eigeneKonten) ? firm.eigeneKonten : []
    )
    if (!lookup(b.soll) || !lookup(b.haben)) return fail(400, 'Unbekanntes Konto')
    const check = legacy.validate.pruefe(b, { kontoFinden: lookup })
    if (check.fehler.length) return fail(400, check.fehler.join(' · '))
    if (
      old &&
      (['belegnummer', 'belegposition'] as const).some(
        (k) => b[k] !== undefined && String(old[k] ?? '') !== b[k]
      )
    )
      check.warnungen.push(
        'Belegangabe einer vorhandenen Buchung geändert. Belegnummer und Position gehören nicht zum Schlüssel. Für getrennte Buchungen jeweils einen eindeutigen Text verwenden.'
      )
    const next: V2Record = { ...(old || { id: 'B-API-' + id() }), ...b }
    const datevWarning = legacy.datev.belegHinweis(next, opts)
    if (datevWarning) check.warnungen.push(datevWarning)
    if (old) rows[rows.indexOf(old)] = next
    else rows.push(next)
    closing.buchungen = rows
    closing.letztesErfassungsdatum = b.datum
    closing.protokoll = [
      ...(Array.isArray(closing.protokoll) ? closing.protokoll : []),
      {
        zeit: new Date().toISOString(),
        text: 'API · Buchung ' + next.id + (old ? ' aktualisiert' : ' angelegt'),
      },
    ]
    try {
      await execute(db, { name: 'Buchungs-API', tenant: api.tenant, role: 'owner' }, state.revision, {
        type: 'yearFile',
        op: 'save',
        mandant,
        closing,
      })
    } catch {
      return fail(409, 'Speicherung abgelehnt. Datenstand, Sperren und Verknüpfungen prüfen.')
    }
    return reply.code(old ? 200 : 201).send({
      aktion: old ? 'updated' : 'inserted',
      buchung: legacy.receipts.project(next, opts),
      warnungen: check.warnungen,
    })
  }
  app.get('/api/buchungen', handle)
  app.post('/api/buchungen/upsert', { bodyLimit: 64000 }, handle)
}
