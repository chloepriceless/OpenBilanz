import { sum, today, type State } from '../core/schema.ts'
import { remaining, type Invoice } from '../invoices/ledger.ts'

export function partnerReport(s: State, asOf = today()) {
  const groups = new Map<string, Invoice[]>()
  for (const i of s.invoices) {
    const key = i.contactId ? 'contact:' + i.contactId : 'manual:' + i.customer
    const items = groups.get(key) ?? []
    items.push(i)
    groups.set(key, items)
  }
  return [...groups]
    .map(([key, items]) => {
      const contact = s.contacts.find((c) => c.id === items[0].contactId)
      const rows = items
        .map((i) => ({ i, amount: remaining(s, i) }))
        .sort((a, b) => a.i.due.localeCompare(b.i.due))
      const total = (direction: Invoice['direction'], late = false) =>
        sum(
          rows
            .filter(({ i }) => i.direction === direction && (!late || i.due < asOf))
            .map((r) => r.amount)
        )
      const open = rows.filter((r) => r.amount)
      return {
        key,
        name: contact?.name ?? items[0].customer,
        contactId: contact?.id,
        receivable: total('out'),
        payable: total('in'),
        overdue: total('out', true),
        overduePayable: total('in', true),
        next: open[0]?.i.due,
        count: open.length,
        rows,
      }
    })
    .sort(
      (a, b) =>
        b.overdue - a.overdue ||
        b.overduePayable - a.overduePayable ||
        b.receivable - a.receivable ||
        a.name.localeCompare(b.name, 'de')
    )
}
