import { it, expect } from 'vitest'
import {
  bankComparison,
  parseBank,
  parseBankFile,
  parseBankStatement,
} from '../packages/banking/index.ts'
import { change } from '../packages/core/index.ts'
import { empty } from '../packages/core/schema.ts'
import legacy from '../packages/fachlogik/index.cjs'

const csv = 'Datum;Text;Betrag;Referenz\r\n2026-03-16;Müller;-25,70;MÄ\r\n2026-03-16;Möller;-25,70;MÖ'
const owner = { tenant: 'bank', role: 'owner', name: 'Test' } as const

it('zeigt vor der Freigabe den tatsächlichen Zuwachs mit und ohne Zahlungsreferenz', () => {
  const [a, b] = parseBank(csv, 'csv')
  const noRef = { ...a, sourceId: undefined }
  const existing = [
    { ...a, id: 'vorher' },
    { ...noRef, id: 'zweite' },
  ]
  const payload = [
    { ...a, text: 'Früherer Umsatz' },
    b,
    { ...b, text: 'Zweite Zeile mit derselben Referenz' },
    noRef,
    noRef,
    { ...noRef, text: 'Anderer Text' },
    { ...a, incoming: true },
    { ...a, cents: 100 },
    { ...a, date: '2026-03-17' },
  ]
  const compare = bankComparison(existing)
  const plan = compare(payload)
  expect(plan).toEqual([
    'vorhanden',
    'neu',
    'wiederholt',
    'vorhanden',
    'neu',
    'neu',
    'neu',
    'neu',
    'neu',
  ])
  expect(compare(payload)).toEqual(plan)
  const initial = empty('Bank', 2026)
  initial.bank = existing
  const draft = change(initial, { type: 'bank', payload }, owner)
  const saved = change(draft, { type: 'approve', id: draft.drafts[0].id }, owner)
  const added = saved.bank.slice(existing.length).map(({ id: _id, ...rest }) => rest)
  expect(added).toEqual(payload.filter((_, i) => plan[i] === 'neu'))
  expect(bankComparison(saved.bank)(payload)).not.toContain('neu')
})

it('erhält unterschiedliche Windows-Referenzen bis zur Freigabe und erkennt den erneuten Import', () => {
  const { rows } = parseBankFile(Buffer.from(csv, 'latin1'), 'csv')
  expect(rows.map((r) => [r.text, r.sourceId])).toEqual([
    ['Müller', 'MÄ'],
    ['Möller', 'MÖ'],
  ])
  const draft = change(empty('Bank', 2026), { type: 'bank', payload: rows }, owner)
  const saved = change(draft, { type: 'approve', id: draft.drafts[0].id }, owner)
  expect(saved.bank.map((r) => [r.sourceId, r.cents])).toEqual([
    ['MÄ', 2570],
    ['MÖ', 2570],
  ])
  for (const bytes of [Buffer.from(csv), Buffer.from('\ufeff' + csv, 'utf16le')]) {
    const same = parseBankFile(bytes, 'csv', saved.bank)
    expect(same.rows).toEqual(rows)
    expect(same.conflict).toBeUndefined()
    const again = change(saved, { type: 'bank', payload: same.rows }, owner)
    expect(() => change(again, { type: 'approve', id: again.drafts[0].id }, owner)).toThrow(
      /bereits vorhanden/
    )
  }
})

it('lehnt widersprüchlich kodierte Dateien und beschädigte Bankentwürfe ab', () => {
  const bytes = Buffer.concat([Buffer.from('\ufeff'), Buffer.from(csv, 'latin1')])
  expect(() => parseBankFile(bytes, 'csv')).toThrow(/ungültige Zeichen/)
  expect(() => parseBankFile(Buffer.from(csv.replace('MÄ', 'M\ufffd')), 'csv')).toThrow(
    /Unlesbare Zeichen/
  )
  const [row] = parseBank(csv, 'csv')
  for (const damaged of [
    { ...row, sourceId: 'M\ufffd' },
    { ...row, text: 'M\ufffdller' },
  ]) {
    expect(() => change(empty('Bank', 2026), { type: 'bank', payload: [damaged] }, owner)).toThrow(
      /Unlesbare Zeichen/
    )
  }
})

it('warnt bei möglichen Alttreffern nur bei gleichem Tag, Richtung und Betrag', () => {
  const bytes = Buffer.from(csv)
  const row = { ...parseBankFile(bytes, 'csv').rows[0], id: 'vorher', sourceId: 'M\ufffd' }
  expect(parseBankFile(bytes, 'csv', [row]).conflict?.date).toBe('2026-03-16')
  for (const diff of [{ date: '2026-03-15' }, { incoming: true }, { cents: 2600 }]) {
    expect(parseBankFile(bytes, 'csv', [{ ...row, ...diff }]).conflict).toBeUndefined()
  }
})

it('liest den angegebenen XML-Zeichensatz und meldet unvereinbare Dateikennungen', () => {
  const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><Document>Müller</Document>'
  const utf8 = xml.replace('ISO-8859-1', 'UTF-8')
  for (const fmt of ['camt', 'ibkr'] as const) {
    const decode = (b: Buffer) => legacy.booking.decodeBank(b, fmt)
    expect(decode(Buffer.from(xml, 'latin1'))).toBe(xml)
    expect(decode(Buffer.from(utf8))).toBe(utf8)
    expect(() => decode(Buffer.from(utf8, 'latin1'))).toThrow(/XML-Zeichensatz/)
    expect(() => decode(Buffer.from('\ufeff' + xml))).toThrow(/Zeichensatz/)
    expect(() => decode(Buffer.from('<Document>Müller</Document>', 'latin1'))).toThrow(/UTF-8/)
    expect(() => decode(Buffer.from(xml.replace('ISO-8859-1', 'XYZ')))).toThrow(/XML-Zeichensatz/)
    const utf16 = '\ufeff' + xml.replace('ISO-8859-1', 'UTF-16')
    expect(decode(Buffer.from(utf16, 'utf16le'))).toBe(utf16.slice(1))
  }
})

