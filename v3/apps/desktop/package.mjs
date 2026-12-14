import { mkdtemp, cp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const from = fileURLToPath(new URL('.', import.meta.url))
const require = createRequire(import.meta.url)
const stage = await mkdtemp(join(tmpdir(), 'ob-desktop-'))
const output = resolve(from, '../../dist-desktop/release')
try {
  // Keep the monorepo's server dependencies, builds and private files out of the app.
  const name = 'openbilanz-tresor'
  const { main, version, description, author } = require('./package.json')
  await writeFile(
    join(stage, 'package.json'),
    JSON.stringify({ name, version, main, description, author })
  )
  await cp(join(from, 'sign-test.cjs'), join(stage, 'sign-test.cjs'))
  const source = await readFile(join(from, 'electron-builder.yml'), 'utf8')
  await writeFile(
    join(stage, 'electron-builder.yml'),
    'electronVersion: ' + require('electron/package.json').version + '\n' + source
  )
  await cp(join(from, 'vault.cjs'), join(stage, 'vault.cjs'))
  await cp(join(from, '../../../public/assets/icon-512.png'), join(stage, 'icon.png'))
  await cp(join(from, '../web/dist'), join(stage, 'web'), { recursive: true })
  execFileSync(
    process.execPath,
    [
      require.resolve('electron-builder/cli.js'),
      '--publish',
      'never',
      '-c.directories.output=' + output,
      ...process.argv.slice(2),
    ],
    { cwd: stage, stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } }
  )
} finally {
  await rm(stage, { recursive: true, force: true })
}
