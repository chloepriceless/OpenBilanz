import { displayEntries } from '../documents/links.ts'
import { bankAccount } from '../accounting/split.ts'
import { reversalLinks } from '../accounting/seal.ts'
import { sum, type State, type Entry } from '../core/schema.ts'
import { balance, missing, finder } from '../accounting/index.ts'
import { open } from '../invoices/index.ts'
// Each entry counts in the month of its own date. A reversal reduces the flow it corrects
// in its own month, so a later storno never changes the figures of a sealed month.
export function cashflow(s: State) {
  const links = reversalLinks(s)
  return Array.from({ length: 12 }, (_, i) => {
    const entries = s.entries.filter(
      (x) =>
        bankAccount(x.debit) !== bankAccount(x.credit) &&
        x.credit !== '9000' &&
        x.debit !== '9000' &&
        +x.date.slice(5, 7) === i + 1
    )
    const total = (field: 'debit' | 'credit') =>
      sum(
        entries.flatMap((e) =>
          links.has(e.id)
            ? bankAccount(e[field === 'debit' ? 'credit' : 'debit'])
              ? [-e.cents]
              : []
            : bankAccount(e[field])
              ? [e.cents]
              : []
        )
      )
    return { month: i + 1, incoming: total('debit'), outgoing: total('credit') }
  })
}
export function dashboard(s: State) {
  const { totals, guv, unknown } = balance(s),
    lookup = finder(s)
  const cash = sum(
    Object.entries(totals)
      .filter(([nr]) => bankAccount(nr))
      .map(([, bank]) => bank.soll - bank.haben)
  )
  const openItems = open(s)
  const revenue = sum(
    Object.entries(totals)
      .filter(([nr]) => lookup(nr)?.kat === 'umsatz')
      .map(([, v]) => v.haben - v.soll)
  )
  return {
    company: s.company,
    year: s.year,
    cash,
    revenue,
    profit: Math.round(guv.jahresergebnis * 100),
    unmatched: s.bank.filter((x) => !x.entry).length,
    missing: displayEntries(s).filter(missing).length,
    overdue: openItems.filter((i) => i.overdue).length,
    open: openItems.length,
    forecast:
      cash + sum(openItems.map((i) => (i.direction === 'out' ? i.outstanding : -i.outstanding))),
    unknown,
  }
}
export function report(s: State, filter: { search?: string; account?: string; month?: number } = {}) {
  const q = filter.search?.toLowerCase()
  return displayEntries(s).filter(
    (e) =>
      (!q || [e.text, e.debit, e.credit, e.date].join(' ').toLowerCase().includes(q)) &&
      (!filter.month || Number(e.date.slice(5, 7)) === filter.month) &&
      (!filter.account || e.debit === filter.account || e.credit === filter.account)
  )
}
export const cell = (x: string) =>
  '"' + (/^[\s]*[=@+\-]/.test(x) ? "'" : '') + x.replaceAll('"', '""') + '"'
export function csv(rows: Entry[]) {
  return [
    'Datum;Text;Soll;Haben;Betrag',
    ...rows.map((e) =>
      [e.date, e.text, e.debit, e.credit, (e.cents / 100).toFixed(2).replace('.', ',')]
        .map(cell)
        .join(';')
    ),
  ].join('\r\n')
}

export function workspaceSummary(
  s: State,
  actor: Pick<import('../permissions/index.ts').Actor, 'tenant' | 'role' | 'accessId'>
) {
  const { company, year, cash, unmatched, open } = dashboard(s)
  return {
    tenant: actor.tenant,
    role: actor.role,
    ...(actor.accessId ? { accessId: actor.accessId } : {}),
    company,
    year,
    cash,
    unmatched,
    open,
    drafts: s.drafts.length,
  }
}
export type WorkspaceSummary = ReturnType<typeof workspaceSummary>
