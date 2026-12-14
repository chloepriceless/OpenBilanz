import { monthReview } from './month-review.ts'
import { monthStatus } from '../accounting/closing.ts'
import { balance } from '../accounting/index.ts'
import { dashboard } from './index.ts'
import type { State } from '../core/schema.ts'

// Preserve the original annual fields even when a client asks for one month.
export function closingReport(s: State, month?: number) {
  return {
    ...dashboard(s),
    review: month ? monthReview(s, month) : undefined,
    balanced: balance(s).bilanz.ausgeglichen,
    closed: s.closed,
    drafts: s.drafts.length,
    months: (month ? [month] : Array.from({ length: 12 }, (_, i) => i + 1)).map((m) =>
      monthStatus(s, m)
    ),
  }
}
