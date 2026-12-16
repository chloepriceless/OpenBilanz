import { gross } from '../accounting/split.ts'
import { applies, inRange } from '../automation/rules.ts'
import { cents, date, type State } from '../core/schema.ts'
import { corrections } from '../accounting/seal.ts'
import { missing } from '../accounting/index.ts'

const unique = <T>(values: T[]) => (new Set(values).size === 1 ? values[0] : undefined)
export function extract(text: string) {
  const dates: string[] = [],
    amounts: number[] = [],
    references: string[] = []
  // Labelled invoice references only. Never infer an ID from a date, IBAN or amount.
  for (const match of text.matchAll(
    /\b(?:rechnungs(?:nummer|[- ]?nr\.?)|rechnung\s*(?:nr\.?|nummer)|rg[- ]?nr\.?|invoice\s*(?:no\.?|number|#))\s*[:#]?\s*([a-z0-9][a-z0-9\-\/_\.]{2,58}[a-z0-9])(?![a-z0-9\-\/_])/gi
  )) {
    const value = match[1].toUpperCase()
    if (/\d/.test(value) && !/^\d{1,4}[.\/-]\d{1,2}[.\/-]\d{2,4}$/.test(value)) references.push(value)
  }
  const foreign =
    /\b(USD|CHF|GBP|JPY|CAD|AUD|CNY|INR|PLN|SEK|NOK|DKK|HUF|CZK|TRY|RUB|BRL|NZD|HKD|AED|RON|ZAR)\b|[$£]/i.test(
      text
    )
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
    reference: unique(references),
    date: unique(dates),
    amount: unique(amounts),
    foreign,
    ambiguous: new Set(references).size > 1 || new Set(amounts).size > 1 || new Set(dates).size > 1,
  }
}

type Doc = State['documents'][number]
function add<T>(map: Map<string, T[]>, key: string, value: T) {
  const group = map.get(key) ?? []
  group.push(value)
  map.set(key, group)
}
export const receiptKey = (date: string, amount: number) => date + '#' + amount
function values(d: Doc) {
  const fields = extract(d.text)
  if (
    fields.foreign ||
    fields.ambiguous ||
    !fields.date ||
    (!fields.amount && !d.cents) ||
    (fields.amount && d.cents && fields.amount !== d.cents) ||
    /\b(gutschrift|stornorechnung|credit note)\b/i.test(d.text)
  )
    return
  return {
    document: d.id,
    reference: fields.reference,
    date: fields.date,
    amount: d.cents ?? fields.amount!,
  }
}

// Build the index before filtering by month, search term or MCP page.
export function documentMatches(s: State, extra?: Doc) {
  const ignore = corrections(s)
  const taken = new Set<string>()
  const journal = new Map<string, State['entries']>()
  const reserved = new Set<string>()
  for (const e of s.entries) {
    if (e.document) taken.add(e.document)
    if (!e.taxOf && !ignore.has(e.id)) add(journal, receiptKey(e.date, gross(e)), e)
  }
  for (const { value } of s.drafts)
    if (value.type === 'booking') {
      const b = value.payload
      if (b.document) taken.add(b.document)
      reserved.add(receiptKey(b.date, b.cents))
    }
  const docs = new Map<string, NonNullable<ReturnType<typeof values>>[]>()
  const assigned = new Set<string>()
  const referenceKey = (v: NonNullable<ReturnType<typeof values>>) =>
    JSON.stringify([v.reference, v.date, v.amount])
  for (const d of extra && !s.documents.some((x) => x.id === extra.id)
    ? [...s.documents, extra]
    : s.documents) {
    const info = values(d)
    if (!info || !info.date.startsWith(s.year + '-')) continue
    if (taken.has(d.id)) {
      if (info.reference) assigned.add(referenceKey(info))
      continue
    }
    add(docs, receiptKey(info.date, info.amount), info)
  }
  const proofs: { entry: string; document: string; date: string; cents: number }[] = []
  const available: NonNullable<ReturnType<typeof values>>[] = []
  for (const [k, group] of docs) {
    const entries = journal.get(k) ?? []
    if (reserved.has(k) || group.some((d) => d.reference && assigned.has(referenceKey(d)))) continue
    if (
      entries.length === 1 &&
      group.length === 1 &&
      missing(entries[0]) &&
      entries[0].debit !== '9000' &&
      entries[0].credit !== '9000'
    ) {
      const e = entries[0]
      proofs.push({ entry: e.id, document: group[0].document, date: e.date, cents: gross(e) })
    }
    if (!entries.length) available.push(...group)
  }
  return { proofs, available, reserved, taken }
}

export function suggestion(s: State, d: Doc, index = documentMatches(s, d)) {
  const fields = extract(d.text)
  const amount = d.cents ?? fields.amount
  const ambiguous = fields.ambiguous || !!(d.cents && fields.amount && d.cents !== fields.amount)
  const matches = s.rules.filter(
    (r) => amount && inRange(r, amount) && applies(r, d.name + ' ' + d.text)
  )
  const account = unique(matches.map((x) => x.account))
  return {
    id: d.id,
    ...fields,
    ambiguous,
    amount,
    account,
    rule: account ? matches[0].contains : undefined,
    entry: index.proofs.find((p) => p.document === d.id)?.entry,
    used: index.taken.has(d.id),
  }
}

export function catalog(s: State) {
  const linked = new Map<string, State['entries']>()
  for (const e of s.entries)
    if (e.document) {
      const rows = linked.get(e.document) ?? []
      rows.push(e)
      linked.set(e.document, rows)
    }
  const pending = new Set(
    s.drafts.flatMap((d) =>
      d.value.type === 'booking' && d.value.payload.document ? [d.value.payload.document] : []
    )
  )
  return s.documents
    .slice()
    .reverse()
    .map((d) => {
      const entries = linked.get(d.id) ?? []
      const state = entries.length ? 'Zugeordnet' : pending.has(d.id) ? 'Im Entwurf' : 'Offen'
      const fields = extract(d.text)
      return { d, entries, state, date: fields.date, amount: d.cents ?? fields.amount }
    })
}
export function findDocuments(
  rows: ReturnType<typeof catalog>,
  search: string,
  state: string,
  format: string
) {
  const q = search.toLowerCase().trim()
  return rows.filter(
    (x) =>
      (!state || state === x.state) &&
      (!format || x.d.mime === format) &&
      (!q ||
        [
          x.d.name,
          x.d.text,
          x.date,
          x.amount ? (x.amount / 100).toFixed(2).replace('.', ',') : '',
          ...x.entries.map((e) => e.text),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q))
  )
}
