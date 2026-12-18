import { invoiceVat } from './annual-vat.ts'
import { isSmallBusiness, journalDate } from '../accounting/company.ts'
import { creditHash, settlementHash } from './evidence.ts'
import { postCancellation, invoiceGroups } from './postings.ts'
import { gross } from '../accounting/split.ts'
import { check, id, today, type Action, type State, type Entry } from '../core/schema.ts'
import { lookup, valid } from '../accounting/index.ts'
import { monthOf } from '../accounting/seal.ts'
import { linesFor } from './issue.ts'
import { xrechnung } from './xrechnung.ts'
import { lineNet, payments, reference, type Invoice } from './ledger.ts'
import { availablePayments, directionFits } from './index.ts'

type Cancel = Extract<Action, { type: 'cancelInvoice' }>
type Settle = Extract<Action, { type: 'settlePayment' }>

// Every outgoing number in use, including the numbers of Stornorechnungen and every
// invoice finalized in V2 (also cancelled ones, which V3 does not carry as receivables).
export function fileNumbers(s: State): string[] {
  const book = s.yearFiles
  const tenant = book?.abschluesse.find((c) => c.id === book.connected)?.mandantId
  const closings = book ? book.abschluesse.filter((c) => c.mandantId === tenant) : [s.original?.closing]
  return closings.flatMap((c) =>
    Array.isArray(c?.ausgangsrechnungen)
      ? c.ausgangsrechnungen.filter((r) => r?.fest && r.nummer).map((r) => String(r.nummer))
      : []
  )
}
export function numberTaken(s: State, number: string, except?: string) {
  const ref = reference({ number, customer: '', direction: 'out' })
  const v2 = fileNumbers(s)
  return (
    v2.some((number) => reference({ number, customer: '', direction: 'out' }) === ref) ||
    s.invoices.some(
      (x) =>
        (x.id !== except && reference(x) === ref) ||
        (x.cancelled && reference({ ...x, number: x.cancelled.number }) === ref)
    ) ||
    s.drafts.some((d) => d.value.type === 'invoice' && reference(d.value.payload) === ref)
  )
}

// A Stornorechnung cancels an issued, unpaid invoice in full. It has its own number,
// refers to the original and leaves the original letter untouched (§ 14 UStG, GoBD).
export function cancelInvoice(s: State, i: Invoice, a: Cancel) {
  const letter = s.letters.find((l) => l.invoice === i.id)
  check(i.direction === 'out' && letter, 'Nur ausgestellte Ausgangsrechnungen lassen sich stornieren.')
  check(!i.cancelled, 'Rechnung ist bereits storniert.')
  check(
    !payments(i).length && !i.priorPaid,
    'Zuerst die Zahlungszuordnungen lösen. Eine Erstattung wird als eigene Bankbuchung erfasst.'
  )
  check(
    journalDate(s, a.date) && a.date >= letter.date,
    'Stornodatum im Geschäftsjahr und nicht vor dem Rechnungsdatum wählen.'
  )
  check(!numberTaken(s, a.number), 'Rechnungsnummer bereits vergeben')
  const cancelled = { number: a.number, date: a.date, reason: a.reason }
  // An electronically issued invoice is cancelled by an electronic credit note as well.
  i.cancelled = letter.einvoice
    ? {
        ...cancelled,
        einvoice: xrechnung(i, letter, { email: letter.buyerEmail, cancel: cancelled }),
      }
    : cancelled
  // Nach dem Vortrag einer unbezahlten Rechnung steht hier noch eine explizite Null.
  if (i.priorPaid === 0) delete i.priorPaid
  check(!s.seals.some((x) => x.month === monthOf(a.date)), 'Stornomonat ist festgeschrieben.')
  i.cancelled.issuedHash = creditHash(i)
  postCancellation(s, i, letter)
  return 'Stornorechnung ' + a.number + ' zu ' + letter.number
}

