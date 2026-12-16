import { mockStripe } from './stripe-fixture.ts'
import { settings } from '../apps/intake/sources.ts'
import { encryptReceipt, uploadToken, destination } from '../packages/vault/intake.ts'
import { readMail } from '../packages/documents/incoming.ts'
import { eml, xmlBill } from './intake-fixture.ts'
import { empty } from '../packages/core/schema.ts'
import { encryptBackup, decryptBackup } from '../packages/database/encrypted-backup.ts'
import { receiptBytes } from './receipt.ts'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'
import { randomBytes, createHash, generateKeyPairSync } from 'node:crypto'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { Storage, organization } from '../apps/hosting/storage.ts'
import { hosting } from '../apps/hosting/server.ts'
process.env.OB_PUBLIC_IPV4 = '192.0.2.22'
process.env.OB_CUSTOMER_IPV6 = '2001:db8:0:1:b13:'
const db = new Storage(':memory:', randomBytes(32))
const admin = organization('verwaltung.localhost', { status: 'active', paidThrough: '', cents: 0 })
db.save(admin.org)
const pair = generateKeyPairSync('rsa', { modulusLength: 3072 })
const supportKey = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
const port = process.env.OB_PAIR_TEST ? 13338 : 35000 + Math.floor(Math.random() * 8000)
const stripe = mockStripe()
const messages: { to: string; text: string }[] = []
const app = await hosting({
  sandbox: stripe.config,
  sendMail: async (message) => {
    messages.push(message)
  },
  db,
  host: 'localhost',
  testPort: port,
  registration: 'direct',
  assets: resolve('apps/web/dist'),
  supportKey,
})
await app.listen({ host: '127.0.0.1', port })
const browser = await chromium.launch()
const requests: string[] = []
const pages: Page[] = []
async function page(host: string) {
  const p = await browser.newPage({ locale: 'de-DE' })
  pages.push(p)
  p.setDefaultTimeout(7500)
  const c = await p.context().newCDPSession(p)
  await c.send('WebAuthn.enable')
  await c.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: true,
    },
  })
  p.on('pageerror', (e) => console.error(e.message))
  p.on('request', (req) => {
    if (req.method() === 'POST') requests.push(req.postData() ?? '')
  })
  p.on('response', (res) => {
    if (res.status() >= 400) console.log(res.status(), new URL(res.url()).pathname)
  })
  await p.goto('http://' + host + ':' + port + '/')
  return p
}
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()
async function enroll(p: Page, code: string, key?: string, direct = false) {
  await click(p, 'Einmalcode verwenden')
  await p.getByLabel(/^Einmalcode/).fill(code)
  await click(p, 'Einmalcode prüfen')
  if (key) await p.getByLabel('Wiederherstellungsschlüssel', { exact: true }).fill(key)
  if (p.url().includes('verwaltung.')) await p.getByText('Anbieter-Passkey einrichten').waitFor()
  else if (!key) {
    key = await p.locator('.vk-secret code').innerText()
    await p.getByLabel('Gesicherten Schlüssel erneut eingeben').fill(key)
    await p.getByRole('checkbox').check()
  }
  await click(p, 'Passkey einrichten')
  if (key) {
    await p.getByText('Tresor entsperren').waitFor()
    const check = p.getByLabel('Auf diesem Gerät mit Passkey entsperren')
    if (await check.count()) await check.check()
    await click(p, 'Entsperren')
    if (direct) await p.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
    else await p.getByText('Meine Firmen', { exact: true }).waitFor()
  }
  return key
}
try {
  const provider = await page(admin.org.domain)
  await enroll(provider, admin.code)
  const applicant = await page('anmelden.localhost')
  await applicant.setViewportSize({ width: 375, height: 812 })
  await applicant.getByRole('heading', { name: 'Neu registrieren' }).waitFor()
  assert.equal(await applicant.getByRole('checkbox').count(), 0)
  const nameInput = applicant.getByLabel('Name (optional)')
  assert.equal(await nameInput.evaluate((el: HTMLInputElement) => el.required), false)
  await nameInput.fill('  Müller & Söhne  ')
  await applicant.getByLabel('E-Mail für Anmeldelink (optional)').fill('test@example.org')
  assert.ok(await applicant.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const registration = applicant.waitForRequest((req) => new URL(req.url()).pathname === '/_signup')
  await click(applicant, 'Jetzt registrieren')
  assert.deepEqual((await registration).postDataJSON(), {
    action: 'register',
    name: 'Müller & Söhne',
    email: 'test@example.org',
  })
  await applicant.getByText('Dein Zugang ist bereit').waitFor()
  assert.ok(await applicant.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(db.domains().length, 2)
  await click(provider, 'Kunden aktualisieren')
  await provider.getByText('Müller & Söhne', { exact: true }).waitFor()
  assert.equal(await provider.getByRole('button', { name: 'Zugang freischalten' }).count(), 0)
  const self = await page(await applicant.locator('.vk-secret a').innerText())
  await enroll(self, await applicant.locator('.vk-secret code').innerText())
  assert.equal(messages.length, 1)
  assert.ok(messages[0].text.includes('https://' + new URL(self.url()).hostname + '/'))
  assert.ok(!messages[0].text.includes(await applicant.locator('.vk-secret code').innerText()))
  await self.getByText('E-Mail und Anmeldelink', { exact: true }).click()
  await self
    .getByLabel('Bestätigungscode', { exact: true })
    .fill(messages[0].text.match(/\n(\d{8})\n/)![1])
  await self.getByLabel(/Bei neuen Hostingrechnungen/).check()
  await click(self, 'E-Mail bestätigen')
  await self.getByText(/Bestätigt ·/).waitFor()
  await self.close()
  await applicant.close()
  console.log('Sofortzugang, Name im Portal und erster Passkey OK')
  await click(provider, 'Kunde manuell anlegen')
  await provider.getByLabel('Erlaubte IP-Adressen und Netze').fill('127.0.0.1')
  await click(provider, 'Kunde anlegen')
  const domain = await provider
    .locator('.vk-secret b')
    .innerText()
    .then((v) => v.split(':')[0])
  assert.match(domain, /^k-[0-9a-f]{32}\.localhost$/)
  const code = await provider.locator('.vk-secret code').innerText()
  const tail = domain.split('.')[0].slice(-12).match(/.{4}/g)!.join(':')
  await provider.getByText('Einrichtung · DNS und Zugang').waitFor()
  const zone = provider.waitForEvent('download')
  await click(provider, 'DNS-Datei')
  const rows = await readFile(await (await zone).path(), 'utf8')
  assert.equal(
    rows,
    domain + '. 300 IN A 192.0.2.22\n' + domain + '. 300 IN AAAA 2001:db8:0:1:b13:' + tail + '\n'
  )
  assert.ok(!rows.includes(code))
  console.log('DNS-Datei für Kunden mit übereinstimmender IPv6 und ohne Einmalcode OK')
  stripe.config.tenants.push(admin.org.domain, domain)
  await provider.getByText('Stripe · Testumgebung', { exact: true }).click()
  await click(provider, 'Sieben Testpreise prüfen')
  await provider.getByText(/Alle sieben monatlichen Testpreise/).waitFor()
  await provider
    .locator('details')
    .filter({ hasText: 'Stripe · Testumgebung' })
    .getByLabel('Gewünschter Tarif')
    .selectOption('Solo')
  await click(provider, 'Test-Checkout vorbereiten')
  await provider.getByRole('link', { name: /Testzahlung bei Stripe/ }).waitFor()
  assert.equal(stripe.session.amount_subtotal, 999)
  provider.once('dialog', (d) => d.accept())
  await click(provider, 'Test-Checkout beenden')
  await provider.getByText(/Sitzung abgelaufen/).waitFor()
  assert.equal(db.get(admin.org.domain)?.plan.cents, 0)
  assert.equal(db.get(domain)?.stripeTest, undefined)
  stripe.session.id = 'cs_test_Second'
  await provider.getByText('Stripe · Testumgebung', { exact: true }).click()
  const owner = await page(domain)
  const key = await enroll(owner, code)
  await owner.getByText('Hosting und Tarif', { exact: true }).click()
  await owner.getByText('Inklusive 2 Firmen und 3 Benutzer.', { exact: false }).waitFor()
  assert.equal(await owner.getByLabel('Benutzer insgesamt').inputValue(), '3')
  await owner.locator('.vk-quote b').filter({ hasText: '19,99' }).waitFor()
  await owner.getByLabel('Benutzer insgesamt').fill('4')
  await owner.locator('.vk-quote b').filter({ hasText: '23,98' }).waitFor()
  await owner.getByLabel('Benutzer insgesamt').fill('3')
  await owner.locator('.vk-quote b').filter({ hasText: '19,99' }).waitFor()
  await click(owner, 'Test-Checkout vorbereiten')
  const stripeLink = owner.getByRole('link', { name: /Testzahlung bei Stripe/ })
  await stripeLink.waitFor()
  assert.equal(await stripeLink.getAttribute('href'), stripe.session.url)
  assert.equal(stripe.session.amount_subtotal, 1999)
  owner.once('dialog', (d) => d.accept())
  await click(owner, 'Test-Checkout beenden')
  await owner.getByText(/Sitzung abgelaufen/).waitFor()
  assert.equal(await stripeLink.count(), 0)
  await click(owner, 'Test-Checkout vorbereiten')
  await stripeLink.waitFor()
  stripe.session.status = 'complete'
  await click(owner, 'Teststatus aktualisieren')
  await owner.getByText(/Testzahlung bestätigt/).waitFor()
  assert.equal(await stripeLink.count(), 0)
  assert.equal(db.get(domain)?.plan.paidThrough, '')
  assert.ok(!JSON.stringify(stripe.calls).includes(domain))
  console.log('Stripe-Testpreise, Checkout, Status und Trennung vom Vertrag OK')
  await click(owner, 'Tarifwechsel anfragen')
  await owner.getByText('Angefragt · Business', { exact: true }).waitFor()
  assert.equal(db.get(domain)?.request?.name, 'Business')
  assert.equal(db.get(domain)?.request?.users, 3)
  assert.equal(db.get(domain)?.plan.cents, 1999)
  await click(provider, 'Kunden aktualisieren')
  await provider.getByText(/Testzahlung bestätigt/).waitFor()
  await provider
    .locator('.vk-company')
    .filter({ hasText: domain })
    .getByText('Tarifanfrage · Business')
    .waitFor()
  await provider.locator('.vk-company').filter({ hasText: domain }).click()
  await provider.getByText('Anfrage · Business · 3 Benutzer · 2 Firmen', { exact: true }).waitFor()
  await provider.getByText('Tarif berechnen', { exact: true }).click()
  await click(provider, 'Tarif übernehmen')
  assert.equal(await provider.getByLabel('Monatspreis in Euro').inputValue(), '19.99')
  assert.equal(db.get(domain)?.plan.cents, 1999)
  await click(owner, 'Anfrage zurückziehen')
  await owner.getByRole('button', { name: 'Tarifwechsel anfragen' }).waitFor()
  assert.equal(db.get(domain)?.request, undefined)
  const tier = owner.getByLabel('Gewünschter Tarif')
  await tier.selectOption('Professional')
  await owner.getByLabel('Benutzer insgesamt').fill('3')
  const firms = owner.getByLabel('Firmen insgesamt')
  assert.equal(await firms.inputValue(), '3')
  await owner.locator('.vk-quote b').filter({ hasText: '29,99' }).waitFor()
  await firms.fill('0')
  assert.ok(await owner.getByRole('button', { name: 'Tarifwechsel anfragen' }).isDisabled())
  await firms.fill('4')
  await owner.locator('.vk-quote b').filter({ hasText: '39,98' }).waitFor()
  await tier.selectOption('Solo')
  assert.equal(await firms.count(), 0)
  const seats = owner.getByLabel('Benutzer insgesamt')
  assert.equal(await seats.getAttribute('max'), '2')
  await owner.locator('.vk-quote b').filter({ hasText: '9,99' }).waitFor()
  await seats.fill('3')
  assert.ok(await owner.getByRole('button', { name: 'Tarifwechsel anfragen' }).isDisabled())
  await seats.fill('2')
  await owner.locator('.vk-quote b').filter({ hasText: '12,98' }).waitFor()
  await tier.selectOption('Professional')
  assert.equal(await firms.inputValue(), '4')
  const viewport = owner.viewportSize()!
  await owner.setViewportSize({ width: 375, height: 820 })
  assert.ok(
    await owner
      .locator('.vk-quote')
      .evaluate(
        (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth
      )
  )
  await owner.setViewportSize(viewport)
  await click(owner, 'Tarifwechsel anfragen')
  await owner.getByText('Angefragt · Professional').waitFor()
  assert.equal(db.get(domain)?.request?.companies, 4)
  assert.equal(db.get(domain)?.plan.cents, 1999)
  await click(provider, 'Kunden aktualisieren')
  const client = provider.locator('.vk-company').filter({ hasText: domain })
  await client.getByText('Tarifanfrage · Professional').waitFor()
  await client.click()
  await provider.getByText('Anfrage · Professional · 3 Benutzer · 4 Firmen', { exact: true }).waitFor()
  await provider.getByText('Tarif berechnen', { exact: true }).click()
  assert.equal(await provider.getByLabel('Firmen insgesamt').inputValue(), '4')
  await click(provider, 'Tarif übernehmen')
  assert.equal(await provider.getByLabel('Monatspreis in Euro').inputValue(), '39.98')
  assert.equal(db.get(domain)?.plan.cents, 1999)
  await click(owner, 'Anfrage zurückziehen')
  await owner.getByRole('button', { name: 'Tarifwechsel anfragen' }).waitFor()
  await provider.getByLabel('Gewünschter Tarif').selectOption('Solo')
  await provider.getByLabel('Benutzer insgesamt').fill('2')
  await click(provider, 'Tarif übernehmen')
  await click(provider, 'Vertrag speichern')
  await provider.getByText('Vertrag bearbeiten', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(db.get(domain)?.plan.tariff?.tier, 'Solo')
  assert.equal(db.get(domain)?.plan.cents, 1298)
  console.log('Tarife mit mehreren Firmen und kontoweiten Benutzern OK')
  await owner.getByText('Hosting und Tarif', { exact: true }).click()
  await owner.getByText('Netzwerkzugriff', { exact: true }).click()
  const ranges = owner.getByLabel('Erlaubte IP-Adressen und Netze')
  await owner.locator('.vk-source b').waitFor()
  await ranges.fill('192.0.2.0/24')
  owner.once('dialog', (d) => d.accept())
  await click(owner, 'Zugriff speichern')
  await owner.getByText('Deine aktuelle IP muss', { exact: false }).waitFor()
  await ranges.fill('127.0.0.1\n192.0.2.0/24')
  owner.once('dialog', (d) => d.accept())
  await click(owner, 'Zugriff speichern')
  await owner.getByText('Netzwerkzugriff gespeichert.').waitFor()
  assert.deepEqual(db.get(domain)?.network?.rules, ['127.0.0.1', '192.0.2.0/24'])
  await owner.getByText('Netzwerkzugriff', { exact: true }).click()
  const company = 'Bergwiese Test GmbH'
  await owner.getByLabel('Firmenname').fill(company)
  await click(owner, 'Firma anlegen')
  await owner.locator('.vk-company').waitFor()
  const original = db.get(domain)!.files[0]
  if (process.env.OB_VAULT_SCREEN) await owner.screenshot({ path: process.env.OB_VAULT_SCREEN })
  if (process.env.OB_PAIR_TEST) {
    const { pairDesktop } = await import('./vault-pair.ts')
    await pairDesktop(owner, domain, key!, company)
  }
  await owner.locator('.vk-company').click()
  await owner.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  await owner.locator('.firm').click()
  await owner.locator('summary').filter({ hasText: 'Team ·' }).click()
  owner.once('dialog', (d) => d.accept())
  await click(owner, 'Teammitglied einladen')
  const invite = await owner.locator('.vk-secret code').innerText()
  await owner.getByText('Team · 2 von 2 Solo-Plätzen belegt').waitFor()
  assert.ok(await owner.getByRole('button', { name: 'Teammitglied einladen' }).isDisabled())
  await owner.getByText('Persönlichen Schlüssel anzeigen').click()
  const second = await owner.locator('details details code').innerText()
  await owner.getByText('Stand 2 · Inhaber').waitFor()
  await click(owner, 'Verwalten')
  assert.equal(await owner.getByText('Firmenrechte').count(), 0)
  const staff = await page(domain)
  await enroll(staff, invite, second, true)
  assert.equal(await staff.getByRole('button', { name: 'Abrechnung', exact: true }).count(), 0)
  await staff.locator('.firm').click()
  assert.equal(await staff.locator('.vk-net').count(), 0)
  await staff.getByText('Stand 2 · Bearbeiten').waitFor()
  assert.equal(await staff.getByText('Teammitglied einladen').count(), 0)
  await staff.getByText('Stand 2 · Bearbeiten').click()
  await staff.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  await staff.getByRole('button', { name: 'Neu', exact: true }).waitFor()
  const upgraded = db.get(domain)!
  upgraded.plan = { ...upgraded.plan, tariff: { tier: 'Professional', users: 3 }, cents: 2999 }
  db.save(upgraded)
  await click(owner, 'Aktualisieren')
  await click(owner, 'Verwalten')
  assert.equal(await owner.getByLabel('Konto ', { exact: false }).inputValue(), 'write')
  await owner.getByLabel('Konto ', { exact: false }).selectOption('read')
  await click(owner, 'Rechte speichern')
  await owner.getByText('Stand 3 · Inhaber').waitFor()
  await staff.locator('.firm').click()
  await staff.getByText('Stand 3 · Lesen').click()
  await staff.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  assert.equal(await staff.getByRole('button', { name: 'Neu', exact: true }).count(), 0)
  await click(owner, 'Verwalten')
  await owner.getByLabel('Konto ', { exact: false }).selectOption('')
  await click(owner, 'Rechte speichern')
  await owner.getByText('Stand 4 · Inhaber').waitFor()
  await staff.locator('.firm').click()
  await staff.getByText(/noch keine Firma freigegeben/).waitFor()
  await owner.locator('summary').filter({ hasText: 'Support ·' }).click()
  await owner.getByText('Fehlerbericht erstellen').click()
  await owner.getByLabel('Bereich', { exact: true }).selectOption({ label: 'Angebot' })
  await click(owner, 'Versand vorbereiten')
  const note = 'Vertraulicher Beispieltext'
  await owner.getByLabel('Optionale Schritte', { exact: false }).fill(note)
  assert.ok(
    await owner.getByRole('button', { name: 'Vorschau verschlüsselt an Support senden' }).isDisabled()
  )
  await owner
    .getByLabel('Support-Fingerabdruck')
    .fill(createHash('sha256').update(supportKey).digest('base64url'))
  await click(owner, 'Vorschau verschlüsselt an Support senden')
  await owner.getByText('Bericht zurückziehen').waitFor()
  await provider.reload()
  await click(provider, 'Mit Passkey anmelden')
  await provider.locator('summary').filter({ hasText: 'Support · 1' }).click()
  const priv = pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url')
  await provider
    .locator('input[type=file]')
    .setInputFiles({ name: 'test.private', mimeType: 'text/plain', buffer: Buffer.from(priv) })
  await provider.locator('pre').filter({ hasText: note }).waitFor()
  assert.ok(!requests.some((r) => r.includes(note) || r.includes(priv)))
  await click(owner, 'Bericht zurückziehen')
  await owner.getByText('Bericht zurückziehen').waitFor({ state: 'hidden' })
  await click(owner, 'Sperren')
  await click(owner, 'Mit Passkey anmelden')
  await owner.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  const localAiToken = 'test-personal-ai-credential'
  await click(owner, 'Finanzfragen')
  await click(owner, 'Auswerten')
  await owner.locator('.answer-values').waitFor()
  await click(owner, 'Eigene KI verbinden')
  await owner.getByLabel('Modell-ID').fill('testmodel')
  await owner.getByLabel('Eigener API-Schlüssel').fill(localAiToken)
  await owner.getByLabel(/für mein Konto und dieses Firmenjahr/).check()
  await click(owner, 'Verbindung übernehmen')
  await owner.getByText('Verbindung verwalten', { exact: true }).waitFor()
  assert.ok(!requests.some((r) => r.includes(localAiToken)))
  assert.ok(
    !(await owner.evaluate(
      (k) => JSON.stringify([localStorage, sessionStorage]).includes(k),
      localAiToken
    ))
  )
  await click(owner, 'Sperren')
  await click(owner, 'Mit Passkey anmelden')
  await click(owner, 'Finanzfragen')
  await click(owner, 'Verbindung verwalten')
  await click(owner, 'Verbindung entfernen')
  await owner.getByText('Eigene KI verbinden', { exact: true }).waitFor()
  console.log('Gerätebindung und Entfernen der verschlüsselten KI-Verbindung OK')
  await click(owner, 'Abrechnung')
  await owner.getByRole('heading', { name: 'Abrechnung', exact: true }).waitFor()
  await owner.getByRole('link', { name: 'PDF öffnen · TEST-1001' }).waitFor()
  assert.equal(await owner.locator('.vk-receipts article').count(), 1)
  await owner.setViewportSize({ width: 375, height: 812 })
  assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await owner.setViewportSize(viewport)
  await owner.locator('.firm').click()
  await owner.getByText('Stand 4 · Inhaber').waitFor()
  assert.ok(
    !requests.some((r) =>
      [company, key!, second, '"prf":', 'clientExtensionResults":{"'].some((s) => r.includes(s))
    )
  )
  assert.ok(
    !(await owner.evaluate((c) => JSON.stringify([localStorage, sessionStorage]).includes(c), company))
  )
  console.log('Passkey PRF ohne erneute Schlüsseleingabe OK')
  await owner.getByText('Passkeys und Geräte', { exact: true }).click()
  await click(owner, 'Für weitere Geräte freigeben')
  await owner.getByText(/Für diesen Passkey aktiviert/).waitFor()
  assert.equal(db.get(domain)!.users[0].credentials[0].passkeyWrap?.length, 95)
  // Another passkey needs a fresh assertion in addition to the session.
  await click(owner, 'Weiteren Passkey einrichten')
  await owner.getByText('Auf dem zweiten Gerät mit Einmalcode anmelden').waitFor()
  assert.equal(db.get(domain)!.users[0].invite?.extra, true)
  // Simulate a new browser with the same passkey and no local copy.
  await owner.evaluate(() => localStorage.clear())
  await click(owner, 'Sperren')
  await owner.setViewportSize({ width: 375, height: 812 })
  await click(owner, 'Mit Passkey anmelden')
  await owner.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  assert.ok(!requests.some((r) => r.includes(key!) || r.includes('"prf":')))
  await owner.setViewportSize(viewport)
  await owner.locator('.firm').click()
  await owner.getByText('Passkeys und Geräte', { exact: true }).click()
  owner.once('dialog', (d) => d.accept())
  await click(owner, 'Freigabe für weitere Geräte entfernen')
  await owner.getByText('Für weitere Geräte freigeben', { exact: true }).waitFor()
  assert.equal(db.get(domain)!.users[0].credentials[0].passkeyWrap, undefined)
  await click(owner, 'Sperren')
  await click(owner, 'Mit Passkey anmelden')
  const field = owner.getByLabel('Wiederherstellungsschlüssel', { exact: true })
  await field.fill('!'.repeat(43))
  await click(owner, 'Entsperren')
  await owner.getByText(/Kopiere alle 43 Zeichen/).waitFor()
  assert.equal(await field.getAttribute('autocomplete'), 'off')
  const wrong = (key![0] === 'I' ? '1' : 'I') + key!.slice(1)
  await field.fill(wrong)
  await click(owner, 'Entsperren')
  await owner.getByText(/Das Format stimmt/).waitFor()
  await click(owner, '43 Zeichen offen vergleichen')
  await click(owner, 'Stelle 1')
  await owner.getByLabel('Zeichen ersetzen').fill(key![0])
  assert.equal((await field.inputValue()) === key, true)
  await click(owner, 'Zeichen ausblenden')
  assert.equal(await owner.locator('.vk-letters').count(), 0)
  await click(owner, 'Automatisches Ausfüllen zulassen')
  assert.equal(await field.getAttribute('autocomplete'), 'current-password')
  // An extension can replace an existing value without firing an input event.
  await field.fill(wrong)
  await field.evaluate(
    (el: HTMLInputElement, v: string) => {
      el.value = v
    },
    key!.slice(0, 20) + '\u200b ' + key!.slice(20)
  )
  await click(owner, 'Entsperren')
  await owner.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  console.log('Passkey ohne lokale Kopie, Widerruf und manuelle Eingabe OK')
  await provider.locator('.vk-company').filter({ hasText: domain }).click()
  provider.once('dialog', (d) => d.accept())
  await click(provider, 'Neuen Einmalcode ausstellen')
  const reissue = await provider.locator('.vk-secret code').innerText()
  const restored = await page(domain)
  await enroll(restored, reissue, key!, true)
  await restored.locator('.firm').click()
  await restored.getByText('Stand 4 · Inhaber').waitFor()
  await click(restored, 'Verwalten')
  await restored.getByLabel('Arbeitsstand').selectOption({ label: 'Stand 1' })
  await click(restored, 'Als neue Kopie wiederherstellen')
  await restored.getByText('Stand 1 · Inhaber').waitFor()
  assert.equal(await restored.locator('.vk-company').count(), 2)
  const simulated = db.get(domain)!
  const high = simulated.files[0]
  simulated.files[0] = original
  db.save(simulated)
  await click(restored, 'Aktualisieren')
  await restored.getByText(/Stand gesperrt/).waitFor()
  assert.equal(await restored.locator('.vk-company').count(), 1)
  restored.once('dialog', (d) => d.accept())
  await click(restored, 'Als separate Kopie wiederherstellen')
  await restored.locator('.vk-company').nth(1).waitFor()
  await restored.getByText(/Stand gesperrt/).waitFor()
  const repaired = db.get(domain)!
  repaired.files[0] = high
  db.save(repaired)
  await click(restored, 'Aktualisieren')
  await restored.locator('.vk-company').nth(2).waitFor()
  // Legacy data from before 3.3 carries no signature. A device without a pin only takes it on request.
  const legacy = db.get(domain)!
  legacy.files[0] = { ...high, signature: undefined, policy: undefined, history: undefined }
  db.save(legacy)
  await restored.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('ob-head-')) localStorage.removeItem(k)
  })
  await click(restored, 'Aktualisieren')
  await restored.getByText(/Dieser Stand trägt keine Signatur/).waitFor()
  assert.equal(await restored.locator('.vk-company').count(), 2)
  restored.once('dialog', (d) => d.accept())
  await click(restored, 'Altstand ohne Signatur übernehmen')
  await restored.locator('.vk-company').nth(2).waitFor()
  assert.equal(await restored.getByText(/Stand gesperrt/).count(), 0)
  const signedAgain = db.get(domain)!
  signedAgain.files[0] = high
  db.save(signedAgain)
  await click(restored, 'Aktualisieren')
  await restored.locator('.vk-company').nth(2).waitFor()
  assert.equal(await restored.getByText(/Stand gesperrt/).count(), 0)
  const local = empty('Transfer Einzelunternehmen', 2025, 'solo')
  local.documents.push({
    id: 'doc',
    name: 'Test.pdf',
    mime: 'application/pdf',
    text: 'Probe',
    ...receiptBytes('Wechsel'),
  })
  const password = 'Lokaler Wechsel Test 2026'
  const transfer = await encryptBackup(local, password)
  await restored.getByText('Vorhandene Sicherung importieren').click()
  await restored.getByLabel('Dateipasswort').fill(password)
  await restored.getByLabel('Sicherungsdatei').setInputFiles({
    name: 'Test.ob3',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(transfer),
  })
  await restored.getByRole('button', { name: /Transfer Einzelunternehmen.*Kopie/ }).click()
  const row = restored.locator('.vk-file').filter({ hasText: local.company })
  await row.getByRole('button', { name: 'Verwalten' }).click()
  assert.equal(await restored.locator('.vk-company').count(), 4)
  await restored.getByText('Verschlüsselte OB3-Datei sichern').click()
  const newPassword = 'Rueckkehr in lokalen Tresor'
  await restored.getByLabel('Eigenes Passwort').fill(newPassword)
  await restored.getByLabel('Wiederholen', { exact: true }).fill(newPassword)
  const [download] = await Promise.all([
    restored.waitForEvent('download'),
    click(restored, 'Verschlüsselte Datei speichern'),
  ])
  const restoredBytes = await readFile(await download.path())
  assert.deepEqual(await decryptBackup(restoredBytes, newPassword), local)
  assert.ok(
    !requests.some((r) =>
      [local.company, local.documents[0].base64, password, newPassword].some((secret) =>
        r.includes(secret)
      )
    )
  )
  console.log('Lokale OB3 mit Beleg → eigener gehosteter Tresor → identischer lokaler Stand OK')
  await row.locator('.vk-company').click()
  await restored.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  await click(restored, 'Belege')
  await click(restored, 'Eingang öffnen')
  await restored.getByText('IMAP einrichten · Paperless-ngx optional').click()
  await restored.getByLabel('IMAP-Server').fill('imap.example.org')
  await restored.locator('input[name="user"]').fill('invoices@example.org')
  await restored.getByLabel('Zugelassene Absender').fill('bill@example.org')
  const sourcesFile = restored.waitForEvent('download')
  await click(restored, 'Quellendatei herunterladen')
  const sources = settings.parse(JSON.parse(await readFile(await (await sourcesFile).path(), 'utf8')))
  assert.deepEqual(
    sources.sources.map((x) => x.type),
    ['imap']
  )
  const file = restored.waitForEvent('download')
  await click(restored, 'Dienst koppeln und Zieldatei laden')
  const target = destination.parse(JSON.parse(await readFile(await (await file).path(), 'utf8')))
  const doc = (await readMail(eml, 'IMAP')).documents[0]
  const packet = await encryptReceipt(target, doc)
  const host = domain + ':' + port
  const post = () =>
    app.inject({
      method: 'POST',
      url: '/_vault',
      headers: { host, origin: 'http://' + host, authorization: 'Bearer ' + '' },
      payload: { op: 'deliver', args: packet },
    })
  assert.equal((await post()).statusCode, 403)
  const token = await uploadToken(target)
  const deliver = () =>
    app.inject({
      method: 'POST',
      url: '/_vault',
      headers: { host, origin: 'http://' + host, authorization: 'Bearer ' + token },
      payload: { op: 'deliver', args: packet },
    })
  assert.equal((await deliver()).statusCode, 200)
  await click(restored, 'Eingang aktualisieren')
  await click(restored, 'Entschlüsseln')
  await restored
    .getByText(/Testlieferant Nord · OB-114477/)
    .first()
    .waitFor()
  await click(restored, 'Als Beleg übernehmen')
  await restored.getByText('Eingangsrechnung vorbereiten', { exact: true }).waitFor()
  await restored
    .getByRole('button', { name: 'Entschlüsseln', exact: true })
    .waitFor({ state: 'detached' })
  assert.equal(db.pending(domain, target.channel).length, 0)
  restored.once('dialog', (d) => d.accept())
  await click(restored, 'Zugang widerrufen')
  await restored.getByText('Kein aktiver Dienst').waitFor()
  assert.equal((await deliver()).statusCode, 403)
  await restored.getByText('Eingangsrechnung vorbereiten', { exact: true }).click()
  assert.equal(await restored.getByLabel('Offener Betrag in EUR').inputValue(), '109,00')
  await click(restored, 'Verbindlichkeit zur Prüfung einreichen')
  await restored.getByRole('heading', { name: 'Posteingang' }).first().waitFor()
  await restored
    .getByText(/Testlieferant Nord/)
    .first()
    .waitFor()
  assert.ok(
    !requests.some((r) =>
      [target.secret, xmlBill, doc.base64, 'Testlieferant Nord'].some((secret) => r.includes(secret))
    )
  )
  console.log('Verschlüsselte E-Rechnung mit Restbetrag als Entwurf übernommen')
  await click(restored, 'Sperren')
  await click(restored, 'Mit Passkey anmelden')
  await restored.locator('.firm').filter({ hasText: local.company }).waitFor()
  await restored.locator('.firm').click()
  await restored.getByLabel(/Zuletzt geöffnetes Firmenjahr/).uncheck()
  await click(restored, 'Sperren')
  await restored.goto('http://' + domain + ':' + port + '/#abrechnung')
  await click(restored, 'Mit Passkey anmelden')
  await restored.getByRole('heading', { name: 'Abrechnung', exact: true }).waitFor()
  await click(restored, 'Meine Firmen')
  await restored.getByLabel(/Zuletzt geöffnetes Firmenjahr/).check()
  await restored.locator('.vk-company').filter({ hasText: local.company }).click()
  await click(restored, 'Sperren')
  await restored.goto('http://' + domain + ':' + port + '/#abrechnung')
  await click(restored, 'Mit Passkey anmelden')
  await restored.getByRole('heading', { name: 'Abrechnung', exact: true }).waitFor()
  console.log('Direkteinstieg, Firmenwechsel, Abrechnung und optionale Firmenauswahl OK')
  db.verify()
  console.log('Wiederherstellung mit neuem Passkey sowie separate Kopie aus Stand 1 OK')
  console.log(
    'Passkeys, Anbieter, Firmenzugriff, Widerruf, Anmeldung und verschlüsselte Übertragung OK'
  )
} catch (error) {
  if (process.env.OB_VAULT_DEBUG)
    for (const p of pages)
      console.error(
        (await p.locator('body').innerText()).replace(/[a-zA-Z0-9_-]{30,}/g, '…').slice(-650)
      )
  throw error
} finally {
  await browser.close()
  await app.close()
  db.close()
}
