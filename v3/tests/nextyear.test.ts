import { post as bookRows, olderSnapshot } from './postings.ts'
import { receiptBytes } from './receipt.ts'
import { it, expect } from 'vitest'
import 'fake-indexeddb/auto'
import { compareOpening, nextYear, openingPlan } from '../packages/accounting/rollover.ts'
import { assetRegister, acquisitions } from '../packages/accounting/assets.ts'
import { dashboard, cashflow } from '../packages/reporting/index.ts'
import { workload } from '../packages/reporting/tasks.ts'
import { availablePayments, open } from '../packages/invoices/index.ts'
import { reconciliation } from '../packages/banking/index.ts'
import { occurrences } from '../packages/automation/recurring.ts'
import { extract, suggestion } from '../packages/documents/suggestions.ts'
import { empty, schema, type Action, type State } from '../packages/core/schema.ts'
import { change, type Store } from '../packages/core/index.ts'
import { browserStore } from '../packages/database/browser.ts'
import { sqlite, database } from '../packages/database/server.ts'

const owner = { name: 'Lokal', tenant: 't', role: 'owner' } as const
const start = () => empty('Werft', 2024)
const apply = (s: State, a: Action) => schema.parse(change(s, a, owner))
const basic = { date: '2024-01-31', text: 'Fracht', cents: 10000, debit: '6310', credit: '1800' }
const series = { type: 'series', payload: { ...basic, interval: 1 } } as const
it('vergleicht geänderte Vorjahressalden ohne Buchung und ohne laufende Umsätze', () => {
  const source = bookRows(start(), { ...basic, cents: 10100 })
  const next = nextYear(source, 'Ada')
  const current = bookRows(next, { ...basic, date: '2025-01-01', cents: 30000 })
  const changed = bookRows(source, { ...basic, date: '2024-12-30' })
  const saved = structuredClone([changed, current])
  expect(compareOpening(current, source).differences).toEqual([])
  expect(compareOpening(current, changed)).toMatchObject({
    openingRevision: source.revision,
    comparedRevision: changed.revision,
    accounts: 2,
    differences: [
      { account: '1800', carried: -10100, calculated: -20100, delta: -10000 },
      { account: '2978', carried: 10100, calculated: 20100, delta: 10000 },
    ],
  })
  expect([changed, current]).toEqual(saved)
})
it('unterscheidet Änderungen ohne Saldowirkung, neue Konten und einen Ergebniswechsel', () => {
  const source = bookRows(start(), basic)
  const next = nextYear(source, 'Ada')
  const meta = apply(source, series)
  expect(compareOpening(next, meta).differences).toEqual([])
  const changed = bookRows(source, {
    ...basic,
    debit: '1600',
    credit: '4400',
    cents: 16000,
    text: 'Umsatz',
  })
  expect(compareOpening(next, changed).differences).toEqual([
    { account: '1600', carried: 0, calculated: 16000, delta: 16000 },
    { account: '2970', carried: 0, calculated: -6000, delta: -6000 },
    { account: '2978', carried: 10000, calculated: 0, delta: -10000 },
  ])
})
it('gleicht nur passende Vorjahre und mindestens den Eröffnungsstand ab', () => {
  const source = bookRows(start(), basic)
  const next = nextYear(source, 'Ada')
  expect(() => compareOpening(next, start())).toThrow(/älter/)
  expect(() => compareOpening(next, { ...source, year: 2023 })).toThrow(/Vorjahres 2024/)
  expect(() => compareOpening(next, { ...source, company: 'Anderer Betrieb' })).toThrow(/Firma/)
  expect(() => compareOpening(next, { ...source, profile: 'solo' })).toThrow(/Profil/)
  expect(() => compareOpening({ ...next, previous: undefined }, source)).toThrow(/Kein/)
  expect(() =>
    compareOpening({ ...next, previous: { ...next.previous!, hash: 'a'.repeat(64) } }, source)
  ).toThrow(/Monatsabschluss/)
})
it('prüft bei gleichen Firmennamen den Vorjahresverlauf auch ohne Monatsabschluss', () => {
  const source = bookRows(start(), basic)
  const next = nextYear(source, 'Ada')
  const other = bookRows(start(), basic)
  expect(() => compareOpening(next, other)).toThrow(/Änderungsverlauf/)
  const later = apply(source, series)
  expect(compareOpening(next, schema.parse(JSON.parse(JSON.stringify(later))))).toMatchObject({
    historyMatched: true,
    differences: [],
    openItems: { count: 0, differences: [] },
  })
  expect(compareOpening(schema.parse(olderSnapshot(next)), source)).toMatchObject({
    historyMatched: false,
    differences: [],
    openItems: null,
  })
  expect(compareOpening(nextYear(start(), 'Ada'), source).historyMatched).toBe(false)
})
it('meldet umverteilte Teilzahlungen trotz gleicher Kontensalden und ignoriert Zahlungen im Folgejahr', () => {
  const bank = bookRows(start(), { ...basic, debit: '1800', credit: '1200', cents: 3000 })
  let state = bank
  for (const number of ['RE-1', 'RE-2']) {
    const draft = apply(state, {
      type: 'invoice',
      payload: {
        customer: 'Nicht im Bericht',
        description: 'Vertraulich',
        direction: 'out',
        number,
        due: basic.date,
        cents: 11900,
      },
    })
    state = apply(draft, { type: 'approve', id: draft.drafts[0].id })
  }
  const [a, b] = state.invoices
  const entry = bank.entries[0].id
  const initial = apply(state, { type: 'partialPayment', id: a.id, entry })
  const next = nextYear(initial, 'Ada')
  const other = apply(apply(initial, { type: 'undoPayment', id: a.id, entry }), {
    type: 'partialPayment',
    id: b.id,
    entry,
  })
  const newer = bookRows(next, {
    ...basic,
    date: '2025-01-02',
    debit: '1800',
    credit: '1200',
    cents: 8900,
  })
  const paid = apply(newer, { type: 'payment', id: a.id, entry: newer.entries.at(-1)!.id })
  expect(compareOpening(paid, initial).openItems).toEqual({ count: 2, differences: [] })
  const report = compareOpening(paid, other)
  expect(report.differences).toEqual([])
  expect(report.openItems).toEqual({
    count: 2,
    differences: [
      { id: a.id, number: 'RE-1', direction: 'out', carried: 8900, calculated: 11900, delta: 3000 },
      { id: b.id, number: 'RE-2', direction: 'out', carried: 11900, calculated: 8900, delta: -3000 },
    ],
  })
  expect(JSON.stringify(report)).not.toMatch(/Nicht im Bericht|Vertraulich/)
  expect(compareOpening(nextYear(paid, 'Ada'), paid).openItems).toEqual({ count: 1, differences: [] })
})
it('erkennt neue und nachträglich ausgeglichene Verbindlichkeiten ohne Saldowirkung', () => {
  const s = bookRows(start(), basic)
  const draft = apply(s, {
    type: 'invoice',
    payload: {
      direction: 'in',
      description: 'Reparatur',
      customer: 'Werft Nord',
      due: basic.date,
      cents: basic.cents,
    },
  })
  const open = apply(draft, { type: 'approve', id: draft.drafts[0].id })
  const id = open.invoices[0].id
  const paid = apply(open, { type: 'payment', entry: s.entries[0].id, id })
  expect(compareOpening(nextYear(s, 'Ada'), open).openItems?.differences).toMatchObject([
    { id, direction: 'in', carried: 0, calculated: 10000, delta: 10000 },
  ])
  expect(compareOpening(nextYear(open, 'Ada'), paid).openItems?.differences).toMatchObject([
    { id, direction: 'in', carried: 10000, calculated: 0, delta: -10000 },
  ])
})
it('saldiert Eröffnungszeilen je Konto und meldet abweichende Beträge auch bei identischer Bilanzsumme', () => {
  const source = bookRows(start(), { ...basic, debit: '1800', credit: '4400' })
  const next = nextYear(source, 'Ada')
  const split = next.entries.find((r) => r.debit === '1800')!
  split.cents = 4000
  next.entries.push({ ...split, id: 'Teil2', cents: 6000 })
  expect(compareOpening(next, source).differences).toEqual([])
  const changed = bookRows(source, {
    ...basic,
    debit: '1600',
    credit: '1800',
    cents: 4000,
    text: 'Umbuchung',
  })
  expect(compareOpening(next, changed).differences).toEqual([
    { account: '1600', carried: 0, calculated: 4000, delta: 4000 },
    { account: '1800', carried: 10000, calculated: 6000, delta: -4000 },
  ])
})
it('Monatsende bleibt verankert und einzelne Entwürfe können nicht doppelt gebucht werden', () => {
  const s = apply(start(), series)
  const r = s.series[0],
    dates = occurrences(s, r, '2024-02-29')
  expect(dates.slice(0, 3).map((x) => x.date)).toEqual(['2024-01-31', '2024-02-29', '2024-03-31'])
  expect(workload(s, '2024-02-29').work.find((t) => t.page === 'Automationen')?.count).toBe(2)
  const a = { type: 'schedule', id: r.id, dates: ['2024-01-31', '2024-02-29'] } as const
  const generate = (s: State) => apply(s, { ...a, dates: [...a.dates] })
  expect(() => generate(apply(s, { type: 'pauseSeries', id: r.id, paused: true }))).toThrow()
  expect(() => generate(apply(s, { type: 'closeMonth', month: 2 }))).toThrow()
  expect(() => apply(s, { ...a, dates: ['2024-01-31', '2024-01-31'] })).toThrow()
  const pending = generate(s)
  expect(pending.entries.length).toBe(0)
  expect(() => generate(pending)).toThrow()
  const saved = apply(pending, { type: 'approve', id: pending.drafts[0].id })
  expect(saved.entries[0].series).toEqual(r.id)
  expect(occurrences(saved, r)[0].status).toBe('Gebucht')
  expect(() => generate(saved)).toThrow()
  expect(occurrences(nextYear(saved, 'Owner'), r)[1].date).toBe('2025-02-28')
})
it('Unterscheidet ähnliche Buchungen von identischen oder bereits verarbeiteten Terminen', () => {
  const s = bookRows(apply(start(), series), { ...basic, text: 'Andere Lieferung' })
  expect(occurrences(s, s.series[0])[0].status).toBe('Ähnlicher Satz')
  const current = apply(s, { type: 'schedule', id: s.series[0].id, dates: [basic.date] })
  expect(() => bookRows(current, basic)).toThrow('Identischer Entwurf')
  const pending = olderSnapshot(current)
  pending.entries.push({ ...basic, id: 'b', locked: false })
  expect(() => apply(pending, { type: 'approve', id: pending.drafts[0].id })).toThrow('belegt')
})
it('Behält nichtmonatliche Rhythmen und Vertragsende über Silvester bei', () => {
  const s = apply(start(), {
    type: 'series',
    payload: { ...basic, date: '2024-11-30', interval: 3, end: '2025-06-01' },
  })
  const n = nextYear(s, 'Owner')
  expect(occurrences(n, n.series[0]).map((x) => x.date)).toEqual(['2025-02-28', '2025-05-30'])
  expect(nextYear(n, 'Owner').series).toHaveLength(0)
})
it('Übernimmt offene Aufgaben und schützt den Freigabepfad', () => {
  const task = { type: 'task', payload: { title: 'Beleg nachreichen', due: '2024-01-01' } } as const
  const s = apply(start(), task)
  expect(workload(s, '2024-01-02').overdue).toBe(1)
  const done = apply(s, { type: 'setDone', done: true, id: s.tasks[0].id })
  expect(nextYear(done, 'Owner').tasks).toHaveLength(0)
  expect(nextYear(s, 'Owner').tasks).toHaveLength(1)
  for (const a of [task, series, { type: 'schedule', id: 'r', dates: [basic.date] } as Action])
    expect(() => change(s, a, { ...owner, role: 'draft' })).toThrow('Berechtigung')
})
it('Erkennt nur eindeutige Gesamtbeträge, Daten und passende Regeln', () => {
  expect(
    extract('Netto 40,00 EUR\nGesamtbetrag 1.234,56 EUR\nDatum 29.02.2024\nFällig am 01.03.2024')
  ).toMatchObject({ amount: 123456, date: '2024-02-29' })
  expect(extract('Gesamt 33,33 EUR\nGesamt 12,22 EUR').amount).toBeUndefined()
  expect(extract('Gesamt -55,00 EUR').amount).toBeUndefined()
  expect(extract('TOTAL 30.00 USD').amount).toBeUndefined()
  expect(extract('31.02.2024').date).toBeUndefined()
  const s = start()
  s.rules.push({ id: 'r', contains: 'Werft', account: '6310', maxCents: 10000 })
  s.entries.push({ ...basic, id: 'a', locked: false })
  const d = {
    id: 'd',
    ...receiptBytes('a'),
    mime: 'application/pdf',
    name: 'Beleg',
    text: 'Werft\n31.01.2024\nBrutto 100,00',
  } as const
  expect(suggestion(s, d)).toMatchObject({ account: '6310', entry: 'a', amount: 10000, used: false })
  s.rules.push({ id: 'r2', contains: 'Werft', account: '6815', maxCents: 10000 })
  s.entries.push({ ...basic, id: 'b', locked: false })
  expect(suggestion(s, d).entry).toBeUndefined()
  expect(suggestion(s, d).account).toBeUndefined()
})
it('Trennt Salden von echten Bankbewegungen und führt Teilzahlungen und Anlagen fort', async () => {
  const s = start()
  s.entries.push(
    { ...basic, debit: '1800', credit: '4000', cents: 70000, id: 'a', locked: false },
    { ...basic, debit: '0650', cents: 24000, id: 'x', locked: false }
  )
  s.invoices.push({
    id: 'i',
    direction: 'out',
    description: 'Rechnung',
    customer: 'Nord',
    due: basic.date,
    cents: 100000,
    instalments: ['a'],
  })
  const tracked = apply(s, { type: 'asset', payload: { name: 'Möbel', entry: 'x', life: 24 } })
  const pending = apply(tracked, { type: 'depreciate', id: tracked.assets[0].id })
  const old = apply(pending, { type: 'approve', id: pending.drafts[0].id })
  const before = JSON.stringify(old)
  const n = nextYear(old, 'Owner')
  expect(JSON.stringify(old)).toBe(before)
  expect(openingPlan(old)).toMatchObject({ control: 0, result: 58000, receivables: 30000 })
  expect(dashboard(n)).toMatchObject({ cash: 46000, profit: 0, revenue: 0, forecast: 76000 })
  expect(n.entries.some((e) => e.credit === '2970' && e.cents === 58000)).toBe(true)
  expect(cashflow(n).every((m) => !m.incoming && !m.outgoing)).toBe(true)
  expect(availablePayments(n)).toHaveLength(0)
  const bank = [{ date: '2025-01-01', text: 'Eingang', id: 'bank', cents: 46000, incoming: true }]
  expect(reconciliation({ ...n, bank })[0].candidates).toHaveLength(0)
  expect(acquisitions(n)).toHaveLength(0)
  expect(assetRegister(n)[0]).toMatchObject({
    cost: 24000,
    canPropose: true,
    booking: { cents: 12000, date: '2025-12-31' },
  })
  expect(open(n)[0].outstanding).toBe(30000)
  expect(() => nextYear(n, 'Owner')).toThrow('Abschreibungen')
  const last = apply(n, { type: 'depreciate', id: n.assets[0].id })
  const later = nextYear(apply(last, { type: 'approve', id: last.drafts[0].id }), 'Owner')
  expect(open(later)[0].outstanding).toBe(30000)
  expect(later.assets).toHaveLength(1)
  expect(assetRegister(later)[0]).toMatchObject({ plan: [], canPropose: false, booking: { cents: 0 } })
  expect(openingPlan(later).assets).toBe(1)
  const { journalSource } = await import('../packages/accounting/statements.ts')
  const { grossAssets } = await import('../packages/accounting/fiscal.ts')
  const values = (s: State) =>
    grossAssets(journalSource(s).firm, '2026-01-01', '2026-12-31', {}, [])[0].values
  expect(values(later)).toMatchObject({
    'grossCost.beginning': 240,
    gross: 240,
    'accDepr.beginning': 240,
    accDepr: 240,
    all: 0,
  })
  const disposal = {
    type: 'disposeWrittenOff',
    id: later.assets[0].id,
    date: '2026-04-04',
    reason: 'Verschrottet, Beleg 12',
  } as const
  expect(() => apply(n, { ...disposal, date: '2025-01-01' })).toThrow()
  const gone = apply(later, disposal)
  expect(values(gone)).toMatchObject({
    'gross.release': 240,
    'accDepr.release': 240,
    all: 0,
    gross: 0,
    accDepr: 0,
  })
  expect(nextYear(gone, 'Owner').assets).toHaveLength(0)
  expect(nextYear(later, 'Owner').assets).toHaveLength(1)
})
it('Eröffnet Verluste und blockiert unklare Vorträge', () => {
  const s = start()
  s.entries.push({ ...basic, id: 'b', locked: false })
  expect(nextYear(s, 'Owner').entries.some((e) => e.debit === '2978')).toBe(true)
  s.entries[0].debit = '9000'
  expect(() => nextYear(s, 'Owner')).toThrow('9000')
})
async function guard(db: Store) {
  const source = crypto.randomUUID(),
    target = crypto.randomUUID(),
    s = start()
  await db.save(source, null, s)
  const n = nextYear(s, 'Owner')
  await expect(db.save(target, null, n, { tenant: source, revision: 1 })).rejects.toThrow()
  expect(await db.read(target)).toBeNull()
  await db.save(target, null, n, { tenant: source, revision: 0 })
  await expect(db.save(target, null, n, { tenant: source, revision: 0 })).rejects.toThrow()
  expect(await db.read(source)).toEqual(s)
  expect(await db.read(target)).toEqual(n)
}
it('Schützt vor veraltetem Stand und doppeltem Jahreswechsel in IndexedDB', () =>
  guard(browserStore(crypto.randomUUID())))
