import { testMail } from './intake-browser.ts'
import { nativeStatements } from './statements-browser.ts'
import { receiptBytes } from './receipt.ts'
import { business } from './business-browser.ts'
import { sales } from './sales-browser.ts'
import { vat, vatState } from './vat-browser.ts'
import { unzipSync, strFromU8 } from 'fflate'
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { createServer } from '../apps/server/server.ts'
import { sqlite } from '../packages/database/server.ts'
import { demo } from '../packages/core/demo.ts'
import { empty } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { encryptBackup } from '../packages/database/encrypted-backup.ts'
import { post } from './postings.ts'
import { readFile } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
const db = sqlite(':memory:'),
  namesakeToken = randomBytes(32).toString('hex'),
  token = randomBytes(32).toString('hex')
const first = demo(2024)
first.bank.push({
  id: 'extra',
  text: 'Atelier Monatsmiete 12',
  incoming: false,
  date: '2024-12-15',
  cents: 170000,
})
const receipt = {
  id: 'cloud',
  name: 'Wolke.png',
  text: 'Rechnungsnummer H-1928\nRechnungsdatum 30.11.2024\nGesamtbetrag 49,90 EUR',
  mime: 'image/png' as const,
  ...receiptBytes(await readFile('../public/assets/favicon.png')),
}
first.bank.find((r) => r.text.includes('Hetzner'))!.text += ' H-1928'
first.documents.push(receipt, {
  ...receipt,
  id: 'proof',
  name: 'Werft.png',
  ...receiptBytes(await readFile('../public/assets/icon-192.png')),
  text: '14.12.2024\nGesamtbetrag 28,58 EUR',
})
first.entries.push({
  id: 'repair',
  text: 'Reparatur',
  date: '2024-12-14',
  cents: 2858,
  debit: '6815',
  credit: '1800',
  locked: false,
})
first.entries.push({
  id: 'pay',
  text: 'Kabel',
  date: '2024-12-14',
  cents: 600,
  debit: '6815',
  credit: '1800',
  locked: false,
})
first.invoices.push({
  id: 'order',
  description: 'Material',
  customer: 'Lieferant',
  due: '2024-12-14',
  direction: 'in',
  paidBy: 'pay',
  cents: 600,
  lines: [{ sku: 'K-42', quantity: 2.5, measure: 'MTR', unitCents: 240, rate: 0, text: 'Kabel blau' }],
})
await db.save('tests', null, { ...first, company: 'Server GmbH' })
await db.save('second', null, { ...demo(), company: 'Zweite GmbH' })
await db.save('ust', null, vatState())
const app = await createServer(db, [
  {
    name: 'Tests',
    token,
    role: 'owner',
    tenant: 'tests',
    workspaces: [
      { tenant: 'second', role: 'read' },
      { tenant: 'ust', role: 'owner' },
    ],
  },
  { name: 'Tests', token: namesakeToken, role: 'owner', tenant: 'tests' },
])
const base = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ locale: 'de-DE' })
  page.setDefaultTimeout(7500)
  const errors: string[] = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  const url = process.env.PREVIEW || base + '/'
  await testMail(browser, url)
  await page.goto(url)
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const title = (name: string) => page.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
  await title('Finanzübersicht')
  await nativeStatements(page)
  await business(page)
  await click('Finanzfragen')
  await click('Auswerten')
  await page.locator('.answer-values').waitFor()
  await field('Finanzfrage').fill('  ')
  await click('Auswerten')
  await field('Finanzfrage').fill('wie viel umsatz gab es jan ?')
  await field('Finanzfrage').press('Enter')
  await page.getByRole('heading', { name: /^Umsatz · Januar / }).waitFor()
  assert.equal(await page.locator('.answer-values strong').count(), 1)
  let sends = 0
  const destination = 'https://api.mistral.ai/v1/chat/completions'
  const demoKey = 'test-byok-only'
  await page.context().route(destination, async (route) => {
    const req = route.request()
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST',
      'access-control-allow-headers': 'authorization,content-type',
    }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    sends++
    assert.equal(req.headers().authorization, 'Bearer ' + demoKey)
    assert.ok(!req.headers().referer)
    assert.doesNotMatch(req.postData()!, /wie viel umsatz|test-byok|Nordwerk|Buchungstext|Hafenblick/)
    await route.fulfill({
      headers,
      json: { choices: [{ message: { content: 'Testantwort des Anbieters' } }] },
    })
  })
  await click('Eigene KI verbinden')
  await page.getByRole('combobox', { name: 'Anbieter', exact: true }).selectOption('mistral')
  await field('Modell-ID').fill('testmodel')
  await field('Eigener API-Schlüssel').fill(demoKey)
  await click('Verbindung übernehmen')
  await click('Mit Sprachmodell erklären')
  await page
    .getByRole('dialog')
    .getByText(/api.mistral.ai/)
    .waitFor()
  await click('Abbrechen')
  assert.equal(sends, 0)
  await click('Mit Sprachmodell erklären')
  await click('Jetzt an das Modell senden')
  await page.getByText('Testantwort des Anbieters').waitFor()
  assert.equal(sends, 1)
  assert.ok(
    !(await page.evaluate((k) => JSON.stringify([localStorage, sessionStorage]).includes(k), demoKey))
  )
  await click('Verbindung verwalten')
  await click('Verbindung entfernen')
  await page.getByRole('button', { name: 'Eigene KI verbinden' }).waitFor()
  assert.equal(await page.getByText('Testantwort des Anbieters').count(), 0)
  await field('Finanzfrage').fill('Was fehlt für den Monatsabschluss im Februar?')
  await click('Auswerten')
  await page.locator('.answer-values').waitFor()
  await click('Abschluss öffnen')
  assert.match((await page.locator('.periods [aria-pressed=true]').textContent()) || '', /Feb/)
  await page.getByText('Monatsanalyse', { exact: true }).waitFor()
  await click('Geführt prüfen')
  await click('Entwürfe prüfen')
  await title('Posteingang')
  await click('Prüfung fortsetzen')
  await page.getByText(/Schritt 1 von 5/).waitFor()
  await page.locator('.guide-track button').nth(3).click()
  await click('Monatsjournal öffnen')
  await title('Journal')
  await click('Prüfung fortsetzen')
  await click('Zur Zusammenfassung')
  await page.getByText(/Schritt 5 von 5/).waitFor()
  await click('Anleitung beenden')
  await click('Automationen')
  await click('Regel erstellen')
  await page.getByRole('combobox', { name: 'Zahlungsrichtung' }).selectOption({ label: 'Ausgang' })
  await field('Banktext enthält').fill('Cloud')
  await click('Bedingung hinzufügen')
  await field('Bedingung 1').selectOption('exclude')
  await field('Suchbegriff 1').fill('Hetzner')
  await field('Ab EUR (optional)').fill('10')
  await field('Maximalbetrag in EUR').fill('50')
  await page.getByText(/Probelauf · 0 Treffer/).waitFor()
  await field('Suchbegriff 1').fill('Gutschrift')
  await page.getByText(/Probelauf · 1 Treffer/).waitFor()
  await page.getByText(/1 mit vorrangiger Regel/).waitFor()
  await click('Zur Prüfung vorlegen')
  await page.locator('.block').filter({ hasText: 'Neue Regel' }).getByText('Freigeben').click()
  await click('Automationen')
  await click('Cloud nach oben')
  await page.locator('.rule-path').first().filter({ hasText: 'Cloud' }).waitFor()
  await click('Pausieren')
  await page.getByText('Pausiert', { exact: true }).waitFor()
  await click('Bearbeiten')
  await field('Maximalbetrag in EUR').fill('55')
  await click('Zur Prüfung vorlegen')
  await page.locator('.block').filter({ hasText: 'Regel ändern' }).getByText('Freigeben').click()
  await click('Neu')
  await click('Buchung')
  await field('Buchungstext').fill('Testmaterial')
  await field('Betrag in EUR').fill('123,45')
  await click('Zur Prüfung vorlegen')
  await title('Posteingang')
  await page.locator('.block').filter({ hasText: 'Testmaterial' }).getByText('Freigeben').click()
  await click('Journal')
  await click('Testmaterial')
  await page.getByText('Buchung stornieren').click()
  await field('Stornogrund').fill('Doppelt erfasst')
  await click('Gegenbuchung erstellen')
  await click('Stornos')
  await page.getByText('Storno · Doppelt erfasst').first().waitFor()
  assert.equal(await page.locator('tbody tr').count(), 2)
  await click('Abschluss')
  await page.getByText('Vorläufige Journalbilanz').waitFor()
  await click('Jahresabschluss')
  await page.getByText('Jahresabschluss vorbereiten').waitFor()
  const annual = page.waitForEvent('download')
  await click('Prüfbericht herunterladen')
  const review = JSON.parse(await readFile(await (await annual).path(), 'utf8'))
  assert.equal(review.months.length, 12)
  await click('Monate')
  await click('Anlagen')
  await page.getByText('Als Anlage erfassen').first().click()
  await field('Nutzungsdauer in Monaten').first().fill('36')
  await click('Anlage speichern')
  await click('AfA vorschlagen')
  await title('Posteingang')
  await page
    .locator('.block')
    .filter({ hasText: 'AfA · Studioausstattung' })
    .getByText('Freigeben')
    .click()
  await click('Anlagen')
  await page.getByText('Gebucht', { exact: true }).last().waitFor()
  await page.getByText('Abschreibungsplan', { exact: true }).click()
  await page.getByText(/Restwert 0,00/).waitFor()
  await click('Bank')
  await page.getByText(/Abgleich prüfen/).click()
  await click('Auswahl verknüpfen (1)')
  await page.getByText(/Zugeordnet · Nordwerk/).waitFor()
  await click('Rechnungen')
  const nord = page.locator('.block').filter({ hasText: 'Nordwerk' })
  await nord.getByText('Zahlung zuordnen').click()
  await field('Zahlung für Nordwerk').selectOption({ index: 1 })
  await click('Vollständig ausgleichen')
  await field('Zahlungsstatus').selectOption('Bezahlt')
  await nord.getByText('Bezahlt', { exact: true }).waitFor()
  await click('Posten erfassen')
  await field('Geschäftspartner').fill('Kontor')
  await field('Rechnungsnummer (optional)').fill('R-377')
  await field('Leistung oder Referenz').fill('Webprojekt')
  await click('Einzelpositionen erfassen')
  await click('Position hinzufügen')
  for (const [index, name] of ['Analyse', 'Entwicklung'].entries()) {
    await field('Bezeichnung').nth(index).fill(name)
    await field('Einzelpreis netto (€)').nth(index).fill('100')
    await field('USt (%)').nth(index).fill('19')
  }
  await click('Kontakte')
  await title('Kontakte')
  await click('Rechnung fortsetzen')
  assert.equal(await field('Geschäftspartner').inputValue(), 'Kontor')
  assert.equal(await field('Bezeichnung').nth(1).inputValue(), 'Entwicklung')
  await click('Zur Prüfung vorlegen')
  await title('Posteingang')
  assert.equal(await page.getByRole('button', { name: 'Rechnung fortsetzen' }).count(), 0)
  await page.locator('.block').filter({ hasText: 'Kontor · 238,00' }).getByText('Freigeben').click()
  await click('Rechnungen')
  await field('Rechnungen suchen').fill('R-377')
  await page.getByText('2 Positionen anzeigen').click()
  await page.getByText('Entwicklung', { exact: false }).first().waitFor()
  await page.getByText('Rechnungsentwurf als UBL-XML').click()
  for (const [label, value] of Object.entries({
    Leistungsdatum: '2026-01-02',
    Kundenreferenz: 'K-1',
    'Eigene Straße': 'Testweg 1',
    PLZ: '12345',
    Ort: 'Testort',
    Ansprechpartner: 'Test',
    Telefon: '0000',
    'E-Mail': 'test@example.org',
    IBAN: 'DE89370400440532013000',
    Steuernummer: '123',
    Kundenanschrift: 'Testweg 2',
    'PLZ Kunde': '23456',
    'Ort Kunde': 'Hamburg',
    'E-Mail Kunde': 'kunde@example.org',
  }))
    await field(label).fill(value)
  const xml = await file('Entwurf herunterladen')
  assert.equal(xml.match(/<cac:InvoiceLine>/g)?.length, 2)
  assert.ok(xml.includes('R-377') && xml.includes('238.00'))
  await click('Briefpapier')
  const panelField = (name: string) => page.locator('.panel').getByLabel(name, { exact: true })
  const addressFields = async (street: string) => {
    await panelField('Straße und Hausnummer').fill(street)
    await panelField('Postleitzahl').fill('12345')
    await panelField('Stadt').fill('Berlin')
  }
  await addressFields('Allee 12')
  await panelField('Kontakt-E-Mail').fill('team@example.org')
  await panelField('Steuernummer der Firma').fill('123')
  await panelField('Zahlungskonto (IBAN)').fill('DE89370400440532013000')
  await click('Briefpapier speichern')
  await click('Rechnungs-PDF erstellen')
  await addressFields('Weg 21')
  await panelField('Überweisungs-QR-Code auf das PDF drucken').check()
  await click('PDF-Vorschau')
  await page.locator('.invoice-preview canvas').waitFor({ timeout: 20000 })
  await page.getByText('Journal beim Ausstellen', { exact: false }).waitFor()
  await page.getByText('1200 an 4400', { exact: true }).waitFor()
  await page.getByText('1200 an 3806', { exact: true }).waitFor()
  const pdfDown = page.waitForEvent('download')
  await click('Ausstellen und PDF laden')
  assert.equal((await readFile(await (await pdfDown).path())).subarray(0, 5).toString(), '%PDF-')
  await page.getByText('Rechnungs-PDF laden').waitFor()
  await page.getByText('Forderung auf 1200 gebucht.', { exact: false }).waitFor()
  await click('E-Mail vorbereiten')
  await panelField('Empfängeradresse').fill('kunde@example.org')
  const mail = await file('E-Mail-Entwurf laden')
  assert.ok(mail.includes('X-Unsent: 1') && mail.includes('application/pdf'))
  await page.locator('.panel').waitFor({ state: 'hidden' })
  await click('Kontakte')
  await click('Kontakt anlegen')
  await panelField('Name oder Firma').fill('Elbwerft GmbH')
  await page
    .locator('.panel')
    .getByRole('combobox', { name: 'Kontaktart', exact: true })
    .selectOption({ label: 'Lieferant' })
  await click('Kontakt speichern')
  await click('Posten erfassen')
  assert.equal(
    await page
      .locator('.document-page')
      .getByRole('combobox', { name: 'Offener Posten', exact: true })
      .inputValue(),
    'in'
  )
  await click('Zurück')
  await click('Finanzplanung')
  await click('Investition')
  await click('Szenario speichern')
  await page.locator('.planner [aria-pressed=true]').filter({ hasText: 'Investition' }).waitFor()
  await click('Als Kopie speichern')
  await page
    .locator('.planner [aria-pressed=true]')
    .filter({ hasText: 'Investition · Kopie' })
    .waitFor()
  await page.locator('.planner [aria-pressed=false]').filter({ hasText: 'Investition' }).click()
  assert.equal(await field('Einmalige Ausgabe in EUR').inputValue(), '5000')
  await click('Belege')
  await click('Hochladen')
  const img = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 650
    c.height = 160
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 650, 160)
    ctx.font = '52px Arial'
    ctx.fillStyle = 'black'
    ctx.fillText('Rechnung 2468', 35, 95)
    return c.toDataURL().split(',')[1]
  })
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Rechnung.png', mimeType: 'image/png', buffer: Buffer.from(img, 'base64') })
  await page.locator('input[type=checkbox]').check()
  await click('Speichern')
  await page.getByText('Erkannter Text').waitFor({ timeout: 40000 })
  assert.match((await page.locator('pre').textContent()) || '', /2468/)
  const samplePDF = await browser.newPage()
  const currentYear = await page.evaluate(() => new Date().getFullYear())
  await samplePDF.setContent(
    '<p>Hetzner</p><p>Rechnungsdatum 03.01.' + currentYear + '</p><p>Gesamtbetrag 49,90 EUR</p>'
  )
  const data = await samplePDF.pdf()
  await samplePDF.close()
  await click('Hochladen')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Cloud.pdf', mimeType: 'application/pdf', buffer: data })
  await click('Speichern')
  await page.getByText('Regel „Hetzner“ · Konto 6805').waitFor({ timeout: 20000 })
  await page.locator('.preview-file canvas').waitFor()
  await click('Vergrößern')
  await click('Verkleinern')
  await field('Belege durchsuchen').fill('2468')
  await page.locator('.receipt img').waitFor()
  await field('Belege durchsuchen').fill('')
  await field('Dateityp').selectOption('application/pdf')
  await page.locator('.preview-file canvas').waitFor()
  await click('Vollständigen Belegtext prüfen')
  const fullText = 'Hetzner\nRechnungsdatum 03.01.' + currentYear + '\nGesamtbetrag 49,90 EUR'
  await field('Textdatei einlesen').setInputFiles({
    name: 'Pruefung.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(fullText),
  })
  await page.waitForFunction(
    (t) => Array.from(document.querySelectorAll('textarea')).some((e) => e.value === t),
    fullText
  )
  await field('Vollständigkeit und Inhalt am Original geprüft').check()
  await click('Geprüfte Fassung sichern')
  await page.getByText('Bestätigte Belegtexte · 1').waitFor()
  await click('Vorschlag prüfen')
  assert.equal(await field('Betrag in EUR').inputValue(), '49,90')
  assert.equal(await field('Datum').inputValue(), currentYear + '-01-03')
  assert.equal(await field('Belegdatum (optional)').inputValue(), currentYear + '-01-03')
  await field('Externe Belegnummer (optional)').fill('HZ-099/01')
  assert.equal(
    await page.getByRole('combobox', { name: 'Gegenkonto zu Bank 1800' }).inputValue(),
    '6805'
  )
  await click('Zur Prüfung vorlegen')
  await title('Posteingang')
  await page.locator('.block').filter({ hasText: 'Cloud.pdf' }).getByText('Freigeben').click()
  await click('Kanzlei')
  await page.getByRole('combobox', { name: 'Zeitraum der Übergabe' }).selectOption('1')
  await field('Verknüpfte Belegdateien einschließen').check()
  const packet = page.waitForEvent('download')
  await click('Kanzleipaket herunterladen')
  const archive = unzipSync(await readFile(await (await packet).path()))
  assert.equal(JSON.parse(strFromU8(archive['Manifest.json'])).period, currentYear + '-01')
  assert.ok(data.equals(archive['Belege/1.pdf']))
  assert.equal(Object.keys(archive).filter((k) => k.startsWith('Belege/')).length, 1)
  const audit = page.waitForEvent('download')
  await click('Prüfungspaket herunterladen')
  const download = await audit
  assert.equal(download.suggestedFilename(), 'OpenBilanz-GoBD-' + currentYear + '.zip')
  const pack = unzipSync(await readFile(await download.path()))
  assert.ok(data.equals(pack['Belege/000001.pdf']))
  assert.equal(strFromU8(pack['Belegtexte/000001-1.txt']), fullText)
  assert.match(strFromU8(pack['Journal.csv']), /HZ-099\/01/)
  assert.ok(pack['Belegtexte.csv'])
  assert.ok(strFromU8(pack['Belegverzeichnis.html']).includes('href="Belege/000001.pdf"'))
  assert.ok(strFromU8(pack['Journal.csv']).includes('Belege/000001.pdf'))
  assert.match(
    strFromU8(pack['Journal.csv']),
    /VorgangID;ErfasstUTC;ErfasstVon;Erfassungsrevision;GebuchtUTC;GebuchtVon;Buchungsrevision/
  )
  assert.match(strFromU8(pack['Aenderungen.csv']), /Buchung/)
  assert.ok(pack['Steuerparameter.csv'])
  const tables = await page.evaluate((xml) => {
    const parsed = new DOMParser().parseFromString(xml, 'application/xml')
    if (parsed.querySelector('parsererror')) throw Error('XML ungültig')
    return Array.from(parsed.querySelectorAll('Table'), (t) => ({
      path: t.querySelector('URL')!.textContent!,
      fields: Array.from(
        t.querySelectorAll('VariablePrimaryKey > Name, VariableColumn > Name'),
        (n) => n.textContent
      ).join(';'),
      skip: Number(t.querySelector('SkipNumBytes')!.textContent),
    }))
  }, strFromU8(pack['index.xml']))
  assert.deepEqual(
    tables.map((t) => t.path).sort(),
    Object.keys(pack)
      .filter((k) => k.endsWith('.csv'))
      .sort()
  )
  for (const t of tables) assert.equal(strFromU8(pack[t.path].slice(0, t.skip)), t.fields + '\r\n')
  await click('Aufgaben')
  await field('Aufgabe').fill('Unterlagen prüfen')
  await click('Aufgabe hinzufügen')
  await click('Erledigen · Unterlagen prüfen')
  await click('Erledigt (1)')
  await click('Wieder öffnen · Unterlagen prüfen')
  await click('Automationen')
  await click('Serie anlegen')
  await field('Serienname').fill('Wartung')
  await field('Betrag in EUR').fill('71,20')
  await field('Erster Termin').fill(currentYear + '-01-01')
  await field('Ende (optional)').fill(currentYear + '-01-31')
  await click('Serie speichern')
  await page.getByText('1 fällig · Termine prüfen').click()
  await click('Entwürfe erstellen (1)')
  await title('Posteingang')
  await page.locator('.block').filter({ hasText: 'Wartung' }).getByText('Freigeben').click()
  await click('Automationen')
  await page.getByText('0 fällig · Termine prüfen').click()
  assert.ok(await page.getByRole('button', { name: 'Entwürfe erstellen (0)' }).isDisabled())
  await click('Eigene Firma öffnen')
  await page.getByText('Fehlerbericht erstellen', { exact: true }).click()
  const reportButton = page.getByRole('button', { name: 'Fehlerbericht herunterladen' })
  assert.ok(await reportButton.isDisabled())
  await field('Passwort für verschlüsselte OB3 oder OBZ').fill('privat-nur-test')
  await field('Bereich').selectOption({ label: 'Warenkorb' })
  await field('Aktion').selectOption({ label: 'Importieren' })
  const previewReport = await field('Vorschau des Fehlerberichts').innerText()
  assert.match(previewReport, /Bereich · Warenkorb\nAktion · Importieren/)
  assert.doesNotMatch(previewReport, /privat-nur-test|Hafenblick|https?:|@/)
  const [reportFile] = await Promise.all([page.waitForEvent('download'), reportButton.click()])
  assert.equal(await readFile(await reportFile.path(), 'utf8'), previewReport)
  await field('Passwort für verschlüsselte OB3 oder OBZ').fill('')
  await page.getByText('Fehlerbericht erstellen', { exact: true }).click()
  const sample = {
    unternehmen: { name: 'Prüffirma' },
    abschluesse: [
      {
        id: 'p',
        art: 'JAHRESABSCHLUSS',
        stichtag: '2024-12-31',
        werte: { aktiva: {}, passiva: {}, guv: {} },
        buchungen: [
          { id: 'B1', datum: '2024-02-30', soll: '6855', haben: '1800', betrag: 14, text: 'Bank' },
        ],
      },
    ],
  }
  await page.locator('input[type=file]').setInputFiles({
    name: 'alt.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sample)),
  })
  const dryRun = page.getByRole('button', { name: 'Übernahme prüfen' })
  await dryRun.waitFor()
  assert.ok(await dryRun.isDisabled())
  await page.locator('input[type=date]').fill('2024-02-29')
  await dryRun.click()
  await click('Als separate Kopie importieren')
  await page.locator('.firm').filter({ hasText: 'Prüffirma' }).waitFor()
  await click('Protokoll')
  await page.getByText(/Datum in Kopie korrigiert/).waitFor()
  await click('Journal')
  await page.locator('tbody').getByRole('button', { name: 'Bank', exact: true }).click()
  await click('Zum Belegarchiv')
  await click('Hochladen')
  await page.locator('input[type=file]').setInputFiles([
    { name: 'PDF.pdf', mimeType: 'application/pdf', buffer: data },
    { name: 'Foto.png', mimeType: 'image/png', buffer: Buffer.from(img, 'base64') },
  ])
  await page.locator('input[type=checkbox]').uncheck()
  await click('Speichern')
  await page.getByText('2 Dateien', { exact: true }).waitFor()
  await click('Mit ausgewählter Buchung verknüpfen')
  await click('Zugeordnet · 1')
  await page.locator('.receipt .listline').filter({ hasText: 'Bank' }).waitFor()
  await click('Abschluss')
  await click('Feb · Bereit')
  await click('Vorläufig sperren')
  await click('Wieder öffnen')
  await click('Festschreiben')
  const confirm = page.getByRole('button', { name: 'Endgültig festschreiben' })
  assert.ok(await confirm.isDisabled())
  await page.getByRole('dialog').getByRole('checkbox').check()
  await confirm.click()
  await page.getByText('Festgeschrieben von Lokal').waitFor()
  await page.reload()
  await click('Abschluss')
  await click('Feb · Festgeschrieben')
  assert.equal(await page.getByRole('button', { name: 'Wieder öffnen' }).count(), 0)
  async function file(name: string) {
    const download = page.waitForEvent('download')
    await click(name)
    return readFile(await (await download).path(), 'utf8')
  }
  const proof = JSON.parse(await file('Prüfnachweis'))
  assert.equal(createHash('sha256').update(JSON.stringify(proof.journal)).digest('hex'), proof.hash)
  await page.getByText('Gespeicherten Nachweis vergleichen').click()
  const checkProof = (data: unknown) =>
    field('Prüfnachweis auswählen').setInputFiles({
      name: 'proof.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    })
  await checkProof(proof)
  await page.getByText('Journal und Prüfsumme stimmen überein.').waitFor()
  await checkProof({ ...proof, hash: 'changed' })
  await page.getByText('Die Datei passt nicht zu diesem Monatsabschluss.').waitFor()
  await click('DATEV-Export')
  await field('Beraternummer').fill('12345')
  await field('Mandantennummer').fill('7001')
  const batch = await file('Stapel herunterladen')
  assert.match(batch, /12345;7001;20240101;4;20240201;20240229/)
  assert.match(batch, /6855;1800;;2902/)
  await click('Integrationen')
  assert.equal(await field('Monat der MCP-Vorschau').inputValue(), '2')
  await page.getByText('Vollständige Antwort als JSON').click()
  assert.ok((await page.locator('pre').first().textContent())?.includes(proof.hash))
  await click('Zum Monatsabschluss')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1280, height: 910 })
  await page.locator('.firm').click()
  const profile = page.getByRole('combobox', { name: 'Profil für neuen Arbeitsbereich' })
  await profile.selectOption('solo')
  await field('Vollständiger Name oder Geschäftsname').waitFor()
  await profile.selectOption('capital')
  await field('Firmenname').fill('Testbetrieb GmbH')
  await field('Kalenderjahr').fill('2025')
  await click('Im Browser anlegen')
  await page.locator('.firm').filter({ hasText: 'Testbetrieb' }).waitFor()
  await page.reload()
  await page.locator('.firm').filter({ hasText: 'Testbetrieb' }).waitFor()
  await click('Abschluss')
  await click('Jahresabschluss')
  await click('Folgejahr vorbereiten')
  await page.getByRole('dialog').getByRole('checkbox').check()
  await click('Folgejahr anlegen')
  await page.locator('.firm').filter({ hasText: '2026' }).waitFor()
  await click('Abschluss')
  await click('Jahresabschluss')
  await click('Saldenvortrag abgleichen')
  const updated = post(empty('Testbetrieb GmbH', 2025), {
    date: '2025-12-30',
    text: 'Nachtrag',
    debit: '6310',
    credit: '1800',
    cents: 10000,
  })
  const owner = { tenant: 'test', name: 'Ada', role: 'owner' } as const
  const draft = change(
    updated,
    {
      type: 'invoice',
      payload: {
        customer: 'Nicht im Bericht',
        direction: 'in',
        description: 'Vertraulicher Einkauf',
        due: '2025-12-31',
        number: 'ER-05',
        cents: 10000,
      },
    },
    owner
  )
  const previous = change(draft, { type: 'approve', id: draft.drafts[0].id }, owner)
  const backupPassword = randomBytes(24).toString('hex')
  await field('Vorjahressicherung (OB3 oder V3-JSON)').setInputFiles({
    name: 'Vorjahr.ob3',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(await encryptBackup(previous, backupPassword)),
  })
  await field('Sicherungspasswort für OB3').fill(backupPassword)
  await click('Salden vergleichen')
  await page.getByText('Abweichende Konten', { exact: false }).waitFor()
  await page.getByText(/Abweichende offene Posten/).waitFor()
  await page.getByText(/Verbindlichkeit · ER-05/).waitFor()
  await page.getByText(/fehlt ein Vergleichswert/).waitFor()
  const comparison = page.getByRole('dialog')
  assert.equal(await comparison.getByRole('alert').count(), 1)
  assert.equal(await comparison.getByRole('status').count(), 0)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await comparison.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await page.setViewportSize({ width: 1280, height: 910 })
  assert.equal(await field('Sicherungspasswort für OB3').inputValue(), '')
  const report = await file('Vergleich als JSON herunterladen')
  assert.ok(!report.includes(backupPassword) && !report.includes('Nachtrag'))
  assert.doesNotMatch(report, /Nicht im Bericht|Vertraulicher Einkauf/)
  assert.deepEqual(JSON.parse(report).openItems, {
    count: 1,
    differences: [
      {
        id: previous.invoices[0].id,
        direction: 'in',
        number: 'ER-05',
        carried: 0,
        calculated: 10000,
        delta: 10000,
      },
    ],
  })
  assert.deepEqual(JSON.parse(report).differences, [
    { account: '1800', carried: 0, calculated: -10000, delta: -10000 },
    { account: '2978', carried: 0, calculated: 10000, delta: 10000 },
  ])
  await click('Schließen')
  await page.reload()
  await page.locator('.firm').filter({ hasText: '2026' }).waitFor()
  await click('Anpassen')
  await click('Geschäftsführung')
  await page.getByRole('combobox', { name: 'Kennzahl 2' }).selectOption({ label: 'Forderungen' })
  await click('Schließen')
  await page.getByText('Liquiditätsvorschau', { exact: true }).waitFor()
  await page.reload()
  await page.locator('.metrics').getByText('Forderungen').waitFor()
  await click('Firmen')
  await field('Firma suchen').fill('Testbetrieb')
  await field('Jahr filtern').selectOption('2025')
  await click('Favorit Testbetrieb GmbH 2025')
  await click('Öffnen')
  await page.locator('.firm').filter({ hasText: '2025' }).waitFor()
  assert.equal(await page.getByText('Liquiditätsvorschau', { exact: true }).count(), 0)
  await page.locator('.firm').click()
  await click('Testbetrieb GmbH · 2025')
  await page.locator('.firm').filter({ hasText: '2025' }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  for (const name of [
    'Bank',
    'Finanzfragen',
    'Aufgaben',
    'Journal',
    'Belege',
    'Rechnungen',
    'Aufträge',
    'Kontakte',
    'Finanzplanung',
    'Benutzer',
    'Anlagen',
    'Verzeichnis',
    'Auswertungen',
    'Umsatzsteuer',
    'Abschluss',
    'Firmen',
    'Kanzlei',
    'Automationen',
    'Integrationen',
    'Protokoll',
    'Übersicht',
  ]) {
    await click('Menü')
    await page.locator('nav button').filter({ hasText: name }).first().click()
    await title(name === 'Übersicht' ? 'Finanzübersicht' : name)
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      name + ' überläuft'
    )
  }
  await page.setViewportSize({ width: 1280, height: 910 })
  if (process.env.PREVIEW) {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.context().setOffline(true)
    await page.reload()
    await title('Finanzübersicht')
    await page.locator('.firm').filter({ hasText: 'Testbetrieb' }).waitFor()
  } else {
    async function login(credential: string) {
      await page.goto('about:blank')
      page.once('dialog', (d) => d.accept())
      await page.goto(base + '/?server#token=' + credential)
      await page.locator('.firm').filter({ hasText: 'Server GmbH' }).waitFor()
    }
    const star = page.getByRole('button', { name: 'Favorit Server GmbH 2024' })
    const template = page.getByText('Meine Vorlage · 6310', { exact: true })
    await login(token)
    await click('Firmen')
    await star.click()
    await click('Auswertungen')
    await field('Berichtsname').fill('Meine Vorlage')
    await field('Kontonummer').fill('6310')
    await field('Textfilter').fill('Persönlicher Filter')
    await field('Berichtsname').press('Enter')
    await template.waitFor()
    await login(namesakeToken)
    await click('Firmen')
    assert.equal(await star.getAttribute('aria-pressed'), 'false')
    await click('Auswertungen')
    await field('Berichtsname').waitFor()
    assert.equal(await template.count(), 0)
    await login(token)
    await click('Firmen')
    assert.equal(await star.getAttribute('aria-pressed'), 'true')
    await click('Auswertungen')
    await template.waitFor()
    await click('Übersicht')
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find(
        (k) => k.startsWith('ob3.widgets.') && localStorage.getItem(k)?.includes('Persönlicher Filter')
      )!
      localStorage.setItem(key, '{')
    })
    await click('Auswertungen')
    await page.getByText(/Berichtsvorlagen konnten nicht gelesen werden/).waitFor()
    await click('Übersicht')
    await business(page, true)
    await click('Abschluss')
    await page.locator('.periods button').last().click()
    await page.locator('.analysis-links button').filter({ hasText: 'Belegtreffer im Journal' }).click()
    await page.getByText(/Belege zum Journal zuordnen/).click()
    await page.locator('.review-item input').check()
    await click('Belege zuordnen (1)')
    await page.locator('.pair-review').waitFor({ state: 'hidden' })
    assert.equal((await db.read('tests'))?.entries.find((e) => e.id === 'repair')?.document, 'proof')
    await click('Bank')
    await page.getByText(/Bankentwürfe mit Beleg · 1/).click()
    await page.locator('.review-item input').check()
    // Eine vor dem Speichern angeforderte Aktualisierung kommt erst danach zurück.
    let resume!: () => void
    const paused = new Promise<void>((resolve) => (resume = resolve))
    let ready!: () => void
    const captured = new Promise<void>((resolve) => (ready = resolve))
    await page.route(
      '**/api/state',
      async (route) => {
        const response = await route.fetch()
        ready()
        await paused
        await route.fulfill({ response })
      },
      { times: 1 }
    )
    const delayed = page.waitForResponse((response) => response.url().endsWith('/api/state'))
    try {
      await click('Aktualisieren')
      await Promise.race([captured, delayed.then(() => assert.fail('Lesezugriff nicht verzögert'))])
      await click('Entwürfe vorbereiten (1)')
      await title('Posteingang')
    } finally {
      resume()
    }
    await (await delayed).finished()
    await click('Wolke.png')
    await page.locator('.panel .preview-file img').waitFor()
    await click('Schließen')
    await page.locator('.block').filter({ hasText: 'H-1928' }).getByText('Freigeben').click()
    await page.locator('.block').filter({ hasText: 'H-1928' }).waitFor({ state: 'hidden' })
    const saved = await db.read('tests')
    const entry = saved?.entries.find((e) => e.document === 'cloud')
    assert.ok(entry?.bank)
    assert.equal(saved?.bank.find((r) => r.id === entry.bank)?.entry, entry.id)
    await click('Benutzer')
    await click('Zugang anlegen')
    await panelField('Benutzername').fill('Testzugang')
    await page
      .locator('.panel')
      .getByRole('combobox', { name: 'Zugangsart', exact: true })
      .selectOption('MCP')
    await click('Schlüssel erzeugen')
    await page.locator('.secret').waitFor()
    await click('Fertig')
    await click('Verwalten')
    await page.getByText('Zugang widerrufen').click()
    await click('Widerruf bestätigen')
    await page.getByText('Widerrufen', { exact: true }).waitFor()
    await page.getByText('Berechtigungsverlauf · 2 Änderungen').click()
    const grantFile = page.waitForEvent('download')
    await click('Berechtigungen als JSON sichern')
    const exported = await readFile(await (await grantFile).path(), 'utf8')
    assert.doesNotMatch(exported, /ob3_|"token"|"digest"/)
    const rights = JSON.parse(exported)
    assert.equal(rights.history.length, 2)
    assert.equal(
      rights.history[0].actor,
      rights.configured.find((c: { role: string }) => c.role === 'owner').accessId
    )
    assert.equal(rights.history[1].role, null)
    await click('Firmen')
    await click('Öffnen')
    await page.locator('.firm').filter({ hasText: 'Zweite GmbH' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Neu', exact: true }).count(), 0)
    await click('Bank')
    assert.equal(await page.getByText('Buchung vorschlagen', { exact: true }).count(), 0)
    await click('Firmen')
    assert.equal(await star.getAttribute('aria-pressed'), 'true')
    await click('Öffnen')
    await page.locator('.firm').filter({ hasText: 'Server GmbH' }).waitFor()
    await click('Bank')
    await page
      .locator('.block')
      .filter({ hasText: 'Atelier Monatsmiete 12' })
      .getByText('Buchung vorschlagen')
      .click()
    await page.getByText(/aus 12 früheren Buchungen/).waitFor()
    assert.equal(
      await page.getByRole('combobox', { name: 'Gegenkonto zu Bank 1800' }).inputValue(),
      '6310'
    )
    await click('Schließen')
    await click('Neu')
    await click('Rechnung')
    await field('Geschäftspartner').fill('Büro')
    await field('Leistung oder Referenz').fill('Consulting')
    await field('Betrag in EUR').fill('800')
    await click('Zur Prüfung vorlegen')
    await page.getByText(/Büro · 800/).waitFor()
    assert.equal((await db.read('tests'))?.drafts.length, 2)
    await sales(page)
    await click('Betrieb')
    await click('Lager')
    await page.locator('.stock-row').filter({ hasText: 'KL-44' }).click()
    await field('Mindestbestand').fill('10')
    await click('Minimum ändern')
    await page.locator('.stock-row').filter({ hasText: 'Fehlen 10' }).waitFor()
    await click('Einkauf')
    await click('Hinzufügen')
    await page.locator('select[name=supplier]').selectOption({ label: 'Lieferwerk' })
    await field('Bestellnummer').fill('BE-123')
    await click('Bestellung speichern')
    await click('Wareneingang erfassen')
    await field('Lieferscheinnummer').fill('LE-123')
    await page.getByLabel(/Klemme · Eingang/).fill('4')
    await click('Ins Lager übernehmen')
    await page.getByText('Teillieferung', { exact: true }).waitFor()
    await page.getByText('4 geliefert · 6 offen').waitFor()
    await click('Lager')
    await click('Inventur starten')
    await field('Gezählt · Klemme').fill('3')
    await field('Inventurvermerk').fill('Lager Nord')
    await click('Inventur speichern')
    await page.locator('.stock-row').filter({ hasText: 'Fehlen 7' }).waitFor()
    await click('Einkauf')
    await page.getByText(/1 Stk. fehlen/).waitFor()
    await vat(page, db)
  }
  assert.deepEqual(errors, [])
  console.log(
    'Monatsanalyse, Kontakte, Szenarien, Rechnungs-PDF, Desktop, mobile Navigation, OCR, Freigabe, Storno, Monats- und Jahresprüfung, DATEV, UBL, Anlagen, Bankabgleich, PDF, Aufgaben, Serien, Jahreswechsel, Firmenwechsel, Dashboard, Kanzleipaket, Finanzfragen, Regeleditor, Belegvorschau, Monatsführung, Umsatzsteuer-Voranmeldung und Speicherung OK'
  )
} finally {
  await browser.close()
  await app.close()
  await db.close()
}
