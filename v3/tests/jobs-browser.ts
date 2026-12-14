import { strict as assert } from 'node:assert'
import type { Page } from 'playwright'
export async function jobsBrowser(page: Page) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  const field = (name: string) => page.locator('.panel').getByLabel(name, { exact: true })
  const closed = () => page.locator('.panel').waitFor({ state: 'hidden' })
  const quote = page.locator('.block').filter({ hasText: 'AN-2' })
  await quote.getByText('Status und Wiedervorlage').click()
  await page.getByRole('combobox', { name: 'Angebotsstatus' }).selectOption('Versendet')
  await field('Nachfassen am').fill('2024-12-15')
  await click('Status speichern')
  await closed()
  await quote.getByText('Nachfassen · 15.12.2024').waitFor()
  await quote.getByText('Als Auftrag übernehmen').click()
  assert.equal(await field('Stadt').inputValue(), 'Kiel')
  await field('Stundensatz netto (€)').fill('60')
  await field('Kosten pro Stunde (€)').fill('30')
  await field('USt für neue Leistungen (%)').fill('19')
  await click('Auftrag speichern')
  await click('Aus Angebot übernehmen')
  assert.equal(await field('EK netto je Einheit (€)').first().inputValue(), '16,8')
  await field('Interne Kosten je Einsatz (€)').fill('26')
  await click('Leistungen speichern')
  await closed()
  await click('Zeit erfassen')
  await field('Person oder Kürzel').fill('LM')
  await field('Bis').fill('11:00')
  await field('Pause (Minuten)').fill('30')
  await field('Tätigkeit').fill('Anschlüsse erneuert')
  await click('Arbeitszeit speichern')
  await closed()
  await page
    .locator('.job-entry')
    .getByText(/150,00/)
    .waitFor()
  await click('Dokumente')
  await click('Briefpapier')
  for (const [name, value] of [
    ['Straße und Hausnummer', 'Teststraße 1'],
    ['Postleitzahl', '01234'],
    ['Stadt', 'Hamburg'],
    ['Kontakt-E-Mail', 'test@example.org'],
    ['Steuernummer der Firma', '123'],
    ['Zahlungskonto (IBAN)', 'DE89370400440532013000'],
  ]) {
    await field(name).fill(value)
  }
  await click('Briefpapier speichern')
  await closed()
  await click('Auftragsbestätigung erstellen')
  await click('PDF-Vorschau')
  await page.locator('.invoice-preview canvas').waitFor({ timeout: 20000 })
  await click('Ausstellen und PDF laden')
  await closed()
  await click('Lieferschein erstellen')
  await field('Liefermenge 1').fill('0,5')
  await click('PDF-Vorschau')
  await click('Ausstellen und PDF laden')
  await closed()
  await click('Lieferschein erstellen')
  assert.equal(await field('Liefermenge 1').inputValue(), '1,5')
  assert.equal(await field('Dokumentnummer').inputValue(), 'LS-2024-002')
  await click('Schließen')
  await click('Nachkalkulation')
  await page.locator('.job-result').getByText(/14,50/).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  for (const k of ['Leistungen', 'Dokumente', 'Abrechnung', 'Nachkalkulation']) {
    await click(k)
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Auftrag überläuft ' + k
    )
  }
  await page.setViewportSize({ width: 1280, height: 910 })
  await click('Auftrag abrechnen')
  await page.getByRole('combobox', { name: 'Abrechnungsart' }).selectOption('partial')
  await field('Leistungsstand').fill('Ventile eingebaut')
  await page.locator('.job-pick').first().click()
  await click('Rechnungsentwurf anlegen')
  const bill = page.locator('.block').filter({ hasText: 'Ventile eingebaut' })
  await bill.getByText(/51,41/).waitFor()
  await bill.getByText('Ablehnen').click()
  await bill.waitFor({ state: 'hidden' })
  await click('Aufträge')
  await page.locator('.job-tile').filter({ hasText: 'Erneuerung' }).click()
  await click('Auftrag abrechnen')
  await page.getByRole('combobox', { name: 'Abrechnungsart' }).selectOption('final')
  assert.equal(await page.locator('.job-pick input:checked').count(), 4)
  await field('Leistungsstand').fill('Abnahme')
  await click('Rechnungsentwurf anlegen')
  await page.locator('.block').filter({ hasText: 'Abnahme' }).getByText('Freigeben').click()
  await page.locator('.block').filter({ hasText: 'Abnahme' }).waitFor({ state: 'hidden' })
  await click('Aufträge')
  await page.locator('.job-tile').getByText('Abgerechnet').waitFor()
  await click('Kontakte')
  await click('CSV importieren')
  await field('Kontaktdatei').setInputFiles({
    name: 'Kontakte.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Firma;E-Mail;Art\nBerg GmbH;berg@example.org;Kunde\nLieferwerk;test@example.org;Lieferant'
    ),
  })
  await click('Kontakte übernehmen (1)')
  await closed()
  await page.getByText('Lieferwerk', { exact: true }).first().waitFor()
  await click('Rechnungen')
  await click('Artikel')
  await click('Artikel importieren')
  await field('Warenkorbdatei oder Rechnung').setInputFiles('examples/carts/material.xlsx')
  await field('USt für Auswahl (%)').fill('19')
  await click('Auswahl übernehmen (2)')
  await click('Artikel übernehmen (2)')
  await closed()
  await page.locator('.block').filter({ hasText: 'V-100' }).getByText(/24,00/).waitFor()
}
