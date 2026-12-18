import type { State, Row } from '../core/schema.ts'
export type Rule = Omit<State['rules'][number], 'id'>
export function onlyBank(r: Rule) {
  return r.bankOnly === true || r.incoming !== undefined
}
export function applies(r: Rule, text: string, incoming?: boolean) {
  if (
    r.paused ||
    (onlyBank(r) && incoming === undefined) ||
    (r.incoming !== undefined && r.incoming !== incoming)
  )
    return false
  const source = text.toLowerCase()
  const matches = [source.includes(r.contains.toLowerCase())]
  for (const c of r.conditions ?? []) {
    const term = c.text.toLowerCase()
    if (c.op === 'exclude') {
      if (source.includes(term)) return false
    } else
      matches.push(
        c.op === 'starts'
          ? source.startsWith(term)
          : c.op === 'ends'
            ? source.endsWith(term)
            : source.includes(term)
      )
  }
  return r.mode === 'any' ? matches.some(Boolean) : matches.every(Boolean)
}
export function inRange(r: Rule, cents: number) {
  return (r.minCents ?? 0) <= cents && cents <= r.maxCents
}
export function matchesRule(r: Rule, row: Row) {
  return applies(r, row.text, row.incoming) && inRange(r, row.cents)
}
export function testRule(s: State, rule: Rule, replace?: string) {
  const before = replace
    ? s.rules.slice(
        0,
        s.rules.findIndex((r) => r.id === replace)
      )
    : s.rules
  return s.bank
    .filter((r) => matchesRule(rule, r))
    .map((r) => ({ row: r, prior: before.find((q) => matchesRule(q, r))?.contains }))
}
