import { estimate, deadlines } from '../packages/tax/index.ts'
import { afterEach, expect, it, vi } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, invoiceLine } from '../packages/core/schema.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import { invoiceDates } from '../packages/invoices/plans.ts'
import { laborSummary, lineLabel, lineNet, totals, type Invoice } from '../packages/invoices/ledger.ts'
import { noticeStatus } from '../packages/invoices/notices.ts'
import { readCart, cartItems, paidCart } from '../packages/invoices/cart.ts'
import { partnerReport } from '../packages/reporting/partners.ts'
import { applies, type Rule } from '../packages/automation/rules.ts'

const actor = { name: 'Lena', tenant: 'probe', role: 'approve' } as const
const line = {
  text: 'Rohr',
  quantity: 2.5,
  measure: 'MTR',
  sku: 'RO-42',
  unitCents: 240,
  rate: 19,
} as const
const invoice: Invoice = {
  id: 'i',
  customer: 'Dorf',
  description: 'Reparatur',
  direction: 'out',
  cents: 714,
  due: '2024-01-01',
  lines: [line],
}
function fixture() {
  const s = empty('GmbH', 2024)
  s.invoices.push(structuredClone(invoice))
  return s
}
afterEach(() => {
  vi.useRealTimers()
})

it('rounds fractional amounts by line, groups tax and refuses incomplete templates', () => {
  expect(lineNet({ ...line, quantity: 1.005, unitCents: 100 })).toBe(101)
  expect(totals([line, line])).toEqual({ net: 1200, tax: 228, gross: 1428 })
  expect(invoiceLine.safeParse({ ...line, quantity: 1.0001 }).success).toBe(false)
  const { id, ...payload } = invoice
  expect(() =>
    change(
      fixture(),
      { type: 'invoice', payload: { ...payload, lines: [{ ...line, text: '{{Ort}}' }] } },
      actor
    )
  ).toThrow(/Bruttobetrag/)
})
it('copies paid purchase lines without altering the source and rejects other purchases', () => {
  const purchase: Invoice = { ...invoice, direction: 'in', paidBy: 'p' }
  const items = cartItems(paidCart(purchase))
  expect(items).toEqual([
    { quantity: '2,5', text: 'Rohr', sku: 'RO-42', measure: 'MTR', purchase: 2.4 },
  ])
  items[0].text = 'Verkauf'
  expect(purchase.lines![0].text).toBe('Rohr')
  expect(() => paidCart({ ...purchase, paidBy: undefined })).toThrow()
  expect(() => paidCart({ ...purchase, direction: 'out' })).toThrow()
})
it('normalizes price units, CSV quoting and OCI fields and rejects ambiguous input', () => {
  const header = 'Artikel;Anzahl;Einheit;Preis;Preiseinheit;Währung\n'
  expect(cartItems(readCart(header + '"Rohr; rot";2,50;m;240;100;EUR'))[0]).toMatchObject({
    text: 'Rohr; rot',
    quantity: '2,5',
    purchase: 2.4,
  })
  expect(cartItems(readCart(header + 'A;1;ST;1.250,00;1;EUR'))[0].purchase).toBe(1250)
  const form = 'NEW_ITEM-DESCRIPTION%5B1%5D=Rohr&NEW_ITEM-QUANTITY[1]=1'
  expect(cartItems(readCart(form))[0].purchase).toBeUndefined()
  expect(() => readCart(form + '&NEW_ITEM-QUANTITY[1]=2')).toThrow()
  for (const row of [
    'A;1;ST;1;0;EUR',
    'A;1;ST;1;1;USD',
    'A;1;Unknown;2;1;EUR',
    'A;1,0023;m;1;1;EUR',
    'A;1;ST;1.250;1;EUR',
  ]) {
    expect(() => cartItems(readCart(header + row))).toThrow()
  }
  expect(() => readCart(header + 'A;1;ST;1;1;EUR\n'.repeat(101))).toThrow()
  expect(() => readCart('<!DOCTYPE Invoice [<!ENTITY x "x">]><Invoice/>')).toThrow()
})
it('preserves the article snapshot and validates recurring drafts again before approval', () => {
  let s = change(
    fixture(),
    { type: 'article', payload: { ...line, kind: 'Artikel', name: 'Rohr' } },
    actor
  )
  expect(() =>
    change(s, { type: 'article', payload: { ...line, kind: 'Artikel', name: 'Andere' } }, actor)
  ).toThrow()
  s = change(
    s,
    {
      type: 'invoicePlan',
      invoice: 'i',
      payload: { name: 'Wartung', date: '2024-01-31', terms: 10, interval: 1 },
    },
    actor
  )
  const p = s.invoicePlans[0]
  expect(
    invoiceDates(s, p)
      .slice(0, 3)
      .map((x) => x.date)
  ).toEqual(['2024-01-31', '2024-02-29', '2024-03-31'])
  const prepare = { type: 'prepareInvoices', id: p.id, dates: ['2024-02-29'] } as const
  const run = () => change(s, { ...prepare, dates: [...prepare.dates] }, actor)
  expect(() => change(s, { ...prepare, dates: [...prepare.dates, ...prepare.dates] }, actor)).toThrow()
  s.closed = [2]
  expect(run).toThrow()
  s.closed = []
  s = run()
  expect(run).toThrow()
  const approve = () => change(s, { type: 'approve', id: s.drafts[0].id }, actor)
  s = change(s, { type: 'pauseInvoicePlan', id: p.id, paused: true }, actor)
  expect(approve).toThrow()
  s = change(s, { type: 'pauseInvoicePlan', id: p.id, paused: false }, actor)
  s = approve()
  expect(s.invoices.at(-1)?.due).toBe('2024-03-10')
  expect(run).toThrow()
  s = change(
    s,
    {
      type: 'article',
      id: s.articles[0].id,
      payload: { ...line, kind: 'Artikel', name: 'Rohr', unitCents: 320 },
    },
    actor
  )
  expect(s.invoices.at(-1)?.lines?.[0].unitCents).toBe(240)
  const n = nextYear(schema.parse(s), 'Lena')
  expect(n.articles[0].unitCents).toBe(320)
  expect(n.entries).toHaveLength(0)
  expect(invoiceDates(n, n.invoicePlans[0])[1].date).toBe('2025-02-28')
})
it('records only due notices with the actual outstanding amount and stops after stage three', () => {
  vi.useFakeTimers()
  let s = fixture()
  s.invoices[0].priorPaid = 200
  const record = () => change(s, { type: 'remind', id: 'i' }, actor)
  vi.setSystemTime(new Date('2024-01-01T12:00Z'))
  expect(record).toThrow()
  for (const day of ['02', '09', '16']) {
    vi.setSystemTime(new Date('2024-01-' + day + 'T12:00Z'))
    expect(() => change(s, { type: 'remind', id: 'i' }, { ...actor, role: 'draft' })).toThrow()
    s = record()
    expect(record).toThrow()
  }
  const i = schema.parse(s).invoices[0]
  expect(i.notices?.map((x) => x.stage)).toEqual([1, 2, 3])
  expect(i.notices?.[0]).toMatchObject({ cents: 514, by: 'Lena' })
  expect(noticeStatus(i, '2024-03-01').ready).toBe(false)
  expect(noticeStatus({ ...invoice, direction: 'in' }, '2024-03-01').ready).toBe(false)
  expect(noticeStatus({ ...invoice, paidBy: 'p' }, '2024-03-01').ready).toBe(false)
})
it('separates free-text names from linked contacts and keeps payment directions distinct', () => {
  const s = fixture()
  s.contacts.push({ id: 'c', name: 'Dorf', kind: 'Beides', email: '', phone: '', notes: '' })
  s.invoices.push({ ...invoice, id: 'b', contactId: 'c', direction: 'in', priorPaid: 100 })
  expect(partnerReport(s, '2024-03-01').map((r) => [r.receivable, r.overduePayable])).toEqual([
    [714, 0],
    [0, 614],
  ])
})
it('keeps negative conditions binding for OR rules', () => {
  const r: Rule = {
    contains: 'Wartung',
    maxCents: 123,
    account: '6815',
    conditions: [
      { op: 'starts', text: 'Kunde' },
      { op: 'exclude', text: 'Rückgabe' },
    ],
  }
  expect(applies(r, 'Kunde 1')).toBe(false)
  expect(applies({ ...r, mode: 'any' }, 'Kunde 1')).toBe(true)
  expect(applies({ ...r, mode: 'any' }, 'Kunde 1 Wartung Rückgabe')).toBe(false)
})

