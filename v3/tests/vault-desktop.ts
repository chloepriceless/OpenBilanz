import { _electron } from 'playwright'
import { createRequire } from 'node:module'
import { empty } from '../packages/core/schema.ts'
import { receiptBytes } from './receipt.ts'
import { encryptBackup } from '../packages/database/encrypted-backup.ts'
import { inspect } from '../packages/database/migration.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
const dir = await mkdtemp(join(tmpdir(), 'ob-vault-'))
const executablePath = createRequire(import.meta.url)('../apps/desktop/node_modules/electron') as string
const app = await _electron.launch({
  executablePath,
  args: [resolve('apps/desktop/vault.cjs')],
  env: { ...process.env, OB_TEST_PROFILE: dir },
})
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => console.log(e.message))
  const key = await page.locator('.vk-secret code').innerText()
  await page.getByRole('checkbox').check()
  assert.ok(await page.getByText('Tresor anlegen').isDisabled())
  await page.getByLabel('Gesicherten Schlüssel erneut eingeben').fill(key)
  await page.getByText('Tresor anlegen').click()
  const name = 'Probetresor Nord'
  await page.getByLabel('Firmenname').fill(name)
  await page.getByText('Firma anlegen', { exact: true }).click()
  await page.locator('.vk-company').click()
  await page.getByRole('heading', { name: 'Finanzübersicht' }).waitFor()
  await page.getByLabel('Sperren', { exact: true }).click()
  await page.getByLabel('Wiederherstellungsschlüssel').fill(key)
  await page.getByText('Entsperren', { exact: true }).click()
  await page.getByText(name, { exact: false }).first().waitFor()
  const disk = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => {
      const req = indexedDB.open('ob-encrypted-local-v1')
      req.onsuccess = () => r(req.result)
    })
    const rows = await new Promise((r) => {
      const req = db.transaction('encrypted').objectStore('encrypted').getAll()
      req.onsuccess = () => r(req.result)
    })
    return JSON.stringify([rows, localStorage, sessionStorage])
  })
  assert.ok(!disk.includes(name) && !disk.includes(key))
  await page.locator('.firm').click()
  if (process.env.OB_LARGE_TEST === '1') {
    page.setDefaultTimeout(90000)
    const s = empty('Großprobe', 2026)
    for (let i = 0; i < 4; i++) {
      const b = Buffer.alloc(4800000, 65 + i)
      b.write('%PDF-1.6')
      s.documents.push({
        id: 'doc' + i,
        name: 'Probe' + i + '.pdf',
        mime: 'application/pdf',
        text: '',
        ...receiptBytes(b),
      })
    }
    const password = 'Lokaler Testlauf 2026'
    const bytes = await encryptBackup(s, password)
    assert.ok(bytes.length > 25000000)
    const [copy] = await inspect(bytes, password)
    assert.deepEqual(
      copy.documents.map((d) => d.hash),
      s.documents.map((d) => d.hash)
    )
    const file = join(dir, 'Probe.ob3')
    await writeFile(file, bytes)
    await page.getByText('Vorhandene Sicherung importieren').click()
    await page.getByLabel('Dateipasswort').fill(password)
    page.once('dialog', (d) => d.accept())
    await page.getByLabel('Sicherungsdatei').setInputFiles(file)
    await page.getByRole('button', { name: /Großprobe.*Kopie/ }).click()
    await page.locator('.vk-company').filter({ hasText: 'Großprobe' }).waitFor()
    console.log('Große OB3-Sicherung lokal wiederhergestellt', bytes.length)
  }
  console.log('Desktop · lokaler Tresor, Sperre und Wiederherstellung OK')
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true })
}
