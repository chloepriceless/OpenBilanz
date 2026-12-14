import { z } from 'zod'
import { label, account, sum, type State } from '../core/schema.ts'
import { report } from '../reporting/index.ts'
// Deliberately declarative: no eval, network access or file access.
export const widget = z.strictObject({
  version: z.literal(1),
  title: label,
  account,
  search: z.string().max(100).optional(),
  month: z.int().min(1).max(12).optional(),
})
export type Widget = z.infer<typeof widget>
export function evaluate(s: State, plugin: Widget) {
  const w = widget.parse(plugin)
  const rows = report(s, w)
  const debit = sum(rows.filter((r) => r.debit === w.account).map((r) => r.cents))
  const credit = sum(rows.filter((r) => r.credit === w.account).map((r) => r.cents))
  return { debit, credit, balance: debit - credit, rows }
}
