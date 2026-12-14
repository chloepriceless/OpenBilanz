import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, type Action, type State } from '../packages/core/schema.ts'
import { annualReview } from '../packages/reporting/annual.ts'
import { dashboard } from '../packages/reporting/index.ts'
import { planning } from '../packages/reporting/plan.ts'
import { totals } from '../packages/invoices/ledger.ts'
import { reminder, open } from '../packages/invoices/index.ts'
import { reconciliation } from '../packages/banking/index.ts'
import { assetRegister, schedule } from '../packages/accounting/assets.ts'
const owner = { name: 'Team', tenant: 't', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const initial = () => empty('Werft GmbH', 2024)
const row = {
  id: 'a',
  text: 'Auftrag',
  cents: 10000,
  date: '2024-06-02',
  debit: '1800',
  credit: '4000',
  locked: false,
}
const invoice = {
  number: 'RE-1',
  description: 'Auftrag',
  customer: 'Hafen',
  direction: 'out',
  due: '2024-07-12',
  cents: 30000,
} as const
const bank = { id: 'b', text: 'Überweisung', cents: 10000, date: row.date, incoming: true }
const acquisition = { ...row, debit: '0650', credit: '1800', date: '2024-10-15', cents: 10001 }
const asset = { type: 'asset', payload: { entry: 'a', name: 'Schreibtisch', life: 36 } } as const
it('fasst Steuersätze zusammen und prüft Rechnungsnummer, Betrag und Überlauf', () => {
  const line = { text: 'Druck', unitCents: 3, quantity: 1, rate: 19 }
  const lines = [line, line, { ...line, unitCents: 1000, quantity: 2, rate: 7 }]
  expect(totals(lines)).toEqual({ net: 2006, tax: 141, gross: 2147 })
  expect(totals([{ ...line, unitCents: 100000000000, quantity: 100000 }])).toBeNull()
  expect(() => run(initial(), { type: 'invoice', payload: { ...invoice, lines } })).toThrow(
    'Bruttobetrag'
  )
  const v = { type: 'invoice', payload: { ...invoice, cents: 2147, lines } } as const
  const pending = run(initial(), v)
  expect(() => run(pending, v)).toThrow('Rechnungsnummer')
  const s = run(pending, { type: 'approve', id: pending.drafts[0].id })
  expect(() =>
    run(s, { type: 'invoice', payload: { ...invoice, number: 're-1', customer: 'Andere' } })
  ).toThrow('Rechnungsnummer')
  s.invoices[0].lines![0].quantity = 50
  expect(schema.safeParse(s).success).toBe(false)
})
it('berücksichtigt Teilzahlungen in Erinnerung, MCP, Prognose und Jahresbericht', () => {
  const s = initial()
  s.entries.push(row, { ...row, id: 'z', cents: 20000 }, { ...row, id: 'p', cents: 25000 })
  s.invoices.push({ ...invoice, id: 'i' })
  const a = { type: 'partialPayment', id: 'i', entry: 'a' } as const
  expect(() => run(s, { ...a, type: 'payment' })).toThrow()
  const next = run(s, a)
  expect(() => run(next, a)).toThrow()
  expect(() => run(next, { ...a, entry: 'p' })).toThrow()
  expect(() => run(next, { type: 'reverseEntry', id: 'a', date: row.date, reason: 'Fehler' })).toThrow()
  expect(reminder(next, next.invoices[0])).toContain('200,00')
  expect(open(next)[0]).toMatchObject({ outstanding: 20000, candidates: ['z'] })
  expect(dashboard(next).forecast).toBe(75000)
  expect(annualReview(next).receivables).toBe(20000)
  expect(planning(next, '2024-07-01')[0].income).toBe(20000)
  const paid = run(next, { ...a, type: 'payment', entry: 'z' })
  expect(open(paid)).toHaveLength(0)
  expect(() => run(paid, a)).toThrow()
  expect(() => run(paid, { type: 'undoPayment', id: 'i', entry: 'a' })).toThrow()
  const restored = run(paid, { type: 'undoPayment', id: 'i', entry: 'z' })
  expect(open(restored)[0].outstanding).toBe(20000)
  expect(open(run(restored, { type: 'undoPayment', id: 'i', entry: 'a' }))[0].outstanding).toBe(30000)
  paid.invoices[0].instalments = ['z']
  expect(schema.safeParse(paid).success).toBe(false)
})
it('übernimmt nur eindeutige Banktreffer in beiden Richtungen und atomar', () => {
  const s = initial()
  s.entries.push(row)
  s.bank.push(bank)
  const r = { type: 'reconcile', rows: [{ id: 'b', entry: 'a' }] } as const
  const apply = (s: State) => run(s, { ...r, rows: [...r.rows] })
  expect(reconciliation(s)[0].entry).toBe('a')
  expect(() => run(s, { ...r, rows: [...r.rows, ...r.rows] })).toThrow()
  expect(s.bank[0].entry).toBeUndefined()
  const done = apply(s)
  expect(done.bank[0].entry).toBe('a')
  expect(done.entries.length).toBe(1)
  const undo = { type: 'undoMatch', id: bank.id, entry: row.id } as const
  expect(run(done, undo).bank[0].entry).toBeUndefined()
  expect(() => run(run(done, { type: 'closeMonth', month: 6 }), undo)).toThrow()
  expect(() => apply(done)).toThrow()
  const pending = run(s, {
    type: 'booking',
    payload: {
      date: row.date,
      cents: 10000,
      text: 'Weitere',
      debit: '1800',
      credit: '4000',
      bank: 'b',
    },
  })
  expect(() => apply(pending)).toThrow()
  s.bank.push({ ...bank, id: 'duplicate' })
  expect(() => apply(s)).toThrow()
  s.bank.pop()
  s.entries.push({ ...row, id: 'other' })
  expect(() => apply(s)).toThrow()
})
it('verteilt Centbeträge über Rumpfjahre, verknüpft die AfA und verhindert Doppelbuchungen', () => {
  const s = initial()
  s.entries.push(acquisition)
  const plan = schedule(acquisition, 36)
  expect(plan.map((p) => p.months)).toEqual([3, 12, 12, 9])
  expect(plan.reduce((n, p) => n + p.amount, 0)).toEqual(10001)
  expect(plan.at(-1)?.bookValue).toBe(0)
  const tracked = run(s, asset)
  expect(() => run(tracked, asset)).toThrow()
  const a = { type: 'depreciate', id: tracked.assets[0].id } as const
  expect(() => run(tracked, { type: 'finalizeMonth', month: 12, confirm: true })).toThrow()
  const pending = run(tracked, a)
  expect(() => run(pending, a)).toThrow()
  expect(() => run(pending, { type: 'closeMonth', month: 12 })).toThrow()
  expect(() => run(pending, { type: 'unregisterAsset', id: a.id })).toThrow()
  const rejected = run(pending, { type: 'reject', id: pending.drafts[0].id })
  expect(assetRegister(rejected)[0].canPropose).toBe(true)
  expect(() => run(run(rejected, { type: 'closeMonth', month: 12 }), a)).toThrow()
  const booked = run(pending, { type: 'approve', id: pending.drafts[0].id })
  expect(booked.entries[1]).toMatchObject({
    date: '2024-12-31',
    debit: '6220',
    credit: '0650',
    cents: 833,
    depreciation: a.id,
  })
  expect(() => run(booked, a)).toThrow()
  expect(annualReview(booked).tasks.find((t) => t.page === 'Anlagen')?.count).toBe(0)
  const reversed = run(booked, {
    type: 'reverseEntry',
    id: booked.entries[1].id,
    date: '2024-12-31',
    reason: 'Korrektur',
  })
  expect(assetRegister(reversed)[0].canPropose).toBe(true)
  const closed = run(booked, { type: 'finalizeMonth', month: 12, confirm: true })
  delete closed.entries[1].depreciation
  expect(schema.safeParse(closed).success).toBe(false)
  const invalid = structuredClone(tracked)
  invalid.assets[0].life = 0
  expect(schema.safeParse(invalid).success).toBe(false)
})
it('verhindert Schreibzugriff für Vorschlagsrollen und lädt ältere Arbeitsbereiche', () => {
  const s = initial()
  expect(schema.parse({ ...s, assets: undefined }).assets).toEqual([])
  const actions: Action[] = [
    asset,
    { type: 'depreciate', id: 'a' },
    { type: 'partialPayment', id: 'i', entry: 'a' },
    { type: 'reconcile', rows: [{ id: 'b', entry: 'a' }] },
  ]
  for (const action of actions)
    expect(() => change(s, action, { ...owner, role: 'draft' })).toThrow('Berechtigung')
})
