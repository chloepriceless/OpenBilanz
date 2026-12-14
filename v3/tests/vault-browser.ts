import { chromium, type Page } from 'playwright'
import { randomBytes, createHash, generateKeyPairSync } from 'node:crypto'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { Storage, organization } from '../apps/hosting/storage.ts'
import { hosting } from '../apps/hosting/server.ts'
const db = new Storage(':memory:', randomBytes(32))
const admin = organization('verwaltung.localhost', { status: 'active', paidThrough: '', cents: 0 })
db.save(admin.org)
const pair = generateKeyPairSync('rsa', { modulusLength: 3072 })
const supportKey = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
const port = process.env.OB_PAIR_TEST ? 13338 : 35000 + Math.floor(Math.random() * 8000)
const app = await hosting({
  db,
  host: 'localhost',
  testPort: port,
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
async function enroll(p: Page, code: string, key?: string) {
  await p.getByLabel('Einmalcode (optional)').fill(code)
  await click(p, 'Einmalcode prüfen')
  if (key) await p.getByLabel('Wiederherstellungsschlüssel').fill(key)
  if (p.url().includes('verwaltung.')) await p.getByText('Anbieter-Passkey einrichten').waitFor()
  else if (!key) {
    key = await p.locator('.vk-secret code').innerText()
    await p.getByLabel('Gesicherten Schlüssel erneut eingeben').fill(key)
    await p.getByRole('checkbox').check()
  }
  await click(p, 'Passkey einrichten')
  if (key) {
    await p.getByText('Tresor entsperren').waitFor()
    const check = p.getByRole('checkbox')
    if (await check.count()) await check.check()
    await click(p, 'Entsperren')
    await p.getByText('Meine Firmen', { exact: true }).waitFor()
  }
  return key
}
try {
  const provider = await page(admin.org.domain)
  await enroll(provider, admin.code)
  await click(provider, 'Kunde anlegen')
  const domain = await provider
    .locator('.vk-secret b')
    .innerText()
    .then((v) => v.split(':')[0])
  const code = await provider.locator('.vk-secret code').innerText()
  const owner = await page(domain)
  const key = await enroll(owner, code)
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
  await click(owner, 'Teammitglied einladen')
  const invite = await owner.locator('.vk-secret code').innerText()
  await owner.getByText('Persönlichen Schlüssel anzeigen').click()
  const second = await owner.locator('details details code').innerText()
  await click(owner, 'Verwalten')
  await owner.getByLabel('Konto ', { exact: false }).selectOption('read')
  await click(owner, 'Rechte speichern')
  await owner.getByText('Stand 2 · Inhaber').waitFor()
  const staff = await page(domain)
  await enroll(staff, invite, second)
  await staff.getByText('Stand 2 · Lesen').click()
  await staff.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  assert.equal(await staff.getByRole('button', { name: 'Neu', exact: true }).count(), 0)
  await click(owner, 'Verwalten')
  await owner.getByLabel('Konto ', { exact: false }).selectOption('')
  await click(owner, 'Rechte speichern')
  await owner.getByText('Stand 3 · Inhaber').waitFor()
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
  await owner.getByText('Tresor entsperren').waitFor()
  assert.equal(await owner.getByRole('checkbox').count(), 1)
  await click(owner, 'Entsperren')
  await owner.getByText('Stand 3 · Inhaber').waitFor()
  assert.ok(
    !requests.some((r) =>
      [company, key!, second, 'prf', 'clientExtensionResults":{"'].some((s) => r.includes(s))
    )
  )
  assert.ok(
    !(await owner.evaluate((c) => JSON.stringify([localStorage, sessionStorage]).includes(c), company))
  )
  console.log('Passkey PRF ohne erneute Schlüsseleingabe OK')
  await provider.locator('.vk-company').click()
  provider.once('dialog', (d) => d.accept())
  await click(provider, 'Neuen Einmalcode ausstellen')
  const reissue = await provider.locator('.vk-secret code').innerText()
  const restored = await page(domain)
  await enroll(restored, reissue, key!)
  await restored.getByText('Stand 3 · Inhaber').waitFor()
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