it('separates dated labor from materials and rejects hours with incompatible units', () => {
  const labor = {
    text: 'Montage',
    quantity: 1.75,
    measure: 'HUR',
    labor: true,
    workedOn: '2024-01-03',
    rate: 19,
    unitCents: 6000,
  } as const
  expect(laborSummary([line, labor, { ...labor, quantity: 0.25 }])).toEqual({ hours: 2, net: 12000 })
  expect(lineLabel(labor)).toContain('03.01.2024')
  expect(totals([{ ...labor, measure: 'MTR' }])).toBeNull()
  expect(totals([{ ...labor, labor: false }])).toBeNull()
  expect(totals([line, labor])?.net).toBe(11100)
})
it('keeps quotes out of receivables, supports revised quantities and blocks repeat conversions', () => {
  const payload = {
    number: 'AN-1',
    description: 'Reparatur',
    customer: 'Dorf',
    date: '2024-12-01',
    validUntil: '2025-01-15',
    lines: [line],
    address: { street: 'Ring 10', zip: '12345', city: 'Dorf' },
  }
  let s = change(empty('Lena', 2024, 'solo'), { type: 'quote', payload }, actor)
  expect(s.invoices).toHaveLength(0)
  expect(s.drafts).toHaveLength(0)
  expect(nextYear(s, 'Lena').quotes).toHaveLength(1)
  expect(() => change(s, { type: 'quote', payload }, actor)).toThrow()
  const a = {
    type: 'convertQuote',
    number: 'RE-120',
    id: s.quotes[0].id,
    lines: [{ ...line, quantity: 5 }],
    due: '2024-12-31',
  } as const
  const convert = () => change(s, { ...a, lines: [...a.lines] }, actor)
  s = convert()
  expect(convert).toThrow()
  expect(s.quotes[0].lines[0].quantity).toBe(2.5)
  s = change(s, { type: 'reject', id: s.drafts[0].id }, actor)
  s = convert()
  s = change(s, { type: 'approve', id: s.drafts[0].id }, actor)
  expect(convert).toThrow()
  expect(schema.parse(s).invoices[0]).toMatchObject({ cents: 1428, number: 'RE-120' })
  expect(s.entries).toHaveLength(0)
  expect(nextYear(s, 'Lena').quotes).toHaveLength(0)
})
it('restricts profile changes, keeps old data and suppresses corporate estimates for solo users', () => {
  const { profile, quotes, ...old } = fixture()
  const s = schema.parse(old)
  expect(s.profile).toBe('capital')
  expect(s.quotes).toEqual([])
  const action = { type: 'profile', profile: 'solo' } as const
  expect(() => change(s, action, actor)).toThrow()
  const solo = change(s, action, { ...actor, role: 'owner' })
  expect(estimate(solo)).toBeNull()
  expect(deadlines(solo)).toEqual([])
  expect(solo.invoices).toEqual(s.invoices)
  expect(nextYear(solo, 'Lena').profile).toBe('solo')
})
it('rejects gross columns that were manually mapped as net', () => {
  const sheet = readCart('Artikel;Menge;Brutto\nRohr;1;2,38')
  expect(cartItems(sheet)[0].purchase).toBeUndefined()
  sheet.mapping.price = 2
  expect(() => cartItems(sheet)).toThrow(/Bruttopreis/)
})
it('liest SINGLE_PRICE und prüft TOTAL_PRICE je Position ohne die Menge doppelt zu zählen', () => {
  const header =
    '"SKU";"QTY";"TITLE";"SINGLE_PRICE";"TOTAL_PRICE";"ITEM_COMMISSION";"CART_COMMISSION"\n'
  const sheet = readCart(header + '"WS 01";"3";"Test 1/2""";"2,25";"6,75";"";"Vorhaben"')
  expect(cartItems(sheet)[0]).toMatchObject({
    sku: 'WS 01',
    quantity: '3',
    text: 'Test 1/2"',
    purchase: 2.25,
    totalCents: 675,
  })
  expect(() => cartItems(readCart(header + 'WS 02;4;Test;2,25;12,00;;'))).toThrow(
    /Position 1.*Positionssumme/
  )
  expect(cartItems(readCart('TITLE;QTY;SINGLE_PRICE\nTest;2;3.49'))[0].purchase).toBe(3.49)
  sheet.mapping.price = -1
  expect(cartItems(sheet)[0].purchase).toBeUndefined()
  sheet.mapping.price = sheet.mapping.total
  sheet.mapping.total = -1
  expect(() => cartItems(sheet)).toThrow(/TOTAL_PRICE/)
})
