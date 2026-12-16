import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import { totals, paymentView, showsIn, type Line } from '../packages/invoices/ledger.ts'

const owner = { name: 'Lena', tenant: 'betrieb', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const address = { street: 'Kai 2', zip: '12345', city: 'Hamburg' }
const paper = {
  address,
  email: 'team@example.org',
  phone: '040 123',
  tax: '22/123/45678',
  register: 'HRB 1',
  iban: 'DE89370400440532013000',
  accent: '#00695c',
  footer: 'Muster GmbH · Amtsgericht Hamburg HRB 1',
}
const buyer = {
  name: 'Nordlicht',
  address,
  email: 'office@example.org',
  phone: '',
  kind: 'Kunde',
  notes: '',
} as const
function ready(lines: Line[], extra: Partial<State['contacts'][number]> = {}) {
  let s = run(empty('Test GmbH', 2026), { type: 'contact', payload: { ...buyer, ...extra } })
  s = run(s, { type: 'stationery', payload: paper })
  const payload = {
    customer: buyer.name,
    contactId: s.contacts[0].id,
    direction: 'out',
    description: 'Beratung',
    lines,
    cents: totals(lines)!.gross,
    due: '2026-01-30',
  } as const
  s = run(s, { type: 'invoice', payload })
  return run(s, { type: 'approve', id: s.drafts[0].id })
}
const consulting: Line = { text: 'Beratung', quantity: 1, unitCents: 10000, rate: 19 }
const issueOf = (s: State, extra: Record<string, unknown> = {}) =>
  ({
    type: 'issue',
    id: s.invoices[0].id,
    number: 'RE-1',
    date: '2026-01-03',
    service: '2026-01-01',
    address,
    ...extra,
  }) as Action
function booked(s: State, entry: Partial<State['entries'][number]>) {
  const e = {
    id: 'e' + s.entries.length,
    date: '2026-01-20',
    locked: false,
    debit: '1800',
    credit: '4400',
    text: 'Zahlung',
    cents: 100,
    ...entry,
  }
  return { ...s, entries: [...s.entries, e] }
}

it('P3: Stornierte Rechnungen erscheinen weder als bezahlt noch als überfällig', () => {
  const base = ready([consulting])
  const s = run(base, issueOf(base))
  const done = run(s, {
    type: 'cancelInvoice',
    id: s.invoices[0].id,
    number: 'RE-2',
    date: '2026-01-10',
    reason: 'Auftrag entfallen',
  })
  const view = paymentView(done, done.invoices[0], '2026-06-30')
  expect(['Offen', 'Teilbezahlt', 'Überfällig', 'Bezahlt'].filter((f) => showsIn(view, f))).toEqual([])
  expect(showsIn(view, 'Storniert')).toBe(true)
  expect(showsIn(view, 'Alle')).toBe(true)
  const before = paymentView(s, s.invoices[0], '2026-06-30')
  expect(showsIn(before, 'Überfällig')).toBe(true)
  expect(showsIn(before, 'Storniert')).toBe(false)
})
