import { isSmallBusiness, journalDate } from '../accounting/company.ts'
import { issuedHash } from './evidence.ts'
import { postInvoice } from './postings.ts'
import { accountNumber } from './giro.ts'
import { plusDays } from '../automation/calendar.ts'
import { giroText } from './giro.ts'
import { check, type Action, type State } from '../core/schema.ts'
import { totals, type Invoice, type Line } from './ledger.ts'
import { numberTaken } from './cancel.ts'
import legacy from '../fachlogik/index.cjs'
import { checkTax } from './tax.ts'
import { xrechnung } from './xrechnung.ts'
export type Letter = State['letters'][number]
export type Issue = Extract<Action, { type: 'issue' }>
// With a payment term the due date starts on the invoice date instead of the draft's estimate.
export const dueDate = (i: Invoice, a: Pick<Issue, 'date' | 'terms'>) =>
  a.terms === undefined ? i.due : plusDays(a.date, a.terms)
export function linesFor(
  i: Invoice,
  rate?: number,
  tax: Pick<Letter, 'category' | 'exemption'> = {}
): Line[] {
  if (i.lines) return i.lines
  check(rate !== undefined, 'Steuersatz auswählen')
  const lines = [
    {
      quantity: 1,
      text: i.description,
      rate,
      unitCents: Math.round((i.cents * 100) / (100 + rate)),
      ...(tax.category ? { category: tax.category } : {}),
      ...(tax.exemption ? { exemption: tax.exemption } : {}),
    },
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
    !i.legacy,
    'Diese Rechnung wurde bereits in V2 ausgestellt oder in den Jahresakten festgeschrieben. Das Original bleibt maßgeblich und wird nicht neu ausgestellt.'
  )
  check(
    !i.paidBy && !i.priorPaid && !i.instalments?.length,
    'Für diesen Posten sind bereits Zahlungen erfasst.'
  )
  check(s.stationery, 'Bitte zuerst das Briefpapier einrichten.')
  check(a.terms === undefined || !i.slot, 'Die Fälligkeit folgt der Rechnungsserie.')
  const due = dueDate(i, a)
  check(
    journalDate(s, a.date) && a.date <= due,
    'Rechnungsdatum muss im Geschäftsjahr und spätestens am Fälligkeitstag liegen.'
  )
  check(
    !s.seals.some((x) => x.month === Number(a.date.slice(5, 7))),
    'Rechnungsmonat ist festgeschrieben.'
  )
  check(!i.number || i.number === a.number, 'Rechnungsnummer nicht veränderbar')
  check(!numberTaken(s, a.number, i.id), 'Rechnungsnummer bereits vergeben')
  check(!i.lines || (!a.category && !a.exemption), 'Steuerkategorie je Position angeben.')
  const rows = linesFor(i, a.rate, a)
  const buyer = s.contacts.find((c) => c.id === i.contactId)
  const buyerVat = buyer?.vatId
  checkTax(rows, { small: isSmallBusiness(s), buyerVat, sellerVat: s.stationery.vatId })
  if (rows.some((l) => l.category === 'G')) {
    const problem = legacy.ubl.ausfuhrFehler(a.address.country)
    check(!problem, problem)
  }
  const goods = rows.some((l) => l.category === 'K')
  const reverseCharge = rows.some((l) => l.category === 'AE')
  check(!reverseCharge || a.revenue?.AE, 'Reverse Charge bitte als Inland oder EU-Leistung einordnen.')
  const euService = reverseCharge && a.revenue?.AE === '4336'
  for (const isGoods of [true, false]) {
    if (isGoods ? goods : euService) {
      const problem = legacy.ubl.euFehler(isGoods, buyerVat, s.stationery.vatId, a.address.country)
      check(!problem, problem)
    }
  }
  check(accountNumber(s.stationery.iban), 'IBAN im Briefpapier prüfen.')
  if (a.giro)
    check(
      giroText(s.company, s.stationery.iban, a.number, i.cents),
      'Für den QR-Code eine gültige deutsche IBAN, einen Firmennamen bis 70 Zeichen und eine einzeilige Rechnungsnummer angeben.'
    )
  const letter: Letter = {
    ...(euService ? { euService: true } : {}),
    small: isSmallBusiness(s) || undefined,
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
    ...(!i.lines && a.category ? { category: a.category } : {}),
    ...(!i.lines && a.exemption ? { exemption: a.exemption } : {}),
    ...(buyerVat ? { buyerVat } : {}),
  }
  // The electronic invoice needs a buyer reference (BT-10, BR-DE-15). Without a Leitweg-ID or
  // order reference from the customer the name is used, as stored with the letter.
  const reference = a.buyerReference ?? buyer?.buyerReference
  if (reference || a.einvoice) letter.buyerReference = reference ?? i.customer
  if (a.einvoice) {
    const email = buyer?.email || undefined
    letter.einvoice = xrechnung({ ...i, due }, letter, { email })
    if (email) letter.buyerEmail = email
  }
  return letter
}
export function issue(s: State, a: Issue) {
  const item = prepareLetter(s, a)
  const i = s.invoices.find((i) => i.id === a.id)!
  const result = postInvoice(s, i, item, a)
  i.number = item.number
  i.due = dueDate(i, a)
  item.issuedHash = issuedHash(i, item)
  s.letters.push(item)
  return result
}
