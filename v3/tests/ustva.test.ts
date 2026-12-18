import { post } from './postings.ts'
import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { change } from '../packages/core/index.ts'
import {
  empty,
  schema,
  today,
  action,
  vatCents,
  cents,
  type State,
  type Action,
} from '../packages/core/schema.ts'
import { elster, elsterText, periods, sources, vatReturn } from '../packages/tax/ustva.ts'
import { vatPDF } from '../packages/tax/ustva-pdf.ts'
import { deadlines } from '../packages/tax/index.ts'
import { nextYear } from '../packages/accounting/rollover.ts'

const owner = { tenant: 'werk', name: 'Ada', role: 'owner' } as const
const run = (s: State, a: Action, actor: Parameters<typeof change>[2] = owner) =>
  schema.parse(change(s, a, actor))
let n = 0
const at = (date: string, debit: string, credit: string, euro: number) => ({
  id: 'e' + ++n,
  date,
  text: 'Buchung ' + n,
  cents: Math.round(euro * 100),
  debit,
  credit,
  locked: false,
})
const book = (rows: ReturnType<typeof at>[], year = 2026) =>
  schema.parse({ ...empty('Werkstatt GmbH', year), entries: rows })
const quarterly = { period: 'quarter', extension: false, cash: false } as const

it('meldet Umsätze zu 19 % und 7 % mit Vorsteuer und Zahllast wie im Vordruck', () => {
  const s = book([
    at('2026-03-02', '1800', '4400', 1000),
    at('2026-03-02', '1800', '3806', 190),
    at('2026-03-05', '1800', '4300', 200),
    at('2026-03-05', '1800', '3801', 14),
    at('2026-03-09', '6815', '1800', 200),
    at('2026-03-09', '1406', '1800', 38),
    at('2026-04-01', '1800', '4400', 500),
  ])
  const r = vatReturn(s, '2026-03')
  expect(r.blocked).toEqual([])
  expect(r.values).toEqual({ '81': 100000, '86': 20000, '66': 3800, '83': 16600 })
  expect(r.lines.find((l) => l.line === 13)?.tax?.cents).toBe(19000)
  expect(r.lines.find((l) => l.line === 37)?.tax?.cents).toBe(20400)
  expect(r.due).toBe(16600)
  expect(elster(r)).toEqual([
    { kz: '81', text: '1000' },
    { kz: '86', text: '200' },
    { kz: '66', text: '38,00' },
    { kz: '83', text: '166,00' },
  ])
  expect(elsterText(r)).toMatch(/kein Versand/)
  expect(sources(s, '2026-03', '81').map((e) => e.credit)).toEqual(['4400'])
  expect(sources(s, '2026-03', '66').map((e) => e.debit)).toEqual(['1406'])
  // Monat März 2026: 10.04.2026 ist ein Freitag
  expect(r.deadline?.date).toBe('2026-04-10')
})

it('lässt Cent der Bemessungsgrundlage für ELSTER weg und zeigt Überschüsse mit Minus', () => {
  const s = book([
    at('2026-02-02', '1800', '4400', 100.99),
    at('2026-02-02', '1800', '3806', 19.19),
    at('2026-02-03', '1406', '1800', 50),
  ])
  const r = vatReturn(s, '2026-02')
  expect(r.due).toBe(-3081)
  expect(r.comparison).toBe(-3100)
  expect(elsterText(r)).toMatch(/Kz 83 laut Buchhaltung -30,81 EUR.*-31,00 EUR/)
  const record = {
    type: 'fileVat',
    period: '2026-02',
    date: '2026-03-08',
    confirm: true,
    reported83: -3100,
  } as const
  const filed = run(s, record)
  expect(filed.business?.filings?.[0]).toMatchObject({ reported83: -3100, values: { '83': -3081 } })
  expect(() => run(filed, record)).toThrow('bereits')
  const amended = run(filed, { ...record, reported83: 0 })
  expect(amended.business?.filings).toMatchObject([
    { reported83: -3100 },
    { reported83: 0, corrected: true },
  ])
  expect(action.safeParse({ ...record, reported83: -10_000_000_000_000 }).success).toBe(false)
  expect(action.safeParse({ ...record, reported83: 1.1 }).success).toBe(false)
  expect(elster(r)).toContainEqual({ kz: '81', text: '100' })
  expect(elster(r)).toContainEqual({ kz: '83', text: '-30,81' })
  expect(r.notes.join(' ')).toMatch(/Kz 83.*-30,81 EUR.*-31,00 EUR/)
  expect(r.lines.at(-1)?.label).toBe('Verbleibender Überschuss')
})

