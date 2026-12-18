import { isSmallBusiness } from '../accounting/company.ts'
import { bankAccount } from '../accounting/split.ts'
import { gross } from '../accounting/split.ts'
import { noticeStatus } from './notices.ts'
import { checkTax } from './tax.ts'
import { numberTaken } from './cancel.ts'
import { remaining } from './ledger.ts'
export { remaining } from './ledger.ts'
import { corrections } from '../accounting/seal.ts'
import { check, today, type State, type Entry } from '../core/schema.ts'
import { reference, payments, totals, type Invoice } from './ledger.ts'

export function validateInvoice(s: State, i: Omit<Invoice, 'id'>) {
  if (i.direction === 'out' && i.lines) checkTax(i.lines, { small: isSmallBusiness(s) }, false)
  check(
    i.direction === 'out' || !i.lines?.some((l) => l.category || l.exemption),
    'Steuerkategorien gelten nur für Ausgangsrechnungen.'
  )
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
  if (i.receipt) {
    check(i.direction === 'in' && s.documents.some((d) => d.id === i.receipt), 'Originalbeleg prüfen')
    check(
      !s.invoices.some((x) => x.receipt === i.receipt) &&
        !s.drafts.some((d) => d.value.type === 'invoice' && d.value.payload.receipt === i.receipt),
      'Beleg bereits einer Rechnung zugeordnet'
    )
  }
  const ref = reference(i)
  if (ref)
    check(
      !s.invoices.some((x) => reference(x) === ref) &&
        !s.drafts.some((d) => d.value.type === 'invoice' && reference(d.value.payload) === ref) &&
        (i.direction === 'in' || !numberTaken(s, i.number!)),
      'Rechnungsnummer bereits vergeben'
    )
}

export function availablePayments(s: State) {
  const ignore = corrections(s)
  for (const i of s.invoices) for (const id of payments(i)) ignore.add(id)
  return s.entries.filter(
    (e) =>
      !e.taxOf &&
      !ignore.has(e.id) &&
      e.debit !== '9000' &&
      e.credit !== '9000' &&
      bankAccount(e.credit) !== bankAccount(e.debit)
  )
}

export const directionFits = (e: Entry, i: Invoice) =>
  bankAccount(i.direction === 'out' ? e.debit : e.credit) &&
  (!(i.journal || i.legacy) || e.credit === '1200')
export function applyPayment(s: State, i: Invoice, e: Entry, partial: boolean) {
  const due = remaining(s, i)
  check(
    availablePayments(s).includes(e) &&
      directionFits(e, i) &&
      (partial ? gross(e) < due : gross(e) === due),
    'Zahlung nicht zuordenbar'
  )
  if (partial) (i.instalments ??= []).push(e.id)
  else i.paidBy = e.id
}

export function open(s: State) {
  const available = availablePayments(s)
  return s.invoices
    .filter((i) => !i.paidBy && !i.cancelled)
    .map((i) => {
      const outstanding = remaining(s, i)
      const { notices: history, ...data } = i
      return {
        ...data,
        lines: i.lines?.map(({ travel, ...line }) => line),
        followUp: i.direction === 'out' && i.due < today() ? noticeStatus(i) : undefined,
        outstanding,
        overdue: i.due < today(),
        candidates: available
          .filter((e) => directionFits(e, i) && gross(e) === outstanding)
          .map((e) => e.id),
      }
    })
}
const day = (date: string) => date.split('-').reverse().join('.')
export function reminder(s: State, i: Invoice) {
  const { level, action } = noticeStatus(i)
  const total = (remaining(s, i) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })
  return [
    action + ' · ' + [i.number, i.description].filter(Boolean).join(' · '),
    'Guten Tag,',
    'von der Rechnung mit Fälligkeit am ' +
      day(i.due) +
      ' sind noch ' +
      total +
      ' offen.' +
      (i.reminded ? ' Unsere letzte Nachricht hierzu war am ' + day(i.reminded) + '.' : ''),
    level
      ? 'Bitte überweisen Sie den offenen Betrag oder melden Sie sich bei Rückfragen bei uns.'
      : 'Bitte prüfen Sie die Zahlung und überweisen Sie gegebenenfalls den offenen Betrag.',
    'Falls sich Ihre Zahlung mit dieser Nachricht überschnitten hat, betrachten Sie diese bitte als gegenstandslos.',
    'Freundliche Grüße\n' + s.company,
  ].join('\n\n')
}
