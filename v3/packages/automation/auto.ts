import { review } from './review.ts'
import { monthOf } from '../accounting/seal.ts'
import type { State } from '../core/schema.ts'
export function automatic(s: State, month: number) {
  const rows = review(s).bank.filter(
    (r) => (!month || monthOf(r.date) === month) && !s.closed.includes(monthOf(r.date))
  )
  const entries = new Map(s.entries.map((e) => [e.id, e]))
  const normal = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase()
  const matches = rows
    .flatMap((r) => {
      const e = r.entry ? entries.get(r.entry) : undefined
      return e && normal(r.text).length >= 5 && normal(e.text) === normal(r.text) && !e.bank
        ? [{ id: r.id, entry: e.id }]
        : []
    })
    .slice(0, 2000)
  const drafts = rows
    .flatMap((r) =>
      r.receipt?.reference && r.proposal?.rule
        ? [{ bank: r.id, document: r.receipt.document, account: r.proposal.account }]
        : []
    )
    .slice(0, 100)
  return { matches, drafts }
}
