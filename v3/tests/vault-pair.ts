import { _electron } from 'playwright'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

export async function pairDesktop(owner: Page, domain: string, key: string, company: string) {
  const dir = await mkdtemp(join(tmpdir(), 'ob-vault-'))
  const executablePath = createRequire(import.meta.url)(
    '../apps/desktop/node_modules/electron'
  ) as string
  const app = await _electron.launch({
    executablePath,
    args: [resolve('apps/desktop/vault.cjs')],
    env: { ...process.env, OB_TEST_PROFILE: dir },
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => console.log(e.message))

    await page.getByText('Hosting', { exact: true }).click()
    await page.getByLabel('Kundendomain').fill(domain + ':13338')
    const code = await page.locator('code').innerText()
    await owner.getByText('Passkeys und Geräte').click()
    await owner.getByLabel('Kopplungscode').fill(code)
    await owner.getByText('Gerät 90 Sekunden freigeben').click()
    await owner.getByText(/Freigegeben. Jetzt/).waitFor()
    await page.getByRole('button', { name: 'Gerät verbinden' }).click()
    await page.getByLabel('Wiederherstellungsschlüssel').fill(key)
    await page.getByText('Entsperren', { exact: true }).click()
    await page.getByText(company, { exact: false }).first().waitFor()
    console.log('Gerätekopplung Web → Desktop OK')
  } finally {
    await app.close()
    await rm(dir, { recursive: true, force: true })
  }
}
