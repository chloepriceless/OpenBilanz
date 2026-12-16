import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import { totals, paymentView, showsIn, type Line } from '../packages/invoices/ledger.ts'
import { jobReport, completed, settled, lockedItems, billState } from '../packages/invoices/jobs.ts'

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

it('P1: Stornierte Auftragsrechnung zählt nicht als bezahlt und gibt die Leistungen frei', () => {
  let s = run(empty('Test GmbH', 2026), { type: 'stationery', payload: paper })
  s = run(s, {
    type: 'job',
    payload: {
      number: 'AU-1',
      title: 'Montage',
      customer: 'Kunde',
      start: '2026-03-19',
      status: 'Geplant',
      rate: 19,
      notes: '',
    },
  })
  const line = { text: 'Ventil', quantity: 2, unitCents: 5000, rate: 19 }
  s = run(s, {
    type: 'recordJob',
    id: s.jobs[0].id,
    payload: [{ date: '2026-03-19', billable: true, line }],
  })
  const bill = (st: State) =>
    run(st, {
      type: 'billJob',
      id: st.jobs[0].id,
      items: [st.jobs[0].items[0].id],
      due: '2026-04-15',
      milestone: 'Einbau',
      final: true,
    })
  s = bill(s)
  s = run(s, { type: 'approve', id: s.drafts[0].id })
  s = run(s, { ...issueOf(s), date: '2026-03-20', service: '2026-03-19' } as Action)
  const done = run(s, {
    type: 'cancelInvoice',
    id: s.invoices[0].id,
    number: 'RE-2',
    date: '2026-03-21',
    reason: 'Falscher Kunde',
  })
  const j = done.jobs[0]
  expect(billState(done, j.bills[0]).status).toBe('Storniert')
  // Kein Zahlungseingang: weder bezahlt noch offen, keine Schlussabrechnung.
  expect(jobReport(done, j)).toMatchObject({ billed: 0, paid: 0, outstanding: 0, unbilled: 10000 })
  expect(settled(j, done)).toBe(false)
  expect(completed(done, j)).toBe(false)
  expect(lockedItems(j, done).size).toBe(0)
  // Die Leistung lässt sich neu abrechnen, der Storno-Bezug bleibt am Auftrag.
  let again = bill(done)
  again = run(again, { type: 'approve', id: again.drafts[0].id })
  expect(again.jobs[0].bills).toHaveLength(2)
  expect(again.invoices[1].description).toBe(again.invoices[0].description)
  expect(jobReport(again, again.jobs[0])).toMatchObject({ billed: 10000, outstanding: 11900 })
  expect(settled(again.jobs[0], again)).toBe(true)
})
