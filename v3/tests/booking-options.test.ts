import { it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { contextStore, serverConfig } from '../apps/server/config.ts'
import { createServer } from '../apps/server/server.ts'
import { sqlite } from '../packages/database/server.ts'
import { empty } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { archiveWorkspace, fileView } from '../packages/accounting/year-files.ts'
import { dateFormats } from '../packages/accounting/preferences.ts'
import legacy from '../packages/fachlogik/index.cjs'

const require = createRequire(import.meta.url)
const utils = require('../packages/fachlogik/booking-utils.js')
const journal = require('../packages/fachlogik/journalexport.js')
const gdpdu = require('../packages/fachlogik/gdpdu.js')
const reports = require('../packages/fachlogik/booking-reports.js')
const dates = require('../packages/fachlogik/date-ui.js')
const row = {
  datum: '2025-01-31',
  soll: '6310',
  haben: '1800',
  betrag: 12.34,
  text: 'Straße Büro',
  belegnummer: '0017001',
  belegposition: '007',
}
const period = { gjVon: '2024-07-01', gjBis: '2025-06-30', stichtag: '2025-06-30' }
const fixture = { ...period, buchungen: [row] }
const secret = () => randomBytes(32).toString('hex')
const owner = { name: 'Eva', role: 'owner', tenant: 't', token: secret() } as const

it('liest die Konfiguration in der Reihenfolge Datei, Umgebung, Kommandozeile und trennt Navigationsdaten', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ob-conf-'))
  try {
    writeFileSync(
      join(dir, 'app.conf'),
      '# Konfiguration\nserver { port=3344 } features.receipt-position=true // abhängig\n display.date-format="dd/MM/yyyy"'
    )
    const config = serverConfig(
      ['--config', 'app.conf', '--set', 'server.port=3305'],
      { PORT: '3311' },
      dir
    )
    expect(config.port).toBe(3305)
    expect(config.options.dateFormat).toBe('dd/MM/yyyy')
    expect(config.options.features['receipt-position']).toBe(false)
    for (const option of [
      'api.enabled=true',
      'server.port=100000',
      'features.unknown=false',
      'features.booking-search=1',
      'display.date-format="??"',
      'booking-search.max-results=0',
      'features {',
    ]) {
      expect(() => serverConfig(['--set', option], {}, dir)).toThrow()
    }
    const context = { mandantId: 'm', abschlussId: 'j', view: 'buchhaltung' }
    contextStore(dir, owner.token, 't').write(context)
    expect(contextStore(dir, owner.token, 't').read()).toEqual(context)
    expect(contextStore(dir, owner.token, 'other').read()).toBeUndefined()
    expect(contextStore(dir, secret(), 't').read()).toBeUndefined()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('erhält eigene Klassifikationen bei Kollisionen und isoliert Aliase', () => {
  const own = {
    ...legacy.accounts.kontoFinden('6310'),
    nr: '1800',
    name: 'Eigener Aufwand',
    vorlage: '6310',
  }
  const a = legacy.accounts.kontoFinderMit([own], { '1800': 'Büro' })
  expect(a('1800')).toMatchObject({ name: 'Büro', seite: own.seite, rahmenKonflikt: true })
  expect(legacy.accounts.kontoFinderMit([])('1800')?.seite).not.toBe(own.seite)
})
it('findet die neuesten Treffer, kopiert einen Entwurf ohne Identität und begrenzt den Tag', () => {
  const book = [row, { ...row, datum: '2025-02-02' }, { ...row, datum: '2024-07-31' }]
  expect(utils.search(book, 'BURO strass', 2)).toEqual(book.slice(0, 2))
  expect(
    utils.copyDraft(
      { ...period, buchungen: book, letztesErfassungsdatum: '2025-02-01' },
      { ...row, id: 'x', fest: true, hash: 'abc' }
    )
  ).toEqual({ ...row, datum: '2025-02-28', belegnummer: '', belegposition: '' })
  expect(() => utils.copyDate({ ...period, gjVon: '2025-03-01' }, row)).toThrow()
  expect(utils.decode(Uint8Array.from([0x80, 0xe4]), 'auto').text).toBe('€ä')
  expect(utils.decode(Uint8Array.from([254, 255, 0, 196]), 'auto').text).toBe('Ä')
  expect(utils.decode(new TextEncoder().encode('Büro'), 'auto').text).toBe('Büro')
  expect(() => utils.digits('1A')).toThrow()
})
it('behält bei allen Datumsformaten den Kalendertag', () => {
  try {
    for (const format of dateFormats) {
      dates.configure(format)
      expect(dates.parse(dates.format('2024-02-29'))).toBe('2024-02-29')
      expect(dates.parse(dates.format('2025-02-29'))).toBeNull()
    }
  } finally {
    dates.configure('dd.MM.yyyy')
  }
})
it.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])(
  'exportiert die Kombination Nummer %s und Position %s als DATEV, GDPdU, CSV, JSON und PDF',
  async (n, p) => {
    const o = legacy.receipts.fromFeatures({ 'receipt-number': n, 'receipt-position': p })
    const txt = legacy.datev.erzeuge(fixture, {}, o)
    expect(txt.includes('0017001')).toBe(n)
    expect(txt.includes('007. Straße')).toBe(n && p)
    const expected = legacy.receipts.project(row, o)
    expect(legacy.datev.parse(txt, o).buchungen?.[0]).toEqual(expected)
    expect(
      legacy.datev.parse(txt, { receiptNumber: false, receiptPosition: false }).buchungen?.[0].text
    ).toBe((n && p ? '007. ' : '') + row.text)
    expect(JSON.parse(journal.json(fixture, o)).buchungen[0]).toEqual({
      ...expected,
      festgeschrieben: false,
    })
    const csv = journal.csv(fixture, o),
      audit = gdpdu.erzeuge(fixture, {}, o)
    for (const text of [csv, audit.csv]) {
      expect(text.includes('0017001')).toBe(n)
      expect(text.includes(';007')).toBe(n && p)
    }
    expect(audit.indexXml.includes('Belegnummer')).toBe(n)
    expect(audit.indexXml.includes('Belegposition')).toBe(n && p)
    for (const kind of ['journal', 'accounts']) {
      const options = {
        kind,
        scope: 'all',
        orientation: 'landscape',
        from: period.gjVon,
        to: period.gjBis,
        ...o,
      }
      const doc = await PDFDocument.load(
        reports.generate({ buchungen: Array(80).fill(row) }, { name: 'Test GmbH' }, options)
      )
      expect(doc.getPageCount()).toBeGreaterThan(1)
      expect(reports.groups(fixture, options)[0].rows[0].cells).toContain(
        n ? (p ? '0017001 / 007' : '0017001') : row.text
      )
    }
    expect(row.belegnummer).toBe('0017001')
  }
)
it('prüft DATEV-Grenzen, überträgt die Belegangaben auch auf Steuerzeilen und erkennt Manipulationen', () => {
  const o = { receiptNumber: true, receiptPosition: true }
  const exportRow = (b: object) =>
    legacy.datev.erzeuge({ ...period, buchungen: [{ ...row, ...b }] }, {}, o)
  expect(() => exportRow({ text: 'x'.repeat(60) })).toThrow()
  expect(() => exportRow({ belegnummer: '1'.repeat(37) })).toThrow()
  expect(legacy.datev.parse(exportRow({}).replace('0017001', 'RG-3'), o)).toHaveProperty('fehler')
  const split = legacy.datev.parse(
    exportRow({ soll: '1800', haben: '4400', betrag: 119 }).replace(';4400;40;', ';4400;;'),
    o
  )
  expect(split.buchungen).toHaveLength(2)
  for (const b of split.buchungen!)
    expect(b).toMatchObject({ belegnummer: '0017001', belegposition: '007' })
  const first = { ...row, fest: true, id: '1', belegnummer: '', belegposition: '' }
  const sealed = [first, { ...row, fest: true, id: '2' }]
  legacy.audit.fortschreiben(sealed)
  expect(legacy.audit.pruefe(sealed).ok).toBe(true)
  sealed[1].belegposition = '8'
  expect(legacy.audit.pruefe(sealed).bruchId).toBe('2')
})
it('löscht nur offene Buchungen und erhält Stornoverweise bis zur letzten Gegenbuchung', () => {
  const fixed = { ...row, id: '1', fest: true, storniert: true },
    a = { ...row, stornoVon: '1' },
    b = { ...a }
  expect(utils.deleteBookings([fixed, a, b], [a]).bookings).toEqual([fixed, b])
  expect(utils.deleteBookings([fixed, a, b], [fixed, a, b]).bookings).toEqual([
    { ...fixed, storniert: false },
  ])
})
it('verhindert neue Buchungen außerhalb der Periode auch in unabhängigen Jahresakten', () => {
  const files = fileView(empty('Firma', 2025))
  const state = archiveWorkspace(files)
  const closing = { ...files.abschluesse[0], buchungen: [{ ...row, id: 'neu', datum: '2026-01-01' }] }
  expect(() =>
    change(state, { type: 'yearFile', op: 'save', mandant: 'standard', closing }, owner)
  ).toThrow(/Geschäftsjahr/)
})

it('begrenzt die externe API auf den freigegebenen Bestand und verwendet die V3-Revision', async () => {
  const token = secret(),
    db = sqlite(':memory:')
  await db.save('t', null, empty('Muster GmbH', 2025))
  const cfg = serverConfig(
    ['--set', 'api {enabled=true workspace=t} features {receipt-number=true receipt-position=true}'],
    { OPENBILANZ_API_TOKEN: token }
  )
  const app = await createServer(db, [owner], false, cfg)
  const get = (url: string, key = token) =>
    app.inject({ method: 'GET', url, headers: { authorization: 'Bearer ' + key } })
  const save = (payload: object) =>
    app.inject({
      method: 'POST',
      url: '/api/buchungen/upsert?jahr=2025',
      headers: { authorization: 'Bearer ' + token },
      payload,
    })
  try {
    const path = '/api/buchungen?jahr=2025'
    expect((await get(path, owner.token)).statusCode).toBe(401)
    expect((await get('/api/config', owner.token)).json()).toEqual(cfg.options)
    expect((await get('/api/config')).json()).toEqual(cfg.options)
    expect((await get('/api/state')).statusCode).toBe(401)
    expect((await get(path + '&mandant=fehlt')).statusCode).toBe(404)
    for (const delta of [
      { betrag: 1.123 },
      { soll: '000000' },
      { belegnummer: '4a' },
      { datum: '2024-12-31' },
    ])
      expect((await save({ ...row, ...delta })).statusCode).toBe(400)
    const first = await save(row)
    expect(first.statusCode, first.body).toBe(201)
    const second = await save({
      datum: row.datum,
      soll: row.soll,
      haben: row.haben,
      text: row.text,
      betrag: 25,
      belegposition: '',
    })
    expect(second.statusCode, second.body).toBe(200)
    const result = (await get(path)).json()
    expect(result.buchungen).toHaveLength(1)
    expect(result.buchungen[0]).toMatchObject({
      ...row,
      id: first.json().buchung.id,
      betrag: 25,
      belegposition: '',
    })
    const s = (await db.read('t'))!
    expect(s.entries[0].cents).toBe(2500)
    expect(s.log.at(-1)?.journal).toMatchObject([
      { mandant: 'standard', connected: true, before: { betrag: row.betrag }, after: { betrag: 25 } },
    ])
    expect(s.revision).toBe(2)
    const closing = fileView(s).abschluesse[0]
    const sealed = [{ ...result.buchungen[0], fest: true }]
    legacy.audit.fortschreiben(sealed)
    const fixed = change(
      s,
      { type: 'yearFile', op: 'save', mandant: 'standard', closing: { ...closing, buchungen: sealed } },
      owner
    )
    await db.save('t', s.revision, fixed)
    expect((await save(row)).statusCode).toBe(409)
  } finally {
    await app.close()
    await db.close()
  }
})

it('lässt deaktivierte Belegangaben intern unverändert und sperrt mehrdeutige Schlüssel', async () => {
  const token = secret(),
    db = sqlite(':memory:')
  const fixture = fileView(empty('Firma', 2025))
  const target = fixture.abschluesse[0]
  target.buchungen = [
    { ...row, id: '1' },
    { ...row, id: '2', text: 'Doppelt' },
    { ...row, id: '3', text: 'Doppelt' },
    { ...row, id: '4', text: 'Alte Konten', soll: 6310, haben: 1800 },
    { ...row, id: '5', text: 'Gesperrt', soll: 6310, haben: 1800, fest: true },
  ]
  await db.save('t', null, archiveWorkspace(fixture))
  const headers = { authorization: 'Bearer ' + token }
  const url = '/api/buchungen?jahr=2025'
  const off = await createServer(db, [owner], false)
  try {
    expect((await off.inject({ method: 'GET', url, headers })).statusCode).toBe(404)
  } finally {
    await off.close()
  }
  const cfg = serverConfig(['--set', 'api {enabled=true workspace=t}'], { OPENBILANZ_API_TOKEN: token })
  const app = await createServer(db, [owner], false, cfg)
  const save = (payload: object) =>
    app.inject({ method: 'POST', url: '/api/buchungen/upsert?jahr=2025', headers, payload })
  try {
    const result = await app.inject({ method: 'GET', url, headers })
    expect(result.json().buchungen[0]).not.toHaveProperty('belegnummer')
    expect((await save(row)).statusCode).toBe(400)
    const blank = { ...row, belegnummer: '', belegposition: '', betrag: 2.99 }
    expect((await save({ ...blank, text: 'Doppelt' })).statusCode).toBe(409)
    const updated = await save({ ...blank, text: 'Alte Konten' })
    expect(updated.statusCode).toBe(200)
    expect(updated.json().buchung.id).toBe('4')
    expect((await save({ ...blank, text: 'Gesperrt' })).statusCode).toBe(409)
    const ok = await save(blank)
    expect(ok.statusCode, ok.body).toBe(200)
    expect(ok.json().buchung).not.toHaveProperty('belegposition')
    const rows = fileView((await db.read('t'))!).abschluesse[0].buchungen as object[]
    expect(rows).toHaveLength(5)
    expect(rows[0]).toMatchObject({ ...row, betrag: 2.99 })
  } finally {
    await app.close()
    await db.close()
  }
})

it.each([
  ['monatlich', '2024-01-31', '2024-02-29'],
  ['quartalsweise', '2026-01-31', '2026-04-30'],
  ['jaehrlich', '2024-02-29', '2025-02-28'],
])('überspringt bei %s ab %s keinen kurzen Monat', (takt, letzteAusfuehrung, due) => {
  const templates = require('../packages/fachlogik/vorlagen.js')
  const template = { wiederkehrend: { takt, letzteAusfuehrung } }
  expect(templates.naechsteFaelligkeit(template)).toBe(due)
  expect(templates.istFaellig(template, due)).toBe(true)
})

it('unterdrückt Positionen bei ausgeschalteten Belegnummern auch bei direktem Export', () => {
  const options = { receiptNumber: false, receiptPosition: true }
  expect(journal.json(fixture, options)).not.toContain('belegposition')
  expect(journal.csv(fixture, options)).toEqual(journal.csv(fixture))
  expect(gdpdu.erzeuge(fixture, {}, options)).toEqual(gdpdu.erzeuge(fixture, {}))
})

it('unterscheidet beide Teilquartale und Teilmonate eines abweichenden Geschäftsjahres', () => {
  for (const step of [1, 3]) {
    const ranges = reports.periods('2024-02-15', '2025-02-14', step)
    expect(ranges).toHaveLength(12 / step + 1)
    expect(ranges[0]).toMatchObject({
      from: '2024-02-15',
      to: step === 1 ? '2024-02-29' : '2024-03-31',
    })
    expect(ranges.at(-1)).toMatchObject({
      from: step === 1 ? '2025-02-01' : '2025-01-01',
      to: '2025-02-14',
    })
  }
})

it('exportiert eigene Sachkonten nicht versehentlich als Personenkonten', () => {
  const b = { ...row, soll: '10001' }
  expect(() =>
    legacy.datev.erzeuge({ ...period, buchungen: [b] }, { eigeneKonten: [{ nr: b.soll }] })
  ).toThrow(/vierstellig/)
})

it('entfernt kein offenes Original einer festgeschriebenen Gegenbuchung', () => {
  const original = { ...row, id: '1' }
  const both = [original, { ...row, stornoVon: '1', fest: true }]
  expect(utils.deleteBookings(both, both).bookings).toEqual(both)
})
