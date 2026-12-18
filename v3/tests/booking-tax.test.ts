import { olderSnapshot } from './postings.ts'
import { expect, it } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, type Action, type State, type Booking } from '../packages/core/schema.ts'
import { accounts, balance, matches, missing } from '../packages/accounting/index.ts'
import { gross, rates } from '../packages/accounting/split.ts'
import { datevBatch } from '../packages/accounting/datev.ts'
import { suggest } from '../packages/automation/index.ts'
import { candidates, reconciliation } from '../packages/banking/index.ts'
import { open, availablePayments, remaining } from '../packages/invoices/index.ts'
import { documentMatches } from '../packages/documents/suggestions.ts'
import { vatReturn } from '../packages/tax/ustva.ts'
import { cashflow, dashboard } from '../packages/reporting/index.ts'
import legacy from '../packages/fachlogik/index.cjs'
import { receiptBytes } from './receipt.ts'

const run = (s: State, a: Action) =>
  schema.parse(change(s, a, { tenant: 'abc', name: 'Ada', role: 'owner' }))
const state = () => empty('Test GmbH', 2026)
const date = '2026-03-10'
const sale = {
  date,
  text: 'Bücherhaus',
  debit: '1800',
  credit: '4400',
  cents: 11900,
  taxRate: 19,
} as const
const bank = { id: 'r', date, text: sale.text, incoming: true, cents: sale.cents }
const book = (s: State, payload: Booking) => {
  const d = run(s, { type: 'booking', payload })
  return run(d, { type: 'approve', id: d.drafts.at(-1)!.id })
}

