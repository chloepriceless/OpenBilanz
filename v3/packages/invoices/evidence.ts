import type { State } from '../core/schema.ts'
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import type { Invoice } from './ledger.ts'
import type { Letter } from './issue.ts'
import { matchesLetter } from './xrechnung.ts'

// JSONB may reorder object keys. Preserve array order, including invoice lines.
export function canonicalJSON(value: unknown) {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]])
        )
      : v
  )
}
export function canonicalHash(value: unknown) {
  return bytesToHex(sha256(canonicalJSON(value)))
}

// Only data frozen at issue. Settlement, reminders and later credits are separate events.
export function issuedHash(i: Invoice, { issuedHash: _, ...letter }: Letter) {
  const { id, number, customer, direction, description, lines, cents, due } = i
  return canonicalHash({ id, number, customer, direction, description, lines, cents, due, letter })
}
export function creditHash(i: Invoice) {
  const { issuedHash: _, ...credit } = i.cancelled!
  return canonicalHash({ invoice: i.id, credit })
}
export function settlementHash(i: Invoice) {
  return canonicalHash({ invoice: i.id, payment: i.paidBy, allowance: i.allowance })
}

// A paid invoice can be reopened. Its original journal entries then remain
// with their hash and a reversal, even if it is settled again later.
export function intactSettlements(s: State, reversed: Set<string>) {
  const links = new Map<string, string>()
  for (const i of s.invoices) {
    if (!i.allowance?.entries?.length) continue
    const hash = settlementHash(i)
    for (const id of i.allowance.entries) {
      if (links.has(id) || reversed.has(id)) return false
      links.set(id, hash)
    }
  }
  for (const e of s.entries) {
    if (reversed.has(e.id)) continue
    if (e.settlementHash && links.get(e.id) !== e.settlementHash) return false
    if (
      !e.settlementHash &&
      /^(?:Nettoausgleich · )?(?:Skonto|Zahlungsdifferenz) zu Rechnung /.test(e.proof ?? '') &&
      !e.document &&
      !e.fileRow &&
      !e.legacy &&
      !links.has(e.id)
    )
      return false
    links.delete(e.id)
  }
  return !links.size
}

export function intactLetters(s: State) {
  const invoices = new Map(s.invoices.map((i) => [i.id, i]))
  for (const l of s.letters) {
    const i = invoices.get(l.invoice)
    if (!i) return false
    if (l.issuedHash ? l.issuedHash !== issuedHash(i, l) : l.einvoice && !matchesLetter(i, l))
      return false
    if (
      i.cancelled &&
      (!!l.einvoice !== !!i.cancelled.einvoice ||
        (i.cancelled.issuedHash && creditHash(i) !== i.cancelled.issuedHash))
    )
      return false
  }
  return true
}
