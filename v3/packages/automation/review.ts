import { valid } from '../accounting/index.ts'
import { monthOf } from '../accounting/seal.ts'
import { check, id, type Action, type State } from '../core/schema.ts'
import { documentMatches, receiptKey } from '../documents/suggestions.ts'
import { bankSuggestions } from './index.ts'

type Candidate = { document: string; reference?: string; date: string; days: number }
const day = (date: string) => Date.parse(date) / 86400000
function containsReference(text: string, reference: string) {
  const literal = reference.replaceAll('.', '\\.')
  return new RegExp('(?:^|[^\\p{L}\\p{N}./_-])' + literal + '(?=$|[^\\p{L}\\p{N}/_-])', 'iu').test(text)
}
export function review(s: State, includeIgnored = false) {
  const rows = bankSuggestions(s, includeIgnored)
  const documents = documentMatches(s)
  const { proofs, available, reserved } = documents
  const byAmount = new Map<number, typeof rows>()
  for (const r of rows) {
    if (r.incoming) continue
    const list = byAmount.get(r.cents) ?? []
    list.push(r)
    byAmount.set(r.cents, list)
  }
  // Only retain the first edge per row. Mark collisions on both sides.
  const edges = new Map<string, Candidate>()
  const seen = new Set<string>()
  const conflicts = new Set<string>()
  const duplicate = new Set<string>()
  for (const d of available) {
    for (const r of byAmount.get(d.amount) ?? []) {
      const days = day(r.date) - day(d.date)
      if (days < 0 || days > 30) continue
      const reference = d.reference && containsReference(r.text, d.reference) ? d.reference : undefined
      if (!reference && days !== 0) continue
      if (edges.has(r.id)) conflicts.add(r.id)
      else edges.set(r.id, { document: d.document, reference, date: d.date, days })
      if (seen.has(d.document)) duplicate.add(d.document)
      seen.add(d.document)
    }
  }
  const bank = rows.map((r) => {
    const candidate = edges.get(r.id)
    const ambiguous = conflicts.has(r.id) || !!(candidate && duplicate.has(candidate.document))
    const receipt =
      !r.pending &&
      !r.candidates.length &&
      !ambiguous &&
      !s.closed.includes(monthOf(r.date)) &&
      !reserved.has(receiptKey(r.date, r.cents))
        ? candidate
        : undefined
    return { ...r, receipt, ambiguous }
  })
  return { bank, proofs, documents }
}

export function linkProofs(s: State, rows: Extract<Action, { type: 'linkProofs' }>['rows']) {
  const byId = new Map(documentMatches(s).proofs.map((p) => [p.entry, p.document]))
  for (const row of rows) {
    check(byId.get(row.entry) === row.document, 'Belegzuordnung ist nicht mehr eindeutig.')
    byId.delete(row.entry)
    s.entries.find((e) => e.id === row.entry)!.document = row.document
  }
}

export function prepareBank(
  s: State,
  rows: Extract<Action, { type: 'prepareBank' }>['rows'],
  by: string
) {
  const byId = new Map(review(s).bank.map((r) => [r.id, r]))
  for (const item of rows) {
    const r = byId.get(item.bank)
    check(
      r?.receipt?.reference &&
        r.receipt.document === item.document &&
        r.proposal?.account === item.account,
      'Bankvorschlag ist nicht mehr eindeutig.'
    )
    byId.delete(item.bank)
    const {
      date,
      text,
      cents,
      proposal: { debit, credit },
    } = r
    const payload = { date, text, cents, debit, credit, bank: r.id, document: item.document }
    valid(s, payload)
    s.drafts.push({ id: id(), by, value: { type: 'booking', payload } })
  }
}