it('übernimmt das V2-Glossar und durchsucht auch die erweiterten SKR04-Konten', () => {
  const g = legacy.glossary
  expect(g.nummern().length).toBeGreaterThanOrEqual(134)
  expect(g.suche(accounts, '', 200).gesamt).toBe(g.nummern().length)
  expect(g.suche(accounts, 'Kassensturzfähigkeit').treffer.map((k) => k.nr)).toContain('1600')
  expect(g.suche(accounts, '4110').treffer.some((k) => k.nr === '4110')).toBe(true)
})
it.each([
  ['4400', 19, 11900, '3806', true],
  ['4300', 7, 10700, '3801', true],
  ['6815', 7, 10700, '1401', false],
  ['6815', 19, 11900, '1406', false],
  ['6815', 19, 1999, '1406', false],
] as const)(
  'gleiche Einzelbeträge wie V2 für %s bei %i %% und %i Cent',
  (account, taxRate, cents, tax, incoming) => {
    const s = book(state(), {
      ...sale,
      debit: incoming ? '1800' : account,
      credit: incoming ? account : '1800',
      taxRate,
      cents,
    })
    const v2 = legacy.files.bankBuchungen(
      { eingang: incoming, betrag: cents / 100, zweck: sale.text },
      { konto: account, satz: taxRate }
    )
    expect(s.entries.map((e) => [e.debit, e.credit, e.cents])).toEqual(
      v2.map((b) => [b.soll, b.haben, Math.round(b.betrag * 100)])
    )
    expect(s.entries[1][incoming ? 'credit' : 'debit']).toBe(tax)
    expect(gross(s.entries[0])).toBe(cents)
    expect(s.entries.filter(missing)).toHaveLength(1)
    expect(cashflow(s)[2][incoming ? 'incoming' : 'outgoing']).toBe(cents)
    expect(vatReturn(s, '2026-03').blocked).toEqual([])
    expect(vatReturn(s, '2026-03').due).toBe((incoming ? 1 : -1) * s.entries[1].cents)
    expect(legacy.datev.parse(datevBatch(s, 3, '123', '456')).buchungen).toHaveLength(2)
  }
)
it('verknüpft den ganzen Bankumsatz, storniert beide Zeilen und gibt den Umsatz frei', () => {
  const original = state()
  original.bank.push(bank)
  const s = book(original, { ...sale, bank: bank.id })
  const [base, tax] = s.entries
  expect(s.bank[0].entry).toBe(base.id)
  expect(tax.taxOf).toBe(base.id)
  expect(balance(s).guv.jahresergebnis).toBe(100)
  const reverse = { type: 'reverseEntry', date, reason: 'Korrektur' } as const
  expect(() => run(s, { ...reverse, id: tax.id })).toThrow('gemeinsam')
  const after = run(s, { ...reverse, id: base.id })
  expect(after.entries.slice(2).map((e) => e.reversalOf)).toEqual([base.id, tax.id])
  expect(after.bank[0].entry).toBeUndefined()
  expect(vatReturn(after, '2026-03').values).toEqual({ '83': 0 })
  expect(balance(after).guv.jahresergebnis).toBe(0)
  expect(schema.safeParse({ ...after, entries: after.entries.slice(0, 3) }).success).toBe(false)
  expect(reconciliation(after)[0].candidates).toEqual([])
})
it('erkennt nur den Bruttobetrag für Bank, Beleg und Teilzahlungen', () => {
  let s = olderSnapshot(book(state(), sale))
  const [base, tax] = s.entries
  s.bank.push(bank, { ...bank, id: 't', cents: 1900 }, { ...bank, id: 'n', cents: 10000 })
  expect(matches(s.bank[1], tax)).toBe(false)
  expect(candidates(s, bank)).toEqual([base])
  expect(reconciliation(s).map((r) => r.entry)).toEqual([base.id, undefined, undefined])
  expect(availablePayments(s)).toEqual([base])
  s.documents.push({
    id: 'doc',
    mime: 'application/pdf',
    name: 'Beleg.pdf',
    text: '10.03.2026 Gesamtbetrag 119,00 EUR',
    ...receiptBytes('beleg'),
  })
  expect(documentMatches(s).proofs).toEqual([{ entry: base.id, document: 'doc', date, cents: 11900 }])
  s.invoices.push({
    id: 'i',
    direction: 'out',
    description: 'Verkauf',
    customer: 'Laden',
    due: date,
    cents: 23800,
  })
  s = run(s, { type: 'partialPayment', id: 'i', entry: base.id })
  expect(remaining(s, s.invoices[0])).toBe(11900)
  s = book(s, { ...sale, date: '2026-03-11' })
  expect(open(s)[0].candidates).toEqual([s.entries[2].id])
  s = run(s, { type: 'payment', id: 'i', entry: s.entries[2].id })
  expect(open(s)).toEqual([])
  expect(suggest(s, { ...bank, date: '2026-03-13' })).toMatchObject({ account: '4400', history: 2 })
})
it('nimmt den Steuersatz beim Freigeben eines Bankstapels entgegen und prüft ihn erneut', () => {
  const s = state()
  s.bank.push(bank)
  s.rules.push({ id: 'a', contains: 'Bücherhaus', account: '4400', maxCents: 12000 })
  const d = run(s, { type: 'learnedBatch', rows: [{ bank: 'r', account: '4400' }] })
  const id = d.drafts[0].id
  expect(() => run(d, { type: 'approve', id, taxRate: 7 })).toThrow('Steuersatz')
  expect(run(d, { type: 'approve', id, taxRate: 19 }).entries.map((e) => e.cents)).toEqual([
    10000, 1900,
  ])
  const small = run(d, { type: 'smallBusiness', enabled: true })
  expect(() => run(small, { type: 'approve', id, taxRate: 19 })).toThrow('Kleinunternehmer')
})
it('schützt Altbuchungen, Kleinstbeträge, OP-Ausgleich und ungeeignete Gegenkonten', () => {
  expect(book(state(), { ...sale, taxRate: undefined, credit: '4000' }).entries).toHaveLength(1)
  expect(book(state(), { ...sale, cents: 1 }).entries).toHaveLength(1)
  for (const [debit, credit] of [
    ['1800', '1200'],
    ['3300', '1800'],
    ['1800', '3806'],
    ['1406', '1800'],
    ['6815', '3300'],
    ['5300', '1800'],
  ]) {
    expect(() => book(state(), { ...sale, debit, credit })).toThrow('Steuersatz')
  }
  expect(rates({ debit: '1800', credit: '4300' })).toEqual([7])
  const s = run(state(), { type: 'smallBusiness', enabled: true })
  expect(suggest(s, bank).credit).toBe('4184')
  expect(() => book(s, sale)).toThrow('Kleinunternehmer')
})
it('sichert den Steuerbezug im Monatsabschluss, einschließlich späterem Storno', () => {
  const s = book(state(), sale)
  expect(schema.safeParse({ ...s, entries: s.entries.slice(0, 1) }).success).toBe(false)
  const sealed = run(s, { type: 'finalizeMonth', month: 3, confirm: true })
  const changed = structuredClone(sealed)
  delete changed.entries[0].split
  delete changed.entries[1].taxOf
  expect(schema.safeParse(changed).success).toBe(false)
  const after = run(sealed, {
    type: 'reverseEntry',
    id: s.entries[0].id,
    date: '2026-04-04',
    reason: 'Irrtum',
  })
  expect(vatReturn(after, '2026-03').due).toBe(1900)
  expect(vatReturn(after, '2026-04').due).toBe(-1900)
})
it('ordnet die DATEV-Erlösbereiche zu und sperrt ungeklärte oder reservierte Konten', () => {
  for (const [credit, kz] of [
    ['4401', '81'],
    ['4410', '81'],
    ['4419', '81'],
    ['4309', '86'],
  ]) {
    const s = state()
    s.entries.push({ date, id: 'x', debit: '1800', credit, text: 'Test', cents: 10000, locked: false })
    expect(vatReturn(s, '2026-03').values[kz]).toBe(10000)
    expect(legacy.ustva.traegtBei(kz, '1800', credit)).toBe(true)
  }
  for (const credit of ['4110', '4320', '4727', '4745', '4138', '4139', '4566', '4576', '4579']) {
    const s = state()
    s.entries.push({ date, id: 'x', debit: '1800', credit, text: 'Test', cents: 10000, locked: false })
    expect(vatReturn(s, '2026-03').blocked.join()).toContain(credit)
  }
})

it('erfasst Ein- und Ausgänge weiterer Bankkonten ohne interne Transfers doppelt zu zählen', () => {
  const first = book(state(), { ...sale, debit: '1810' })
  expect(first.entries.map((e) => [e.debit, e.credit, e.cents])).toEqual([
    ['1810', '4400', 10000],
    ['1810', '3806', 1900],
  ])
  const second = book(first, { date, text: 'Transfer', debit: '1800', credit: '1810', cents: 10000 })
  const third = book(second, {
    date,
    text: 'Bücher',
    debit: '6815',
    credit: '1850',
    taxRate: 7,
    cents: 1070,
  })
  expect(availablePayments(third).map((e) => e.text)).toEqual(['Bücherhaus', 'Bücher'])
  expect(dashboard(third).cash).toBe(10830)
  expect(cashflow(third)[2]).toMatchObject({ incoming: 11900, outgoing: 1070 })
  expect(vatReturn(third, '2026-03').values).toMatchObject({ '81': 10000, '66': 70 })
  expect(rates({ debit: '1890', credit: '4400' })).toEqual([])
  expect(rates({ debit: '1810', credit: '1850' })).toEqual([])
})
