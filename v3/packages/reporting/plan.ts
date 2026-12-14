import { remaining } from '../invoices/index.ts'
import { sum, type State } from '../core/schema.ts'
import { dashboard } from './index.ts'
export type Position = State['items'][number]
// Cash movements are estimates. No entry is posted automatically.
export function annualInterest(p: Position) {
  if (p.kind !== 'Darlehen' || !p.bps) return 0
  return Math.round((p.cents * p.bps) / 10000)
}
export function planning(s: State, asOf: string) {
  const positions = s.items
  let balance = dashboard(s).cash
  return Array.from({ length: 6 }, (_, i) => {
    const start = new Date(Date.UTC(+asOf.slice(0, 4), +asOf.slice(5, 7) - 1 + i, 1))
    const month = start.toISOString().slice(0, 7)
    const invoices = s.invoices.filter(
      (x) => !x.paidBy && (x.due.slice(0, 7) === month || (i === 0 && x.due.slice(0, 7) < month))
    )
    const income = sum(invoices.filter((x) => x.direction === 'out').map((x) => remaining(s, x)))
    const expense = sum(invoices.filter((x) => x.direction === 'in').map((x) => remaining(s, x)))
    const recurring = sum(
      positions
        .filter(
          (x) =>
            x.kind === 'Vertrag' &&
            x.monthly &&
            x.date.slice(0, 7) <= month &&
            (!x.end || x.end.slice(0, 7) >= month)
        )
        .map((x) => x.cents)
    )
    balance = sum([balance, income, -expense, -recurring])
    return { month, income, expense, recurring, balance }
  })
}
export function valuations(s: State) {
  const tracked = s.items.filter((p) =>
    ['Depot', 'Beteiligung', 'Immobilie', 'Fremdwährung'].includes(p.kind)
  )
  const cost = sum(tracked.map((p) => p.cents)),
    current = sum(tracked.map((p) => p.current ?? p.cents))
  return {
    cost,
    current,
    delta: current - cost,
    loans: sum(s.items.filter((x) => x.kind === 'Darlehen').map((x) => x.cents)),
    interest: sum(s.items.map(annualInterest)),
  }
}
