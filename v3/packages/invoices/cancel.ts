import { check, type Action, type State, type Entry } from '../core/schema.ts'
import { linesFor } from './issue.ts'
import { xrechnung } from './xrechnung.ts'
import { lineNet, payments, reference, type Invoice } from './ledger.ts'
import { availablePayments, directionFits } from './index.ts'

type Cancel = Extract<Action, { type: 'cancelInvoice' }>
type Settle = Extract<Action, { type: 'settlePayment' }>

// Every outgoing number in use, including the numbers of Stornorechnungen and every
// invoice finalized in V2 (also cancelled ones, which V3 does not carry as receivables).
export function numberTaken(s: State, number: string, except?: string) {
  const ref = reference({ number, customer: '', direction: 'out' })
  const v2 = s.original?.closing.ausgangsrechnungen
  return (
    (Array.isArray(v2) &&
      v2.some(
        (r) =>
          r?.fest &&
          r.nummer &&
          reference({ number: String(r.nummer), customer: '', direction: 'out' }) === ref
      )) ||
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
    a.date.startsWith(s.year + '-') && a.date >= letter.date,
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
  return 'Stornorechnung ' + a.number + ' zu ' + letter.number
}

// Split an accepted shortfall over the invoice's VAT rates in proportion to their gross amounts.
export function allowanceSplit(s: State, i: Invoice, cents: number) {
  const letter = s.letters.find((l) => l.invoice === i.id)
  const lines = i.lines ?? (letter ? linesFor(i, letter.rate) : undefined)
  if (!lines) return []
  const groups = new Map<number, number>()
  for (const l of lines) groups.set(l.rate, (groups.get(l.rate) ?? 0) + lineNet(l))
  const gross = [...groups].map(([rate, net]) => ({
    rate,
    gross: net + Math.round((net * rate) / 100),
  }))
  const total = gross.reduce((n, g) => n + g.gross, 0)
  let left = cents
  return gross.map((g, k) => {
    const share = k === gross.length - 1 ? left : Math.round((cents * g.gross) / total)
    left -= share
    const net = Math.round((share * 100) / (100 + g.rate))
    return { rate: g.rate, net, tax: share - net }
  })
}

// Final payment below the open amount: the difference is a reduction of the price
// (Skonto or small payment difference), not a bad debt.
export function settlePayment(s: State, i: Invoice, e: Entry, a: Settle) {
  check(!i.cancelled, 'Rechnung ist storniert.')
  const open = i.cents - (i.priorPaid ?? 0) - sumOf(s, i.instalments ?? [])
  const cents = open - e.cents
  check(
    !i.paidBy && availablePayments(s).includes(e) && directionFits(e, i) && cents > 0,
    'Zahlung nicht zuordenbar'
  )
  check(
    cents * 10 <= i.cents,
    'Differenz über 10 % der Rechnung. Für einen Forderungsausfall bitte die Steuerberatung einbeziehen.'
  )
  i.paidBy = e.id
  i.allowance = { cents, reason: a.reason, split: allowanceSplit(s, i, cents) }
  const tax = i.allowance.split.reduce((n, g) => n + g.tax, 0)
  return a.reason + ' · ' + e.id + ' · ' + cents + ' ct, davon USt ' + tax + ' ct'
}
const sumOf = (s: State, keys: string[]) =>
  keys.reduce((n, k) => n + s.entries.find((e) => e.id === k)!.cents, 0)