// Split an accepted shortfall over the invoice's VAT rates in proportion to their gross amounts.
// Without lines or an issued letter the rate comes with the settlement, never as an implied 0 %.
export function allowanceSplit(s: State, i: Invoice, cents: number, rate?: number) {
  const letter = s.letters.find((l) => l.invoice === i.id)
  const annual = invoiceVat(s, i)
  check(
    annual !== null,
    'Die Steueraufteilung der Jahresakte ist unvollständig oder widersprüchlich. Ausgleich gesondert prüfen.'
  )
  const derived = i.lines ?? (letter ? linesFor(i, letter.rate, letter) : undefined)
  check(
    (!derived && !annual) || rate === undefined,
    'Der Steuersatz ergibt sich aus der Rechnung und wird nicht zusätzlich angegeben.'
  )
  // Without input tax deduction the gross reduction is entirely expense.
  if (i.direction === 'in' && isSmallBusiness(s)) return [{ rate: 0, net: cents, tax: 0 }]
  const small = i.direction === 'out' && (letter ? !!letter.small : isSmallBusiness(s))
  const known = rate ?? (small ? 0 : undefined)
  check(
    annual || derived || known !== undefined,
    'Für diesen Posten fehlt die Steueraufteilung. Bitte den Steuersatz der Rechnung angeben.'
  )
  const lines = derived ?? [{ rate: known!, quantity: 1, unitCents: Math.max(1, i.cents), text: '' }]
  const groups = new Map<number, number>()
  for (const l of lines) groups.set(l.rate, (groups.get(l.rate) ?? 0) + lineNet(l))
  const gross =
    annual ??
    [...groups].map(([rate, net]) => ({
      rate,
      gross: net + Math.round((net * rate) / 100),
    }))
  const total = gross.reduce((n, g) => n + g.gross, 0)
  let left = cents
  return gross.map((g, k) => {
    const share = k === gross.length - 1 ? left : Math.min(left, Math.round((cents * g.gross) / total))
    left -= share
    const net = Math.round((share * 100) / (100 + g.rate))
    return { rate: g.rate, net, tax: share - net }
  })
}

// SKR04 accounts for granted (Erlösschmälerung) and received Skonto, with a
// separate tax posting. Zero-rated amounts use the accounts without a tax key.
const allowanceAccounts = {
  out: { 19: '4736', 7: '4731', other: '4730' },
  in: { 19: '5736', 7: '5731', other: '5730' },
} as const
const accountFor = (direction: Invoice['direction'], rate: number) => {
  const set = allowanceAccounts[direction]
  return rate === 19 ? set[19] : rate === 7 ? set[7] : set.other
}
// How the final payment reached the journal decides whether the shortfall needs a posting.
// Booked on revenue or expense, the journal already holds only the amount received. Booked
// against the receivable or payable, the open rest has to be written off as Skonto.
export function settlementKind(i: Invoice, e: Entry) {
  const counter = i.direction === 'out' ? e.credit : e.debit
  const account = lookup(counter)
  if (account?.seite === (i.direction === 'out' ? 'ERTRAG' : 'AUFWAND')) return { counter }
  const item =
    i.direction === 'out'
      ? account?.pos === 'B.II' && /Lieferungen und Leistungen/.test(account.name)
      : account?.pos === 'P.C.4'
  return item
    ? { counter, item: true }
    : {
        counter,
        error:
          'Die Zahlung ist auf Konto ' +
          counter +
          ' gebucht. Skonto bitte über eine eigene Korrekturbuchung erfassen und die Zahlung danach vollständig zuordnen.',
      }
}

