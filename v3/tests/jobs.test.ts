import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import { jobReport, billState, itemCost, shiftHours, type Item } from '../packages/invoices/jobs.ts'
import { remaining } from '../packages/invoices/ledger.ts'

const owner = { name: 'Lena', tenant: 'betrieb', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const base = () => empty('Lena', 2026, 'solo')
const start = '2026-03-19',
  due = '2026-04-15'
const job = {
  number: 'AU-1',
  title: 'Instandsetzung',
  customer: 'Kunde',
  start,
  status: 'Geplant' as const,
  rate: 19,
  notes: 'Torschlüssel links',
  budget: 30000,
}
const setup = () => run(base(), { type: 'job', payload: job })
const shift = { worker: 'Max', from: '08:00', to: '11:00', pause: 30 }
const work = {
  date: start,
  billable: true,
  shift,
  cost: 3000,
  line: {
    quantity: 2.5,
    unitCents: 6000,
    rate: 19,
    text: 'Montage',
    labor: true,
    measure: 'HUR' as const,
    workedOn: start,
  },
}
const stock = {
  date: start,
  billable: true,
  cost: 1680,
  line: {
    quantity: 2,
    unitCents: 2160,
    discount: { listCents: 2400, bps: 1000 },
    rate: 19,
    text: 'Ventil',
  },
}
const record = (s: State, payload: Omit<Item, 'id'>[] = [stock, work]) =>
  run(s, { type: 'recordJob', id: s.jobs[0].id, payload })
const bill = (s: State, items: number[], final = false) =>
  run(s, {
    type: 'billJob',
    id: s.jobs[0].id,
    items: items.map((i) => s.jobs[0].items[i].id),
    due: s.year + '-04-15',
    milestone: 'Einbau',
    final,
  })
const approve = (s: State) => run(s, { type: 'approve', id: s.drafts[0].id })
function pay(s: State, partial = false) {
  const i = s.invoices[0]
  const entry = {
    id: 'pay' + s.revision,
    date: start,
    locked: false,
    debit: '1800',
    credit: '4000',
    text: 'Überweisung',
    cents: partial ? 1000 : remaining(s, i),
  }
  return run(
    { ...s, entries: [...s.entries, entry] },
    { type: partial ? 'partialPayment' : 'payment', id: i.id, entry: entry.id }
  )
}
it('initializes old backups and checks order numbers, permissions and dates', () => {
  const { jobs, ...legacy } = base()
  expect(schema.parse(legacy).jobs).toEqual(jobs)
  const a = { type: 'job', payload: job } as const
  expect(() => change(base(), a, { ...owner, role: 'draft' })).toThrow(/Berechtigung/)
  expect(() => run(setup(), { ...a, payload: { ...job, number: 'au-1' } })).toThrow(/Auftragsnummer/)
  expect(() => run(base(), { ...a, payload: { ...job, target: '2026-02-01' } })).toThrow(/Zieltermin/)
  expect(() => record(setup(), [{ ...stock, date: '2025-01-01' }])).toThrow(/Geschäftsjahr/)
})
it('prevents a second invoice path via the same quote and retains a live job across years', () => {
  let s = run(base(), {
    type: 'quote',
    payload: {
      date: start,
      validUntil: due,
      address: { street: 'A', zip: '12345', city: 'B' },
      number: 'AN-1',
      customer: job.customer,
      description: 'Angebot',
      lines: [stock.line],
      costs: [stock.cost],
    },
  })
  const q = s.quotes[0]
  s = run(s, { type: 'job', payload: { ...job, quoteId: q.id } })
  expect(() => run(s, { type: 'convertQuote', id: q.id, due, lines: q.lines })).toThrow(/Auftrag/)
  expect(() => run(s, { type: 'job', payload: { ...job, number: 'AU-2', quoteId: q.id } })).toThrow()
  expect(nextYear(s, 'Lena').quotes[0].costs).toEqual([1680])
  const imported = record(s, [{ ...stock, source: 0 }])
  expect(() => record(imported, [{ ...stock, source: 0 }])).toThrow(/Angebotsposition/)
  expect(() => record(imported, [{ ...stock, source: 1 }])).toThrow(/Angebotsposition/)
})
it('checks shifts across jobs, allows adjacent shifts and calculates wages from minutes', () => {
  const s = record(setup())
  expect(s.jobs[0].status).toBe('In Arbeit')
  expect(() => record(s, [{ ...work, shift: { ...shift, pause: 180 } }])).toThrow()
  expect(() => record(s, [{ ...work, line: { ...work.line, quantity: 3 } }])).toThrow()
  const other = run(s, { type: 'job', payload: { ...job, number: 'AU-2' } })
  expect(() =>
    run(other, {
      type: 'recordJob',
      id: other.jobs[1].id,
      payload: [{ ...work, shift: { ...shift, worker: 'max' } }],
    })
  ).toThrow(/überschneiden/)
  const next = { ...shift, from: '11:00', to: '11:01', pause: 0 }
  const one = record(s, [{ ...work, shift: next, line: { ...work.line, quantity: shiftHours(next) } }])
    .jobs[0].items[2]
  expect(itemCost(one)).toBe(50)
})
it('includes non-billable time in costs and hides estimates while costs are missing', () => {
  let s = record(setup(), [
    { ...stock, cost: undefined },
    { ...work, billable: false },
  ])
  expect(jobReport(s, s.jobs[0])).toMatchObject({
    net: 4320,
    minutes: 150,
    cost: 7500,
    missing: 1,
    margin: null,
    percent: null,
  })
  expect(() => bill(s, [1])).toThrow()
  s = run(s, { type: 'costJob', id: s.jobs[0].id, item: s.jobs[0].items[0].id, cost: 1680 })
  expect(jobReport(s, s.jobs[0])).toMatchObject({ net: 4320, cost: 10860, missing: 0, margin: -6540 })
  expect(bill(s, [0], true).drafts).toHaveLength(1)
})
it('reserves drafted rows, releases them on rejection and prevents tampered backups', () => {
  const s = record(setup())
  expect(() => bill(s, [0, 0])).toThrow()
  expect(() => bill(s, [0], true)).toThrow()
  const draft = bill(s, [0])
  const j = draft.jobs[0]
  expect(() => bill(draft, [1])).toThrow(/Posteingang/)
  expect(() => run(draft, { type: 'removeJobItem', id: j.id, item: j.items[0].id })).toThrow()
  expect(() =>
    run(draft, { type: 'recordJob', id: j.id, replace: j.items[0].id, payload: [stock] })
  ).toThrow()
  const rejected = run(draft, { type: 'reject', id: draft.drafts[0].id })
  expect(rejected.jobs[0].bills).toEqual([])
  expect(jobReport(rejected, rejected.jobs[0]).unbilled).toBe(19320)
  const invalid = structuredClone(draft)
  invalid.jobs[0].items[0].line.text = 'Ersatz'
  expect(schema.safeParse(invalid).success).toBe(false)
  expect(nextYear(draft, 'Lena').jobs[0].bills).toHaveLength(0)
})
it('bills once per delivery, handles partial payments, and leaves employee and cost data private', () => {
  let s = approve(bill(record(setup()), [0]))
  expect(s.invoices[0].cents).toBe(5141)
  expect(() => bill(s, [0])).toThrow()
  const partial = pay(s, true)
  expect(jobReport(partial, partial.jobs[0])).toMatchObject({
    billed: 4320,
    paid: 1000,
    outstanding: 4141,
    unbilled: 15000,
  })
  expect(() => bill(partial, [1], true)).toThrow(/Abschlagszahlungen/)
  s = pay(partial)
  const n = nextYear(s, 'Lena')
  expect(n.invoices).toHaveLength(0)
  expect(n.jobs[0].bills[0].carried?.year).toBe(2026)
  expect(jobReport(n, n.jobs[0]).paid).toBe(5141)
  expect(() => bill(n, [0])).toThrow()
  expect(approve(bill(n, [1], true)).invoices[0].cents).toBe(17850)
  const final = approve(bill(s, [1], true))
  const i = final.invoices[1]
  expect(i.description).toMatch(/Restrechnung/)
  expect(i.cents).toBe(17850)
  expect(i.lines).toHaveLength(1)
  expect(JSON.stringify(i)).not.toMatch(/Torschlüssel|Max|worker|cost|1680/)
  expect(jobReport(final, final.jobs[0])).toMatchObject({
    billed: 19320,
    unbilled: 0,
    net: 19320,
    margin: 8460,
    paid: 5141,
    outstanding: 17850,
  })
  expect(() => record(final, [stock])).toThrow()
  expect(billState(final, final.jobs[0].bills[0]).unpaid).toBe(0)
  const carry = nextYear(final, 'Lena')
  expect(jobReport(carry, carry.jobs[0]).outstanding).toBe(17850)
})
