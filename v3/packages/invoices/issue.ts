import { accountNumber } from './giro.ts'
import { plusDays } from '../automation/calendar.ts'
import { giroText } from './giro.ts'
import { check, type Action, type State } from '../core/schema.ts'
import { reference, totals, type Invoice, type Line } from './ledger.ts'
export type Letter = State['letters'][number]
export type Issue = Extract<Action, { type: 'issue' }>
// With a payment term the due date starts on the invoice date instead of the draft's estimate.
export const dueDate = (i: Invoice, a: Pick<Issue, 'date' | 'terms'>) =>
  a.terms === undefined ? i.due : plusDays(a.date, a.terms)
export function linesFor(i: Invoice, rate?: number): Line[] {
  if (i.lines) return i.lines
  check(rate !== undefined, 'Steuersatz auswählen')
  const lines = [
    { quantity: 1, text: i.description, rate, unitCents: Math.round((i.cents * 100) / (100 + rate)) },
  ]
  check(
    totals(lines)?.gross === i.cents,
    'Bruttobetrag und Steuersatz passen nicht centgenau zusammen.'
  )
  return lines
}
export function prepareLetter(s: State, a: Issue): Letter {
  const i = s.invoices.find((x) => x.id === a.id)
  check(
    i && i.direction === 'out' && !s.letters.some((x) => x.invoice === a.id),
    'Ausgangsrechnung prüfen'
  )
  check(
    !i.paidBy && !i.priorPaid && !i.instalments?.length,
    'Für diesen Posten sind bereits Zahlungen erfasst.'
  )
  check(s.stationery, 'Bitte zuerst das Briefpapier einrichten.')
  check(a.terms === undefined || !i.slot, 'Die Fälligkeit folgt der Rechnungsserie.')
  const due = dueDate(i, a)
  check(
    a.date.startsWith(s.year + '-') && a.date <= due,
    'Rechnungsdatum muss im Geschäftsjahr und spätestens am Fälligkeitstag liegen.'
  )
  check(!i.number || i.number === a.number, 'Rechnungsnummer nicht veränderbar')
  const ref = reference({ ...i, number: a.number })
  check(
    !s.invoices.some((x) => x.id !== i.id && reference(x) === ref) &&
      !s.drafts.some((d) => d.value.type === 'invoice' && reference(d.value.payload) === ref),
    'Rechnungsnummer bereits vergeben'
  )
  const rows = linesFor(i, a.rate)
  if (s.business?.small)
    check(
      rows.every((l) => !l.rate),
      '§ 19 UStG aktiv. Ausgangspositionen ohne Umsatzsteuer anlegen.'
    )
  check(accountNumber(s.stationery.iban), 'IBAN im Briefpapier prüfen.')
  if (a.giro)
    check(
      giroText(s.company, s.stationery.iban, a.number, i.cents),
      'Für den QR-Code eine gültige deutsche IBAN, einen Firmennamen bis 70 Zeichen und eine einzeilige Rechnungsnummer angeben.'
    )
  return {
    small: s.business?.small || undefined,
    invoice: i.id,
    ...(a.giro ? { giro: true } : {}),
    number: a.number,
    date: a.date,
    service: a.service,
    company: s.company,
    recipient: i.customer,
    address: a.address,
    stationery: structuredClone(s.stationery),
    rate: i.lines ? undefined : a.rate,
  }
}
export function issue(s: State, a: Issue) {
  const item = prepareLetter(s, a)
  const i = s.invoices.find((i) => i.id === a.id)!
  i.number = item.number
  i.due = dueDate(i, a)
  s.letters.push(item)
}
