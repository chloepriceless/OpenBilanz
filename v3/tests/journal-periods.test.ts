import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, today, type Action, type State } from '../packages/core/schema.ts'
import { cashflow } from '../packages/reporting/index.ts'
import { incomeReport } from '../packages/reporting/business.ts'

const owner = { tenant: 't', name: 'Lena', role: 'owner' } as const
const apply = (s: State, a: Action) => schema.parse(change(s, a, owner))

it('Storno im Folgemonat ändert Zahlen eines festgeschriebenen Monats nicht', () => {
  let s = empty('Periode GmbH', 2024)
  s.profile = 'solo'
  s.entries.push({
    id: 'jan',
    date: '2024-01-15',
    text: 'Honorar',
    cents: 50000,
    debit: '1800',
    credit: '4400',
    locked: false,
    proof: 'Rechnung 1',
  })
  s = apply(s, { type: 'finalizeMonth', month: 1, confirm: true })
  const january = { income: incomeReport(s, 1).income, flow: cashflow(s)[0] }
  expect(january.income).toBe(50000)
  s = apply(s, { type: 'reverseEntry', id: 'jan', date: '2024-02-02', reason: 'Doppelt erfasst' })
  expect(incomeReport(s, 1).income).toBe(january.income)
  expect(cashflow(s)[0]).toEqual(january.flow)
  // Der Storno wirkt vorzeichenrichtig im eigenen Monat, das Jahr gleicht sich aus.
  expect(incomeReport(s, 2).income).toBe(-50000)
  expect(cashflow(s)[1]).toMatchObject({ incoming: -50000, outgoing: 0 })
  expect(incomeReport(s).income).toBe(0)
  const reversal = s.entries.find((e) => e.reversalOf === 'jan')!
  expect(() =>
    apply(s, { type: 'allocate', payload: { entry: reversal.id, kind: 'Neutral' } })
  ).toThrow('Storno folgt')
})

it('Bankbuchung muss am Tag des Bankumsatzes liegen', () => {
  const s = empty('Bank GmbH', 2024)
  s.bank.push({ id: 'r', date: '2024-01-31', text: 'Miete', cents: 90000, incoming: false })
  const payload = { text: 'Miete', cents: 90000, debit: '6310', credit: '1800', bank: 'r' }
  // Sonst wäre der Januar-Umsatz durch eine Februar-Buchung „abgeglichen“.
  expect(() => apply(s, { type: 'booking', payload: { ...payload, date: '2024-02-01' } })).toThrow(
    'Bankumsatz passt nicht'
  )
  const draft = apply(s, { type: 'booking', payload: { ...payload, date: '2024-01-31' } })
  const done = apply(draft, { type: 'approve', id: draft.drafts[0].id })
  expect(done.bank[0].entry).toBe(done.entries[0].id)
})

it('heute richtet sich nach deutscher Zeit statt nach der Uhr des Hosts', () => {
  expect(today(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01')
  expect(today(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01')
  expect(today(new Date('2026-03-01T22:59:00Z'))).toBe('2026-03-01')
})

it('Storno einer AfA hebt die Ausgabe in der Einnahmenübersicht auf', () => {
  let s = empty('AfA GmbH', 2024)
  s.profile = 'solo'
  s.assets.push({
    id: 'regal',
    name: 'Regal',
    entry: 'regal-kauf',
    life: 60,
    carried: { date: '2023-01-01', debit: '0650', cents: 60000 },
  })
  s.entries.push({
    id: 'afa',
    date: '2024-12-31',
    text: 'AfA · Regal',
    cents: 12000,
    debit: '6220',
    credit: '0650',
    locked: false,
    depreciation: 'regal',
  })
  s = schema.parse(s)
  expect(incomeReport(s).expenses).toBe(12000)
  s = apply(s, { type: 'reverseEntry', id: 'afa', date: '2024-12-31', reason: 'Falscher Betrag' })
  // Der Storno wirkt mit umgekehrtem Vorzeichen auf demselben Aufwandskonto.
  const reversal = incomeReport(s).rows.find((r) => r.e.reversalOf === 'afa')
  expect(reversal).toMatchObject({ other: '6220', kind: 'Ausgabe', value: 12000 })
  expect(incomeReport(s)).toMatchObject({ expenses: 0, open: 0 })
})
