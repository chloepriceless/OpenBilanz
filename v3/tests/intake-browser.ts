import { strict as assert } from 'node:assert'
import type { Browser } from 'playwright'
import { eml } from './intake-fixture.ts'

export async function testMail(browser: Browser, url: string) {
  const page = await browser.newPage({ locale: 'de-DE' })
  page.setDefaultTimeout(10000)
  const errors: string[] = [],
    sent: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (req.method() === 'POST') sent.push(req.url())
  })
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  try {
    await page.goto(url)
    await click('Belege')
    await click('Eingang öffnen')
    await page.setViewportSize({ width: 375, height: 790 })
    const file = page.getByLabel('E-Mail oder Rechnung auswählen')
    await file.setInputFiles({ name: 'test.eml', mimeType: 'message/rfc822', buffer: eml })
    await page
      .getByText(/Testlieferant Nord · OB-114477/)
      .first()
      .waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.getByText('Original prüfen', { exact: true }).click()
    await page.locator('.preview-file pre').filter({ hasText: 'OB-114477' }).first().waitFor()
    await click('Als Beleg übernehmen')
    await page.getByText('Eingangsrechnung vorbereiten', { exact: true }).click()
    assert.equal(await page.getByLabel('Offener Betrag in EUR').inputValue(), '109,00')
    assert.equal(await page.getByLabel('Fällig am', { exact: true }).inputValue(), '2026-04-02')
    await click('Verbindlichkeit zur Prüfung einreichen')
    await page.getByRole('heading', { name: 'Posteingang' }).first().waitFor()
    assert.deepEqual(errors, [])
    assert.deepEqual(sent, [])
    console.log('Lokaler EML-Import, XML, Beleg und Verbindlichkeit ohne Übertragung OK')
  } finally {
    await page.close()
  }
}