it('gibt Steuer und Grundlage als Paar aus und lässt verzichtbare Nullen weg', () => {
  const tiny = vatReturn(book([at('2026-03-04', '1407', '3837', 0.01)]), '2026-03')
  expect(tiny.blocked).toEqual([])
  expect(elster(tiny)).toContainEqual({ kz: '46', text: '0' })
  expect(elster(tiny)).toContainEqual({ kz: '47', text: '0,01' })
  const r = vatReturn(book([]), '2026-03')
  const fields = (values: Record<string, number>) => elster({ ...r, values: { '83': 0, ...values } })
  for (const [base, tax] of [
    ['46', '47'],
    ['84', '85'],
  ]) {
    expect(fields({ [base]: 85, [tax]: 16 })).toEqual([
      { kz: base, text: '0' },
      { kz: tax, text: '0,16' },
      { kz: '83', text: '0,00' },
    ])
    expect(fields({ [tax]: -1 })).toContainEqual({ kz: base, text: '0' })
    expect(fields({ [base]: -100 })).toContainEqual({ kz: tax, text: '0,00' })
    expect(fields({ [base]: -90, '41': 50 })).toEqual([{ kz: '83', text: '0,00' }])
  }
})

it('prüft das ELSTER-Betragsformat auch bei Summen aus zulässigen Einzelbuchungen', () => {
  const row = (euros: number) => at('2026-03-04', '1406', '1800', euros)
  const rows = Array.from({ length: 99 }, () => row(1_000_000_000))
  const current = book([...rows, row(999_999_999.99)])
  const limit = vatReturn(current, '2026-03')
  expect(limit.blocked).toEqual([])
  expect(limit.values['66']).toBe(9_999_999_999_999)
  const recorded = run(current, {
    type: 'fileVat',
    period: '2026-03',
    date: '2026-04-04',
    confirm: true,
    reported83: limit.due,
  })
  const reopened = schema.parse(JSON.parse(JSON.stringify(recorded)))
  expect(reopened.business?.filings?.[0]).toMatchObject({
    values: { '66': 9_999_999_999_999, '83': -9_999_999_999_999 },
    reported83: -9_999_999_999_999,
  })
  expect(vatCents('83', '-99.999.999.999,99')).toBe(limit.due)
  expect(vatCents('84', '9999999999999,99')).toBe(999_999_999_999_999)
  for (const bad of ['100000000000', '-100000000000', '0,001', '1e10', '++3', '--1', '']) {
    expect(() => vatCents('83', bad)).toThrow()
  }
  expect(vatCents('83', '0,00')).toBe(0)
  expect(() => cents('1000000000,01')).toThrow()
  const above = vatReturn(book([...rows, row(1_000_000_000)]), '2026-03')
  for (const kz of ['66', '83'])
    expect(above.blocked).toContain(
      'Kz ' + kz + ' liegt außerhalb des zulässigen ELSTER-Betragsbereichs.'
    )
})

