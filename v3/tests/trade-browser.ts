import { strict as assert } from 'node:assert'
import type { Page } from 'playwright'
import { readFile } from 'node:fs/promises'
export async function testTrade(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Rechnungen').click()
  await button('Artikel').click()
  await button('Artikel importieren').click()
  const box = page.locator('.panel .sourcing')
  await page
    .getByLabel('Warenkorbdatei oder Rechnung', { exact: true })
    .setInputFiles('examples/carts/DATANORM.001')
  await box.getByText('DATANORM 4 · 2 Treffer').waitFor()
  const load = (name: string) =>
    box.getByLabel('Kataloge und Angebote').setInputFiles('examples/carts/' + name)
  await load('ids-demo.xml')
  await box.getByText('IDS Connect · 1 Treffer').waitFor()
  await button('Vergleichen').click()
  await box.getByLabel('Vergleichsmenge in m').fill('10')
  const rows = box.locator('section .source-row')
  assert.equal(await rows.count(), 2)
  assert.match(await rows.first().innerText(), /ids-demo.xml · 21,50/)
  await box.getByLabel('Fracht netto in EUR').fill('5')
  assert.match(await rows.first().innerText(), /DATANORM.001 · 24,00/)
  await button('Angebot wählen').click()
  const file = page.waitForEvent('download')
  await button('IDS-Warenkorb laden').click()
  assert.match(
    await readFile(await (await file).path(), 'utf8'),
    /<ArtNo>R-100<\/ArtNo><Qty>10.00<\/Qty>/
  )
  await button('Zur Kalkulation').click()
  await page.locator('.cart-import .cart-rows').filter({ hasText: 'R-100 · EK 2,4' }).last().waitFor()
  await box.locator('summary').first().click()
  await button('Alle Dateien schließen').click()
  await load('rohr.x83')
  await box
    .getByText(/OZ 01.0010/)
    .first()
    .waitFor()
  await box.getByLabel('Bezugsdatei für DATPREIS oder X84').selectOption({ value: '0' })
  const bid = await readFile('examples/carts/rohr.x84', 'utf8')
  for (const [from, to, reason] of [
    ['<Name>LV1', '<Name>LV2', 'Name des Leistungsverzeichnisses'],
    ['<Qty>10', '<Qty>11', 'Menge oder Einheit'],
    ['RNoPart="0010"', 'RNoPart="0011"', 'fehlt im gewählten X83'],
  ]) {
    await box.getByLabel('Kataloge und Angebote').setInputFiles({
      name: 'anderes.x84',
      mimeType: 'application/xml',
      buffer: Buffer.from(bid.replace(from, to)),
    })
    await box.getByRole('alert').filter({ hasText: reason }).waitFor()
  }
  await load('rohr.x84')
  await box.getByText('GAEB X84 · 1 Treffer').waitFor()
  assert.match(await box.innerText(), /EK offen/)
  await box.getByLabel('Einheitspreise als Netto-Einkaufspreise übernehmen').check()
  assert.match(await box.innerText(), /EK 2,20/)
  await button('Treffer auswählen').click()
  await button('Zur Kalkulation').click()
  await page
    .locator('.cart-import .cart-rows')
    .filter({ hasText: 'OZ 01.0010 · Kupferrohr 15 mm liefern' })
    .last()
    .waitFor()
  await button('Abbrechen').click()
  console.log('Lieferantenvergleich, Fracht, DATANORM, IDS und GAEB X83/X84 OK')
}
