import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import { lineNet, totals, type Line } from '../packages/invoices/ledger.ts'
import { discountedPrice } from '../packages/invoices/pricing.ts'
import { exactMinutes } from '../packages/invoices/worktime.ts'

const owner = { name: 'Lena', tenant: 'betrieb', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))

it('F6: Rabatt rundet erst die Zeilensumme, nicht den Stückpreis', () => {
  const line: Line = {
    text: 'Schraube',
    quantity: 1000,
    rate: 19,
    discount: { listCents: 5, bps: 1500 },
    ...discountedPrice(5, 1500),
  }
  expect(line.unitTenThousandths).toBe(425)
  expect(lineNet(line)).toBe(4250)
  expect(totals([line])).toEqual({ net: 4250, tax: 808, gross: 5058 })
  // Exakte Centpreise bleiben wie bisher ohne Nachkommastellen gespeichert.
  expect(discountedPrice(2400, 1000)).toEqual({ unitCents: 2160, unitTenThousandths: undefined })
  // Ein präziser Preis muss genau zum Rabatt passen.
  expect(lineNet({ ...line, unitTenThousandths: 424 })).toBeNaN()
  // Gespeicherte Altdaten mit gerundetem Stückpreis bleiben gültig.
  const legacy: Line = { ...line, unitCents: 4, unitTenThousandths: undefined }
  expect(totals([legacy])?.net).toBe(4000)
})

it('F7: Arbeitszeit rechnet mit Minuten statt mit gerundeten Stunden', () => {
  const shift = { worker: 'Max', from: '08:00', to: '08:20', pause: 0 }
  expect(exactMinutes(shift)).toBe(20)
  expect(exactMinutes({ ...shift, to: '08:30' })).toBeUndefined()
  const line: Line = {
    text: 'Montage',
    labor: true,
    measure: 'HUR',
    quantity: 0.333,
    minutes: 20,
    unitCents: 6000,
    rate: 19,
  }
  expect(lineNet(line)).toBe(2000)
  expect(lineNet({ ...line, minutes: undefined })).toBe(1998)
  expect(lineNet({ ...line, quantity: 0.334 })).toBeNaN()
  expect(lineNet({ ...line, labor: undefined })).toBeNaN()
  const s = run(empty('Lena', 2026, 'solo'), {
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
  const item = {
    date: '2026-03-19',
    billable: true,
    shift,
    line: { ...line, workedOn: '2026-03-19' },
  }
  const recorded = run(s, { type: 'recordJob', id: s.jobs[0].id, payload: [item] })
  expect(lineNet(recorded.jobs[0].items[0].line)).toBe(2000)
  expect(() =>
    run(s, {
      type: 'recordJob',
      id: s.jobs[0].id,
      payload: [{ ...item, line: { ...item.line, minutes: 21, quantity: 0.35 } }],
    })
  ).toThrow(/Arbeitszeit/)
})