it('sperrt brutto gebuchte Erlöse ohne gebuchte Umsatzsteuer', () => {
  const s = book([at('2026-01-03', '1800', '4000', 1190)])
  const r = vatReturn(s, '2026-01')
  expect(r.blocked.join()).toMatch(/brutto/)
  expect(r.blocked.join()).toMatch(/3806/)
  // Rundung je Buchung bleibt erlaubt
  const ok = book([
    at('2026-01-03', '1800', '4400', 10.03),
    at('2026-01-03', '1800', '3806', 1.91),
    at('2026-01-04', '1800', '4400', 10.03),
    at('2026-01-04', '1800', '3806', 1.91),
  ])
  expect(vatReturn(ok, '2026-01').blocked).toEqual([])
})

it('sperrt Konten ohne Kennzahl und meldet nachrichtliche Konten nur', () => {
  const s = book([at('2026-01-03', '1800', '4200', 100), at('2026-01-04', '1800', '4336', 50)])
  const r = vatReturn(s, '2026-01')
  expect(r.blocked.join()).toMatch(/4200/)
  expect(r.blocked.join()).not.toMatch(/4336/)
  expect(r.values['21']).toBe(5000)
  expect(r.notes.join()).toMatch(/Kz 21/)
  expect(vatReturn(book([at('2026-01-03', '1800', '3800', 19)]), '2026-01').blocked.join()).toMatch(
    /3800/
  )
})

it('ordnet § 13b-Leistungen Kz 46/47 und den Drittlandsanteil Kz 84/85 zu', () => {
  const s = book([at('2026-05-04', '1407', '3837', 19)])
  const r = vatReturn(s, '2026-05')
  expect(r.values).toEqual({ '46': 10000, '47': 1900, '67': 1900, '83': 0 })
  const third = vatReturn(s, '2026-05', 10000)
  expect(third.values).toEqual({ '84': 10000, '85': 1900, '67': 1900, '83': 0 })
  expect(elster(third)).toContainEqual({ kz: '84', text: '100' })
  expect(elster(third)).toContainEqual({ kz: '85', text: '19,00' })
  expect(vatReturn(s, '2026-05', 10100).blocked.join()).toMatch(/größer als/)
})

it('weist bei Kz 61 auf fehlende volle Euro der Erwerbsgrundlage hin', () => {
  for (const year of [2025, 2026]) {
    const report = (euros: number) =>
      vatReturn(book([at(year + '-06-01', '1404', '3804', euros)], year), year + '-06')
    const tiny = report(0.01)
    expect(tiny.blocked).toEqual([])
    expect(tiny.notes.join(' ')).toContain('Vorsteuer in Kz 61 steht ohne volle Euro')
    expect(elster(tiny)).toContainEqual({ kz: '61', text: '0,01' })
    expect(elster(tiny).some((x) => x.kz === '89')).toBe(false)
    expect(report(0.19).notes.join(' ')).not.toContain('Vorsteuer in Kz 61 steht ohne volle Euro')
  }
})

it('meldet innergemeinschaftliche Erwerbe zu 19 % in Kz 89 und zu 7 % in Kz 93', () => {
  const s = book([
    at('2026-06-01', '1404', '3804', 19),
    at('2026-06-02', '5430', '3809', 7),
    at('2026-06-03', '5435', '3809', 38),
  ])
  const r = vatReturn(s, '2026-06')
  expect(r.blocked).toEqual([])
  expect(r.values).toEqual({ '89': 30000, '93': 10000, '61': 1900, '83': 4500 })
  expect(r.lines.find((l) => l.line === 26)?.tax?.cents).toBe(700)
  expect(sources(s, '2026-06', '93').map((e) => e.debit)).toEqual(['5430'])
  expect(sources(s, '2026-06', '89').map((e) => e.debit)).toEqual(['1404', '5435'])
  const open = vatReturn(book([at('2026-06-02', '5400', '3809', 7)]), '2026-06')
  expect(open.blocked.join()).toMatch(/Kz 93/)
})

