import { olderSnapshot } from './postings.ts'
import { expect, it } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, type State, type Action } from '../packages/core/schema.ts'
import { auditSelection } from '../packages/reporting/audit-selection.ts'
import { issuedHash } from '../packages/invoices/evidence.ts'
import { balance } from '../packages/accounting/index.ts'
import { datevBatch } from '../packages/accounting/datev.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import { suggest } from '../packages/automation/index.ts'
import { totals, remaining, type Line } from '../packages/invoices/ledger.ts'
import { prepareLetter, type Issue } from '../packages/invoices/issue.ts'
import { previewPosting } from '../packages/invoices/postings.ts'
import { vatReturn, sources, elster } from '../packages/tax/ustva.ts'
import legacy from '../packages/fachlogik/index.cjs'

const run = (s: State, a: Action) =>
  schema.parse(change(s, a, { tenant: 'test', name: 'Ada', role: 'owner' }))
const address = { street: 'Testweg 4', zip: '12345', city: 'Berlin' }
const line = { quantity: 1, unitCents: 10000, rate: 19, text: 'Service' }
const issue: Issue = {
  type: 'issue',
  id: 'order',
  number: 'RE-1',
  address,
  service: '2026-01-30',
  date: '2026-02-02',
}
const cancel = {
  type: 'cancelInvoice',
  id: issue.id,
  number: 'ST-1',
  reason: 'Doppelt',
  date: '2026-02-04',
} as const
const bank = { id: 'row', incoming: true, date: '2026-02-10', text: 'Überweisung RE-1', cents: 11900 }
function ready(lines: Line[] = [line]) {
  const s = empty('Test GmbH', 2026)
  s.stationery = {
    address,
    email: 'test@example.org',
    phone: '',
    tax: '123',
    iban: 'DE89370400440532013000',
    accent: '#00695c',
    footer: 'Test',
  }
  s.invoices.push({
    id: issue.id,
    customer: 'Kontor',
    direction: 'out',
    description: 'Service',
    due: '2026-02-28',
    lines,
    cents: totals(lines)!.gross,
  })
  return schema.parse(s)
}
function payment(s: State, cents: number, credit = '1200') {
  const draft = run(s, {
    type: 'booking',
    payload: { date: s.year + '-02-10', text: bank.text, cents, debit: '1800', credit },
  })
  return run(draft, { type: 'approve', id: draft.drafts.at(-1)!.id })
}
function saldo(s: State, account: string) {
  const b = balance(s).totals[account]
  return b ? b.soll - b.haben : 0
}

it('Vorschau bleibt folgenlos, Journal und UStVA runden einmal je Satz im Leistungsmonat', () => {
  const base = ready([
    { ...line, unitCents: 10003 },
    { ...line, unitCents: 3 },
    { ...line, rate: 7 },
  ])
  const plan = previewPosting(base, base.invoices[0], prepareLetter(base, issue), issue)
  expect(base.entries).toEqual([])
  expect(base.letters).toEqual([])
  const s = run(base, issue)
  expect(s.entries).toMatchObject(plan.bookings)
  expect(s.entries.map((e) => [e.debit, e.credit, e.cents])).toEqual([
    ['1200', '4400', 10006],
    ['1200', '3806', 1901],
    ['1200', '4300', 10000],
    ['1200', '3801', 700],
  ])
  expect(saldo(s, '1200')).toEqual(s.invoices[0].cents)
  expect(vatReturn(s, '2026-01')).toMatchObject({
    blocked: [],
    values: { 81: 10006, 86: 10000, 83: 2601 },
  })
  expect(vatReturn(s, '2026-02').due).toBe(0)
  expect(datevBatch(s, 1, '12345', '123')).toContain('RE-1')
  expect(() => run(s, issue)).toThrow()
  expect(() => run({ ...base, closed: [1] }, issue)).toThrow(/abgeschlossen/)
  expect(() => run(base, { ...issue, service: '2025-12-29' })).toThrow(/manuell/)
  expect(() => run(base, { ...issue, service: '2026-03-01' })).toThrow(/manuell/)
})
it('verteilt ungerade Skontocents unabhängig von der Reihenfolge der Steuersätze', () => {
  const regular = { ...line, unitCents: 10137 }
  const reduced = { ...line, rate: 7, unitCents: 11274 }
  for (const lines of [
    [regular, reduced],
    [reduced, regular],
  ]) {
    const issued = run(ready(lines), issue)
    // Both groups are 120.63 EUR gross. The discount of 4.83 EUR leaves one cent.
    expect(issued.invoices[0].cents).toBe(24126)
    const paid = payment(issued, 23643)
    const result = run(paid, {
      type: 'settlePayment',
      id: issue.id,
      entry: paid.entries.at(-1)!.id,
      reason: 'Skonto',
    })
    expect(result.invoices[0].allowance?.split).toEqual(
      expect.arrayContaining([
        { rate: 19, net: 203, tax: 39 },
        { rate: 7, net: 225, tax: 16 },
      ])
    )
    expect(saldo(result, '1200')).toBe(0)
    expect(vatReturn(result, '2026-02')).toMatchObject({
      blocked: [],
      values: { 81: -203, 86: -225, 83: -55 },
    })
  }
})

