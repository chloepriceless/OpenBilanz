import { olderSnapshot } from './postings.ts'
import { expect, it, vi, afterEach } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import { inventory } from '../packages/reporting/business.ts'
import { purchases } from '../packages/reporting/purchases.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
afterEach(() => {
  vi.useRealTimers()
})
const owner = { name: 'Lena', tenant: 'werk', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const date = '2026-02-02'
const article = 'tube'
const order = {
  number: 'B-1',
  supplier: 'shop',
  date,
  expected: '2026-02-20',
  items: [{ article, units: 10000, price: 825 }],
}
function start() {
  const s = empty('Betrieb', 2026)
  s.articles.push({
    id: article,
    kind: 'Artikel',
    name: 'Rohr',
    sku: 'A-1',
    text: 'Rohr',
    measure: 'MTR',
    unitCents: 1500,
    quantity: 1,
    rate: 19,
  })
  s.contacts.push({
    id: 'shop',
    kind: 'Lieferant',
    name: 'Großhandel',
    phone: '',
    email: '',
    notes: '',
  })
  return run(s, { type: 'minimum', payload: { article, units: 12000 } })
}
const purchase = (s: State) => run(s, { type: 'purchase', payload: order })
const delivery = (s: State, units: number, reference = 'S-1', when = date) =>
  run(s, {
    type: 'receivePurchase',
    id: purchases(s)[0].id,
    items: [{ article, units }],
    reference,
    date: when,
  })
it('zieht offene Bestellmengen genau einmal ab und prüft Teillieferungen', () => {
  const s = purchase(start())
  expect(inventory(s)[0]).toMatchObject({ units: 0, reorder: 2000, ordered: 10000 })
  expect(purchases(s, '2026-02-21')[0].overdue).toBe(true)
  const partial = delivery(s, 1750)
  expect(purchases(partial)[0].status).toBe('Teillieferung')
  expect(inventory(partial)[0]).toMatchObject({ units: 1750, reorder: 2000, ordered: 8250 })
  expect(() => delivery(partial, 1)).toThrow('Lieferschein')
  expect(() => delivery(partial, 8251, 'S-2')).toThrow('Liefermenge')
  expect(() => delivery(partial, 1, 'S-2', '2026-01-30')).toThrow('Bestelldatum')
  const done = delivery(partial, 8250, 'S-2')
  expect(inventory(done)[0]).toMatchObject({ units: 10000, reorder: 2000, ordered: 0 })
  expect(purchases(done)[0].status).toBe('Geliefert')
  expect(() => delivery(done, 1, 'S-3')).toThrow('abgeschlossen')
  expect(done.entries).toHaveLength(0)
})
it('behält Lieferungen bei Storno und legt offene Mengen beim Jahreswechsel nicht doppelt ins Lager', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-03T10:00:00Z'))
  const partial = delivery(purchase(start()), 1750)
  const next = nextYear(partial, 'Lena')
  expect(inventory(next)[0]).toMatchObject({ units: 1750, reorder: 2000, ordered: 8250 })
  expect(purchases(next)[0].items[0].delivered).toBe(1750)
  expect(() => delivery(next, 1, 's-1', '2027-01-02')).toThrow('Lieferschein')
  const closed = run(next, { type: 'cancelPurchase', id: purchases(next)[0].id, reason: 'Fehlteil' })
  expect(inventory(closed)[0]).toMatchObject({ units: 1750, reorder: 10250, ordered: 0 })
  expect(purchases(nextYear(closed, 'Lena'))).toHaveLength(0)
  expect(inventory(delivery(next, 8250, 'S-2', '2027-01-02'))[0].units).toBe(10000)
})
it('schützt Bestellpositionen, Nummern, Berechtigungen und importierte Daten', () => {
  const s = start()
  expect(() => change(s, { type: 'purchase', payload: order }, { ...owner, role: 'draft' })).toThrow(
    'Berechtigung'
  )
  expect(() => purchase(purchase(s))).toThrow('Bestellnummer')
  expect(() =>
    run(s, { type: 'purchase', payload: { ...order, items: order.items.concat(order.items) } })
  ).toThrow('Doppelte')
  expect(() => run(purchase(s), { type: 'archiveArticle', id: article, archived: true })).toThrow(
    'Lager'
  )
  const broken = delivery(purchase(s), 4000)
  broken.business!.moves[0].units = 12000
  expect(schema.safeParse(broken).success).toBe(false)
  s.contacts[0].kind = 'Kunde'
  expect(() => purchase(olderSnapshot(s))).toThrow('Lieferanten')
})
it('prüft Inventurdifferenzen, rückdatierte Buchungen und Nullzählungen', () => {
  const s = delivery(purchase(start()), 2200)
  const count: Action = {
    type: 'countStock',
    date: '2026-03-01',
    items: [{ article, units: 2000, expected: 2200 }],
    reason: 'Zählung',
  }
  const counted = run(s, count)
  expect(inventory(counted)[0].units).toBe(2000)
  expect(counted.business?.moves.at(-1)).toMatchObject({ units: -200, counted: 2000 })
  expect(() => run(counted, count)).toThrow('Bestand geändert')
  expect(() => delivery(counted, 1, 'S-2')).toThrow('Inventur')
  expect(() => run(s, { ...count, date: '2026-01-01' })).toThrow('Zähltag')
  expect(() => run(s, { ...count, date: '2099-01-01' })).toThrow('Zukunft')
  const fixed = run(counted, {
    ...count,
    correction: counted.business!.moves.at(-1)!.id,
    items: [{ article, units: 2100, expected: 2000 }],
    reason: 'Zahlendreher',
  })
  expect(inventory(fixed)[0].units).toBe(2100)
  expect(fixed.business?.moves.at(-1)?.previousCounts?.[0].counted).toBe(2000)
  expect(fixed.log.at(-1)?.action).toContain('Zahlendreher')
  const same = run(counted, { ...count, items: [{ article, units: 2000, expected: 2000 }] })
  expect(same.business?.moves.at(-1)?.units).toBe(0)
  expect(
    inventory(run(same, { ...count, items: [{ article, units: 0, expected: 2000 }] }))[0].units
  ).toBe(0)
})
