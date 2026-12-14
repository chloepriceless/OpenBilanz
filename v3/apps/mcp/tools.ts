import { inventory } from '../../packages/reporting/business.ts'
import { quoteInfo } from '../../packages/invoices/sales.ts'
import { totals } from '../../packages/invoices/ledger.ts'
import { jobReport, completed, billState } from '../../packages/invoices/jobs.ts'
import { invoiceDates } from '../../packages/invoices/plans.ts'
import { partnerReport } from '../../packages/reporting/partners.ts'
import { projection } from '../../packages/reporting/plan.ts'
import { answer, askSchema } from '../../packages/reporting/assistant.ts'
import { workload } from '../../packages/reporting/tasks.ts'
import { occurrences } from '../../packages/automation/recurring.ts'
import { suggestion, documentMatches } from '../../packages/documents/suggestions.ts'
import { annualReview } from '../../packages/reporting/annual.ts'
import { assetRegister } from '../../packages/accounting/assets.ts'
import { review } from '../../packages/automation/review.ts'
import { version } from '../../packages/core/version.ts'
import { closingReport } from '../../packages/reporting/closing.ts'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { execute, type Store } from '../../packages/core/index.ts'
import {
  today,
  booking,
  bankRow,
  invoice,
  rule,
  check,
  account,
  type State,
  type Action,
} from '../../packages/core/schema.ts'
import { ownerReport } from '../../packages/reporting/owner.ts'
import { cashflow, report } from '../../packages/reporting/index.ts'
import { balance, missing } from '../../packages/accounting/index.ts'
import { open } from '../../packages/invoices/index.ts'
import { deadlines, estimate } from '../../packages/tax/index.ts'
import { authorize, type Actor } from '../../packages/permissions/index.ts'