it('ordnet Restcents den größten Resten zu und erhält die Summe auch bei hohen Beträgen', () => {
  const shares = legacy.calc.skontoAnteile
  const groups = [
    { rate: 7, gross: 15 },
    { rate: 19, gross: 20 },
    { rate: 0, gross: 5 },
  ]
  expect(shares(1, groups)).toEqual([0, 1, 0])
  expect(shares(2, groups)).toEqual([1, 1, 0])
  expect(
    shares(9_999_999_999, [
      { rate: 7, gross: 49_999_999_999 },
      { rate: 19, gross: 50_000_000_000 },
    ])
  ).toEqual([4_999_999_999, 5_000_000_000])
  expect(() => shares(41, groups)).toThrow()
})
it('Zahlung und Teilzahlung mindern nur die Forderung, die Rechnung bleibt einmal versteuert', () => {
  const base = ready()
  base.rules.push({
    id: 'old',
    contains: 'Überweisung',
    maxCents: 11900,
    incoming: true,
    account: '4000',
  })
  const s = run(base, issue)
  expect(suggest(s, bank)).toMatchObject({ credit: '1200', invoice: 'RE-1' })
  expect(suggest(s, { ...bank, text: 'RE-10' }).credit).toBe('4000')
  expect(suggest(s, { ...bank, cents: 2000 }).credit).toBe('1200')
  expect(suggest(s, { ...bank, cents: 12000 }).credit).toBe('4000')
  for (const type of ['payment', 'partialPayment', 'settlePayment'] as const) {
    const wrong = payment(s, type === 'payment' ? 11900 : 11800, '4400')
    const entry = wrong.entries.at(-1)!.id
    expect(() =>
      run(
        wrong,
        type === 'settlePayment'
          ? { type, id: issue.id, entry, reason: 'Skonto' }
          : { type, id: issue.id, entry }
      )
    ).toThrow(/nicht zuordenbar/)
  }
  const first = payment(s, 2000)
  const part = run(first, { type: 'partialPayment', id: issue.id, entry: first.entries.at(-1)!.id })
  expect(remaining(part, part.invoices[0])).toBe(9900)
  expect(saldo(part, '1200')).toBe(9900)
  expect(() => run(part, cancel)).toThrow(/Zahlungszuordnungen/)
  const last = payment(part, 9900)
  const done = run(last, { type: 'payment', id: issue.id, entry: last.entries.at(-1)!.id })
  expect(saldo(done, '1200')).toBe(0)
  expect(saldo(done, '4400')).toBe(-10000)
  expect(saldo(done, '3806')).toBe(-1900)
  expect(vatReturn(done, '2026-02').due).toBe(0)
  const forged = structuredClone(done)
  forged.entries.at(-1)!.credit = '4400'
  expect(schema.safeParse(forged).success).toBe(false)
})
it('Skonto berichtigt Entgelt und Steuer im Zahlungsmonat genau einmal', () => {
  const s = payment(run(ready(), issue), 11662)
  const entry = s.entries.at(-1)!.id
  const paid = run(s, { type: 'settlePayment', id: issue.id, entry, reason: 'Skonto' })
  expect(saldo(paid, '1200')).toBe(0)
  expect(vatReturn(paid, '2026-02')).toMatchObject({ blocked: [], values: { 81: -200, 83: -38 } })
  const undone = run(paid, { type: 'undoPayment', id: issue.id, entry })
  expect(saldo(undone, '3806')).toBe(-1900)
  expect(vatReturn(undone, '2026-Q1').blocked).toEqual([])
})
it('Storno nach Festschreibung lässt die Originale intakt und erzeugt verknüpfte Gegenbuchungen', () => {
  const s = run(ready(), issue)
  const sealed = run(s, { type: 'finalizeMonth', month: 1, confirm: true })
  expect(() =>
    run(sealed, { type: 'reverseEntry', id: s.entries[0].id, date: cancel.date, reason: cancel.reason })
  ).toThrow(/Stornorechnung/)
  expect(() => run(run(sealed, { type: 'closeMonth', month: 2 }), cancel)).toThrow(/abgeschlossen/)
  const done = run(sealed, cancel)
  expect(done.entries.slice(0, 2)).toEqual(sealed.entries)
  expect(done.entries.slice(2).map((e) => e.reversalOf)).toEqual(s.entries.map((e) => e.id))
  expect(saldo(done, '1200')).toBe(0)
  expect(vatReturn(done, '2026-02')).toMatchObject({ blocked: [], due: -1900 })
  expect(() => run(done, cancel)).toThrow(/bereits storniert/)
  for (const patch of [{ cents: 101 }, { invoice: undefined }, { credit: '4300' }]) {
    const bad = structuredClone(s)
    Object.assign(bad.entries[0], patch)
    expect(schema.safeParse(bad).success).toBe(false)
  }
  expect(schema.safeParse({ ...s, entries: s.entries.slice(1) }).success).toBe(false)
})
it('Vorgetragene Rechnung gleicht den Eröffnungssaldo ohne neuen Erlös aus', () => {
  const s = schema.parse(nextYear(run(ready(), issue), 'Ada'))
  expect(saldo(s, '1200')).toBe(11900)
  const done = run(s, { ...cancel, date: '2027-01-03' })
  expect(saldo(done, '1200')).toBe(0)
  expect(saldo(done, '4400')).toBe(10000)
  const paid = payment(s, 11900)
  const linked = run(paid, { type: 'payment', id: issue.id, entry: paid.entries.at(-1)!.id })
  expect(saldo(linked, '1200')).toBe(0)
  expect(saldo(linked, '4400')).toBe(0)
})
it('Bestandsbriefe, manuelle Buchung, Istversteuerung und Einzelprofil erzeugen keine Doppelbuchung', () => {
  const s = ready()
  const cash = run(s, {
    type: 'vatSettings',
    payload: { cash: true, period: 'month', extension: false },
  })
  for (const state of [
    run(s, { ...issue, manual: true }),
    run(cash, issue),
    run({ ...s, profile: 'solo' }, issue),
  ]) {
    expect(state.entries).toEqual([])
    expect(run(state, cancel).entries).toEqual([])
  }
  const old = olderSnapshot(run(s, issue))
  delete old.invoices[0].journal
  old.entries = []
  expect(run(schema.parse(old), cancel).entries).toEqual([])
})
it('Steuerfreie Fälle und Nullsteuersatz bleiben getrennt, auch bei gleicher Rate', () => {
  const zero = { ...line, rate: 0 }
  const base = ready([
    { ...zero, category: 'E', exemption: '§ 4 Nr. 14 UStG' },
    { ...zero, category: 'G' },
    { ...zero, category: 'Z' },
  ])
  const abroad = { ...issue, address: { street: 'Kai 2', zip: '8001', city: 'Zürich', country: 'CH' } }
  expect(() => run(base, issue)).toThrow(/BT-55/)
  expect(() => run(base, abroad)).toThrow(/Erlöskonto/)
  const s = run(base, { ...abroad, revenue: { E: '4100' } })
  expect(s.entries.map((e) => e.credit)).toEqual(['4100', '4120', '4290'])
  const r = vatReturn(s, '2026-01')
  expect(r).toMatchObject({ blocked: [], values: { 48: 10000, 43: 10000, 87: 10000, 83: 0 } })
  expect(sources(s, '2026-01', '87')).toEqual([s.entries[2]])
  expect(elster(r)).toContainEqual({ kz: '87', text: '100' })
  const small = run(ready([zero]), { type: 'smallBusiness', enabled: true })
  const ku = run(small, issue)
  expect(ku.entries).toMatchObject([{ debit: '1200', credit: '4184', cents: 10000 }])
  expect(vatReturn(ku, '2026-01')).toMatchObject({ blocked: [], values: { 48: 10000 } })
})

