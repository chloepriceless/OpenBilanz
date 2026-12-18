import type { Booking } from '../core/schema.ts'

// Keep the supplier's free-form identifier separate from the numeric journal
// number and the internal ID of an attached original.
export function receiptFields(b: Pick<Booking, 'receiptDate' | 'receiptReference'>) {
  return {
    ...(b.receiptDate ? { belegdatum: b.receiptDate } : {}),
    ...(b.receiptReference ? { belegreferenz: b.receiptReference } : {}),
  }
}
