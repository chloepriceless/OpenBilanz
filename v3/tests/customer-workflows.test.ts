import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { checkDatabaseTarget, serverConfig } from '../apps/server/config.ts'
import { createServer } from '../apps/server/server.ts'
import { datevBatch } from '../packages/accounting/datev.ts'
import { fileView } from '../packages/accounting/year-files.ts'
import { change } from '../packages/core/index.ts'
import { empty } from '../packages/core/schema.ts'
import { sqlite } from '../packages/database/server.ts'
import legacy from '../packages/fachlogik/index.cjs'
import { advisorZip } from '../packages/reporting/advisor.ts'
import { auditZip } from '../packages/reporting/audit.ts'

const utils = createRequire(import.meta.url)('../packages/fachlogik/booking-utils.js')
const imports = createRequire(import.meta.url)('../packages/fachlogik/import-protokoll.js')
const owner = { tenant: 'demo', role: 'owner', token: randomUUID(), name: 'Test' } as const
const row = {
  datum: '2025-03-03',
  soll: '1800',
  haben: '4400',
  betrag: 119,
  text: 'Fahrt München',
  belegnummer: '0010074538',
  belegposition: '00577',
}
const opts = { receiptNumber: true, receiptPosition: true }
const batch = legacy.datev
  .erzeuge(
    {
      gjVon: '2025-01-01',
      gjBis: '2025-12-31',
      buchungen: [row],
    },
    {},
    opts
  )
  .replace('BU-Schluessel', 'BU-Schlüssel')
  .replace(';4400;40;', ';4400;"0040";')

