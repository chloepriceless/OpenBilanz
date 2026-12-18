import { bankAccount } from '../accounting/split.ts'
import { gross } from '../accounting/split.ts'
import {
  tripCost,
  discountedCents,
  discountedTenThousandths,
  discountLine,
  listPrice,
} from './pricing.ts'
import { calendar, plusDays } from '../automation/calendar.ts'
import type { State } from '../core/schema.ts'
import { corrections } from '../accounting/seal.ts'

export type Invoice = State['invoices'][number]
export type Line = NonNullable<Invoice['lines']>[number]

export const units = {
  C62: 'Stk.',
  HUR: 'Std.',
  DAY: 'Tage',
  MTR: 'm',
  KGM: 'kg',
  LTR: 'l',
  MTK: 'm²',
  MTQ: 'm³',
  PK: 'Pack.',
  SET: 'Set',
  MON: 'Mon.',
  MIN: 'Min.',
  KMT: 'km',
  TNE: 't',
  GRM: 'g',
  MMT: 'mm',
  CMT: 'cm',
  MLT: 'ml',
}
// Exact net price of a line discounted on its total, in 1/10^8 EUR.
export const exactPrice = (d: NonNullable<Line['discount']>) =>
  BigInt(listPrice(d)) * BigInt(10000 - d.bps)
