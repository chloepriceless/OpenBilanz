import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, type Action, type State } from '../packages/core/schema.ts'
import { incomeReport, inventory, trips, consumption } from '../packages/reporting/business.ts'
import { ownerReport } from '../packages/reporting/owner.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
const owner = { tenant: 'a', name: 'Ada', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const date = '2026-03-04'
const line = {
  sku: 'M-1',
  quantity: 1.75,
  unitCents: 200,
  rate: 19,
  text: 'Rohr',
  measure: 'MTR',
} as const
const entry = {
  id: 'a',
  date,
  text: 'Hafenwerk 1',
  debit: '6815',
  credit: '1800',
  cents: 10000,
  locked: false,
}
it('trennt Zahlungsflüsse, Rückzahlungen, Transfers, AfA und offene Zuordnungen', () => {
  const s = empty('Werkstatt', 2026, 'solo')
  s.entries.push(
    entry,
    { ...entry, id: 'b', debit: '1800', credit: '4000', cents: 23000 },
    { ...entry, id: 'c', debit: '1800', credit: '6815', cents: 500 },
    { ...entry, id: 'd', debit: '1600' },
    { ...entry, id: 'e', debit: '1800', credit: '2900' },
    { ...entry, id: 'f', debit: '6815', credit: '0650', depreciation: 'x', cents: 600 }
  )
  expect(incomeReport(s)).toMatchObject({ income: 23000, expenses: 10100, net: 12900, open: 1 })
  s.entries.pop()
  const updated = run(s, { type: 'allocate', payload: { entry: 'e', kind: 'Neutral' } })
  expect(incomeReport(updated, 3).open).toBe(0)
  expect(incomeReport(updated, 2).rows).toHaveLength(0)
  expect(updated.entries).toEqual(s.entries)
  expect(ownerReport(updated).indicators.provisionalIncome.net).toBe(13500)
})
it('sichert § 19 am Dokument und schützt die Einstellung', () => {
  const initial = empty('Werkstatt', 2026, 'solo')
  expect(() =>
    change(initial, { type: 'smallBusiness', enabled: true }, { ...owner, role: 'approve' })
  ).toThrow('Berechtigung')
  let s = run(initial, { type: 'smallBusiness', enabled: true, prior: 1300000 })
  const q = {
    number: 'AN-1',
    date,
    customer: 'Kunde',
    description: 'Reparatur',
    address: { street: 'A 1', zip: '12345', city: 'Kiel' },
    validUntil: date,
    lines: [line],
  }
  expect(() => run(s, { type: 'quote', payload: q })).toThrow('§ 19')
  const invoice = {
    direction: 'out',
    customer: q.customer,
    description: q.description,
    due: date,
    cents: 417,
    lines: [line],
  } as const
  expect(() => run(s, { type: 'invoice', payload: { ...invoice, lines: [line] } })).toThrow('§ 19')
  expect(
    run(s, { type: 'invoice', payload: { ...invoice, lines: [line], direction: 'in' } }).drafts.length
  ).toBe(1)
  s = run(s, { type: 'quote', payload: { ...q, lines: [{ ...line, rate: 0 }] } })
  expect(run(s, { type: 'smallBusiness', enabled: false }).quotes[0].small).toBe(true)
})
it('prüft historische Bestände, Entnahmen je Auftragsposition und Vortrag', () => {
  let s = run(empty('Werkstatt', 2026), {
    type: 'article',
    payload: { ...line, kind: 'Artikel', name: 'Rohr', purchaseCents: 100 },
  })
  const article = s.articles[0].id
  const movement = { article, date, units: 3000, reason: 'Lieferschein' }
  s = run(s, { type: 'minimum', payload: { article, units: 2000 } })
  s = run(s, { type: 'movement', payload: movement })
  expect(() =>
    run(s, { type: 'movement', payload: { ...movement, units: -100, date: '2026-02-01' } })
  ).toThrow('Bestand')
  s = run(s, {
    type: 'job',
    payload: {
      number: 'A1',
      customer: 'Kunde',
      title: 'Montage',
      start: date,
      notes: '',
      rate: 19,
      status: 'Geplant',
      budget: 5000,
    },
  })
  s = run(s, {
    type: 'recordJob',
    id: s.jobs[0].id,
    payload: [{ line, billable: true, date, cost: 100 }],
  })
  const jobItem = consumption(s)[0].item.id
  const pick = { type: 'movement', payload: { ...movement, jobItem, units: -1750 } } as const
  s = run(s, pick)
  expect(ownerReport(s).indicators).toMatchObject({
    active: 1,
    unbilled: 350,
    backlog: 5000,
    reorder: 1,
  })
  expect(consumption(s)).toHaveLength(0)
  expect(inventory(s)[0]).toMatchObject({ units: 1250, shortfall: 750, cost: 125 })
  expect(() => run(s, { type: 'removeJobItem', id: s.jobs[0].id, item: jobItem })).toThrow('Lager')
  expect(() => run(run(s, { type: 'movement', payload: movement }), pick)).toThrow('entnommen')
  const next = nextYear(s, 'Ada')
  expect(inventory(next)[0]).toMatchObject({ units: 1250, shortfall: 750 })
  expect(consumption(next)).toHaveLength(0)
})
it('erkennt Kilometerlücken, Überschneidungen und stornierte Geschäftsfahrten', () => {
  const payload = {
    date,
    vehicle: 'KI OB 1',
    driver: 'Ada',
    from: 'Kiel',
    to: 'Plön',
    reason: 'Wartung',
    kind: 'Geschäftlich',
    start: 100,
    end: 130,
    rate: 40,
    hotel: 0,
    parking: 250,
    other: 0,
  } as const
  let s = run(empty('Werkstatt', 2026), { type: 'drive', payload })
  expect(() => run(s, { type: 'drive', payload: { ...payload, vehicle: 'ki-ob1' } })).toThrow(
    'Kilometer'
  )
  expect(() =>
    run(s, { type: 'drive', payload: { ...payload, kind: 'Privat', start: 130, end: 140 } })
  ).toThrow('Geschäftsfahrten')
  s = run(s, { type: 'drive', payload: { ...payload, start: 132, end: 140 } })
  expect(trips(s)[1].gap).toBe(2)
  expect(trips(s)[0].cost).toBe(1450)
  s = run(s, { type: 'cancelDrive', id: trips(s)[0].id, reason: 'Fehler' })
  expect(trips(s)[0].cost).toBe(0)
  expect(trips(s)[1].gap).toBe(0)
})
it('validiert gelernte Stapel neu und verlangt eine spätere Freigabe', () => {
  let s = empty('Werkstatt', 2026)
  s.entries.push(entry, { ...entry, id: 'b', date: '2026-04-04' })
  s.bank.push({ id: 'c', date: '2026-05-04', incoming: false, cents: 8000, text: 'Hafenwerk 3' })
  const item = { bank: 'c', account: '6815' }
  const batch: Action = { type: 'learnedBatch', rows: [item] }
  expect(() => run(s, { type: 'learnedBatch', rows: [item, item] })).toThrow('prüfen')
  expect(() => run(s, { type: 'learnedBatch', rows: [{ ...item, account: '4000' }] })).toThrow('prüfen')
  s = run(s, { type: 'ignoreHint', id: 'c', ignore: true })
  expect(() => run(s, batch)).toThrow('prüfen')
  s = run(run(s, { type: 'ignoreHint', id: 'c', ignore: false }), batch)
  expect(s.drafts[0].value).toMatchObject({ type: 'booking', payload: { bank: 'c', debit: '6815' } })
  expect(s.entries).toHaveLength(2)
  expect(() => run(s, batch)).toThrow('prüfen')
})