it('verlangt vom Kleinunternehmer nur bei § 13b- oder Erwerbsteuer eine Voranmeldung', () => {
  const s = run(book([at('2026-02-02', '1800', '4400', 500)]), { type: 'smallBusiness', enabled: true })
  const r = vatReturn(s, '2026-02')
  expect(r.required).toBe(false)
  expect(r.deadline).toBeUndefined()
  expect(r.values).toEqual({ '48': 50000, '83': 0 })
  expect(r.notes.join()).toMatch(/§ 19 UStG/)
  expect(sources(s, '2026-02', '48')).toHaveLength(1)
  const rc = run(book([at('2026-02-02', '1800', '4400', 500), at('2026-02-03', '1407', '3837', 19)]), {
    type: 'smallBusiness',
    enabled: true,
  })
  const owed = vatReturn(rc, '2026-02')
  expect(owed.required).toBe(true)
  expect(owed.due).toBe(1900)
  expect(owed.values['67']).toBeUndefined()
  expect(owed.deadline?.date).toBe('2026-03-10')
  expect(owed.blocked).toEqual([])
})

it('rechnet Quartale und die Frist mit Dauerfristverlängerung', () => {
  const s = run(book([at('2026-02-02', '1800', '4400', 100), at('2026-02-02', '1800', '3806', 19)]), {
    type: 'vatSettings',
    payload: quarterly,
  })
  expect(periods(s).map((p) => p.key)).toEqual(['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4'])
  const q1 = vatReturn(s, '2026-Q1')
  expect(q1.period).toMatchObject({ from: '2026-01-01', to: '2026-03-31', label: '1. Quartal 2026' })
  expect(q1.values['81']).toBe(10000)
  expect(q1.deadline?.date).toBe('2026-04-10')
  const dfv = run(s, { type: 'vatSettings', payload: { ...quarterly, extension: true } })
  expect(vatReturn(dfv, '2026-Q1').deadline).toEqual({
    date: '2026-05-11',
    paragraph:
      '§ 18 Abs. 1 UStG · § 46 UStDV (Dauerfristverlängerung) · § 108 Abs. 3 AO (Wochenende/Feiertag)',
  })
  expect(() => vatReturn(s, '2026-13')).toThrow(/außerhalb/)
  expect(() => vatReturn(s, '2025-Q1')).toThrow(/außerhalb/)
  // Frist auf Übersicht und Aufgaben folgt der Einstellung
  const next = deadlines(dfv, '2026-05-20').filter((f) => (f as { art?: string }).art === 'ustva')
  expect(next.map((f) => f.titel + ' ' + f.frist)).toEqual(['UStVA für 2. Quartal 2026 2026-08-10'])
  expect(
    deadlines(s, '2026-04-05').filter((f) => (f as { art?: string }).art === 'ustva')[0].frist
  ).toBe('2026-04-10')
})

it('zieht die Sondervorauszahlung nur im Dezember ab (§ 47 UStDV, Kz 39)', () => {
  const s = run(book([at('2026-12-01', '1800', '4400', 1000), at('2026-12-01', '1800', '3806', 190)]), {
    type: 'vatSettings',
    payload: { period: 'month', extension: true, special: 5000, cash: false },
  })
  const dec = vatReturn(s, '2026-12')
  expect(dec.special).toBe(5000)
  expect(dec.values).toMatchObject({ '39': 5000, '83': 14000 })
  expect(dec.deadline?.date).toBe('2027-02-10')
  expect(vatReturn(s, '2026-11').special).toBe(0)
  expect(() =>
    run(s, { type: 'vatSettings', payload: { ...quarterly, extension: true, special: 5000 } })
  ).toThrow(/§ 47 UStDV/)
  // Die Sondervorauszahlung wird für das Folgejahr nicht vorgetragen.
  expect(nextYear(s, 'Ada').business?.vat).toEqual({ period: 'month', extension: true, cash: false })
})

