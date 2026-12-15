import { testTrade } from './trade-browser.ts'
import { jobsBrowser } from './jobs-browser.ts'
import { conditions } from './conditions-browser.ts'
import { basket } from './gc-example.ts'
import { example } from './ws-example.ts'
import { PDFDocument } from 'pdf-lib'
import { readFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import type { Page } from 'playwright'
export async function sales(page: Page) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  const field = (name: string) =>
    page.locator('.panel, .document-page').getByLabel(name, { exact: true })
  await click('Rechnungen')
  await click('Mahnwesen')
  const late = page.locator('.block').filter({ hasText: 'Nordwerk' })
  await late.locator('summary').click()
  await click('Versand vermerken')
  await late.getByText(/Letzter Vermerk/).waitFor()
  await click('Rechnungsserien')
  await click('Rechnungsserie anlegen')
  await field('Name der Rechnungsserie').fill('Jahresvertrag')
  await field('Erster Termin').fill('2024-01-31')
  await click('Rechnungsserie speichern')
  await page.locator('.plan-dates label').filter({ hasText: '29.02.2024' }).click()
  await click('Rechnungsentwürfe vorbereiten (1)')
  await page
    .locator('.block')
    .filter({ hasText: 'Serientermin 29.02.2024' })
    .getByText('Freigeben')
    .click()
  await click('Rechnungen')
  await click('Artikel')
  await testTrade(page)
  await click('Artikel importieren')
  await field('Warenkorbdatei oder Rechnung').setInputFiles({
    name: 'shop.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      '"SKU";"QTY";"TITLE";"SINGLE_PRICE";"TOTAL_PRICE";"ITEM_COMMISSION";"CART_COMMISSION"\n"WS 01";"3";"Muster";"2,25";"6,75";"";""'
    ),
  })
  await page
    .locator('.cart-import')
    .getByText(/Auswahl · 6,75/)
    .waitFor()
  assert.equal(
    await page.getByRole('button', { name: 'Auswahl übernehmen (1)', exact: true }).isDisabled(),
    true
  )
  await page
    .locator('.cart-import')
    .getByRole('checkbox', { name: /SINGLE_PRICE/ })
    .check()
  assert.equal(await field('Aufschlag in %').inputValue(), '0')
  await field('USt für Auswahl (%)').fill('19')
  await click('Auswahl übernehmen (1)')
  await page
    .locator('.contact-preview')
    .getByText(/VK 2,25.*EK 2,25/)
    .waitFor()
  await click('Schließen')
  for (const kind of ['Artikel', 'Vorlage']) {
    await click(kind + ' anlegen')
    await field('Interner Name').fill(kind === 'Artikel' ? 'Klemme' : 'Montagestunde')
    if (kind === 'Artikel') await field('Artikelnummer').fill('KL-44')
    await field('Rechnungstext').fill(kind === 'Artikel' ? 'Klemme' : 'Montage {{Ort}}')
    await field('Verkaufspreis netto (€)').fill('10')
    await field('USt (%)').fill('19')
    await click(kind + ' speichern')
    await page.locator('.panel').waitFor({ state: 'hidden' })
  }
  await click('Posten')
  await click('Posten erfassen')
  assert.ok(await page.locator('aside').isVisible())
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.ok(await page.locator('.document-page').evaluate((el) => el.clientWidth === el.scrollWidth))
  await field('Geschäftspartner').fill('Elbtal AG')
  await field('Leistung oder Referenz').fill('Mischauftrag')
  await field('Fällig am').fill('2024-12-30')
  for (const item of ['Klemme', 'Montagestunde']) {
    await click('Artikel oder Vorlage')
    await page.locator('.article-chooser button').filter({ hasText: item }).click()
  }
  await click('Zur Prüfung vorlegen')
  await page.locator('.document-page [role=alert]').waitFor()
  const sku = field('Artikelnummer (optional)').first()
  assert.ok(await sku.isHidden())
  await click('Position 1 Details')
  assert.equal(await sku.inputValue(), 'KL-44')
  assert.ok(await sku.isVisible())
  await click('Position 1 Details')
  await field('Bezeichnung').nth(1).fill('Montage Hamburg')
  const pdf = await PDFDocument.create()
  pdf.addPage()
  const input = field('Warenkorbdatei oder Rechnung')
  await click('Warenkorb oder Rechnung importieren')
  await input.setInputFiles({
    name: 'scan.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  })
  await page
    .locator('.cart-import [role=alert]')
    .filter({ hasText: 'eingebettete XML-Rechnung' })
    .waitFor()
  async function loadTable(name: string, pages: ReturnType<typeof example>) {
    const table = await PDFDocument.create()
    for (const cells of pages) {
      const sheet = table.addPage()
      for (const { str, x, y } of cells) sheet.drawText(str, { x, y, size: 7 })
    }
    await input.setInputFiles({
      name,
      mimeType: 'application/pdf',
      buffer: Buffer.from(await table.save()),
    })
  }
  await loadTable('warenkorb.PDF', basket())
  await page
    .locator('.cart-import')
    .getByText(/Auswahl · 18,30/)
    .waitFor()
  assert.equal(await field('USt für Auswahl (%)').inputValue(), '')
  assert.equal(await field('Aufschlag in %').inputValue(), '0')
  await field('USt für Auswahl (%)').fill('19')
  await click('Auswahl übernehmen (2)')
  assert.equal(await field('Einzelpreis netto (€)').last().inputValue(), '2,2')
  await click('Position 4 entfernen')
  await click('Position 3 entfernen')
  await click('Warenkorb oder Rechnung importieren')
  await loadTable('ws.pdf', example('Rechnung'))
  await page
    .locator('.cart-import')
    .getByText(/Auswahl · 2,50/)
    .waitFor()
  assert.equal(await field('USt für Auswahl (%)').inputValue(), '19')
  await click('Auswahl übernehmen (1)')
  assert.equal(await field('Einzelpreis netto (€)').last().inputValue(), '0,8333')
  await click('Position 3 entfernen')
  await click('Warenkorb oder Rechnung importieren')
  await page.getByRole('combobox', { name: 'Aus OpenBilanz' }).selectOption({ value: 'invoice-order' })
  await page.locator('.cart-rows').getByText(/K-42/).waitFor()
  await page
    .locator('.cart-rows')
    .getByText(/VK offen/)
    .waitFor()
  await field('Aufschlag in %').fill('25')
  await field('USt für Auswahl (%)').fill('19')
  await click('Auswahl übernehmen (1)')
  await pdf.attach(await readFile('examples/carts/zugferd.xml'), 'factur-x.xml', {
    mimeType: 'application/xml',
  })
  for (const file of [
    'rechnung.pdf',
    'rechnung.xml',
    'zugferd.xml',
    'bestellung.xml',
    'peppol.xml',
    'punchout.cxml',
    'oci.txt',
    'warenkorb.csv',
  ]) {
    await click('Warenkorb oder Rechnung importieren')
    await input.setInputFiles(
      file.endsWith('pdf')
        ? { name: file, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) }
        : 'examples/carts/' + file
    )
    assert.equal(
      await page.locator('.document-page').getByText('Zur Prüfung vorlegen').isDisabled(),
      true
    )
    await page.locator('.cart-rows').getByText(/K-42/).waitFor()
    if (file.endsWith('csv')) {
      await click('Alle abwählen')
      await page.locator('.cart-rows input').first().check()
    }
    await field('Aufschlag in %').fill('25')
    await field('USt für Auswahl (%)').fill('19')
    await click('Auswahl übernehmen (1)')
    assert.equal(await field('Einzelpreis netto (€)').last().inputValue(), '3')
    assert.equal(await field('Menge').last().inputValue(), '2,5')
  }
  await click('Position 1 nach unten')
  assert.equal(await field('Bezeichnung').first().inputValue(), 'Montage Hamburg')
  await click('Zur Prüfung vorlegen')
  const order = page.locator('.block').filter({ hasText: 'Mischauftrag' })
  await order.getByText(/104,13/).waitFor()
  await order.getByText('Freigeben').click()
  await click('Kontakte')
  await page.locator('.partner summary').filter({ hasText: 'Elbtal AG' }).click()
  await page.locator('.partner button').filter({ hasText: 'Mischauftrag' }).click()
  await page.getByText('11 Positionen anzeigen').waitFor()

  await click('Kalkulation')
  await page.getByRole('combobox', { name: 'Preiskalkulation' }).selectOption('margin')
  for (const [name, value] of [
    ['Marge in %', '20'],
    ['USt Anfahrt (%)', '19'],
    ['Einfache Strecke (km)', '25'],
    ['Fahrzeit je Strecke (Min.)', '30'],
    ['Grundpreis je Einsatz (€)', '12'],
    ['Freikilometer je Einsatz', '10'],
    ['Preis pro km (€)', '0,75'],
    ['Fahrzeit je Person (€/Std.)', '45'],
    ['Personen', '2'],
    ['Parken, Maut und weitere Kosten je Einsatz (€)', '4'],
  ])
    await page.getByLabel(name, { exact: true }).fill(value)
  await page
    .locator('.price-preview')
    .first()
    .getByText(/100,00/)
    .waitFor()
  await page
    .locator('.price-preview')
    .last()
    .getByText(/136,00/)
    .first()
    .waitFor()
  await click('Kalkulation speichern')
  await page.getByText('Änderung übernommen', { exact: true }).first().waitFor()
  await click('Angebote')
  await click('Angebot erstellen')
  await field('Angebotsnummer').fill('AN-1')
  await field('Kundenname').fill('Dorf')
  await field('Straße und Hausnummer').fill('Kieler Straße 2')
  await field('Postleitzahl').fill('10000')
  await field('Stadt').fill('Berlin')
  await field('Betreff').fill('Heizkörper')
  await click('Warenkorb oder Rechnung importieren')
  await input.setInputFiles('examples/carts/material.xlsx')
  await page
    .locator('.cart-rows')
    .getByText(/Kupferrohr/)
    .waitFor()
  assert.equal(await field('Marge in %').inputValue(), '20')
  await field('USt für Auswahl (%)').fill('19')
  await click('Auswahl übernehmen (2)')
  await click('Arbeitszeit hinzufügen')
  await field('Tätigkeit').fill('Montage Ventil')
  await field('Stunden').fill('2,5')
  await field('Stundensatz netto (€)').fill('60')
  await field('USt (%)').last().fill('19')
  await click('Anfahrt hinzufügen')
  assert.equal(await field('Einfache Strecke (km)').inputValue(), '25')
  await page
    .locator('.document-page')
    .getByText(/448,63/)
    .waitFor()
  await click('Kontakte')
  await click('Angebot fortsetzen')
  assert.equal(await field('Kundenname').inputValue(), 'Dorf')
  assert.equal(await field('Stunden').inputValue(), '2,5')
  assert.equal(await field('Einfache Strecke (km)').inputValue(), '25')
  await click('Angebot speichern')
  await page
    .locator('.block')
    .filter({ hasText: 'AN-1' })
    .getByText(/448,63/)
    .first()
    .waitFor()
  await click('Neu')
  await click('Rechnung')
  await field('Leistung oder Referenz').click()
  await page.getByRole('option', { name: /AN-1 · Heizkörper/ }).click()
  assert.equal(await field('Stunden').inputValue(), '2,5')
  await click('Warenkorb oder Rechnung importieren')
  await input.setInputFiles('examples/carts/material.xlsx')
  assert.equal(await field('Marge in %').inputValue(), '20')
  await click('Nur Preise aktualisieren (2)')
  assert.equal(await field('Menge').count(), 2)
  await field('Einfache Strecke (km)').fill('20')
  await field('Anzahl Einsätze').fill('2')
  await field('Stunden').fill('3')
  await field('Arbeitstag (optional)').fill('2024-01-02')
  await page
    .locator('.document-page')
    .getByText(/628,32/)
    .waitFor()
  await click('Rechnungsentwurf anlegen')
  const converted = page.locator('.block').filter({ hasText: 'Heizkörper' })
  await converted.getByText(/628,32/).waitFor()
  await converted.getByText('Freigeben').click()
  await click('Rechnungen')
  await click('Angebote')
  await page.getByText('In Rechnung übernommen', { exact: true }).waitFor()
  await conditions(page)
  await jobsBrowser(page)
}
