import { _electron } from 'playwright'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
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
  console.log('Desktop · lokaler Tresor, Sperre und Wiederherstellung OK')
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true })
}
