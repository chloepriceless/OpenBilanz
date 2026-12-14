import { corrections } from '../accounting/seal.ts'
import { matches } from '../accounting/index.ts'
import { today, type State } from '../core/schema.ts'
export function open(s: State) {
  const ignore = corrections(s)
  return s.invoices
    .filter((i) => !i.paidBy)
    .map((i) => ({
      ...i,
      overdue: i.due < today(),
      candidates: s.entries
        .filter(
          (e) =>
            !ignore.has(e.id) &&
            matches({ incoming: i.direction === 'out', cents: i.cents }, e) &&
            !s.invoices.some((x) => x.paidBy === e.id)
        )
        .map((e) => e.id),
    }))
}
export function reminder(s: State, i: State['invoices'][number]) {
  return (
    'Guten Tag,\n\nfür ' +
    i.description +
    ' ist noch ein Betrag von ' +
    (i.cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }) +
    ' offen. Als Fälligkeit ist der ' +
    i.due.split('-').reverse().join('.') +
    ' hinterlegt. Bitte prüfen Sie den Zahlungseingang.\n\nVielen Dank\n' +
    s.company
  )
}
