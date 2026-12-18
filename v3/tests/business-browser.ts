import { strict as assert } from 'node:assert'
import type { Page } from 'playwright'
export async function business(page: Page, server = false) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  const fill = (name: string, value: string) => page.getByLabel(name, { exact: true }).fill(value)
  await click('Betrieb')
  await page.getByText('Liquidität und Ergebnis').waitFor()
  if (!server) {
    await click('EÜR')
    await page.getByText('Kleinunternehmer · § 19 UStG').waitFor()
    await fill('Gesamtumsatz laufendes Jahr in € (optional)', '26000')
    await click('Steuerstatus speichern')
    await page.getByText(/Bei Tätigkeitsaufnahme in diesem Jahr ist die Grenze/).waitFor()
    await click('Fahrtenbuch')
    await click('Fahrt erfassen')
    await fill('Fahrzeug oder Kennzeichen', 'KI-OB 42')
    await fill('Startort', 'Kiel')
    await fill('Zielort', 'Bordesholm')
    await fill('km-Stand Start', '201')
    await fill('km-Stand Ende', '226')
    await fill('Zweck und Geschäftspartner', 'Wartung im Musterwerk')
    await fill('Kosten je km in €', '0,44')
    await fill('Parken in €', '2,30')
    await click('Fahrt speichern')
    await page
      .locator('.business summary')
      .filter({ hasText: /25 km.*13,30/ })
      .waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    for (const tab of [
      'Überblick',
      'EÜR',
      'Lager',
      'Einkauf',
      'Fahrtenbuch',
      'Lernvorschläge',
      'Verbindungen',
    ]) {
      await click(tab)
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Überbreite in ' + tab
      )
    }
    await page.setViewportSize({ width: 1280, height: 910 })
  } else {
    await click('Verbindungen')
    await fill('Beraternummer', '12345')
    await fill('Mandantennummer', '456')
    await page.locator('select[name=month]').selectOption('2')
    await click('Kanzleilink erstellen')
    const url = await page.getByLabel(/Link jetzt sichern/).inputValue()
    const portal = await page.context().browser()!.newPage()
    try {
      await portal.goto(url)
      const download = portal.waitForEvent('download')
      await portal.getByRole('button', { name: 'Monatspaket herunterladen' }).click()
      assert.equal((await download).suggestedFilename(), 'Kanzlei.zip')
      assert.ok(!portal.url().includes('share='))
      await click('Widerrufen')
      await page.getByText('Zugang widerrufen.').waitFor()
      await portal.goto('about:blank')
      await portal.goto(url)
      await portal.getByText(/Freigabe nicht verfügbar/).waitFor()
    } finally {
      await portal.close()
    }
  }
  await click('Übersicht')
}
