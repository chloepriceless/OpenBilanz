import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import type { Page } from 'playwright'
import { strFromU8, unzipSync } from 'fflate'
import { openV2 } from '../packages/database/v2.ts'
import legacy from '../packages/accounting/legacy.cjs'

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
    { unternehmen: { name: 'Beispiel GmbH', steuernummer: '1234567890123' }, abschluesse: [closing] },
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
  const zip = page.waitForEvent('download')
  await click('Abschlusspaket (ZIP)')
  const files = unzipSync(await readFile(await (await zip).path()))
  assert.ok(strFromU8(files['Entwurf.xbrl']).includes('26000.00'))
  assert.ok(strFromU8(files['Entwurf.xbrl']).includes('de-gaap-ci-2026-04-01'))
  assert.equal(strFromU8(files['Abschluss-Entwurf.pdf'].slice(0, 4)), '%PDF')
  await click('Schließen')
  await page.setViewportSize({ width: 1280, height: 720 })
  await click('Abschluss')
  await click('E-Bilanz')
  await page.getByText('Abschluss exportieren').waitFor()
  await click('Monate')
  await click('Übersicht')
}