// Final payment below the open amount: the difference is a reduction of the price
// (Skonto or small payment difference), not a bad debt.
export function settlePayment(s: State, i: Invoice, e: Entry, a: Settle) {
  check(!i.cancelled, 'Rechnung ist storniert.')
  const open = i.cents - (i.priorPaid ?? 0) - sumOf(s, i.instalments ?? [])
  const cents = open - gross(e)
  check(
    !i.paidBy && availablePayments(s).includes(e) && directionFits(e, i) && cents > 0,
    'Zahlung nicht zuordenbar'
  )
  check(
    cents * 10 <= i.cents,
    'Differenz über 10 % der Rechnung. Für einen Forderungsausfall bitte die Steuerberatung einbeziehen.'
  )
  const split = allowanceSplit(s, i, cents, a.rate)
  const annual = invoiceVat(s, i)
  const { counter, item, error } = settlementKind(i, e)
  check(!error, error!)
  const entries: string[] = []
  const start = s.entries.length
  if (item)
    for (const g of split) {
      const share = g.net + g.tax
      if (!share) continue
      const other = annual?.find((b) => b.rate === g.rate)?.revenue ?? accountFor(i.direction, g.rate)
      const parts: { account: string; cents: number }[] = [{ account: other, cents: share }]
      if (i.journal) {
        // Die Forderung wurde netto und mit separater Steuer gebucht (§ 17 UStG).
        const letter = s.letters.find((l) => l.invoice === i.id)!
        const groups = [...invoiceGroups(i, letter, i.journal)].filter(([, v]) => v.rate === g.rate)
        check(groups.length === 1, 'Skonto auf mehrere steuerfreie Erlöskonten bitte einzeln prüfen.')
        const [revenue, { ust }] = groups[0]
        parts[0] = { account: g.rate ? other : revenue, cents: g.net }
        if (ust && g.tax) parts.push({ account: ust, cents: g.tax })
      } else if (g.rate) {
        check(
          g.rate === 7 || g.rate === 19,
          'Skonto mit diesem Steuersatz bitte gesondert berichtigen.'
        )
        const taxAccount =
          i.direction === 'out' ? (g.rate === 19 ? '3806' : '3801') : g.rate === 19 ? '1406' : '1401'
        parts[0].cents = g.net
        if (g.tax) parts.push({ account: taxAccount, cents: g.tax })
      }
      for (const part of parts) {
        if (!part.cents) continue
        const booking = {
          date: e.date,
          text: [a.reason, i.number ?? i.description, g.rate + ' %'].join(' · ').slice(0, 400),
          cents: part.cents,
          debit: i.direction === 'out' ? part.account : counter,
          credit: i.direction === 'out' ? counter : part.account,
        }
        valid(s, booking)
        const key = id()
        s.entries.push({
          ...booking,
          id: key,
          locked: false,
          proof: ('Nettoausgleich · ' + a.reason + ' zu Rechnung ' + (i.number ?? i.description)).slice(
            0,
            400
          ),
        })
        entries.push(key)
      }
    }
  i.paidBy = e.id
  i.allowance = { cents, reason: a.reason, split, ...(entries.length ? { entries } : {}) }
  if (entries.length) {
    const hash = settlementHash(i)
    for (const row of s.entries.slice(start)) row.settlementHash = hash
  }
  const tax = split.reduce((n, g) => n + g.tax, 0)
  return (
    a.reason +
    ' · ' +
    e.id +
    ' · ' +
    cents +
    ' ct, davon USt ' +
    tax +
    ' ct' +
    (entries.length ? ' · Ausgleich gebucht auf ' + counter : '')
  )
}

// Undoing the settlement reverses its postings in the first open month from the original date.
export function undoAllowance(s: State, i: Invoice) {
  for (const key of i.allowance?.entries ?? []) {
    const base = s.entries.find((e) => e.id === key)!
    const now = today()
    const date = [base.date, now.startsWith(s.year + '-') && now > base.date ? now : base.date].find(
      (d) => !s.closed.includes(monthOf(d))
    )
    check(date, 'Der Monat der Skonto-Buchung ist gesperrt. Zuerst den Monat öffnen.')
    const opposite = {
      date,
      text: ('Storno · ' + base.text).slice(0, 400),
      cents: base.cents,
      debit: base.credit,
      credit: base.debit,
    }
    valid(s, opposite)
    s.entries.push({ ...opposite, id: id(), locked: false, reversalOf: base.id })
  }
  delete i.allowance
}
const sumOf = (s: State, keys: string[]) =>
  keys.reduce((n, k) => n + gross(s.entries.find((e) => e.id === k)!), 0)