it('sperrt bei Ist-Versteuerung über Forderungen gebuchte Rechnungen', () => {
  const rows = [at('2026-07-01', '1200', '4400', 100), at('2026-07-01', '1200', '3806', 19)]
  expect(vatReturn(book(rows), '2026-07').blocked).toEqual([])
  const ist = run(book(rows), {
    type: 'vatSettings',
    payload: { ...quarterly, period: 'month', cash: true },
  })
  expect(vatReturn(ist, '2026-07').blocked.join()).toMatch(/Ist-Versteuerung/)
  // Übernommene V2-Stammdaten gelten, solange in V3 nichts eingestellt ist.
  const v2 = schema.parse({
    ...book(rows),
    original: { firm: { versteuerungsart: 'ist' }, closing: {} },
  })
  expect(vatReturn(v2, '2026-07').settings.cash).toBe(true)
})

it('hält eine übermittelte Voranmeldung mit ihren Werten fest', () => {
  const s = book([at('2026-03-02', '1800', '4400', 1000), at('2026-03-02', '1800', '3806', 190)])
  const file = { type: 'fileVat', period: '2026-03', date: '2026-04-08', confirm: true } as const
  expect(() => run(s, file, { ...owner, role: 'approve' })).toThrow(/Berechtigung/)
  const filed = run(s, file)
  expect(filed.business?.filings).toMatchObject([
    { period: '2026-03', date: '2026-04-08', by: 'Ada', values: { '81': 100000, '83': 19000 } },
  ])
  expect(filed.log.at(-1)?.action).toBe('Voranmeldung März 2026 übermittelt')
  expect(() => run(filed, file)).toThrow(/bereits/)
  const changed = post(
    filed,
    at('2026-03-20', '1800', '4400', 100),
    at('2026-03-20', '1800', '3806', 19)
  )
  const again = run(changed, file)
  expect(again.business?.filings?.at(-1)).toMatchObject({ corrected: true, values: { '83': 20900 } })
  expect(() => run(s, { ...file, date: '2026-02-28' })).toThrow(/Übermittlungsdatum/)
  expect(() => run(s, { ...file, date: '2999-01-01' })).toThrow(/Übermittlungsdatum/)
  const blocked = book([at('2026-03-02', '1800', '4000', 1190)])
  expect(() => run(blocked, file)).toThrow(/gesperrt/)
  // Erfasste Zeiträume erscheinen nicht mehr als nächste Frist.
  const monthly = run(filed, { type: 'vatSettings', payload: { ...quarterly, period: 'month' } })
  expect(
    deadlines(monthly, '2026-04-02').filter((f) => (f as { art?: string }).art === 'ustva')[0].titel
  ).toBe('UStVA für April 2026')
  expect(today() >= '2026-01-01').toBe(true)
})

it('erzeugt eine PDF-Zusammenfassung', async () => {
  const fonts = ['Regular', 'Bold'].map(
    (k) => new Uint8Array(readFileSync('apps/web/fonts/LiberationSans-' + k + '.ttf'))
  )
  const s = book([at('2026-03-02', '1800', '4400', 1000), at('2026-03-02', '1800', '3806', 190)])
  const pdf = await vatPDF(s.company, vatReturn(s, '2026-03'), fonts)
  expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-')
  await expect(
    vatPDF(s.company, vatReturn(book([at('2026-03-02', '1800', '4000', 1)]), '2026-03'), fonts)
  ).rejects.toThrow(/gesperrt/)
})

it('hält den Drittlandsanteil der § 13b-Leistungen mit der Abgabe fest', () => {
  const s = book([at('2026-05-04', '1407', '3837', 19)])
  const filed = run(s, {
    type: 'fileVat',
    period: '2026-05',
    date: '2026-06-02',
    drittland: 10000,
    confirm: true,
  })
  expect(filed.business?.filings?.[0]).toMatchObject({
    drittland: 10000,
    values: { '84': 10000, '85': 1900, '67': 1900, '83': 0 },
  })
})