it('Schützt Vorjahr und Ziel in SQLite', async () => {
  const store = sqlite(':memory:')
  try {
    await guard(store)
  } finally {
    await store.close()
  }
})
it.skipIf(!process.env.DATABASE_URL)('Schützt Vorjahr und Ziel in PostgreSQL', async () => {
  const store = await database()
  try {
    await guard(store)
  } finally {
    await store.close()
  }
})

it('behält beim Jahreswechsel die Bruttoanschaffungskosten auch bei Buchwert null', async () => {
  const { journalSource } = await import('../packages/accounting/statements.ts')
  const { grossAssets } = await import('../packages/accounting/fiscal.ts')
  let s = empty('Test GmbH', 2026)
  const post = (id: string) => {
    s = apply(s, { type: 'depreciate', id })
    s = apply(s, { type: 'approve', id: s.drafts[0].id })
  }
  for (const [life, cents] of [
    [12, 100000],
    [36, 200000],
  ]) {
    const entry = 'x' + life
    s = bookRows(s, { ...basic, date: '2026-01-03', debit: '0650', cents })
    s = apply(s, { type: 'asset', payload: { entry: s.entries.at(-1)!.id, life, name: entry } })
    post(s.assets.at(-1)!.id)
  }
  s = nextYear(s, 'Buchhaltung')
  expect(s.assets).toHaveLength(2)
  post(s.assets.find((a) => a.life === 36)!.id)
  const columns = grossAssets(
    journalSource(s).firm,
    '2027-01-01',
    '2027-12-31',
    { A: 666.67, 'A.II': 666.67 },
    []
  )
  expect(columns[0].values).toMatchObject({
    'grossCost.beginning': 3000,
    'accDepr.beginning': 1666.67,
    all: 666.67,
  })
})
