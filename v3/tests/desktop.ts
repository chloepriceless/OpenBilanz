import { _electron } from 'playwright'
import { strict as assert } from 'node:assert'
import { createRequire } from 'node:module'
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const executablePath = createRequire(import.meta.url)('../apps/desktop/node_modules/electron') as string
const dir = await mkdtemp(join(tmpdir(), 'OpenBilanz Test München '))
const db = join(dir, 'Test mit Leerzeichen.sqlite')
try {
  const app = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + dir, resolve('apps/desktop/main.cjs')],
    env: { ...process.env, OB_TENANT: 'demo', OB_SMOKE: 'playwright', OB_DB: db },
    timeout: 30000,
  })
  const child = app.process()
  const exit = new Promise((resolve) => child.once('exit', resolve))
  try {
    let confirmed = 0
    // A real user must opt in to the local workspace. Only answer this one prompt.
    app.context().on('dialog', async (dialog) => {
      const page = dialog.page()
      if (
        page &&
        new URL(page.url()).hostname === '127.0.0.1' &&
        dialog.type() === 'confirm' &&
        dialog.message() ===
          'Mit dem privaten Server dieser Adresse verbinden und dessen Arbeitsbereich öffnen?'
      ) {
        confirmed++
        await dialog.accept()
      } else await dialog.dismiss()
    })
    const page = await app.firstWindow({ timeout: 20000 })
    const profile = await app.evaluate(({ app }) => app.getPath('userData'))
    assert.equal(await realpath(profile), await realpath(dir))
    await page.locator('.foot').filter({ hasText: 'Server · Desktop' }).waitFor({ timeout: 15000 })
    assert.equal(confirmed, 1)
    assert.ok((await stat(db)).size > 0)
  } finally {
    if (child.exitCode === null && child.signalCode === null) await app.close()
  }
  assert.equal(await exit, 0)
  console.log('Desktop OK · lokaler Dienst, Anmeldung und SQLite')
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 })
}
