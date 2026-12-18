import { bookingDocuments } from './links.ts'
import { journalDate } from '../accounting/company.ts'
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
// Structured invoice data takes precedence over any parallel transcription.
// Never extract a partial amount or date from a truncated approved text.
export function proposalText(d: Doc) {
  const verified = d.verifiedTexts?.at(-1)
  if (
    !verified ||
    d.mime === 'application/xml' ||
    /^(?:E-Rechnung|Gutschrift|Dokumenttyp prüfen)(?:\n|$)/.test(d.text)
  )
    return d.text
  return verified.text.length <= 20000 ? verified.text : undefined
}
function add<T>(map: Map<string, T[]>, key: string, value: T) {
  const group = map.get(key) ?? []
  group.push(value)
  map.set(key, group)
}
export const receiptKey = (date: string, amount: number) => date + '#' + amount
function values(d: Doc) {
  const text = proposalText(d)
  if (!text) return
  const fields = extract(text)
  if (
    fields.foreign ||
    fields.ambiguous ||
    !fields.date ||
    (!fields.amount && !d.cents) ||
    (fields.amount && d.cents && fields.amount !== d.cents) ||
    /\b(gutschrift|stornorechnung|credit note|Währung prüfen|Dokumenttyp prüfen)\b/i.test(text)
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
  const resolve = bookingDocuments(
    extra && !s.documents.some((d) => d.id === extra.id)
      ? { ...s, documents: [...s.documents, extra] }
      : s
  )
  const taken = new Set(s.invoices.flatMap((i) => (i.receipt ? [i.receipt] : [])))
  const journal = new Map<string, State['entries']>()
  const reserved = new Set<string>()
  for (const e of s.entries) {
    const { document } = resolve(e)
    if (document) taken.add(document)
    if (!e.taxOf && !ignore.has(e.id)) add(journal, receiptKey(e.date, gross(e)), e)
  }
  for (const { value } of s.drafts)
    if (value.type === 'invoice' && value.payload.receipt) taken.add(value.payload.receipt)
    else if (value.type === 'booking') {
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
    if (!info || !journalDate(s, info.date)) continue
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
      !resolve(entries[0]).document &&
      !resolve(entries[0]).hash &&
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
  const text = proposalText(d)
  const fields = extract(text ?? '')
  const amount = d.cents ?? fields.amount
  const ambiguous = fields.ambiguous || !!(d.cents && fields.amount && d.cents !== fields.amount)
  const matches = s.rules.filter(
    (r) => text !== undefined && amount && inRange(r, amount) && applies(r, d.name + ' ' + text)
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
  const resolve = bookingDocuments(s)
  for (const e of s.entries) {
    const { document } = resolve(e)
    if (document) add(linked, document, e)
  }
  const receipts = new Set(s.invoices.flatMap((i) => (i.receipt ? [i.receipt] : [])))
  const pending = new Set(
    s.drafts.flatMap(({ value: v }) =>
      v.type === 'invoice' && v.payload.receipt
        ? [v.payload.receipt]
        : v.type === 'booking' && v.payload.document
          ? [v.payload.document]
          : []
    )
  )
  return s.documents
    .slice()
    .reverse()
    .map((d) => {
      const entries = linked.get(d.id) ?? []
      const state =
        entries.length || receipts.has(d.id) ? 'Zugeordnet' : pending.has(d.id) ? 'Im Entwurf' : 'Offen'
      const fields = extract(proposalText(d) ?? '')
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
          x.d.source?.filename,
          x.d.text,
          x.d.verifiedTexts?.at(-1)?.text,
          x.date,
          x.amount ? (x.amount / 100).toFixed(2).replace('.', ',') : '',
          ...x.entries.map((e) => e.text),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q))
  )
}