it('verhindert einen unbemerkten Wechsel der Datenbank durch die Verwaltung', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ob-pfade-'))
  try {
    mkdirSync(join(dir, 'config'))
    const path = join(dir, 'config/openbilanz.conf')
    expect(() => checkDatabaseTarget({}, dir)).not.toThrow()
    writeFileSync(path, 'storage.data-directory="."')
    expect(() => checkDatabaseTarget({}, dir)).not.toThrow()
    for (const setting of [
      'storage.database="vormals.sqlite"',
      'storage.data-directory="Daten Büro"',
    ]) {
      writeFileSync(path, setting)
      expect(() => checkDatabaseTarget({}, dir)).toThrow(/OB_DB/)
      const target = serverConfig([], {}, dir).database
      expect(() => checkDatabaseTarget({ OB_DB: target }, dir)).not.toThrow()
      expect(() => checkDatabaseTarget({ DATABASE_URL: 'postgres://host/db' }, dir)).not.toThrow()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('erkennt beim DATEV-Nachimport 6 vorhandene und 9 neue Belegpositionen', () => {
  const rows = Array.from({ length: 110 }, (_, i) => ({
    ...row,
    belegposition: String(i + 1).padStart(3, '0'),
  }))
  const stored = rows.slice(0, 101)
  expect(imports.dubletten('datev', rows.slice(95), stored)).toEqual([
    ...Array(6).fill(true),
    ...Array(9).fill(false),
  ])
  expect(
    imports.dubletten('datev', [{ ...row, belegnummer: '007', belegposition: '005' }], stored)
  ).toEqual([false])
  for (const partial of [
    { ...row, belegposition: '' },
    { ...row, belegnummer: '' },
  ]) {
    expect(imports.dubletten('datev', [partial], stored)).toEqual([true])
    expect(imports.dubletten('datev', [rows[109]], [partial])).toEqual([true])
  }
  expect(imports.dubletten('datev', [row], [{ ...row, storniert: true }])).toEqual([false])
  const bank = { datum: row.datum, betrag: 20, eingang: true, partner: 'Werft' }
  expect(imports.dubletten('bank', [bank], [{ importFp: imports.bankFingerabdruck(bank) }])).toEqual([
    true,
  ])
})

it('erkennt versehentliche Escape-Sequenzen in Windows-Pfaden', () => {
  const config = (path: string) => serverConfig(['--set', 'storage.database="' + path + '"']).database
  expect(config('C:/Daten/Firma.sqlite')).toBe('C:/Daten/Firma.sqlite')
  expect(config('C:\\\\Daten\\\\Firma.sqlite')).toBe('C:\\Daten\\Firma.sqlite')
  expect(config('C:/M\\u00fcnchen.sqlite')).toBe('C:/München.sqlite')
  for (const path of ['C:\\Users\\Daten.sqlite', 'C:\\temp\\neue.db'])
    expect(() => config(path)).toThrow(/Rückstrichen/)
})

it('erhält BU 40 in UTF-8, ANSI und UTF-16 und erkennt beide Soll-Haben-Kopfzeilen', () => {
  const header = batch.slice(1)
  for (const bytes of [
    Buffer.from(batch),
    Buffer.from(header),
    Buffer.from(header, 'latin1'),
    Buffer.from(batch, 'utf16le'),
    Buffer.from(batch, 'utf16le').swap16(),
    Buffer.from(batch.replace('Soll/Haben-Kennzeichen', 'Soll-/Haben-Kennzeichen')),
  ]) {
    expect(legacy.datev.parse(utils.decode(bytes, 'auto').text, opts).buchungen).toEqual([row])
  }
})

it('stoppt beschädigte DATEV-Stapel vor einer falschen Steueraufteilung', () => {
  expect(() => utils.decode(Buffer.from(batch), 'windows-1252')).toThrow(/Zeichensatz/)
  expect(() => utils.decode(Buffer.from(batch, 'utf16le'), 'utf-8')).toThrow(/Zeichensatz/)
  const mixed = Buffer.concat([
    Buffer.from(batch.split('München')[0]),
    Buffer.from('München', 'latin1'),
    Buffer.from(batch.split('München')[1]),
  ])
  expect(() => utils.decode(mixed, 'auto')).toThrow(/ungültige Zeichen/)
  for (const source of [
    utils.decode(mixed.subarray(3), 'auto').text,
    utils.decode(Buffer.from(batch.slice(1)), 'windows-1252').text,
    batch.replace('Belegfeld 2', 'BU-Schluessel'),
    ...['', 'BU‑Schlüssel', 'BU–Schlüssel', 'BU / Schlüssel', 'BU_Schluessel', 'unbekannt'].map((key) =>
      batch.replace('BU-Schlüssel', key)
    ),
  ]) {
    const read = legacy.datev.parse(source, opts)
    expect(read.fehler).toMatch(/BU-Schlüssel/)
    expect(read.buchungen).toBeUndefined()
  }
})

it('erhält natürliche Nummern am Textanfang im DATEV-Monatsstapel und im Kanzleipaket', async () => {
  const s = empty('Nord GmbH', 2025)
  const closing = fileView(s).abschluesse[0]
  closing.buchungen = [
    { ...row, id: 'eins', belegposition: '', text: '1. Rate' },
    { ...row, id: 'zwei', belegposition: '0001', text: '1. Rate' },
  ]
  const stored = change(s, { type: 'yearFile', op: 'save', mandant: 'standard', closing }, owner)
  const packet = unzipSync(
    await advisorZip(stored, 3, { datev: { advisor: '12345', client: '123' }, receipts: opts })
  )
  const csv = datevBatch(stored, 3, '12345', '123', opts)
  const rows = (text: string) => text.split('\r\n').slice(1)
  expect(rows(strFromU8(packet['EXTF_2025-03.csv']))).toEqual(rows(csv))
  expect(csv).toContain(';"1. Rate"\r\n')
  expect(csv).toContain(';"0001. 1. Rate"\r\n')
  expect(strFromU8(packet['Journal.csv'])).toContain('1. Rate')
})

it('warnt vor nicht exportierbaren Belegangaben und erhält die internen Werte', () => {
  const limit = { ...row, belegnummer: '0'.repeat(36), text: 'a'.repeat(53) }
  const longNumber = { ...limit, belegnummer: '0'.repeat(37) }
  const longText = { ...limit, text: 'a'.repeat(54) }
  const warning = legacy.datev.belegHinweis
  expect(warning(limit, opts)).toBe('')
  expect(warning(longNumber, opts)).toMatch(/36 Ziffern/)
  expect(warning(longText, opts)).toMatch(/60 Zeichen/)
  expect(warning(longText, { ...opts, receiptPosition: false })).toBe('')
  expect(warning(longNumber, { ...opts, receiptNumber: false })).toBe('')
  const a = { gjVon: '2025-01-01', gjBis: '2025-12-31' }
  for (const b of [longNumber, longText])
    expect(() => legacy.datev.erzeuge({ ...a, buchungen: [b] }, {}, opts)).toThrow(warning(b, opts))
  const output = legacy.datev.erzeuge({ ...a, buchungen: [limit] }, {}, opts)
  expect(legacy.datev.parse(output, opts).buchungen).toEqual([limit])
})

it('ignoriert beim Wiederholungsvergleich nur den DATEV-Erstellungszeitpunkt', () => {
  const altered = batch.replace(/;[0-9]{17};/, ';20260331011234000;')
  const compare = legacy.datev.vergleichsinhalt
  expect(compare(altered)).toBe(compare(batch))
  for (const changed of [
    altered.replace('119,00', '121,00'),
    altered.replace('4400', '4410'),
    altered.replace('0010074538', '0010074539'),
    altered.replace('Fahrt', 'Ticket'),
  ])
    expect(compare(changed)).not.toBe(compare(batch))
})

it.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])(
  'beachtet Belegnummer %s und Belegposition %s in Monatsstapel und Kanzleipaket',
  async (receiptNumber, receiptPosition) => {
    const config = { receiptNumber, receiptPosition }
    const s = empty('Nord GmbH', 2025)
    const closing = fileView(s).abschluesse[0]
    closing.buchungen = [{ ...row, id: 'eins' }]
    const stored = change(s, { type: 'yearFile', op: 'save', mandant: 'standard', closing }, owner)
    const packet = unzipSync(
      await advisorZip(stored, 3, { datev: { advisor: '12345', client: '123' }, receipts: config })
    )
    for (const text of [
      datevBatch(stored, 3, '12345', '123', config),
      strFromU8(packet['Journal.csv']),
      strFromU8(packet['EXTF_2025-03.csv']),
    ]) {
      expect(text.includes(row.belegnummer)).toBe(receiptNumber)
      expect(text.includes(row.belegposition)).toBe(receiptNumber && receiptPosition)
    }
    const proof = strFromU8(unzipSync(await auditZip(stored))['Journal.csv'])
    expect(proof).toContain(row.belegnummer)
    expect(proof).toContain(row.belegposition)
    expect(datevBatch(stored, 3, '12345', '123')).not.toContain(row.belegnummer)
  }
)

it('schützt gleichlautende Belegpositionen auf Wunsch vor dem Überschreiben', async () => {
  const token = randomUUID(),
    db = sqlite(':memory:')
  await db.save('demo', null, empty('Muster GmbH', 2025))
  const cfg = serverConfig(
    ['--set', 'api {enabled=true workspace=demo} features {receipt-number=true receipt-position=true}'],
    { OPENBILANZ_API_TOKEN: token }
  )
  const app = await createServer(db, [owner], false, cfg)
  const save = (payload: object, extra = '&nurAnlegen=true') =>
    app.inject({
      method: 'POST',
      url: '/api/buchungen/upsert?jahr=2025' + extra,
      headers: { authorization: 'Bearer ' + token },
      payload,
    })
  const second = { ...row, belegposition: '00578', betrag: 120 }
  try {
    expect((await save(row)).statusCode).toBe(201)
    expect((await save(second)).statusCode).toBe(409)
    expect((await save(second, '&nurAnlegen=tru')).statusCode).toBe(400)
    expect((await db.read('demo'))?.revision).toBe(1)
    expect((await db.read('demo'))?.entries[0].cents).toBe(11900)
    const update = await save(second, '')
    expect(update.statusCode).toBe(200)
    expect(update.json().warnungen.join(' ')).toMatch(/Belegangabe/)
    expect((await save({ ...second, text: second.text + ' 2' })).statusCode).toBe(201)
    expect((await db.read('demo'))?.entries).toHaveLength(2)
    const longNumber = '0'.repeat(37)
    const long = await save({ ...row, text: 'Interne Nummer', belegnummer: longNumber })
    expect(long.statusCode).toBe(201)
    expect(long.json().buchung.belegnummer).toBe(longNumber)
    expect(long.json().warnungen.join(' ')).toMatch(/36 Ziffern/)
  } finally {
    await app.close()
    await db.close()
  }
})
