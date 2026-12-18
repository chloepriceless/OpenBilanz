// Befunde aus dem Codex-Review der UStVA (16.12.2026), je Befund eine Nachstellung.
import { expect, it } from 'vitest'
import { balance } from '../packages/accounting/index.ts'
import { change } from '../packages/core/index.ts'
import { empty, schema, type State, type Action } from '../packages/core/schema.ts'
import {
  fileVat,
  frequencyHint,
  sameFiling,
  sources,
  vatReturn,
  elster,
} from '../packages/tax/ustva.ts'
import { deadlines } from '../packages/tax/index.ts'
import { nextYear } from '../packages/accounting/rollover.ts'

const owner = { tenant: 'werk', name: 'Ada', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
let n = 0
const at = (date: string, debit: string, credit: string, euro: number) => ({
  id: 'r' + ++n,
  date,
  text: 'Buchung ' + n,
  cents: Math.round(euro * 100),
  debit,
  credit,
  locked: false,
})
const book = (rows: ReturnType<typeof at>[], year = 2026) =>
  schema.parse({ ...empty('Werkstatt GmbH', year), entries: rows })
const small = (rows: ReturnType<typeof at>[]) =>
  run(book(rows), { type: 'smallBusiness', enabled: true })
const file = (period: string, date: string, extra: object = {}) =>
  ({ type: 'fileVat', period, date, confirm: true, ...extra }) as Action

it('1: Eröffnungsbuchungen gegen 9000 gehören in keine Kennzahl', () => {
  const s = book([
    at('2026-01-01', '1406', '9000', 19),
    at('2026-01-01', '9000', '3806', 38),
    at('2026-01-01', '1200', '9000', 119),
  ])
  const r = vatReturn(s, '2026-01')
  expect(r.blocked).toEqual([])
  expect(r.values).toEqual({ '83': 0 })
  expect(sources(s, '2026-01', '66')).toEqual([])
  // Auch bei Ist-Versteuerung keine Sperre durch die vorgetragene Forderung.
  const ist = run(s, {
    type: 'vatSettings',
    payload: { period: 'month', extension: false, cash: true },
  })
  expect(vatReturn(ist, '2026-01').blocked).toEqual([])
})

it('2: Kleinunternehmer mit nicht zuordenbarer Erwerb- oder § 13b-Steuer bleibt abgabepflichtig', () => {
  for (const credit of ['3809', '3802', '3835']) {
    const r = vatReturn(small([at('2026-02-03', '5200', credit, 7)]), '2026-02')
    expect(r.required, credit).toBe(true)
    expect(r.blocked.length, credit).toBeGreaterThan(0)
    expect(r.deadline?.date, credit).toBe('2026-03-10')
  }
  // Ausgewiesene Umsatzsteuer lässt sich nicht automatisch beurteilen: sperren statt verschweigen.
  const ust = vatReturn(small([at('2026-02-03', '1800', '3806', 19)]), '2026-02')
  expect(ust.required).toBe(true)
  expect(ust.blocked.join()).toMatch(/§ 14c/)
})

it('3: Kz 65 und Kz 69 aus 3832/3852, nicht abbildbare Steuerkonten sperren', () => {
  const r = vatReturn(
    book([at('2026-03-02', '1200', '3852', 100), at('2026-03-03', '1800', '3832', 5)]),
    '2026-03'
  )
  expect(r.blocked).toEqual([])
  expect(r.values).toEqual({ '65': 500, '69': 10000, '83': 10500 })
  expect(r.lines.find((l) => l.line === 47)?.tax).toEqual({ kz: '69', cents: 10000 })
  expect(elster(r)).toContainEqual({ kz: '69', text: '100,00' })
  expect(sources(book([at('2026-03-02', '1200', '3852', 100)]), '2026-03', '69')).toHaveLength(1)
  for (const nr of ['1484', '3807', '3819', '3834', '3839', '1377', '1396'])
    expect(vatReturn(book([at('2026-03-02', '1800', nr, 10)]), '2026-03').blocked.join(), nr).toMatch(
      nr
    )
})

it('4: Erlöse als Kleinunternehmer (4185) stehen in Kz 48', () => {
  const s = small([at('2026-02-02', '1800', '4185', 500), at('2026-02-03', '1407', '3837', 19)])
  const r = vatReturn(s, '2026-02')
  expect(r.values['48']).toBe(50000)
  expect(sources(s, '2026-02', '48')).toHaveLength(1)
  // Ohne Kleinunternehmerregelung gibt es für 4185 keine Kennzahl.
  expect(vatReturn(book([at('2026-02-02', '1800', '4185', 500)]), '2026-02').blocked.join()).toMatch(
    /4185/
  )
})

it('5: Ist-Versteuerung erkennt alle Forderungen aus Lieferungen und Leistungen', () => {
  const ist = (rows: ReturnType<typeof at>[]) =>
    run(book(rows), { type: 'vatSettings', payload: { period: 'month', extension: false, cash: true } })
  for (const nr of ['1210', '1221', '1270']) {
    const s = ist([at('2026-07-01', nr, '4400', 100), at('2026-07-01', nr, '3806', 19)])
    expect(vatReturn(s, '2026-07').blocked.join(), nr).toMatch(/Ist-Versteuerung/)
    const paid = ist([at('2026-08-03', '1800', nr, 119)])
    expect(vatReturn(paid, '2026-08').blocked.join(), nr).toMatch(/Ist-Versteuerung/)
  }
})

function invoice(direction: 'in' | 'out') {
  let s = run(empty('Werkstatt GmbH', 2026), {
    type: 'invoice',
    payload: { customer: 'Nordlicht', direction, description: 'Ware', cents: 11900, due: '2026-01-30' },
  })
  s = run(s, { type: 'approve', id: s.drafts[0].id })
  const rows =
    direction === 'out'
      ? [
          at('2026-01-03', '1200', '4400', 100),
          at('2026-01-03', '1200', '3806', 19),
          { ...at('2026-01-20', '1800', '1200', 116.62), id: 'pay' },
        ]
      : [
          at('2026-01-03', '5400', '3300', 100),
          at('2026-01-03', '1406', '3300', 19),
          { ...at('2026-01-20', '3300', '1800', 116.62), id: 'pay' },
        ]
  s = schema.parse({ ...s, entries: rows })
  return run(s, {
    type: 'settlePayment',
    id: s.invoices[0].id,
    entry: 'pay',
    reason: 'Skonto',
    rate: 19,
  })
}
it('6: Skonto aus dem Zahlungsausgleich mindert Entgelt und Steuer', () => {
  const out = invoice('out')
  expect(out.entries.slice(-2)).toMatchObject([
    { debit: '4736', credit: '1200', cents: 200 },
    { debit: '3806', credit: '1200', cents: 38 },
  ])
  expect(balance(out).guv.jahresergebnis).toBe(98)
  const r = vatReturn(out, '2026-01')
  expect(r.blocked).toEqual([])
  expect(r.values).toEqual({ '81': 9800, '83': 1862 })
  expect(fileVat(out, '2026-01-01', '2026-01-31')).toMatchObject({
    kz81: 98,
    kz83: 18.62,
    gesperrt: false,
  })
  expect(
    fileVat(out, '2026-01-01', '2026-03-31', { steuerfrei: { mitVorsteuer: 321, ohneVorsteuer: 0 } })
  ).toMatchObject({ kz81: 98, kz43: 321, kz83: 18.62, gesperrt: false })
  expect(sources(out, '2026-01', '81').map((e) => e.debit)).toContain('4736')
  const inc = invoice('in')
  expect(inc.entries.slice(-2)).toMatchObject([
    { debit: '3300', credit: '5736', cents: 200 },
    { debit: '3300', credit: '1406', cents: 38 },
  ])
  expect(balance(inc).guv.jahresergebnis).toBe(-98)
  const v = vatReturn(inc, '2026-01')
  expect(v.values).toEqual({ '66': 1862, '83': -1862 })
  expect(fileVat(inc, '2026-01-01', '2026-01-31')).toMatchObject({
    kz66: 18.62,
    kz83: -18.62,
    gesperrt: false,
  })
  expect(sources(inc, '2026-01', '66')).toHaveLength(2)
  // Das Storno der Ausgleichsbuchung hebt die Minderung wieder auf.
  const undone = run(inc, { type: 'undoPayment', id: inc.invoices[0].id, entry: 'pay' })
  const back = undone.entries.at(-1)!
  expect(back.reversalOf).toBeTruthy()
  const later = vatReturn(undone, back.date.slice(0, 7)).values['66']
  expect(later).toBe(back.date.startsWith('2026-01') ? 1900 : 38)
})

it('9: negative § 13b-Salden nach einem Storno sind meldbar', () => {
  const s = book([at('2026-05-04', '3837', '1407', 19)])
  const r = vatReturn(s, '2026-05')
  expect(r.blocked).toEqual([])
  expect(r.values).toEqual({ '46': -10000, '47': -1900, '67': -1900, '83': 0 })
  const third = vatReturn(s, '2026-05', -10000)
  expect(third.blocked).toEqual([])
  expect(third.values).toEqual({ '84': -10000, '85': -1900, '67': -1900, '83': 0 })
  expect(vatReturn(s, '2026-05', 10000).blocked.join()).toMatch(/Bauleistungen/)
  expect(vatReturn(s, '2026-05', -10100).blocked.join()).toMatch(/Bauleistungen/)
  const filed = run(s, file('2026-05', '2026-06-02', { drittland: -10000 }))
  expect(filed.business?.filings?.[0].drittland).toBe(-10000)
})

it('10: übernommene Ist-Versteuerung und Kleinunternehmerregelung gelten nach dem Jahreswechsel', () => {
  const v2 = (firm: object) =>
    schema.parse({ ...book([at('2026-03-02', '1800', '2900', 100)]), original: { firm, closing: {} } })
  const ist = nextYear(v2({ versteuerungsart: 'ist' }), 'Ada')
  expect(vatReturn(ist, '2027-01').settings).toMatchObject({ cash: true, configured: false })
  const klein = nextYear(v2({ kleinunternehmer: true }), 'Ada')
  expect(vatReturn(klein, '2027-01').settings.small).toBe(true)
})

it('11: Änderungen an Kz 21 und Kz 60 verlangen eine Berichtigung', () => {
  const s = book([at('2026-03-02', '1200', '4336', 100), at('2026-03-03', '1200', '4337', 50)])
  const r = vatReturn(s, '2026-03')
  expect(r.values).toEqual({ '21': 10000, '60': 5000, '83': 0 })
  expect(r.lines.find((l) => l.line === 35)?.base).toEqual({ kz: '21', cents: 10000 })
  expect(elster(r)).toContainEqual({ kz: '21', text: '100' })
  const filed = run(s, file('2026-03', '2026-04-08'))
  const more = schema.parse({
    ...filed,
    entries: [...filed.entries, at('2026-03-20', '1200', '4336', 100)],
  })
  expect(run(more, file('2026-03', '2026-04-09')).business?.filings?.at(-1)).toMatchObject({
    corrected: true,
    values: { '21': 20000 },
  })
  // Kleinunternehmer: Umsätze mit § 13b-Schuldnerschaft des Kunden sind § 19-Umsätze (Kz 48).
  expect(vatReturn(small([at('2026-03-03', '1200', '4337', 50)]), '2026-03').values).toEqual({
    '48': 5000,
    '83': 0,
  })
})

it('12: Berichtigung vergleicht die Werte, wie sie in ELSTER stehen', () => {
  const s = book([at('2026-03-02', '1800', '4400', 100), at('2026-03-02', '1800', '3806', 19)])
  const filed = run(s, file('2026-03', '2026-04-08'))
  const cent = schema.parse({
    ...filed,
    entries: [...filed.entries, at('2026-03-20', '1800', '4400', 0.01)],
  })
  const r = vatReturn(cent, '2026-03')
  expect(r.values['81']).toBe(10001)
  expect(sameFiling(filed.business!.filings![0].values, r.values)).toBe(true)
  expect(() => run(cent, file('2026-03', '2026-04-09'))).toThrow(/bereits/)
})

it('13: Berichtigung beseitigt eine Kleinunternehmer-Anmeldung', () => {
  const s = small([at('2026-02-03', '1407', '3837', 19)])
  const filed = run(s, file('2026-02', '2026-03-02'))
  const undone = schema.parse({
    ...filed,
    entries: [...filed.entries, at('2026-02-20', '3837', '1407', 19)],
  })
  const r = vatReturn(undone, '2026-02')
  expect(r.required).toBe(false)
  const fixed = run(undone, file('2026-02', '2026-03-05'))
  expect(fixed.business?.filings?.at(-1)).toMatchObject({ corrected: true, values: { '83': 0 } })
  // Ohne frühere Abgabe bleibt es dabei: keine Voranmeldung.
  expect(() =>
    run(small([at('2026-02-03', '1800', '4185', 10)]), file('2026-02', '2026-03-02'))
  ).toThrow(/keine Voranmeldung/)
})

it('14: erfasste Abgaben zählen auch ohne gespeicherte Einstellung', () => {
  const s = book([at('2026-03-02', '1800', '4400', 100), at('2026-03-02', '1800', '3806', 19)])
  const filed = run(s, file('2026-03', '2026-04-04'))
  expect(filed.business?.vat).toBeUndefined()
  const next = deadlines(filed, '2026-04-05').filter((f) => (f as { art?: string }).art === 'ustva')
  expect(next.map((f) => f.titel)).toEqual(['UStVA für April 2026'])
})

it('15: Hinweis zum Voranmeldungszeitraum folgt § 18 Abs. 2 Satz 6 UStG (2021 bis 2026)', () => {
  expect(frequencyHint(2024)).toContain('7.500')
  expect(frequencyHint(2025)).toContain('9.000')
  expect(frequencyHint(2026)).toMatch(/voraussichtliche Steuer/)
  expect(frequencyHint(2026)).not.toMatch(/im Jahr der Gründung und im Folgejahr \(/)
  expect(frequencyHint(2027)).toMatch(/Gründung/)
  const r = vatReturn(
    book([at('2026-03-02', '1800', '4400', 100), at('2026-03-02', '1800', '3806', 19)]),
    '2026-03'
  )
  expect(r.warnings.join()).toContain(frequencyHint(2026))
})

it('17: Nachweise folgen den Buchungspaaren der Berechnung', () => {
  const s = book([
    at('2026-06-01', '5430', '3300', 100),
    at('2026-06-02', '5430', '3809', 7),
    at('2026-06-03', '5435', '3300', 100),
    at('2026-06-03', '5435', '3809', 19),
    at('2026-06-04', '1407', '3837', 19),
  ])
  expect(sources(s, '2026-06', '93').map((e) => e.credit)).toEqual(['3809'])
  expect(sources(s, '2026-06', '89').map((e) => e.credit)).toEqual(['3809'])
  expect(sources(s, '2026-06', '84').map((e) => e.credit)).toEqual(['3837'])
  expect(sources(s, '2026-06', '85')).toHaveLength(1)
})
it('gleicht Sondervorauszahlung und Sperren in der verbundenen Jahresakte ab', () => {
  const s = run(book([at('2026-12-01', '1800', '4400', 1000), at('2026-12-01', '1800', '3806', 190)]), {
    type: 'vatSettings',
    payload: { period: 'month', extension: true, special: 10000, cash: false },
  })
  expect(fileVat(s, '2026-12-01', '2026-12-31')).toMatchObject({ kz39: 100, kz83: 90, gesperrt: false })
  expect(fileVat(s, '2026-11-01', '2026-11-30')).toMatchObject({ kz39: 0, kz83: 0 })
  s.entries.pop()
  expect(fileVat(s, '2026-12-01', '2026-12-31').gesperrt).toBe(true)
})

it('storniert halbe Cent über Periodengrenzen symmetrisch, auch bei § 13b', () => {
  const reversal = (base: ReturnType<typeof at>) => ({
    ...at('2026-04-04', base.credit, base.debit, base.cents / 100),
    reversalOf: base.id,
  })
  for (const [revenue, account, tax] of [
    ['4400', '3806', 19.1],
    ['4300', '3801', 7.04],
  ] as const) {
    const rows = [at('2026-03-03', '1800', revenue, 100.5), at('2026-03-03', '1800', account, tax)]
    const s = book([...rows, ...rows.map(reversal)])
    expect(vatReturn(s, '2026-03').due).toBe(Math.round(tax * 100))
    expect(vatReturn(s, '2026-04')).toMatchObject({ blocked: [], due: -Math.round(tax * 100) })
    expect(fileVat(s, '2026-04-01', '2026-04-30').kz83).toBe(-tax)
  }
  const row = at('2026-03-03', '1407', '3837', 19.1)
  const s = book([row, reversal(row)])
  const r = vatReturn(s, '2026-04', -10050)
  expect(r.blocked).toEqual([])
  expect(r.values).toEqual({ '84': -10050, '85': -1910, '67': -1910, '83': 0 })
})
it('sichert Skontobezüge und lässt ein nachvollziehbares Storno nach Festschreibung zu', () => {
  const s = run(invoice('in'), { type: 'finalizeMonth', month: 1, confirm: true })
  const copy = structuredClone(s)
  delete copy.invoices[0].allowance!.entries
  expect(schema.safeParse(copy).success).toBe(false)
  expect(vatReturn(copy, '2026-01').values['66']).toBe(1862)
  const changed = structuredClone(s)
  changed.invoices[0].allowance!.split[0] = { rate: 7, net: 222, tax: 16 }
  expect(schema.safeParse(changed).success).toBe(false)
  const undone = run(s, { type: 'undoPayment', id: s.invoices[0].id, entry: 'pay' })
  expect(vatReturn(undone, '2026-01').values['66']).toBe(1862)
  expect(undone.sealHead).toBe(s.sealHead)
})

it('übernimmt älteren Bruttoskonto mit Hinweis, ohne die Buchungen umzuschreiben', async () => {
  const s = invoice('in')
  const group = s.invoices[0].allowance!
  group.entries!.pop()
  s.entries.pop()
  const e = s.entries.at(-1)!
  delete e.settlementHash
  e.proof = 'Skonto zu Rechnung Ware'
  e.cents = 238
  const before = JSON.stringify(s)
  const r = vatReturn(schema.parse(s), '2026-01')
  expect(r.values['66']).toBe(1862)
  expect(r.warnings.join(' ')).toContain('Brutto-Ausgleichsbuchung')
  const { journalSource } = await import('../packages/accounting/statements.ts')
  expect(journalSource(s).firm.legacyGross).toBe(true)
  expect(JSON.stringify(s)).toBe(before)
})

it('mindert bei Eingangsskonto ohne Vorsteuerabzug den Bruttoaufwand', () => {
  let s = small([
    at('2026-01-03', '5400', '3300', 119),
    { ...at('2026-01-20', '3300', '1800', 116.62), id: 'pay' },
  ])
  s = run(s, {
    type: 'invoice',
    payload: {
      customer: 'Nordlicht',
      direction: 'in',
      description: 'Material',
      cents: 11900,
      due: '2026-01-25',
    },
  })
  s = run(s, { type: 'approve', id: s.drafts[0].id })
  s = run(s, { type: 'settlePayment', id: s.invoices[0].id, entry: 'pay', reason: 'Skonto', rate: 19 })
  expect(s.entries.at(-1)).toMatchObject({ credit: '5730', debit: '3300', cents: 238 })
  expect(balance(s).guv.jahresergebnis).toBe(-116.62)
  expect(vatReturn(s, '2026-01').values).toEqual({ '83': 0 })
})
