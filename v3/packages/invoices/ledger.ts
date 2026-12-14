import type { State } from '../core/schema.ts'
import { corrections } from '../accounting/seal.ts'

export type Invoice = State['invoices'][number]
export type Line = NonNullable<Invoice['lines']>[number]

export function totals(lines: Line[]) {
  const rates = new Map<number, number>()
  for (const line of lines) {
    const value = line.unitCents * line.quantity
    if (!Number.isSafeInteger(value) || value > 100_000_000_000) return null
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
  const seen = new Set<string>(),
    numbers = new Set<string>(),
    ignore = corrections(s)
  const entries = new Map(s.entries.map((e) => [e.id, e]))
  for (const { value } of s.drafts) {
    if (
      value.type === 'invoice' &&
      value.payload.lines &&
      totals(value.payload.lines)?.gross !== value.payload.cents
    )
      return false
  }
  for (const i of s.invoices) {
    const ref = reference(i)
    if (ref && numbers.has(ref)) return false
    if (ref) numbers.add(ref)
    if (i.lines && totals(i.lines)?.gross !== i.cents) return false
    let paid = i.priorPaid ?? 0
    if (paid >= i.cents) return false
    for (const key of payments(i)) {
      const e = entries.get(key)
      if (
        !e ||
        e.debit === '9000' ||
        e.credit === '9000' ||
        ignore.has(key) ||
        seen.has(key) ||
        (i.direction === 'out' ? e.debit : e.credit) !== '1800'
      )
        return false
      seen.add(key)
      paid += e.cents
      if (paid > i.cents) return false
    }
    if (!!i.paidBy !== (paid === i.cents)) return false
  }
  return true
}