it('liest den in der Jahresakte gesetzten Kleinunternehmerstatus auch vor der ersten V3-Einstellung', async () => {
  const { fileView } = await import('../packages/accounting/year-files.ts')
  const activate = (s: State) =>
    run(s, {
      type: 'yearFile',
      op: 'company',
      mandant: 'standard',
      firm: { ...fileView(s).unternehmen[0], kleinunternehmer: 'ja' },
    })
  const taxed = activate(ready())
  expect(() => run(taxed, issue)).toThrow(/§ 19/)
  const zero = activate(ready([{ ...line, rate: 0 }]))
  const issued = run(zero, issue)
  expect(issued.letters[0].small).toBe(true)
  expect(issued.entries).toMatchObject([{ debit: '1200', credit: '4184', cents: 10000 }])
  expect(run(run(taxed, { type: 'smallBusiness', enabled: false }), issue).letters[0].small).toBeFalsy()
})

it('exportiert die gespeicherten XML-Originale mit Buchungs- und Stornobezug', async () => {
  const { readFileSync } = await import('node:fs')
  const { unzipSync, strFromU8 } = await import('fflate')
  const { auditZip } = await import('../packages/reporting/audit.ts')
  const s = ready()
  Object.assign(s.stationery!, { tax: '22/123/45678', phone: '030 123', register: 'HRB 1' })
  s.contacts.push({
    id: 'c',
    name: 'Kontor',
    address,
    email: 'office@example.org',
    phone: '',
    kind: 'Kunde',
    notes: '',
  })
  s.invoices[0].contactId = 'c'
  const issued = run(s, { ...issue, einvoice: true })
  const sealed = run(issued, { type: 'finalizeMonth', month: 1, confirm: true })
  const next = run(sealed, cancel)
  const fonts = ['Regular', 'Bold'].map((n) =>
    readFileSync('apps/web/fonts/LiberationSans-' + n + '.ttf')
  )
  const files = unzipSync(await auditZip(next, new Set(), fonts))
  expect(strFromU8(files['E-Rechnungen/Rechnung-000001.xml'])).toBe(issued.letters[0].einvoice)
  expect(strFromU8(files['E-Rechnungen/Storno-000001.xml'])).toBe(next.invoices[0].cancelled!.einvoice)
  const { parse } = await import('csv-parse/sync')
  const rows = parse(strFromU8(files['Journal.csv']), { columns: true, delimiter: ';' }) as Record<
    string,
    string
  >[]
  expect(rows).toHaveLength(4)
  for (const row of rows) {
    const reversed = row.Haben === '1200'
    expect(row).toMatchObject({
      RechnungID: 'order',
      Leistungsdatum: '2026-01-30',
      Steuersatz: '19',
      Waehrung: 'EUR',
      SteuernummerAussteller: '22/123/45678',
      Belegdatum: reversed ? cancel.date : issue.date,
      BelegnummerRechnung: reversed ? cancel.number : issue.number,
      GebuchtVon: 'Ada',
      ErfasstVon: 'Ada',
      Buchungsperiode: reversed ? '2026-02' : '2026-01',
    })
    expect(row.GebuchtUTC).toBeTruthy()
    if (row.Haben === '3806' || row.Soll === '3806')
      expect(row).toMatchObject({ Steuerkonto: '3806', Steuerbetrag: '19,00' })
  }
  expect(strFromU8(files['Journal.csv'])).toContain('"order"')
  expect(strFromU8(files['Rechnungen.csv'])).toContain('"ST-1"')
  expect(strFromU8(files['index.xml'])).toContain('<ForeignKey><Name>RechnungID</Name>')
  expect(auditSelection(next)).toMatchObject({ outgoingXml: 2, missing: [], documents: [] })
  expect(strFromU8(files['Belegverzeichnis.html'])).toContain('Storno-000001.xml">Original-XML')
  const carried = nextYear(next, 'Ada')
  expect(carried.invoices[0].priorPaid).toBeUndefined()
  const previous = olderSnapshot(carried)
  previous.invoices[0].priorPaid = previous.invoices[0].cents
  for (const copy of [carried, schema.parse(previous)]) {
    const files = unzipSync(await auditZip(copy, new Set(), fonts))
    const { parse } = await import('csv-parse/sync')
    expect(parse(strFromU8(files['Rechnungen.csv']), { delimiter: ';', columns: true })).toMatchObject([
      { Nummer: 'RE-1', Brutto: '119,00', VorjahrBezahlt: '0,00', Offen: '0,00', Stornonummer: 'ST-1' },
    ])
    expect(files['Zahlungen.csv']).toBeUndefined()
  }
  const old = olderSnapshot(issued)
  delete old.letters[0].issuedHash
  expect(schema.safeParse(old).success).toBe(true)
  for (const sample of [old, issued, next]) {
    for (const edit of [
      (x: State) => (x.invoices[0].lines![0].text = 'Andere Leistung'),
      (x: State) => (x.letters[0].stationery.address.street = 'Andere Straße'),
      (x: State) => (x.invoices[0].due = '2026-03-10'),
    ]) {
      const wrong = structuredClone(sample)
      edit(wrong)
      expect(schema.safeParse(wrong).success).toBe(false)
      await expect(auditZip(wrong)).rejects.toThrow('Festschreibung')
    }
  }
  const incorrect = structuredClone(next)
  incorrect.invoices[0].cancelled!.reason = 'Korrektur'
  expect(schema.safeParse(incorrect).success).toBe(false)
  next.letters[0].einvoice += ' '
  await expect(auditZip(next)).rejects.toThrow('Festschreibung')
})

