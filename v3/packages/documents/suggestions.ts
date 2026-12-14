import { cents, date, type State } from '../core/schema.ts'
import { corrections } from '../accounting/seal.ts'
import { missing } from '../accounting/index.ts'

const unique = <T>(values: T[]) => (new Set(values).size === 1 ? values[0] : undefined)
export function extract(text: string) {
  const dates: string[] = [],
    amounts: number[] = []
  const foreign = /\b(USD|CHF|GBP|JPY|CAD|AUD)\b|[$£]/i.test(text)
  for (const line of text.split(/\r?\n/)) {
    if (!/fällig|zahlbar bis|lieferdatum|leistungsdatum/i.test(line)) {
      for (const m of line.matchAll(/\b(?:(\d{1,2})[./](\d{1,2})[./](\d{4})|\d{4}-\d\d-\d\d)\b/g)) {
        const raw = m[1] ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : m[0]
        if (date.safeParse(raw).success) dates.push(raw)
      }
    }
    if (!foreign) {
      const matches = line.matchAll(
        /\b(?:gesamtbetrag|rechnungsbetrag|zahlbetrag|endbetrag|summe brutto|gesamt brutto|bruttobetrag|zu zahlen|gesamt|total|brutto)\b\s*[:=]?\s*(?:EUR|€)?\s*((?:\d{1,3}(?:\.\d{3})+|\d+)[,.]\d{2})(?![\d.,])/gi
      )
      for (const m of matches)
        try {
          amounts.push(cents(m[1]))
        } catch {
          /* no positive amount */
        }
    }
  }
  return {
    date: unique(dates),
    amount: unique(amounts),
    foreign,
    ambiguous: new Set(amounts).size > 1 || new Set(dates).size > 1,
  }
}

export function suggestion(s: State, d: State['documents'][number]) {
  const fields = extract(d.text)
  const amount = d.cents ?? fields.amount
  const when = fields.date
  const matches = s.rules.filter(
    (r) =>
      amount &&
      amount <= r.maxCents &&
      (d.name + ' ' + d.text).toLowerCase().includes(r.contains.toLowerCase())
  )
  const account = unique(matches.map((x) => x.account))
  const ignored = corrections(s)
  const exact = s.entries.filter(
    (e) => !ignored.has(e.id) && missing(e) && e.date === when && e.cents === amount
  )
  const used =
    s.entries.some((e) => e.document === d.id) ||
    s.drafts.some((x) => x.value.type === 'booking' && x.value.payload.document === d.id)
  return {
    id: d.id,
    ...fields,
    amount,
    account,
    rule: account ? matches[0].contains : undefined,
    entry: exact.length === 1 ? exact[0].id : undefined,
    used,
  }
}
