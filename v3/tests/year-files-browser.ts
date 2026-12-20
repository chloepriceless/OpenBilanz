import { strFromU8, unzipSync } from 'fflate'
import { parse as parseCsv } from 'csv-parse/sync'
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib'
import { openV2 } from '../packages/database/v2.ts'
import { readFile, mkdir, writeFile, rm, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import legacy from '../packages/fachlogik/index.cjs'
import { fileView } from '../packages/accounting/year-files.ts'
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { auditZip } from '../packages/reporting/audit.ts'
import { change } from '../packages/core/index.ts'
import { receiptBytes } from './receipt.ts'
import { randomBytes } from 'node:crypto'
import { serverConfig } from '../apps/server/config.ts'
import { createServer } from '../apps/server/server.ts'
import { sqlite } from '../packages/database/server.ts'
import { empty } from '../packages/core/schema.ts'
const db = sqlite(':memory:')
const token = randomBytes(32).toString('hex')
const first = empty('Muster GmbH', 2026)
first.yearFiles = fileView(first)
Object.assign(first.yearFiles.unternehmen[0], {
  sitz: 'Berlin',
  registergericht: 'Amtsgericht Charlottenburg',
  geschaeftsfuehrer: ['Ada Beispiel', 'Max Muster'],
  eigeneVorlagen: [
    {
      name: 'Büromiete',
      text: 'Miete',
      soll: '6310',
      haben: '1800',
      betrag: 125.5,
      wiederkehrend: { takt: 'monatlich', letzteAusfuehrung: '2026-01-31' },
    },
    { name: 'Ohne Betrag', text: 'Manuell', soll: '6310', haben: '1800' },
  ],
  kunden: [
    {
      id: 'k1',
      name: 'Testkunde',
      strasse: 'Weg 1',
      plz: '12345',
      ort: 'Testort',
      email: 'kunde@example.org',
      land: 'DE',
    },
  ],
  rechnungsAngaben: {
    name: 'Testbetrieb',
    strasse: 'Weg 2',
    plz: '12345',
    ort: 'Testort',
    stNr: '123',
    land: 'DE',
    ansprechpartner: 'Ada',
    telefon: '030123',
    email: 'test@example.org',
    hrNummer: 'HRB 123',
    ustId: 'DE298765432',
    bank: { iban: 'DE89370400440532013000' },
  },
})
await db.save('files', null, first)
const prefsDir = await mkdtemp(join(tmpdir(), 'ob-settings-'))
const cfg = serverConfig(
  [
    '--set',
    'features { persistent-context=true booking-search=true booking-templates=true receipt-number=true receipt-position=true journal-print=true accounts-print=true } datev.import.encoding=auto',
  ],
  {},
  prefsDir
)
const app = await createServer(db, [{ name: 'Ada', role: 'owner', tenant: 'files', token }], true, cfg)
const base = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch()
const page = await browser.newPage({ locale: 'de-DE' })
page.setDefaultTimeout(6500)
await page.clock.install({ time: new Date('2026-12-16T12:00Z') })
await page.addInitScript(() => {
  Reflect.deleteProperty(window, 'showSaveFilePicker')
})
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e.stack?.slice(0, 320))
})
page.on('console', (e) => {
  if (e.type() === 'error') console.error(e.text().slice(0, 200))
})
let cancelCopy = false
page.on('dialog', async (d) => {
  if (cancelCopy && /kopierte Buchung|durch die Vorlage/.test(d.message())) return d.dismiss()
  if (d.type() === 'confirm') await d.accept()
  else await d.dismiss()
})
page.on('response', (r) => {
  if (r.status() >= 400) errors.push(String(r.status()) + ' ' + new URL(r.url()).pathname)
})
const click = async (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const nav = async (key: string) =>
  page.locator('#nav [data-sub="' + key + '"],#nav [data-view="' + key + '"]').click()
try {
  await page.goto(base + '/?server#token=' + token)
  await page.getByText('Muster GmbH', { exact: false }).first().waitFor()
  await click('Jahresakten')
  await click('Alle Jahresakten')
  await page.locator('#main h1').first().waitFor()
  const buttons = page.locator('#nav .nav-item')
  assert.equal(await buttons.count(), 20)
  for (const b of await buttons.all()) {
    const key = (await b.getAttribute('data-sub')) ?? (await b.getAttribute('data-view'))
    await nav(key!)
    await page
      .locator(
        '#nav [aria-current=page][data-sub="' +
          key +
          '"],#nav [aria-current=page][data-view="' +
          key +
          '"]'
      )
      .waitFor()
    assert.ok((await page.locator('#main').innerText()).length > 25, key!)
  }
  await page.keyboard.press('Control+k')
  await page.locator('#palQuery').fill('6310')
  await page.locator('#palErgebnisse').getByText(/6310/).first().waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#dialog').waitFor({ state: 'hidden' })
  await nav('buchhaltung')
  const field = (id: string) => page.locator('#' + id)
  const press = async (id: string) => field(id).click()
  const tab = async (k: string) => page.locator('[data-bereich=' + k + ']').click()
  const state = async () => (await db.read('files'))!
  const saved = async () => {
    const r = await page.waitForResponse((r) => r.url().endsWith('/actions'))
    assert.ok(r.ok(), await r.text().then((x) => x.slice(0, 160)))
  }
  const write = async (id: string) => {
    await Promise.all([saved(), press(id)])
  }
  await field('buDatum-de').fill('31.02.2026')
  await press('buAdd')
  assert.equal(await field('buDatum-de').getAttribute('aria-invalid'), 'true')
  await field('buDatum-de').fill('30.12.2026')
  const lastUse = async () =>
    (
      fileView(await state()).unternehmen[0].eigeneVorlagen as {
        wiederkehrend: { letzteAusfuehrung: string }
      }[]
    )[0].wiederkehrend.letzteAusfuehrung
  await field('buVorlage').selectOption({ label: 'Büromiete' })
  cancelCopy = true
  await field('buVorlage').selectOption({ label: 'Ohne Betrag' })
  cancelCopy = false
  assert.equal(await field('buVorlage').locator('option:checked').innerText(), 'Büromiete')
  assert.equal(await field('buText').inputValue(), 'Miete')
  assert.equal(await lastUse(), '2026-01-31')
  await field('buBelegNr').fill('00123')
  await field('buBelegPos').fill('07')
  await field('buBetrag').fill('125,50')
  await field('buText').fill('Miete')
  for (const [id, nr] of [
    ['buSoll', '6310'],
    ['buHaben', '1800'],
  ]) {
    await field(id).focus()
    await field(id).selectOption(nr)
  }
  await write('buAdd')
  assert.equal((await state()).entries[0].cents, 12550)
  assert.equal(await lastUse(), '2026-12-30')
  // Ein zweiter Bearbeiter speichert vor uns. Auch der lokale Adapter muss neu lesen.
  const concurrent = await state()
  const liveClosing = fileView(concurrent).abschluesse[0]
  ;(liveClosing.buchungen as { text: string }[])[0].text = 'Miete extern'
  await db.save(
    'files',
    concurrent.revision,
    change(
      concurrent,
      { type: 'yearFile', op: 'save', mandant: 'standard', closing: liveClosing },
      { name: 'Anderer Zugang', role: 'owner', tenant: 'files' }
    )
  )
  await page.locator('[data-bu-edit]').first().click()
  await field('bueText').fill('Miete lokal')
  await press('bueOk')
  await field('neuLaden').waitFor()
  assert.deepEqual(errors.splice(0), ['409 /api/actions'])
  assert.equal((await state()).entries[0].text, 'Miete extern')
  await press('neuLaden')
  await page.getByText('Miete extern', { exact: true }).first().waitFor()
  await page.locator('[data-bu-edit]').first().click()
  assert.equal(await field('bueText').inputValue(), 'Miete extern')
  await field('bueText').fill('Miete')
  assert.equal(await field('bueBelegNr').inputValue(), '00123')
  await field('bueBelegPos').fill('09')
  await field('bueBetrag').fill('129,50')
  await write('bueOk')
  assert.equal((await state()).entries[0].cents, 12950)
  assert.equal((await state()).entries[0].fileRow?.belegposition, '09')
  assert.equal((await state()).entries[0].date, '2026-12-30')
  await field('bookingSearch').fill('MI et')
  await field('buDatum-de').fill('16.12.2026')
  cancelCopy = true
  await page.locator('[data-copy]').first().click()
  assert.equal(await field('buDatum').inputValue(), '2026-12-16')
  assert.equal(await field('buText').inputValue(), '')
  cancelCopy = false
  await page.locator('[data-copy]').first().click()
  assert.equal(await field('buSoll').inputValue(), '6310')
  assert.equal(await field('buBelegNr').inputValue(), '')
  assert.equal((await state()).entries.length, 1)
  await tab('konten')
  await field('aliasNr').focus()
  await field('aliasNr').selectOption('6310')
  await field('aliasName').fill('Raumkosten')
  await write('aliasSave')
  await field('aliasNr').focus()
  await field('aliasNr').locator('option[value="6310"]').waitFor({ state: 'attached' })
  assert.match(await field('aliasNr').innerText(), /Raumkosten/)
  await tab('export')
  for (const [kind, period] of [
    ['journal', 'year'],
    ['accounts', 'year'],
    ['journal', 'month'],
    ['accounts', 'quarter'],
  ]) {
    await press(kind + 'Print')
    await press('bookingReportTab2')
    await press('bookingReportTab1')
    if (period !== 'year') {
      await page.locator('input[name="bookingReportPeriod"][value="' + period + '"]').check()
      if (period === 'month') await field('bookingReportMonth').selectOption({ label: 'Dezember 2026' })
      else await field('bookingReportQuarter').selectOption({ label: 'Q4 2026' })
    }
    const report = page.waitForEvent('download', { timeout: 5000 })
    await press('bookingReportGo')
    const download = await report
    const month = period === 'month' ? '12' : period === 'quarter' ? '10' : '01'
    assert.ok(download.suggestedFilename().endsWith('_2026-' + month + '-01_2026-12-31.pdf'))
    const bytes = await readFile(await download.path())
    assert.ok((await PDFDocument.load(bytes)).getPageCount() > 0)
    const pdfText = bytes
      .toString('latin1')
      .replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8)))
    assert.match(pdfText, /00123/)
    if (kind === 'accounts') assert.match(pdfText, /Raumkosten/)
  }
  await tab('konten')
  await field('ekNr').fill('9991')
  await field('ekName').fill('Eigenes Konto')
  await field('ekVorlage').selectOption('6310')
  await write('ekAdd')
  await tab('import')
  const batch = legacy.datev.erzeuge(
    {
      gjVon: '2026-01-01',
      gjBis: '2026-12-31',
      bezeichnung: 'Test',
      buchungen: [
        { datum: '2026-01-03', soll: '9991', haben: '1800', betrag: 5, text: 'DATEV-Beispiel' },
      ],
    },
    { datevBeraterNr: '12345', datevMandantNr: '123' }
  )
  const file = { name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from(batch, 'latin1') }
  await field('datevImpDatei').setInputFiles(file)
  await field('datevEncoding').selectOption('windows-1252')
  await page.locator('[data-import-discard=datevImp]').click()
  assert.equal(await field('datevImpVorschau').innerText(), '')
  assert.equal(await field('datevImpDatei').inputValue(), '')
  await field('datevImpDatei').setInputFiles(file)
  await write('dtvImpUebernehmen')
  assert.equal((await state()).entries.at(-1)?.debit, '9991')
  await tab('import')
  await field('datevImpDatei').setInputFiles(file)
  await page.getByText('bereits im Journal', { exact: true }).first().waitFor()
  const statement =
    '<Document><Ntry><Amt Ccy="EUR">123.45</Amt><CdtDbtInd>DBIT</CdtDbtInd>' +
    '<Sts><Cd>BOOK</Cd></Sts><BookgDt><DtTm>2026-03-05T00:15:00+01:00</DtTm></BookgDt>' +
    '<NtryDtls><TxDtls><RltdPties><Dbtr><Pty><Nm>Eigene Firma</Nm></Pty></Dbtr>' +
    '<Cdtr><Pty><Nm>Stadtwerke Nord</Nm></Pty></Cdtr></RltdPties></TxDtls></NtryDtls></Ntry></Document>'
  const camt = (xml: string) =>
    field('camtDatei').setInputFiles({
      name: 'Konto.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from(xml),
    })
  await camt(statement)
  await field('camtVorschau').getByText('Stadtwerke Nord', { exact: true }).waitFor()
  await field('camtVorschau').getByText('05.03.2026', { exact: true }).waitFor()
  await camt(statement.replace('BOOK', 'PDNG'))
  await field('camtVorschau')
    .getByText(/Nur gebuchte Umsätze/)
    .waitFor()
  assert.equal(await field('camtVorschau').locator('input:checked').count(), 0)
  await page.locator('[data-import-discard=camt]').click()
  const broker = (date: string, value: string) =>
    field('ibkrDatei').setInputFiles({
      name: 'Flex.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from(
        '<Flex><CashTransaction type="Dividends" currency="EUR" dateTime="' +
          date +
          '" amount="' +
          value +
          '"/></Flex>'
      ),
    })
  await broker('20260301;131235', '1234.5600')
  await field('ibkrVorschau').getByText('01.03.2026', { exact: true }).waitFor()
  await broker('2026-03-1;13:12:34', '20.00')
  await field('ibkrVorschau')
    .getByText(/Datum oder Uhrzeit/)
    .waitFor()
  await broker('20260618', '-10.075')
  await field('ibkrVorschau')
    .getByText(/Centgenauen EUR-Betrag/)
    .waitFor()
  assert.equal(await field('ibkrVorschau').locator('input:checked').count(), 0)
  await page.locator('[data-import-discard=ibkr]').click()
  await field('mt940Datei').setInputFiles({
    name: 'bank.sta',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      ':60F:C260301EUR200,00\n:61:2603030303D119,00NTRFNONREF\n:86:?20Buero\n:62F:C260331EUR81,00'
    ),
  })
  const bank = field('impBankkonto')
  const second = await bank.locator('option:not([value="1800"])').first().getAttribute('value')
  assert.ok(second)
  await bank.selectOption(second)
  await page.locator('.camtKonto').first().selectOption('6815')
  await page.locator('.camtSatz').first().selectOption('19')
  await write('camtUebernehmen')
  assert.deepEqual(
    (await state()).entries.slice(-2).map((e) => [e.debit, e.credit, e.cents]),
    [
      ['6815', second, 10000],
      ['1406', second, 1900],
    ]
  )
  const [net, part] = (await state()).entries.slice(-2)
  assert.deepEqual(net.split, { rate: 19, tax: 1900 })
  assert.equal(part.taxOf, net.id)
  await nav('rechnungen')
  await press('arNeu')
  await page.locator('[data-r=kundeId]').selectOption('k1')
  for (const k of ['datum', 'leistungsdatum'])
    await page.locator('[data-r=' + k + ']').fill('2026-12-01')
  await page.locator('[data-pf=bezeichnung]').fill('Montage')
  await page.locator('[data-pf=einheit]').selectOption('HUR')
  await page.locator('[data-pf=menge]').fill('1.125')
  await page.locator('[data-pf=einzelpreis]').fill('80')
  await page.locator('[data-pf=ustSatz]').fill('19')
  await write('arSenden')
  await page.locator('[data-ar-edit]').first().click()
  const download = async (id: string) => {
    const [d] = await Promise.all([page.waitForEvent('download'), press(id)])
    return readFile(await d.path())
  }
  const cii = (await download('arXmlCii')).toString()
  assert.match(cii, /CrossIndustryInvoice/)
  assert.match(
    cii,
    /<ram:Description>[^<]*Sitz: Berlin[^<]*Amtsgericht Charlottenburg[^<]*Ada Beispiel, Max Muster/
  )
  const ubl = (await download('arXml')).toString()
  assert.match(
    ubl,
    /<cbc:CompanyLegalForm>[^<]*Sitz: Berlin[^<]*Amtsgericht Charlottenburg[^<]*Ada Beispiel, Max Muster/
  )
  const hybrid = await download('arPdf')
  const pdf = await PDFDocument.load(hybrid)
  assert.ok(pdf.catalog.lookup(PDFName.of('Names'), PDFDict).has(PDFName.of('EmbeddedFiles')))
  assert.equal((await state()).invoices[0].cents, 10710)
  const issuedID = (await state()).invoices[0].id
  const issued = fileView(await state())
  await write('arStorno')
  assert.equal((await state()).invoices.length, 0)
  assert.equal((await state()).entries.at(-1)?.debit, '3806')
  const cancelled = unzipSync(await auditZip(await state()))
  const records = (name: string) =>
    parseCsv(strFromU8(cancelled[name + '.csv']), { columns: true, delimiter: ';' }) as Record<
      string,
      string
    >[]
  const [original, correction] = records('Rechnungen')
  assert.equal(original.RechnungID, issuedID)
  assert.ok(records('Aenderungen').filter((x) => x.ObjektID === issuedID).length >= 2)
  const variants = records('Rechnungsdateien')
  assert.equal(variants.length, 4)
  const xmlOf = (id: string, syntax: string) =>
    cancelled[variants.find((v) => v.RechnungID === id && v.Syntax === syntax)!.Datei]
  assert.equal(strFromU8(xmlOf(original.RechnungID, 'UBL')), ubl)
  assert.ok(strFromU8(cancelled['Belegverzeichnis.html']).includes('Jahresakte · UBL'))
  assert.equal(original.Belegart, 'Rechnung')
  assert.equal(correction.Belegart, 'Storno')
  assert.equal(correction.StornoVonNummer, original.Nummer)
  assert.equal(original.Stornonummer, correction.Nummer)
  assert.equal(original.Brutto, '107,10')
  const postings = records('Journal')
  for (const r of [original, correction]) {
    const linked = postings.filter((p) => p.RechnungID === r.RechnungID)
    assert.equal(linked.length, 2)
    assert.ok(linked.every((l) => l.BelegnummerRechnung === r.Nummer && l.Steuersatz === '19'))
    assert.ok(records('Positionen').some((p) => p.RechnungID === r.RechnungID && p.Netto === '90,00'))
  }
  await page.locator('[data-ar-edit]').first().click()
  const credit = await download('arXmlCii')
  assert.match(credit.toString(), />381</)
  assert.equal(strFromU8(xmlOf(correction.RechnungID, 'CII')), credit.toString())
  await nav('buchhaltung')
  for (const [name, buffer, expected] of [
    [
      'eingang.pdf',
      hybrid,
      [
        ['6300', '3300', 9000],
        ['1406', '3300', 1710],
      ],
    ],
    [
      'storno.xml',
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), credit]),
      [
        ['3300', '6300', 9000],
        ['3300', '1406', 1710],
      ],
    ],
  ] as const) {
    await tab('import')
    await field('erDatei').setInputFiles({
      name,
      buffer,
      mimeType: name.endsWith('pdf') ? 'application/pdf' : 'text/xml',
    })
    if (name === 'eingang.pdf') {
      await field('erLeistung').fill('2026-12-01')
      await field('erEingang').fill('2026-12-03')
    } else await field('erBerichtigung').fill('2026-12-16')
    await write('erUebernehmen')
    const after = await state()
    const bytes = receiptBytes(buffer)
    assert.equal(after.entries.at(-1)?.fileRow?.eRechnungHash, bytes.hash)
    const imports = fileView(after).abschluesse[0].importLog as {
      dateiHash: string
      dateiname: string
    }[]
    assert.equal(imports[0].dateiHash, bytes.hash)
    assert.equal(imports[0].dateiname, name)
    // Explicit, local copy only. Neither the XML nor the hybrid PDF may be re-encoded.
    const extra = change(
      after,
      {
        type: 'document',
        payload: {
          ...bytes,
          name,
          mime: name.endsWith('pdf') ? 'application/pdf' : 'application/xml',
          text: '',
        },
      },
      { tenant: 'files', role: 'owner', name: 'Buchhaltung' }
    )
    const documents = unzipSync(await auditZip(extra))
    assert.ok(Object.entries(documents).some(([p, b]) => p.startsWith('Belege/') && buffer.equals(b)))
    assert.ok(Buffer.from(documents['Importe.csv']).toString().includes(bytes.hash))
    assert.deepEqual(
      (await state()).entries.slice(-2).map((e) => [e.debit, e.credit, e.cents]),
      expected
    )
  }
  await nav('kapst')
  await field('ksBrutto').fill('1000')
  await field('ksDatum').fill('2026-03-16')
  assert.match(await field('ksErgebnis').innerText(), /736,25/)
  await field('ksBrutto').fill('1004')
  assert.match(await field('ksErgebnis').innerText(), /13,80/)
  await field('ksBrutto').fill('1000')
  await Promise.all([saved(), nav('ustva')])
  await field('ustVon').fill('2026-01-01')
  await field('ustBis').fill('2026-12-31')
  await field('ustSfMit').fill('321')
  assert.match(await field('ustvaErgebnis').innerText(), /321,00/)
  await nav('bwa')
  await field('bwaKommentar').fill('Entwicklung im Geschäftsjahr')
  await write('bwaKomSpeichern')
  await nav('anlagen')
  await field('anBez').fill('Büro')
  await field('anDatum').fill('2026-02-01')
  await field('anAK').fill('1200')
  await write('anAdd')
  await page.locator('[data-ansond]').first().click()
  await field('asAbDatum').fill('2026-08-03')
  await field('asAbErloes').fill('199')
  await write('asOk')
  const record = fileView(await state())
  assert.equal((record.unternehmen[0].anlagen as { abgangErloes: number }[])[0].abgangErloes, 199)
  assert.equal(record.abschluesse[0].bwaKommentar, 'Entwicklung im Geschäftsjahr')
  await nav('verfahrensdoku')
  await page.locator('[data-vd=verantwortlich]').fill('Testperson')
  await write('vdSpeichern')
  await page
    .locator('#main .dok')
    .getByText(/Testperson/)
    .first()
    .waitFor()
  assert.match(await page.locator('#main .dok').first().innerText(), /OB3-Sicherung/)
  await page.locator('[data-vd=verantwortlich]').fill('Vertretung')
  await write('vdSpeichern')
  const history = JSON.parse((await download('vdVerlauf')).toString())
  assert.equal(history.at(-1).before.verantwortlich, 'Testperson')
  assert.equal(history.at(-1).after.verantwortlich, 'Vertretung')
  assert.equal(history.at(-1).by, (await state()).log.at(-1)?.by)
  const separated = unzipSync(await auditZip(await state()))
  assert.ok(!Buffer.from(separated['Aenderungen.csv']).toString().includes('Vertretung'))
  await nav('start')
  await page.getByLabel('Abschluss für Änderungsnachweis').selectOption('JA-2026')
  const closingChanges = JSON.parse((await download('abschlussVerlauf')).toString())
  assert.ok(closingChanges.some((c: { area: string }) => c.area === 'Abschlussdaten'))
  assert.ok(closingChanges.every((c: { closing: string }) => c.closing === 'JA-2026'))
  assert.ok(!JSON.stringify(closingChanges).includes('Vertretung'))
  await nav('beschluesse')
  await field('bsTyp').selectOption('freitext')
  await field('bsFtTitel').fill('Testbeschluss')
  await field('bsFtText').fill('Beispiel für den Ausdruck.')
  await press('bsErzeugen')
  assert.match(await field('bsDok').innerText(), /Testbeschluss/)
  await nav('ebilanz')
  await page.getByText('Steuerliche Angaben zum Einzelabschluss', { exact: true }).click()
  assert.equal(await field('eb-openingEnd').count(), 0)
  await field('eb-business').fill('Test & Beratung')
  await field('eb-basis').selectOption('HAOE')
  assert.ok(await field('dlInstanz').isDisabled())
  await press('ebSave')
  await field('dlInstanz').waitFor()
  for (const edition of ['6.9', '6.10']) {
    await field('ebTaxonomie').selectOption(edition)
    const instance = (await download('dlInstanz')).toString()
    assert.match(instance, /xbrli:xbrl/)
    assert.ok(instance.includes('Test &amp; Beratung'))
    assert.ok(instance.includes('accountingStandard.accountingStandard.HAOE'))
    assert.ok(instance.includes(edition === '6.9' ? 'de-gaap-ci-2025-04-01' : 'de-gaap-ci-2026-04-01'))
    if (edition === '6.9')
      assert.match(instance, /transmissionNotYetPossible contextRef="D" xsi:nil="true"\/>/)
    else assert.ok(!instance.includes('transmissionNotYetPossible'))
    assert.ok(instance.includes('accountbalances.accountNumber'))
    assert.ok(instance.includes('Raumkosten'))
    if (process.env.ARELLE && (edition === '6.9' || process.env.ARELLE610)) {
      const start = Date.now()
      await press('valArelleBtn')
      await page
        .locator('#valErgebnis .arelle-log, #valErgebnis .m-fehler')
        .first()
        // Arelle starts a fresh Python worker and loads the taxonomy per edition.
        .waitFor({ timeout: 180_000 })
      assert.match(await field('valErgebnis').innerText(), /Strukturell gültig/)
      console.log('Arelle ' + edition + ' strukturell gültig nach ' + (Date.now() - start) + ' ms')
    }
  }
  await nav('start')
  await page.getByLabel('Abschluss für Änderungsnachweis').selectOption('JA-2026')
  const withTaxData = JSON.parse((await download('abschlussVerlauf')).toString())
  const savedTaxData = withTaxData.findLast(
    (c: { area: string; after?: { ebilanz?: unknown } }) =>
      c.area === 'Abschlussdaten' && c.after?.ebilanz
  )?.after.ebilanz
  assert.equal(savedTaxData?.business, 'Test & Beratung')
  assert.equal(savedTaxData?.basis, 'HAOE')
  assert.ok(!JSON.stringify(withTaxData).includes('Vertretung'))
  await nav('druck')
  const report = await PDFDocument.load(await download('btnVollPdf'))
  assert.ok(report.getForm().getFields().length >= 2)
  const zip = unzipSync(await download('btnStbPaket'))
  assert.match(new TextDecoder().decode(zip['journal.csv']), /Miete/)
  assert.match(new TextDecoder().decode(zip['datev-extf.csv']), /00123/)
  assert.match(new TextDecoder().decode(zip['journal.json']), /00123/)
  await nav('offenlegung')
  assert.match((await download('ofXbrl')).toString(), /xbrli:xbrl/)
  await nav('buchhaltung')
  await write('buFest')
  assert.ok(
    (await state()).entries.filter((e) => e.id === net.id || e.id === part.id).every((e) => e.locked)
  )
  await press('buPruef')
  await page.locator('#pruefErgebnis .box-gut').waitFor()
  await tab('export')
  assert.match((await download('journalCsv')).toString(), /Miete/)
  assert.match((await download('journalJson')).toString(), /Miete/)
  const indexDownload = page.waitForEvent('download', (d) => d.suggestedFilename() === 'index.xml')
  assert.match((await download('gdpduExport')).toString(), /Miete/)
  const xmlDescription = (await readFile(await (await indexDownload).path())).toString()
  assert.match(xmlDescription, /DataSet/)
  assert.match(xmlDescription, /Belegnummer/)
  assert.match(xmlDescription, /ERechnungSHA256/)
  assert.deepEqual(errors, [])
  const revision = (await state()).revision
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/navigation-context') && r.ok()),
    nav('editor'),
  ])
  await page.goto(base + '/?server#token=' + token)
  await page.locator('#main h1').first().waitFor()
  assert.equal(await field('abschlussWahl').inputValue(), 'JA-2026')
  assert.equal((await state()).revision, revision)
  await click('Zurück zu OpenBilanz 3')
  await page.getByRole('button', { name: 'Jahresakten', exact: true }).first().waitFor()
  await page.goto(base + '/')
  await click('V2-Datei öffnen')
  const pass = 'Test-Sicherung-2026'
  const source = fileView(await state())
  const alt = {
    ...source.abschluesse[0],
    id: 'alt',
    status: 'FESTGESTELLT',
    bezeichnung: 'Abweichendes Jahr',
    gjVon: '2024-07-01',
    gjBis: '2025-06-30',
    stichtag: '2025-06-30',
    buchungen: [
      { id: 'vorjahr', datum: '2025-04-04', soll: '6310', haben: '1800', betrag: 18, text: 'Vorjahr' },
    ],
    ausgangsrechnungen: [],
  }
  const current = { ...source.abschluesse[0], gjVon: '2025-07-01', vorjahrId: 'alt' }
  const grouped = {
    id: 'muster31',
    datum: '2024-08-31',
    soll: '6310',
    haben: '1800',
    betrag: '1.234,56',
    text: 'Musterbetrag',
  }
  const snapshot = {
    version: 2,
    mandanten: [...source.mandanten, { id: 'zwei', name: 'Zweite GmbH' }],
    unternehmen: [
      { ...source.unternehmen[0], loeschenAktiv: true },
      { mandantId: 'zwei', name: 'Zweite GmbH', kleinunternehmer: true },
    ],
    abschluesse: [
      current,
      alt,
      {
        ...alt,
        mandantId: 'zwei',
        id: 'zweite',
        status: 'ENTWURF',
        letztesErfassungsdatum: '2024-10-25',
        buchungen: [grouped],
      },
      {
        mandantId: 'zwei',
        id: 'eb',
        bezeichnung: 'Eröffnung',
        art: 'EROEFFNUNGSBILANZ',
        stichtag: '2025-03-01',
        status: 'ENTWURF',
        kapital: { gezeichnet: 25000, eingezahlt: 25000 },
        werte: { aktiva: { 'B.IV': 25000 } },
      },
    ],
  }
  const bytes = await legacy.backup.packen(snapshot, pass)
  await page.getByLabel('V2-Datei (OBZ oder JSON)').setInputFiles({
    name: 'alt.obz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  })
  await page.getByLabel('Passwort der Datei').fill(pass)
  await click('Datei öffnen')
  await click('Als V3-Jahresakten übernehmen')
  await click('Alle Jahresakten')
  await field('abschlussWahl').selectOption('JA-2026')
  await nav('offenlegung')
  assert.match(await field('ofDok').innerText(), /Vorjahr/i)
  await nav('druck')
  assert.match(await field('dok').innerText(), /Vorjahr/i)
  assert.ok((await PDFDocument.load(await download('btnVollPdf'))).getPageCount() > 0)
  const comparison = unzipSync(await download('btnStbPaket'))
  assert.match(new TextDecoder().decode(comparison['bilanz.html']), /Vorjahr/i)
  await field('abschlussWahl').selectOption('alt')
  await page.getByText('Abweichendes Jahr', { exact: false }).last().waitFor({ state: 'attached' })
  await nav('buchhaltung')
  assert.ok(await field('buAdd').isDisabled())
  await field('bookingSearch').fill('Miete')
  await page.locator('[data-copy]').first().waitFor()
  await tab('export')
  assert.match((await download('dtvExport')).toString(), /Vorjahr/)
  await nav('rechnungen')
  assert.ok(await field('arNeu').isDisabled())
  await nav('editor')
  assert.ok(await field('edSpeichern').isDisabled())
  await nav('anlagen')
  assert.deepEqual(
    await field('anJa')
      .locator('option')
      .evaluateAll((options) => options.map((option) => option.getAttribute('value'))),
    ['JA-2026']
  )
  await nav('stammdaten')
  assert.equal(await field('datenReset').count(), 0)
  await nav('start')
  assert.equal(await page.locator('[data-abdel=alt]').count(), 0)
  assert.equal(await page.locator('[data-abdel=JA-2026]').count(), 1)
  await field('mandantWahl').selectOption('zwei')
  await field('abschlussWahl').locator('option[value=zweite]').waitFor({ state: 'attached' })
  await field('abschlussWahl').selectOption('eb')
  await nav('ebilanz')
  await page.getByText('Steuerliche Angaben zum Einzelabschluss', { exact: true }).click()
  await field('eb-openingEnd').fill('2025-12-31')
  await field('eb-office').fill('5133')
  await field('eb-basis').selectOption('HAOE')
  await press('ebSave')
  await field('dlInstanz').waitFor()
  const instance = (await download('dlInstanz')).toString()
  assert.ok(instance.includes('period.fiscalYearEnd contextRef="D">2025-12-31<'))
  assert.ok(instance.includes('<xbrli:instant>2025-03-01</xbrli:instant>'))
  assert.ok(instance.includes('companyId.BF4 contextRef="D">5133<'))
  await field('abschlussWahl').selectOption('zweite')
  await nav('stammdaten')
  assert.equal(await page.locator('[data-u=kleinunternehmer]').inputValue(), 'ja')
  await nav('ustva')
  assert.match(await page.locator('#ustvaErgebnis').innerText(), /0,00/)
  await nav('rechnungen')
  await press('arNeu')
  assert.equal(await page.locator('[data-r=besonderheit]').inputValue(), 'KLEINUNTERNEHMER_19')
  await nav('buchhaltung')
  await field('bookingSearch').fill('Miete')
  await field('bookingSearchHits').getByText('Keine Treffer.').waitFor()
  await field('bookingSearch').fill(grouped.text)
  await field('bookingSearchHits').getByText('1.234,56', { exact: true }).waitFor()
  await page.locator('[data-copy]').first().click()
  assert.equal(await field('buBetrag').inputValue(), '1234,56')
  assert.equal(await field('buDatum').inputValue(), '2024-10-31')
  await page.locator('[data-bu-edit]').first().click()
  assert.equal(await field('bueBetrag').inputValue(), '1234,56')
  await field('bueBetrag').fill('12,34,56')
  const [invalid] = await Promise.all([page.waitForEvent('dialog'), press('bueOk')])
  assert.match(invalid.message(), /Betrag/)
  await field('bueBetrag').fill('1234,56')
  await field('bueText').fill('Musterbetrag korrigiert')
  await press('bueOk')
  const editedRow = page.locator('tr').filter({ hasText: 'Musterbetrag korrigiert' }).first()
  await editedRow.getByText('1.234,56', { exact: true }).waitFor()
  await field('buBetrag').fill('55,55')
  await field('buDatum').fill('2025-05-01')
  await field('buText').fill('Im Altbestand ergänzt')
  for (const [id, nr] of [
    ['buSoll', '6310'],
    ['buHaben', '1800'],
  ]) {
    await field(id).focus()
    await field(id).selectOption(nr)
  }
  await press('buAdd')
  await page.getByText('Im Altbestand ergänzt', { exact: true }).first().waitFor()
  await page.reload()
  await click('Alle Jahresakten')
  await press('btnSichern')
  await field('bpPw').fill(pass)
  const copy = await openV2(await download('bpOk'), pass)
  assert.deepEqual(copy.abschluesse.slice(0, 2), snapshot.abschluesse.slice(0, 2))
  const reopened = copy.abschluesse[2].buchungen as { text: string }[]
  assert.deepEqual(reopened[0], { ...grouped, text: 'Musterbetrag korrigiert' })
  assert.equal(reopened[1].text, 'Im Altbestand ergänzt')
  assert.equal((copy.abschluesse[3].ebilanz as { openingEnd: string }).openingEnd, '2025-12-31')
  assert.deepEqual(copy.unternehmen, snapshot.unternehmen)
  // Reopen a complete, already issued document as a V2 file. No V3 letter exists.
  await page.goto(base + '/?open=v2')
  await page.getByLabel('V2-Datei (OBZ oder JSON)').setInputFiles({
    name: 'rechnung.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        version: 2,
        unternehmen: issued.unternehmen,
        mandanten: issued.mandanten,
        abschluesse: issued.abschluesse,
      })
    ),
  })
  await click('Datei öffnen')
  await click('Als V3-Jahresakten übernehmen')
  await click('Rechnungen und ZUGFeRD')
  await page.locator('[data-ar-edit]').first().click()
  await press('arStorno')
  await page.locator('[data-ar-edit]').nth(1).waitFor()
  await press('btnSichern')
  const reversed = await openV2(await download('bpOk'))
  const documents = reversed.abschluesse[0].ausgangsrechnungen as {
    nummer: string
    status: string
    art: string
    stornoVon: string
  }[]
  assert.equal(documents[0].status, 'STORNIERT')
  assert.equal(documents[1].art, 'STORNO')
  assert.equal(documents[1].stornoVon, documents[0].nummer)
  assert.notEqual(documents[0].nummer, documents[1].nummer)
  const journal = reversed.abschluesse[0].buchungen as { soll: string; haben: string; betrag: number }[]
  assert.equal(journal.length, (issued.abschluesse[0].buchungen as unknown[]).length + 2)
  assert.deepEqual(
    journal.slice(-2).map((b) => [b.soll, b.haben, b.betrag]),
    [
      ['4400', '1200', 90],
      ['3806', '1200', 17.1],
    ]
  )
  assert.equal(legacy.audit.pruefe(journal).bruchId, null)
  assert.deepEqual(errors, [])
  const selection = () => page.evaluate(() => localStorage.getItem('ob3.active'))
  const active = await selection()
  for (const [url, years] of [
    ['?beispiel', 1],
    ['?demo', 3],
  ] as const) {
    await page.goto(base + '/' + url)
    await field('verlauf').waitFor()
    assert.match(await field('main').innerText(), /Hafenblick/)
    assert.equal(await field('abschlussWahl').locator('option').count(), years)
    await page.locator('#nav [data-akt=neu]').click()
    await field('naStichtag').fill('2020-05-01')
    await press('naOk')
    await page.locator('[data-assi-feld]').first().fill('50000')
    await page.locator('[data-assi-weiter]').click()
    await page.locator('[data-assi-zurueck]').click()
    assert.equal(await page.locator('[data-assi-feld]').first().inputValue(), '50000')
    await page.reload()
    await field('verlauf').waitFor()
    assert.equal(await field('abschlussWahl').locator('option').count(), years)
    await press('beenden')
    await page.getByRole('button', { name: 'Alle Jahresakten' }).waitFor()
    assert.equal(await selection(), active)
  }
  const folder = await mkdtemp(join(tmpdir(), 'ob-v2-folder-'))
  try {
    await mkdir(join(folder, 'abschluesse'))
    await writeFile(join(folder, 'unternehmen.json'), JSON.stringify({ name: 'Ordner GmbH' }))
    await writeFile(join(folder, 'abschluesse/alt.json'), JSON.stringify(alt))
    await page.goto(base + '/?open=v2')
    await page.getByText('Datenordner des lokalen V2-Servers öffnen').click()
    await page.getByLabel('V2-Datenordner').setInputFiles(folder)
    await page.getByText('Vollständig in V3 weiterarbeiten').waitFor()
    await click('Als V3-Jahresakten übernehmen')
    // Use only an in-memory writable handle. Changing a company record must
    // refresh the selected backup, even when no journal action is involved.
    await page.evaluate(() => {
      Object.assign(window, {
        copies: [] as number[][],
        async showOpenFilePicker() {
          return []
        },
        async showSaveFilePicker() {
          return {
            async queryPermission() {
              return 'granted'
            },
            async createWritable() {
              return {
                async write(bytes: Uint8Array) {
                  Reflect.get(window, 'copies').push(Array.from(bytes))
                },
                async close() {},
              }
            },
          }
        },
      })
    })
    await click('Alle Jahresakten')
    await field('verlauf').waitFor()
    assert.match(await field('main').innerText(), /Ordner GmbH/)
    await press('btnSichern')
    await field('bpPw').fill(pass)
    await press('bpOk')
    await page.getByText(/OBZ vom .*0 Änderungen/).waitFor()
    await nav('anlagen')
    await field('anBez').fill('Schreibtisch')
    await field('anDatum').fill('2025-01-02')
    await field('anAK').fill('1100')
    await press('anAdd')
    await page.getByRole('alert').filter({ hasText: 'festgestellten Abschluss' }).waitFor()
    assert.equal(await page.evaluate(() => Reflect.get(window, 'copies').length), 1)
    await field('anDatum').fill('2025-07-01')
    await press('anAdd')
    await page.waitForFunction(() => Reflect.get(window, 'copies').length === 2)
    const copies: number[][] = await page.evaluate(() => Reflect.get(window, 'copies'))
    const before = await openV2(new Uint8Array(copies[0]), pass)
    const after = await openV2(new Uint8Array(copies[1]), pass)
    assert.equal(before.unternehmen[0].anlagen, undefined)
    assert.deepEqual(
      (after.unternehmen[0].anlagen as { anschaffungsdatum: string }[]).map((x) => x.anschaffungsdatum),
      ['2025-07-01']
    )
    assert.equal(
      (after.unternehmen[0].anlagen as { bezeichnung: string }[])[0].bezeichnung,
      'Schreibtisch'
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await press('menue')
    await nav('fristen')
    assert.equal(await field('menue').getAttribute('aria-expanded'), 'false')
    await page
      .getByRole('heading', { name: /Fristen/ })
      .first()
      .waitFor()
    assert.deepEqual(JSON.parse(await readFile(join(folder, 'abschluesse/alt.json'), 'utf8')), alt)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
  assert.deepEqual(errors, [])
  console.log('Jahresakten · 20 Ansichten, DATEV, MT940, ZUGFeRD, Storno, E-Bilanz und OBZ geprüft')
} catch (e) {
  console.log(
    (
      await page
        .locator('#main')
        .first()
        .innerText({ timeout: 500 })
        .catch(() => page.locator('body').innerText())
    ).slice(-420),
    await page.getByRole('alert').allTextContents()
  )
  throw e
} finally {
  await browser.close()
  await app.close()
  await db.close()
  await rm(prefsDir, { recursive: true, force: true })
}