const filters = z.strictObject({
  search: z.string().max(120).optional(),
  account: account.optional(),
  month: z.int().min(1).max(12).optional(),
})
const page = filters.extend({
  offset: z.int().nonnegative().default(0),
  limit: z.int().min(1).max(100).default(50),
})
const output = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
})
export function tools(store: Store, actor: Actor) {
  authorize(actor, 'read')
  const server = new McpServer({ name: 'openbilanz', version })
  async function read() {
    const s = await store.read(actor.tenant)
    check(s, 'Mandant fehlt')
    return s
  }
  function query<T extends z.ZodObject>(
    name: string,
    description: string,
    input: T,
    run: (s: State, p: z.output<T>) => unknown
  ) {
    server.registerTool(
      name,
      {
        description,
        inputSchema: input as z.ZodObject,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async (args: unknown) => output(run(await read(), input.parse(args)))
    )
  }
  function view(name: string, description: string, run: (s: State) => unknown) {
    query(name, description, z.strictObject({}), run)
  }
  view('get_company', 'Freigegebene Firma und Geschäftsjahr', (s) => ({
    name: s.company,
    profile: s.profile,
    year: s.year,
    revision: s.revision,
  }))
  view(
    'get_dashboard',
    'Journal, Auftragsbestand, Rentabilität, vorläufige EÜR und Reisekosten in EUR-Cent',
    (s) => {
      const { k, indicators } = ownerReport(s)
      return { ...k, indicators }
    }
  )
  view('get_cashflow', 'Monatliche Bankbewegungen in EUR-Cent', cashflow)
  view('get_balance_sheet', 'Vorläufige Journalbilanz in EUR und nicht zugeordnete Konten', (s) => {
    const b = balance(s)
    return { bilanz: b.bilanz, unknown: b.unknown }
  })
  view('get_profit_loss', 'Vorläufige Journal-GuV in EUR', (s) => balance(s).guv)
  view('get_deadlines', 'Berechnete Fristen ohne Erledigungsstatus', deadlines)
  view(
    'get_tax_estimate',
    'Unverbindliche Modellrechnung für Kapitalgesellschaften in EUR',
    (s) =>
      estimate(s) ?? {
        available: false,
        reason: 'Keine persönliche Steuerberechnung für Einzelunternehmen.',
      }
  )
  view(
    'list_open_invoices',
    'Offene Posten in EUR-Cent. cents ist der Gesamtbetrag, outstanding der Restbetrag.',
    open
  )
  query(
    'check_closing',
    'Monatsprüfung mit Sperren und Prüfsummen. Optional month 1–12, Bei Monatsauswahl enthält review priorisierte Aufgaben, mögliche Doppelbuchungen und Zahlungsfluss im Vergleich zum Vormonat. Beträge in Cent.',
    filters.pick({ month: true }),
    (s, { month }) => closingReport(s, month)
  )
  query('list_transactions', 'Journal in EUR-Cent, maximal 100 Treffer je Aufruf', page, (s, f) =>
    report(s, f).slice(f.offset, f.offset + f.limit)
  )
  query('find_missing_documents', 'Fehlende Belegverknüpfungen', page, (s, f) =>
    report(s, f)
      .filter(missing)
      .slice(f.offset, f.offset + f.limit)
  )
  query(
    'create_report',
    'Kontensalden in EUR-Cent für den gefilterten Zeitraum',
    filters,
    (s, f) => balance({ ...s, entries: report(s, f) }).totals
  )
  view(
    'get_annual_review',
    'Prüfliste zum Jahresabschluss mit offenen Schritten und Summen in EUR-Cent',
    annualReview
  )
  const slice = page.pick({ offset: true, limit: true })
  query(
    'list_quotes',
    'Angebote mit Status und Wiedervorlage, netto und brutto in Cent. Ohne Anschriften, Notizen und Einkaufspreise.',
    slice,
    (s, p) =>
      s.quotes.slice(p.offset, p.offset + p.limit).map((q) => ({
        number: q.number,
        customer: q.customer,
        date: q.date,
        validUntil: q.validUntil,
        ...quoteInfo(s, q),
        ...totals(q.lines),
      }))
  )
  query(
    'list_jobs',
    'Aufträge, Kosten und Deckungsbeitrag in EUR-Cent ohne Adressen, Mitarbeitende und Notizen. net und billed netto, paid und outstanding brutto. Bei fehlenden Kosten bleibt margin leer.',
    slice,
    (s, p) =>
      s.jobs.slice(p.offset, p.offset + p.limit).map((j) => ({
        id: j.id,
        number: j.number,
        title: j.title,
        customer: j.customer,
        status: j.status,
        confirmations: j.papers?.filter((d) => d.kind === 'confirmation').length ?? 0,
        deliveries: j.papers?.filter((d) => d.kind === 'delivery').length ?? 0,
        target: j.target,
        budget: j.budget,
        plannedCost: j.plannedCost,
        final: completed(s, j),
        inReview: j.bills.some((b) => billState(s, b).draft),
        ...jobReport(s, j),
      }))
  )
  query(
    'list_articles',
    'Aktive Artikel und Freitextvorlagen. stock enthält Bestand, Mindestmenge, offene Bestellungen und Nachbestellbedarf in Verkaufseinheiten. unitCents ist der Nettoverkaufspreis. Platzhalter und fehlende Felder vor dem Entwurf ausfüllen.',
    slice,
    (s, p) => {
      const stock = new Map(
        inventory(s).map((r) => [
          r.article.id,
          {
            quantity: r.units / 1000,
            minimum: r.min / 1000,
            ordered: r.ordered / 1000,
            reorder: r.reorder / 1000,
          },
        ])
      )
      return s.articles
        .filter((a) => !a.archived)
        .slice(p.offset, p.offset + p.limit)
        .map(({ purchaseCents, ...item }) => ({ ...item, stock: stock.get(item.id) }))
    }
  )
  query(
    'list_invoice_series',
    'Rechnungsserien mit Terminstatus und Bruttobetrag in EUR-Cent.',
    slice,
    (s, p) =>
      s.invoicePlans.slice(p.offset, p.offset + p.limit).map((plan) => ({
        id: plan.id,
        name: plan.name,
        cents: plan.template.cents,
        dates: invoiceDates(s, plan),
      }))
  )
  query(
    'list_partner_balances',
    'Offene und überfällige Forderungen und Verbindlichkeiten je Geschäftspartner in EUR-Cent, ohne Adressen und Notizen.',
    slice,
    (s, p) =>
      partnerReport(s)
        .slice(p.offset, p.offset + p.limit)
        .map(({ rows, ...summary }) => summary)
  )
  query('list_contacts', 'Aktive Kontakte ohne Anschriften, Kontaktdaten oder Notizen', slice, (s, p) =>
    s.contacts
      .filter((c) => !c.archived)
      .slice(p.offset, p.offset + p.limit)
      .map(({ id, name, kind }) => ({ id, name, kind }))
  )
  query(
    'list_scenarios',
    'Gespeicherte Finanzpläne über sechs Monate. Basis, Szenario und Abstand zum Mindestbestand in EUR-Cent.',
    slice,
    (s, p) =>
      s.scenarios.slice(p.offset, p.offset + p.limit).map((x) => ({
        id: x.id,
        name: x.name,
        months: projection(s, today().startsWith(s.year + '-') ? today() : s.year + '-12-31', x),
      }))
  )
  query(
    'list_assets',
    'Anlagen und lineare Pläne in EUR-Cent, einschließlich AfA-Entwürfen',
    slice,
    (s, p) => assetRegister(s).slice(p.offset, p.offset + p.limit)
  )
  query(
    'suggest_bank_matches',
    'Unverbundene Bankumsätze mit Kandidaten. entry markiert eindeutige Treffer. proposal enthält die Kontierung aus einer Regel oder früheren Buchungen (history = Anzahl). receipt enthält den Belegtreffer mit Datum und gegebenenfalls Rechnungsnummer. Keine Übernahme.',
    slice,
    (s, p) => review(s).bank.slice(p.offset, p.offset + p.limit)
  )
  view('get_tasks', 'Offene Aufgaben, Fälligkeiten und Arbeitsvorrat der Firma', (s) => workload(s))
  query('list_recurring', 'Serien mit Terminen und Entwurfsstatus', slice, (s, p) =>
    s.series.slice(p.offset, p.offset + p.limit).map((r) => ({ ...r, dates: occurrences(s, r) }))
  )
  query(
    'suggest_documents',
    'Erkannte Werte und Zuordnungsvorschläge ohne vollständigen Belegtext',
    slice,
    (s, p) => {
      const index = documentMatches(s)
      return s.documents.slice(p.offset, p.offset + p.limit).map((d) => suggestion(s, d, index))
    }
  )
  query(
    'ask_finance',
    'Deutsche Finanzfrage zu Bank, Rechnungen, Liquidität, Ergebnis, Zahlungsfluss, Belegen oder Abschluss. Lokale Auswertung ohne externes Modell.',
    askSchema,
    (s, p) => answer(s, p.question, p.month)
  )
  if (actor.role !== 'read') {
    function propose<T extends z.ZodObject>(
      name: string,
      description: string,
      input: T,
      build: (p: z.output<T>) => Action
    ) {
      server.registerTool(
        name,
        {
          description: description + ' Nur Entwurf. Beträge in EUR-Cent. Keine automatische Freigabe.',
          inputSchema: input as z.ZodObject,
          annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        },
        async (args: unknown) => {
          const s = await read()
          const saved = await execute(store, actor, s.revision, build(input.parse(args)))
          return output({ status: 'zur Prüfung', id: saved.drafts.at(-1)?.id })
        }
      )
    }
    propose('propose_booking', 'SKR04-Buchung vorschlagen.', booking, (payload) => ({
      type: 'booking',
      payload,
    }))
    propose(
      'create_invoice_draft',
      'Offenen Posten vorbereiten. out = Forderung, in = Verbindlichkeit. cents ist der Gesamtbetrag brutto. Optionale lines mit quantity, unitCents netto, rate in Prozent und text.',
      invoice,
      (payload) => ({ type: 'invoice', payload })
    )
    propose('propose_rule', 'Regel für Bankumsätze vorschlagen.', rule, (payload) => ({
      type: 'rule',
      payload,
    }))
    propose(
      'import_bank_statement',
      'Strukturierte Umsätze prüfen lassen.',
      z.strictObject({ rows: z.array(bankRow).min(1).max(500) }),
      (p) => ({ type: 'bank', payload: p.rows })
    )
  }
  return server
}
