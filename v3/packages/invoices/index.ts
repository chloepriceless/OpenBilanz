import { corrections } from '../accounting/seal.ts'
import { check, today, type State, type Entry } from '../core/schema.ts'
import { reference, payments, totals, type Invoice } from './ledger.ts'

export function validateInvoice(s: State, i: Omit<Invoice, 'id'>) {
  check(
    !i.lines || totals(i.lines)?.gross === i.cents,
    'Rechnungspositionen und Bruttobetrag stimmen nicht überein'
  )
  if (i.contactId) {
    const c = s.contacts.find((c) => c.id === i.contactId)
    check(
      c &&
        !c.archived &&
        c.name === i.customer &&
        (c.kind === 'Beides' || c.kind === (i.direction === 'out' ? 'Kunde' : 'Lieferant')),
      'Kontakt und Zahlungsrichtung prüfen'
    )
  }
  const ref = reference(i)
  if (ref)
    check(
      !s.invoices.some((x) => reference(x) === ref) &&
        !s.drafts.some((d) => d.value.type === 'invoice' && reference(d.value.payload) === ref),
      'Rechnungsnummer bereits vergeben'
    )
}

export function remaining(s: State, i: Invoice) {
  if (i.paidBy) return 0
  return (
    i.cents -
    (i.priorPaid ?? 0) -
    (i.instalments || []).reduce((total, key) => total + s.entries.find((e) => e.id === key)!.cents, 0)
  )
}

export function availablePayments(s: State) {
  const ignore = corrections(s)
  for (const i of s.invoices) for (const id of payments(i)) ignore.add(id)
  return s.entries.filter(
    (e) =>
      !ignore.has(e.id) &&
      e.debit !== '9000' &&
      e.credit !== '9000' &&
      (e.credit === '1800' || e.debit === '1800')
  )
}

export const directionFits = (e: Entry, i: Invoice) =>
  (i.direction === 'out' ? e.debit : e.credit) === '1800'
export function applyPayment(s: State, i: Invoice, e: Entry, partial: boolean) {
  const due = remaining(s, i)
  check(
    availablePayments(s).includes(e) &&
      directionFits(e, i) &&
      (partial ? e.cents < due : e.cents === due),
    'Zahlung nicht zuordenbar'
  )
  if (partial) (i.instalments ??= []).push(e.id)
  else i.paidBy = e.id
}

export function open(s: State) {
  const available = availablePayments(s)
  return s.invoices
    .filter((i) => !i.paidBy)
    .map((i) => {
      const outstanding = remaining(s, i)
      return {
        ...i,
        outstanding,
        overdue: i.due < today(),
        candidates: available
          .filter((e) => directionFits(e, i) && e.cents === outstanding)
          .map((e) => e.id),
      }
    })
}
export function reminder(s: State, i: Invoice) {
  return (
    'Guten Tag,\n\nfür ' +
    [i.number, i.description].filter(Boolean).join(' · ') +
    ' ist noch ein Betrag von ' +
    (remaining(s, i) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }) +
    ' offen. Als Fälligkeit ist der ' +
    i.due.split('-').reverse().join('.') +
    ' hinterlegt. Bitte prüfen Sie den Zahlungseingang.\n\nVielen Dank\n' +
    s.company
  )
}