it('bindet PDF-Ausstellungsdaten auch im abweichenden Leistungsmonat an die Festschreibung', () => {
  const issued = run(ready(), issue)
  const sealed = run(issued, { type: 'finalizeMonth', month: 1, confirm: true })
  const copy = structuredClone(sealed)
  copy.invoices[0].lines![0].text = 'Abweichung'
  expect(schema.safeParse(copy).success).toBe(false)
  copy.letters[0].issuedHash = issuedHash(copy.invoices[0], copy.letters[0])
  expect(schema.safeParse(copy).success).toBe(false)
  expect(schema.safeParse(payment(sealed, 11900)).success).toBe(true)
})
it('sperrt bei einem Rumpfjahr auch manuell gebuchte Rechnungen vor Geschäftsbeginn', () => {
  const s = ready()
  s.original = { firm: {}, closing: { gjVon: '2026-07-01' } }
  expect(() => run(s, { ...issue, manual: true })).toThrow(/Geschäftsjahr/)
  s.invoices[0].due = '2026-07-31'
  expect(
    run(s, { ...issue, date: '2026-07-01', service: '2026-07-01', manual: true }).letters
  ).toHaveLength(1)
})

it('bewahrt nach aufgehobenem Mischskonto alle Berichtigungen als zusammenhängenden Vorgang', async () => {
  const { auditZip } = await import('../packages/reporting/audit.ts')
  const { readFileSync } = await import('node:fs')
  const { unzipSync, strFromU8 } = await import('fflate')
  const { parse } = await import('csv-parse/sync')
  const fonts = ['Regular', 'Bold'].map((n) =>
    readFileSync('apps/web/fonts/LiberationSans-' + n + '.ttf')
  )
  const journal = async (s: State) =>
    parse(strFromU8(unzipSync(await auditZip(s, new Set(), fonts))['Journal.csv']), {
      columns: true,
      delimiter: ';',
    }) as Record<string, string>[]
  const issued = run(ready([line, { ...line, text: 'Buch', rate: 7 }]), issue)
  const part = payment(issued, 21922)
  const entry = part.entries.at(-1)!.id
  const paid = run(part, { type: 'settlePayment', id: issue.id, entry, reason: 'Skonto' })
  const rows = await journal(paid)
  const group = 'Buchung-' + entry
  expect(rows.filter((r) => r.VorgangID === group)).toHaveLength(5)
  const cancelled = run(paid, { type: 'undoPayment', id: issue.id, entry })
  const next = await journal(schema.parse(JSON.parse(JSON.stringify(cancelled))))
  expect(next.filter((r) => r.VorgangID === group)).toHaveLength(5)
  expect(next.filter((r) => r.VorgangID === 'Storno-' + group)).toHaveLength(4)
})

