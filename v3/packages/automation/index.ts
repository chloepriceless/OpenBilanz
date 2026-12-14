import type { State, Row } from '../core/schema.ts'
export function suggest(s: State, r: Row) {
  const rule = s.rules.find(
    (q) => q.maxCents >= r.cents && r.text.toLowerCase().includes(q.contains.toLowerCase())
  )
  const other = rule?.account ?? (r.incoming ? '4000' : '6815')
  return {
    date: r.date,
    text: r.text,
    cents: r.cents,
    debit: r.incoming ? '1800' : other,
    credit: r.incoming ? other : '1800',
    bank: r.id,
    rule: rule?.contains,
  }
}
