import { applies, inRange } from './rules.ts'
import { lookup } from '../accounting/index.ts'
import { corrections } from '../accounting/seal.ts'
import { reconciliation } from '../banking/index.ts'
import type { State, Row } from '../core/schema.ts'

// Keep the payee and purpose, dropping only standalone numbers and punctuation.
function fingerprint(text: string) {
  const words =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((w) => !/^[0-9]+$/.test(w)) ?? []
  const specific = words.some(
    (w) =>
      w.length >= 4 &&
      !/^(gmbh|sepa|lastschrift|überweisung|zahlung|rechnung|auftrag|dauerauftrag|gutschrift|kartenzahlung|miete|abbuchung|betrag|mandat|online|monat|bank|euro)$/.test(
        w
      )
  )
  return specific ? words.join(' ') : ''
}
export function suggestions(s: State) {
  const ignored = corrections(s)
  const linked = new Map(s.bank.filter((r) => r.entry).map((r) => [r.entry, r.text]))
  const history = new Map<string, { date: string; account: string }[]>()
  for (const e of s.entries) {
    const incoming = e.debit === '1800'
    if ((!incoming && e.credit !== '1800') || ignored.has(e.id) || !e.date.startsWith(s.year + '-'))
      continue
    const account = incoming ? e.credit : e.debit
    if (account === '9000' || account === '1800' || !lookup(account)) continue
    const name = fingerprint(linked.get(e.id) ?? e.text)
    if (!name) continue
    const key = String(incoming) + name
    const list = history.get(key) ?? []
    list.push({ date: e.date, account })
    history.set(key, list)
  }
  return (r: Row) => {
    const candidates = s.rules.filter((q) => applies(q, r.text, r.incoming))
    const rule = candidates.find((q) => inRange(q, r.cents))
    // Never circumvent a user's rule limit with a historical suggestion.
    const prior = candidates.length
      ? []
      : (history.get(String(r.incoming) + fingerprint(r.text)) ?? []).filter((e) => e.date < r.date)
    const days = new Set(prior.map((e) => e.date))
    const learned =
      days.size >= 2 && prior.every((e) => e.account === prior[0].account)
        ? prior[0].account
        : undefined
    const other = rule?.account ?? learned ?? (r.incoming ? '4000' : '6815')
    return {
      date: r.date,
      text: r.text,
      cents: r.cents,
      debit: r.incoming ? '1800' : other,
      credit: r.incoming ? other : '1800',
      bank: r.id,
      rule: rule?.contains,
      history: learned ? prior.length : undefined,
      account: other,
    }
  }
}
export const suggest = (s: State, r: Row) => suggestions(s)(r)
export function bankSuggestions(s: State, includeIgnored = false) {
  const ignored = new Set(includeIgnored ? [] : s.business?.ignored)
  const propose = suggestions(s)
  return reconciliation(s).map((r) => {
    if (ignored.has(r.id) || r.pending || r.candidates.length || s.closed.includes(+r.date.slice(5, 7)))
      return { ...r, proposal: undefined }
    const { account, rule, history, debit, credit } = propose(r)
    return { ...r, proposal: rule || history ? { account, rule, history, debit, credit } : undefined }
  })
}