it('erhält bei ausgestellten Pauschalrechnungen die Steuerbefreiung auch nach einem Storno', async () => {
  const { auditZip } = await import('../packages/reporting/audit.ts')
  const { unzipSync, strFromU8 } = await import('fflate')
  const { parse } = await import('csv-parse/sync')
  const { readFileSync } = await import('node:fs')
  const fonts = ['Regular', 'Bold'].map((n) =>
    readFileSync('apps/web/fonts/LiberationSans-' + n + '.ttf')
  )
  const plain = ready([{ ...line, rate: 0 }])
  delete plain.invoices[0].lines
  const exempt = run(plain, {
    ...issue,
    rate: 0,
    category: 'E',
    exemption: '§ 4 Nr. 14 UStG',
    revenue: { E: '4100' },
  })
  const small = run(run(plain, { type: 'smallBusiness', enabled: true }), { ...issue, rate: 0 })
  for (const [s, reason] of [
    [exempt, '§ 4 Nr. 14 UStG'],
    [small, '§ 19 UStG'],
  ] as const) {
    for (const state of [s, run(s, cancel)]) {
      const files = unzipSync(await auditZip(state, new Set(), fonts))
      const [p] = parse(strFromU8(files['Positionen.csv']), {
        columns: true,
        delimiter: ';',
      }) as Record<string, string>[]
      expect(p.UStKategorie).toBe('E')
      expect(p.Befreiungsgrund).toContain(reason)
    }
  }
})