it('Bankimport CSV überspringt 0,00-Zeilen und zählt sie statt abzubrechen', () => {
  const csv =
    'Datum;Text;Betrag;Referenz\n2026-01-01;Info;0,00;a\n2026-01-02;Miete;-100,00;b\n2026-01-03;Hinweis;-0;c'
  const result = parseBankStatement(csv, 'csv')
  expect(result.skipped).toBe(2)
  expect(result.rows).toHaveLength(1)
  expect(result.rows[0]).toMatchObject({ cents: 10000, incoming: false, sourceId: 'b' })
  expect(parseBank(csv, 'csv')).toHaveLength(1)
  expect(() => parseBank('Datum;Text;Betrag\n2026-01-01;Miete;-+12,55', 'csv')).toThrow(/Vorzeichen/)
  expect(() => parseBank('Datum;Text;Betrag\n2026-01-01;Info;0,00', 'csv')).toThrow(/0,00/)
})

it('weist bei verschobenen CSV-Spalten den gesamten Auszug vor der Nullbetragsprüfung zurück', () => {
  const head = 'Datum;Text;Betrag\n2026-03-01;Gebühr;-12,34\n'
  for (const row of ['Miete;123;-456,78', 'Miete;0;-456,78', 'Miete;-54,30;']) {
    expect(() => parseBank(head + '2026-03-02;' + row, 'csv'), row).toThrow(/Zeile 3.*Spalten/)
  }
  expect(() => parseBank('Datum;Text;Betrag;Referenz\n2026-03-01;Gebühr;-12,34', 'csv')).toThrow(
    /Zeile 2.*Spalten/
  )
})

it('liest zitierte CSV-Felder mit Semikolon, doppelten Anführungszeichen und leerer Referenz', () => {
  const csv = [
    '\ufeff"Datum";"Text";"Betrag";"Referenz"',
    '"2026-03-04";"Halle ""West""; März";"-1.234,56";"0001;A"',
    '2026-03-05;Gebühr;25,00;',
    '2026-03-06;Hinweis;"0,00";',
  ].join('\r\n')
  const { rows, skipped } = parseBankStatement(csv, 'csv')
  expect(skipped).toBe(1)
  expect(rows).toEqual([
    {
      date: '2026-03-04',
      text: 'Halle "West"; März',
      incoming: false,
      cents: 123456,
      sourceId: '0001;A',
    },
    { date: '2026-03-05', text: 'Gebühr', incoming: true, cents: 2500 },
  ])
})

it('verbindet bei fehlerhafter CSV-Zitierung keine Ziffern und verschiebt keine Felder', () => {
  for (const row of ['Miete";-18,30', '"Miete"x;-18,30', 'Miete;1"2"', 'Miete;"1"2', 'Miete;"0']) {
    expect(() => parseBank('Datum;Text;Betrag\n2026-03-04;' + row, 'csv'), row).toThrow(
      /Zeile 2.*Anführungszeichen/
    )
  }
  expect(() => parseBank('"Datum;Text";Betrag\n2026-03-04;Miete;-18,30', 'csv')).toThrow(/Kopfzeile/)
})

it('Bankimport MT940 überspringt 0,00-Umsätze und bucht zum Buchungsdatum', () => {
  const sta = [
    ':60F:C260301EUR10,00',
    ':61:2603020302C0,00NTRFNONREF',
    ':86:Info',
    ':61:2603050304D5,00NTRFNONREF',
    ':86:?20Gebühr',
    ':62F:C260331EUR5,00',
  ].join('\n')
  const result = parseBankStatement(sta, 'mt940')
  expect(result.skipped).toBe(1)
  expect(result.rows).toEqual([{ date: '2026-03-04', text: 'Gebühr', cents: 500, incoming: false }])
})

it('trennt verschiedene MT940-Konten und erlaubt mehrere Auszüge desselben Kontos', () => {
  const first = ':20:001\n:25:DE000001\n:61:260305D5,00NTRF\n-\n'
  const next = ':20:002\n:25:DE000001\n:61:260405D4,00NTRF\n-'
  expect(parseBank(first + next, 'mt940')).toHaveLength(2)
  expect(() => parseBank(first + next.replace('DE000001', 'DE000002'), 'mt940')).toThrow(
    /je Konto getrennt/
  )
})

it('weist bei einem fehlerhaften MT940-Umsatz den ganzen Auszug zurück', () => {
  for (const invalid of [
    '2602290301C99,00NTRF',
    '2503010229D9,50NTRF',
    '2603050304C12e3NTRF',
    '260305D1,2AZ',
    '260305D1.20NTRF',
    '260305C12,345NTRF',
  ]) {
    expect(() => parseBank(':61:260305D5,00NTRF\n:61:' + invalid, 'mt940'), invalid).toThrow(/MT940/)
  }
  const rows = parseBank(
    ':61:2403010229C7,40NTRF\n:61:2601021231RD10,00S103ABC\n:61:2512310102D5,00FMSC',
    'mt940'
  )
  expect(rows).toMatchObject([
    { date: '2024-02-29', cents: 740, incoming: true },
    { date: '2025-12-31', cents: 1000, incoming: true },
    { date: '2026-01-02', cents: 500, incoming: false },
  ])
})