export function unitEUR(line: Line) {
  if (line.discount?.exact) return Number(exactPrice(line.discount)) / 1e8
  return line.unitTenThousandths !== undefined ? line.unitTenThousandths / 10000 : line.unitCents / 100
}
export function linePrice(line: Line) {
  return (
    unitEUR(line).toLocaleString('de-DE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: line.discount?.exact ? 8 : 4,
    }) + ' €'
  )
}
export function lineNet(line: Line) {
  const milli = Math.round(line.quantity * 1000)
  if (
    !Number.isSafeInteger(milli) ||
    milli / 1000 !== line.quantity ||
    !Number.isSafeInteger(line.unitCents)
  )
    return NaN
  if (line.discount?.exact) {
    const d = line.discount
    const stored = discountLine(listPrice(d), d.bps)
    if (
      line.travel ||
      !Number.isSafeInteger(listPrice(d)) ||
      stored.discount.listCents !== d.listCents ||
      stored.discount.listTenThousandths !== d.listTenThousandths ||
      stored.unitCents !== line.unitCents ||
      stored.unitTenThousandths !== line.unitTenThousandths
    )
      return NaN
    // Net price in 1/10^8 EUR: cents = quantity × price / 10^6, rounded once.
    if (line.minutes !== undefined) return minuteNet(line, exactPrice(d), 1_000_000n)
    return Number((BigInt(milli) * exactPrice(d) + 500_000_000n) / 1_000_000_000n)
  }
  if (line.discount?.listTenThousandths !== undefined) return NaN
  if (line.unitTenThousandths !== undefined) {
    const precise = line.unitTenThousandths
    // A precise price either comes from the input or is the exact discounted price.
    if (
      !Number.isSafeInteger(precise) ||
      Math.round(precise / 100) !== line.unitCents ||
      (line.discount
        ? precise !== discountedTenThousandths(line.discount.listCents, line.discount.bps)
        : line.labor) ||
      line.travel
    )
      return NaN
    if (line.minutes !== undefined) return minuteNet(line, BigInt(precise), 100n)
    return Number((BigInt(milli) * BigInt(precise) + 50000n) / 100000n)
  }
  if (line.minutes !== undefined) return minuteNet(line, BigInt(line.unitCents) * 100n, 100n)
  return Number((BigInt(milli) * BigInt(line.unitCents) + 500n) / 1000n)
}
export const hoursOf = (minutes: number) => Math.round((minutes * 1000) / 60) / 1000
// Labor billed by the minute: one rounding on the line total instead of on three-decimal hours.
// The hourly price is given in cents times scale, e.g. 1/10000 EUR with scale 100.
function minuteNet(line: Line, price: bigint, scale: bigint) {
  const minutes = line.minutes!
  if (
    !Number.isSafeInteger(minutes) ||
    !line.labor ||
    line.measure !== 'HUR' ||
    line.travel ||
    hoursOf(minutes) !== line.quantity
  )
    return NaN
  return Number((BigInt(minutes) * price + 30n * scale) / (60n * scale))
}
export function lineUnit(line: Line) {
  return line.travel ? (line.quantity === 1 ? 'Einsatz' : 'Einsätze') : units[line.measure ?? 'C62']
}
export function lineLabel(line: Line) {
  return [
    line.labor ? 'Arbeitszeit' : undefined,
    line.workedOn?.split('-').reverse().join('.'),
    line.sku,
    line.text,
    line.minutes ? line.minutes + ' Min.' : undefined,
    line.discount
      ? 'inkl. ' + String(line.discount.bps / 100).replace('.', ',') + ' % Rabatt'
      : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
}
export function laborSummary(lines: Line[]) {
  const jobs = lines.filter((l) => l.labor)
  return {
    hours: jobs.reduce((sum, l) => sum + Math.round(l.quantity * 1000), 0) / 1000,
    net: jobs.reduce((sum, l) => sum + lineNet(l), 0),
  }
}
export function travelNet(lines: Line[]) {
  return lines.reduce((sum, l) => sum + (l.travel ? lineNet(l) : 0), 0)
}
export function totals(lines: Line[]) {
  const rates = new Map<number, number>()
  for (const line of lines) {
    const value = lineNet(line)
    if (
      (line.discount &&
        (line.travel ||
          (!line.discount.exact &&
            line.unitTenThousandths === undefined &&
            discountedCents(line.discount.listCents, line.discount.bps) !== line.unitCents))) ||
      (line.travel &&
        (line.labor ||
          line.measure !== 'C62' ||
          !Number.isInteger(line.quantity) ||
          line.quantity > 1000 ||
          line.unitCents !== tripCost(line.travel).total)) ||
      (line.labor && line.measure !== 'HUR') ||
      (line.workedOn && !line.labor) ||
      value <= 0 ||
      line.text.includes('{{') ||
      line.text.includes('}}') ||
      !Number.isSafeInteger(value) ||
      value > 100_000_000_000
    )
      return null
    rates.set(line.rate, (rates.get(line.rate) || 0) + value)
  }
  let net = 0,
    tax = 0
  for (const [rate, value] of rates) {
    net += value
    if (net > 100_000_000_000) return null
    tax += Math.round((value * rate) / 100)
  }
  return net + tax <= 100_000_000_000 ? { net, tax, gross: net + tax } : null
}
const separator = /[\p{L}\p{N}_/-]/u
// Whole-word match: the number must not continue into a longer reference.
export function mentions(text: string, number: string) {
  const haystack = text.toLowerCase(),
    needle = number.toLowerCase()
  for (let at = haystack.indexOf(needle); needle && at >= 0; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack[at - 1] ?? '',
      after = haystack[at + needle.length] ?? ''
    // A dot inside an identifier/date or a decimal separator extends the reference.
    const next = at + needle.length
    if (before === '.' && separator.test(haystack[at - 2] ?? '')) continue
    if (after === '.' && separator.test(haystack[next + 1] ?? '')) continue
    if (before === ',' && /\d/.test(haystack[at - 2] ?? '') && /\d/.test(needle[0])) continue
    if (after === ',' && /\d/.test(haystack[next + 1] ?? '') && /\d/.test(needle.at(-1)!)) continue
    if (!separator.test(before) && !separator.test(after)) return true
  }
  return false
}

export const reference = (i: Pick<Invoice, 'number' | 'customer' | 'direction'>) =>
  i.number
    ? JSON.stringify([
        i.direction,
        i.direction === 'in' ? i.customer.toLowerCase() : '',
        i.number.toLowerCase(),
      ])
    : undefined
export const payments = (i: Invoice) => [...(i.instalments ?? []), ...(i.paidBy ? [i.paidBy] : [])]

export function consistent(s: State) {
  if (
    s.articles.some((a) => a.groupId && !s.pricing?.groups?.some((g) => g.id === a.groupId)) ||
    s.contacts.some((c) => c.kind === 'Lieferant' && c.discount)
  )
    return false
  const quoteNumbers = new Set<string>(),
    linked = new Set<string>()
  if (new Set(s.quotes.map((q) => q.id)).size !== s.quotes.length) return false
  for (const q of s.quotes) {
    if (
      (q.costs && q.costs.length !== q.lines.length) ||
      q.validUntil < q.date ||
      !totals(q.lines) ||
      quoteNumbers.has(q.number.toLowerCase()) ||
      (q.contactId && !s.contacts.some((c) => c.id === q.contactId))
    )
      return false
    quoteNumbers.add(q.number.toLowerCase())
    if (q.invoice) {
      if (linked.has(q.invoice)) return false
      const draft = s.drafts.find((d) => d.id === q.invoice)?.value
      const i =
        s.invoices.find((x) => x.id === q.invoice) ??
        (draft?.type === 'invoice' ? draft.payload : undefined)
      if (!i || i.direction !== 'out' || i.contactId !== q.contactId || i.description !== q.description)
        return false
      linked.add(q.invoice)
    }
  }
  if (
    new Set(s.contacts.map((c) => c.id)).size !== s.contacts.length ||
    new Set(s.letters.map((x) => x.invoice)).size !== s.letters.length
  )
    return false
  for (const item of s.letters) {
    const i = s.invoices.find((x) => x.id === item.invoice)
    if (
      !i ||
      i.direction !== 'out' ||
      item.number !== i.number ||
      i.customer !== item.recipient ||
      item.date > i.due ||
      item.company !== s.company
    )
      return false
    if (!i.lines) {
      if (
        item.rate === undefined ||
        totals([
          {
            quantity: 1,
            text: i.description,
            rate: item.rate,
            unitCents: Math.round((i.cents * 100) / (100 + item.rate)),
          },
        ])?.gross !== i.cents
      )
        return false
    }
  }
  const skus = s.articles.flatMap((a) => (a.sku ? [a.sku.toLowerCase()] : []))
  if (
    new Set(skus).size !== skus.length ||
    new Set(s.articles.map((a) => a.id)).size !== s.articles.length
  )
    return false
  const plans = new Map(s.invoicePlans.map((p) => [p.id, p]))
  if (plans.size !== s.invoicePlans.length) return false
  for (const p of plans.values()) {
    const t = p.template
    if (
      (p.end && p.end < p.date) ||
      (t.contactId && !s.contacts.some((c) => c.id === t.contactId)) ||
      (t.lines && totals(t.lines)?.gross !== t.cents)
    )
      return false
  }
  const slots = new Set<string>()
  function validSlot(
    slot: NonNullable<Invoice['slot']>,
    i: Pick<Invoice, 'direction' | 'contactId' | 'description' | 'lines' | 'cents' | 'due'>
  ) {
    const plan = plans.get(slot.plan)
    const pair = slot.plan + '@' + slot.date
    if (!plan || slots.has(pair) || !calendar(+slot.date.slice(0, 4), plan).includes(slot.date))
      return false
    slots.add(pair)
    const t = plan.template
    return (
      i.direction === 'out' &&
      i.due === plusDays(slot.date, plan.terms) &&
      i.cents === t.cents &&
      i.description === t.description &&
      i.contactId === t.contactId &&
      JSON.stringify(i.lines) === JSON.stringify(t.lines)
    )
  }
  const receiptIds = new Set<string>()
  const documentIds = new Set(s.documents.map((d) => d.id))
  for (const i of [
    ...s.invoices,
    ...s.drafts.flatMap((d) => (d.value.type === 'invoice' ? [d.value.payload] : [])),
  ]) {
    if (!i.receipt) continue
    if (i.direction !== 'in' || receiptIds.has(i.receipt) || !documentIds.has(i.receipt)) return false
    receiptIds.add(i.receipt)
  }
  const seen = new Set<string>(),
    numbers = new Set<string>(),
    ignore = corrections(s)
  const entries = new Map(s.entries.map((e) => [e.id, e]))
  for (const { value, slot } of s.drafts) {
    if (slot && (value.type !== 'invoice' || !validSlot(slot, value.payload))) return false
    if (
      value.type === 'invoice' &&
      value.payload.lines &&
      totals(value.payload.lines)?.gross !== value.payload.cents
    )
      return false
  }
  for (const i of s.invoices) {
    if (i.slot && !validSlot(i.slot, i)) return false
    if (i.notices?.length) {
      if (i.direction !== 'out' || i.reminded !== i.notices.at(-1)?.date) return false
      for (const [index, n] of i.notices.entries()) {
        const prior = i.notices[index - 1]
        if (
          n.cents > i.cents ||
          n.date <= i.due ||
          n.followUp <= n.date ||
          (prior ? n.stage !== prior.stage + 1 || n.date < prior.followUp : n.stage > 2)
        )
          return false
      }
    }
    if (i.contactId && !s.contacts.some((c) => c.id === i.contactId)) return false
    const ref = reference(i)
    if (ref && numbers.has(ref)) return false
    if (ref) numbers.add(ref)
    if (i.lines && totals(i.lines)?.gross !== i.cents) return false
    if (i.annualVat !== undefined && (!i.legacy || i.direction !== 'out' || i.lines)) return false
    if (
      i.annualVat &&
      (new Set(i.annualVat.map((g) => g.rate)).size !== i.annualVat.length ||
        i.annualVat.some((g) => g.revenue && g.rate !== 0) ||
        i.annualVat.reduce((sum, g) => sum + g.gross, 0) !== i.cents)
    )
      return false
    if (i.cancelled) {
      // A cancelled invoice keeps its letter, has no payments and is settled by the Stornorechnung.
      const own = reference({ ...i, number: i.cancelled.number })!
      if (
        i.direction !== 'out' ||
        numbers.has(own) ||
        !s.letters.some((l) => l.invoice === i.id && l.date <= i.cancelled!.date) ||
        payments(i).length ||
        i.allowance ||
        (i.priorPaid !== undefined && i.priorPaid !== i.cents)
      )
        return false
      numbers.add(own)
      continue
    }
    let paid = i.priorPaid ?? 0
    if (paid >= i.cents) return false
    for (const key of payments(i)) {
      const e = entries.get(key)
      if (
        !e ||
        e.taxOf ||
        (i.journal && e.credit !== '1200') ||
        e.debit === '9000' ||
        e.credit === '9000' ||
        ignore.has(key) ||
        seen.has(key) ||
        !bankAccount(i.direction === 'out' ? e.debit : e.credit)
      )
        return false
      seen.add(key)
      paid += gross(e)
      if (paid > i.cents) return false
    }
    if (i.allowance) {
      const { cents, split, entries: postings = [] } = i.allowance
      if (
        !i.paidBy ||
        cents * 10 > i.cents ||
        split.reduce((n, g) => n + g.net + g.tax, 0) !== (split.length ? cents : 0)
      )
        return false
      // Write-off postings stay in effect as long as the settlement does.
      let booked = 0
      for (const key of postings) {
        const e = entries.get(key)
        if (!e || ignore.has(key) || seen.has(key)) return false
        seen.add(key)
        booked += e.cents
      }
      if (postings.length && booked !== cents) return false
      paid += cents
    }
    if (!!i.paidBy !== (paid === i.cents)) return false
  }
  return true
}
export function remaining(s: State, i: Invoice) {
  if (i.paidBy || i.cancelled) return 0
  return (
    i.cents -
    (i.priorPaid ?? 0) -
    (i.instalments || []).reduce((total, key) => total + gross(s.entries.find((e) => e.id === key)!), 0)
  )
}
export const paymentFilters = [
  'Offen',
  'Teilbezahlt',
  'Überfällig',
  'Bezahlt',
  'Storniert',
  'Alle',
] as const
export type PaymentFilter = (typeof paymentFilters)[number]
// A Stornorechnung settles the original without a payment: it is neither paid nor overdue.
export function paymentView(s: State, i: Invoice, day: string) {
  const due = remaining(s, i)
  const cancelled = !!i.cancelled
  return {
    due,
    cancelled,
    late: !cancelled && !!due && i.due < day,
    paid: !cancelled && !due,
    partial: !cancelled && !!due && due < i.cents,
  }
}
export function showsIn(v: ReturnType<typeof paymentView>, filter: string) {
  switch (filter) {
    case 'Alle':
      return true
    case 'Überfällig':
      return v.late
    case 'Teilbezahlt':
      return v.partial
    case 'Bezahlt':
      return v.paid
    case 'Storniert':
      return v.cancelled
    default:
      return !!v.due
  }
}
