import { quoteInfo } from '../invoices/sales.ts'
import { remaining } from '../invoices/ledger.ts'
import { invoiceDates } from '../invoices/plans.ts'
import { today, type State } from '../core/schema.ts'
import { occurrences } from '../automation/recurring.ts'
import { assetRegister } from '../accounting/assets.ts'
import { dashboard } from './index.ts'
export function workload(s: State, asOf = today()) {
  const k = dashboard(s),
    personal = s.tasks.filter((x) => !x.done).sort((a, b) => a.due.localeCompare(b.due))
  const due = s.series
    .flatMap((r) => occurrences(s, r, asOf))
    .filter((x) => x.status === 'Fällig' || (x.status === 'Ähnlicher Satz' && x.date <= asOf)).length
  const used = new Set([
    ...s.entries.map((e) => e.document),
    ...s.drafts.map((d) => (d.value.type === 'booking' ? d.value.payload.document : undefined)),
  ])
  const work = [
    {
      page: 'Angebote',
      label: 'Angebote nachfassen',
      count: s.quotes.filter((q) => quoteInfo(s, q, asOf).due).length,
    },
    {
      page: 'Rechnungen',
      label: 'Überfällige Posten',
      count: s.invoices.filter((i) => !i.paidBy && i.due < asOf && remaining(s, i) > 0).length,
    },
    {
      page: 'Rechnungen',
      label: 'Fällige Rechnungsserien',
      count: s.invoicePlans
        .flatMap((p) => invoiceDates(s, p, asOf))
        .filter((d) => d.status === 'Fällig').length,
    },
    { page: 'Posteingang', label: 'Entwürfe prüfen', count: s.drafts.length },
    { page: 'Automationen', label: 'Fällige Serientermine', count: due },
    { page: 'Bank', label: 'Bankumsätze zuordnen', count: k.unmatched },
    {
      page: 'Belege',
      label: 'Belege ohne Zuordnung',
      count: s.documents.filter((d) => !used.has(d.id)).length,
    },
    { page: 'Fehlende Belege', label: 'Buchungen ohne Beleg', count: k.missing },
    {
      page: 'Anlagen',
      label: 'AfA vorbereiten',
      count: assetRegister(s).filter((a) => a.canPropose).length,
    },
  ]
  return {
    asOf,
    work,
    personal,
    overdue: personal.filter((x) => x.due < asOf).length,
    done: s.tasks.filter((x) => x.done).length,
  }
}
