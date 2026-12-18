import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import type { Page } from 'playwright'
import { empty, type State } from '../packages/core/schema.ts'

// Firma mit sauber getrennt gebuchter Umsatzsteuer für den UStVA-Bildschirm.
export function vatState(): State {
  const s = empty('Zypresse Handel GmbH', 2026)
  const add = (id: string, date: string, debit: string, credit: string, euro: number) =>
    s.entries.push({ id, date, text: 'UStVA ' + id, cents: euro * 100, debit, credit, locked: false })
  add('erl19', '2026-03-02', '1800', '4400', 1000)
  add('ust19', '2026-03-02', '1800', '3806', 190)
  add('erl7', '2026-03-05', '1800', '4300', 200)
  add('ust7', '2026-03-05', '1800', '3801', 14)
  add('vst', '2026-03-09', '1406', '1800', 38)
  add('rc', '2026-05-04', '1407', '3837', 19)
  s.bank.push({ id: 'sale', date: '2026-07-12', incoming: true, text: 'Sommerverkauf', cents: 11900 })
  return s
}

type Store = { read(tenant: string): Promise<State | null> }
export async function vat(page: Page, db: Store) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  const nav = (name: string) => page.locator('nav button').filter({ hasText: name }).first().click()
  // Demo-Journal mit brutto gebuchten Erlösen: gesperrt statt falscher Kennzahlen
  await nav('Umsatzsteuer')
  await page.getByRole('heading', { name: 'Umsatzsteuer', exact: true, level: 1 }).waitFor()
  await page.getByText('Aufbereitung gesperrt').waitFor()
  await page
    .getByText(/Vermutlich wurden Erlöse brutto gebucht/)
    .first()
    .waitFor()
  assert.equal(await page.getByText('Für ELSTER', { exact: true }).count(), 0)

  await nav('Firmen')
  await page
    .locator('.company-card')
    .filter({ hasText: 'Zypresse Handel GmbH' })
    .getByText('Öffnen')
    .click()
  await page.locator('.firm').filter({ hasText: 'Zypresse Handel GmbH' }).waitFor()
  await nav('Umsatzsteuer')
  await page.getByRole('combobox', { name: /^Voranmeldungszeitraum/ }).selectOption('2026-03')
  await page.getByText('Kennzahlen · März 2026').waitFor()
  await page.getByText('Abgabe und Zahlung bis').waitFor()
  await page.getByText('10.04.2026', { exact: true }).waitFor()
  // Nachvollziehen: Kennzahl öffnet ihre Buchungen, eine Buchung ihre Details
  await click('Steuerpflichtige Umsätze zum Steuersatz von 19 %')
  await page.getByRole('heading', { name: 'Buchungen zu Kz 81' }).waitFor()
  await page.locator('.listline').filter({ hasText: 'UStVA erl19' }).click()
  await page.locator('.panel').getByText('UStVA erl19').first().waitFor()
  await click('Schließen')
  const value = (kz: string) =>
    page
      .locator('.listline')
      .filter({ hasText: new RegExp('^Kz ' + kz) })
      .locator('b')
      .innerText()
  assert.equal(await value('81'), '1000')
  assert.equal(await value('66'), '38,00')
  assert.equal(await value('83'), '166,00')
  const [file] = await Promise.all([page.waitForEvent('download'), click('PDF herunterladen')])
  assert.equal((await readFile(await file.path())).subarray(0, 5).toString(), '%PDF-')
  await page.getByLabel('Übermittelt am').fill('2026-04-08')
  const protocol = page.getByLabel('Kz 83 laut ELSTER-Protokoll in EUR')
  await protocol.fill('100000000000,00')
  await click('Als übermittelt festhalten')
  await page.getByText('Kz 83 liegt außerhalb des zulässigen ELSTER-Betragsbereichs.').waitFor()
  assert.equal((await db.read('ust'))?.business?.filings?.length ?? 0, 0)
  await protocol.fill('166,00')
  await click('Als übermittelt festhalten')
  await page.getByText(/Als übermittelt festgehalten am 08\.04\.2026/).waitFor()
  assert.equal((await db.read('ust'))?.business?.filings?.[0].reported83, 16600)
  assert.deepEqual((await db.read('ust'))?.business?.filings?.[0].values, {
    '81': 100000,
    '86': 20000,
    '66': 3800,
    '83': 16600,
  })
  // Drittlandsanteil: bleibt bei gesperrter oder ungültiger Eingabe bearbeitbar, ELSTER-Werte ruhen.
  const period = page.getByRole('combobox', { name: /^Voranmeldungszeitraum/ })
  const third = page.getByLabel(/Davon Bauleistungen oder Leistungen aus dem Drittland/)
  await period.selectOption('2026-05')
  await page.getByText('Kennzahlen · Mai 2026').waitFor()
  await third.fill('200')
  await page.getByText('Aufbereitung gesperrt').waitFor()
  await third.fill('abc')
  await page.getByText('Betrag mit höchstens zwei Nachkommastellen eingeben.').waitFor()
  assert.equal(await page.getByText('Für ELSTER', { exact: true }).count(), 0)
  await third.fill('100')
  await page.getByText('Für ELSTER', { exact: true }).waitFor()
  assert.equal(await value('84'), '100')
  await third.fill('50')
  // Einstellungen: Quartal mit Dauerfristverlängerung
  await page.getByRole('combobox', { name: /^Abgaberhythmus/ }).selectOption('quarter')
  await page.getByLabel(/Dauerfristverlängerung \(§ 46 UStDV/).check()
  await click('Einstellungen speichern')
  await page.getByText('Vierteljährlich · Dauerfristverlängerung · Soll-Versteuerung').waitFor()
  assert.deepEqual((await db.read('ust'))?.business?.vat, {
    period: 'quarter',
    extension: true,
    cash: false,
  })
  // Der Mai-Anteil gilt nicht für das 1. Quartal: Mit dem neuen Rhythmus ist die Eingabe leer.
  await page.getByText('Kennzahlen · 1. Quartal 2026').waitFor()
  assert.equal(await third.count(), 0)
  await period.selectOption('2026-Q1')
  await page.getByText('11.05.2026', { exact: true }).waitFor()
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Umsatzsteuer überläuft'
  )

  await nav('Bank')
  await page
    .locator('.block')
    .filter({ hasText: 'Sommerverkauf' })
    .getByText('Buchung vorschlagen')
    .click()
  await click('Einfach')
  const tax = page.getByLabel('Steuer im Bruttobetrag')
  assert.equal(await tax.inputValue(), '')
  await click('1200 · Forderung')
  assert.equal(await tax.count(), 0)
  await click('4300 · 7 %')
  assert.equal(await tax.inputValue(), '7')
  await page.getByText('SKR04-Konten und Buchungshilfe').click()
  await page.getByLabel('Konto oder Stichwort').fill('4400')
  const hit = page.locator('.panel .block').filter({ hasText: '4400 · Erlöse 19 % USt' })
  await hit.getByText(/Standard-Erlöskonto/).waitFor()
  await hit.getByText('Als Gegenkonto').click()
  assert.equal(await tax.inputValue(), '19')
  await page.getByText(/Netto 100,00.*USt 19 %.*19,00.*3806/).waitFor()
  await click('Zur Prüfung vorlegen')
  const draft = page.locator('.block').filter({ hasText: 'Sommerverkauf' })
  await draft.getByText(/Netto 100,00.*3806/).waitFor()
  await draft.getByText('Freigeben').click()
  await draft.waitFor({ state: 'hidden' })
  await nav('Umsatzsteuer')
  await period.selectOption('2026-Q3')
  await page.getByText('Kennzahlen · 3. Quartal 2026').waitFor()
  assert.equal(await value('81'), '100')
  assert.equal(await value('83'), '19,00')
  const state = (await db.read('ust'))!
  assert.equal(state.bank[0].entry, state.entries.at(-2)?.id)
  assert.equal(state.entries.at(-1)?.taxOf, state.bank[0].entry)

  await nav('Verzeichnis')
  await page.getByText('Währungsrechner · Stichtagsbewertung').click()
  await page.getByLabel('Betrag in Fremdwährung').fill('1.000,00')
  await page.getByLabel('Kurs in EUR je Einheit am Stichtag').fill('0.925')
  await page.getByLabel('Buchwert in EUR').fill('900')
  const impact = page.locator('.listline').filter({ hasText: 'GuV-Wirkung' }).locator('b')
  assert.match(await impact.innerText(), /^25,00/)
  await page.getByLabel('Restlaufzeit').selectOption('13')
  assert.match(await impact.innerText(), /^0,00/)
  await page.getByRole('combobox', { name: 'Posten', exact: true }).selectOption('schulden')
  assert.match(await impact.innerText(), /^-25,00/)
  assert.equal((await db.read('ust'))?.revision, state.revision)
}
