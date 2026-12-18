import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import type { Page } from 'playwright'
import { strFromU8, unzipSync } from 'fflate'
import { openV2 } from '../packages/database/v2.ts'
import legacy from '../packages/fachlogik/index.cjs'

export async function nativeStatements(page: Page) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  const pass = 'nur-fuer-test-1234'
  const closing = {
    id: 'alt',
    art: 'JAHRESABSCHLUSS',
    stichtag: '2026-12-31',
    gjVon: '2026-01-01',
    gjBis: '2026-12-31',
    kapital: { gezeichnet: 25000, eingezahlt: 25000 },
    werte: { aktiva: { 'B.IV': 25000 } },
    status: 'ENTWURF',
  }
  const bytes = await legacy.backup.packen(
    {
      unternehmen: { name: 'Beispiel GmbH', steuernummer: '5133081508159' },
      abschluesse: [
        closing,
        { ...closing, id: 'eb', art: 'EROEFFNUNGSBILANZ', stichtag: closing.gjVon },
      ],
    },
    pass
  )
  await click('V2-Datei öffnen')
  await page.getByLabel('V2-Datei (OBZ oder JSON)').setInputFiles({
    name: 'test.obz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  })
  await page.getByLabel('Passwort der Datei').fill(pass)
  await click('Datei öffnen')
  await page.getByText('Jahresabschluss · Beispiel GmbH').waitFor()
  const box = page.locator('.panel')
  await page.setViewportSize({ width: 360, height: 800 })
  assert.ok(await box.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await click('Positionen bearbeiten')
  await page.getByText('Aktiva bearbeiten', { exact: true }).click()
  await page.getByLabel(/^B\.IV ·/).fill('26.000,00')
  await page.getByText('Gewinn und Verlust bearbeiten').click()
  await page.getByLabel(/^gkv\.1 ·/).fill('1000')
  await click('Änderungen übernehmen')
  await page.getByLabel('Neues Passwort').fill(pass)
  await page.getByLabel('Passwort bestätigen').fill(pass)
  const saved = page.waitForEvent('download')
  await click('OBZ herunterladen')
  const copy = await openV2(await readFile(await (await saved).path()), pass)
  assert.equal(
    (copy.abschluesse[0].werte as typeof closing.werte).aktiva['B.IV'].toString(),
    '26.000,00'
  )
  await page.getByRole('combobox', { name: 'Taxonomie' }).selectOption('6.10')
  const bundle = page.getByRole('button', { name: 'Abschlusspaket (ZIP)' }).first()
  assert.ok(await bundle.isDisabled())
  async function fillAddress() {
    await page.getByText('Anschrift für E-Bilanz und PDF', { exact: true }).click()
    for (const [label, value] of [
      ['Straße', 'Testweg'],
      ['PLZ', '12345'],
      ['Ort', 'Musterstadt'],
    ])
      await page.locator('.statement').getByLabel(label, { exact: true }).fill(value)
  }
  await fillAddress()
  const xmlButton = page.getByRole('button', { name: 'E-Bilanz-XML', exact: true })
  assert.ok(await bundle.isDisabled())
  assert.ok(await xmlButton.isDisabled())
  const local = page.waitForEvent('download')
  await click('XBRL')
  const preview = await local
  assert.match(preview.suggestedFilename(), /Prüfdatei\.xbrl$/)
  assert.ok((await readFile(await preview.path())).toString().includes('reportStatus.V'))
  async function complete(opening: boolean) {
    await page.getByText('E-Bilanz · Angaben für diesen Export', { exact: true }).click()
    const field = (name: string) => page.locator('.statement').getByLabel(name)
    await field('Rechnungslegung').selectOption('HAOE')
    await field('Anlagenbestand während').selectOption('none')
    await field('Kontennachweise bei Direkteingabe').fill(
      opening ? '1800;25000\n2900;-25000' : '1800;26000\n2900;-25000\n4400;-1000'
    )
    if (!opening) {
      assert.ok(await xmlButton.isDisabled())
      await field('Betriebsvermögen Ende Vorjahr').fill('25000')
      for (const label of [
        'Kapitalanpassung Vorjahr',
        'Entnahmen und Ausschüttungen',
        'Einlagen in EUR',
      ])
        await field(label).fill('0')
    }
  }
  await complete(false)
  assert.ok(await bundle.isEnabled())
  const business = page
    .locator('.statement')
    .getByLabel('Wirtschafts-Identifikationsnummer', { exact: true })
  await business.fill('DE123456788-00000')
  assert.ok(await bundle.isDisabled())
  await business.fill('DE123456788-00001')
  assert.ok(await bundle.isEnabled())
  const zip = page.waitForEvent('download')
  await click('Abschlusspaket (ZIP)')
  const files = unzipSync(await readFile(await (await zip).path()))
  assert.ok(strFromU8(files['Entwurf.xbrl']).includes('26000.00'))
  assert.ok(strFromU8(files['Entwurf.xbrl']).includes('STWID contextRef="D">DE123456788-00001<'))
  assert.ok(strFromU8(files['Entwurf.xbrl']).includes('de-gaap-ci-2026-04-01'))
  assert.match(strFromU8(files['EBilanz-Entwurf.xml']), /<EBilanz [^>]+version="000002">/)
  assert.equal(strFromU8(files['Abschluss-Entwurf.pdf'].slice(0, 4)), '%PDF')
  const end = page.getByLabel('Ende des ersten Wirtschaftsjahres')
  assert.equal(await end.count(), 0)
  await page.getByLabel('Firma und Abschluss').selectOption('1')
  await fillAddress()
  await complete(true)
  assert.equal(await end.inputValue(), '2026-12-31')
  await end.fill('2027-01-01')
  assert.ok(await bundle.isDisabled())
  await end.fill('2026-09-30')
  await page.locator('.statement').getByLabel('Steuernummer', { exact: true }).fill('')
  assert.ok(await bundle.isDisabled())
  await page.getByLabel('Vierstellige Bundesfinanzamtsnummer', { exact: false }).fill('5133')
  assert.ok(await bundle.isEnabled())
  const opening = page.waitForEvent('download')
  await click('E-Bilanz-XML')
  const xml = (await readFile(await (await opening).path())).toString()
  assert.match(xml, /<stichtag>20260101<\/stichtag>/)
  assert.ok(xml.includes('<xbrli:endDate>2026-09-30</xbrli:endDate>'))
  assert.ok(xml.includes('companyId.BF4 contextRef="D">5133<'))
  assert.ok(!xml.includes('00000000000'))
  await click('Schließen')
  await page.setViewportSize({ width: 1280, height: 720 })
  await click('Abschluss')
  await click('E-Bilanz')
  await page.getByText('Abschluss exportieren').waitFor()
  await click('Monate')
  await click('Übersicht')
}
