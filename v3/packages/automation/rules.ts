import type { State, Row } from '../core/schema.ts'
export type Rule = Omit<State['rules'][number], 'id'>
export function applies(r: Rule, text: string, incoming?: boolean) {
  return (
    !r.paused &&
    (r.incoming === undefined || r.incoming === incoming) &&
    text.toLowerCase().includes(r.contains.toLowerCase())
  )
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
