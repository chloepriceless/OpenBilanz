import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
import { cp, rm } from 'node:fs/promises'
await build({
  entryPoints: [
    'apps/server/index.ts',
    'apps/server/manage.ts',
    'apps/mcp/index.ts',
    'apps/intake/index.ts',
    'apps/intake/ids.ts',
    'apps/hosting/index.ts',
  ],
  outbase: 'apps',
  outdir: 'dist',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  banner: {
    js: "import {createRequire as createBundleRequire} from 'node:module'; const require=createBundleRequire(import.meta.url);",
  },
  outExtension: { '.js': '.mjs' },
  legalComments: 'eof',
})
for (const file of [
  'server/index',
  'server/manage',
  'mcp/index',
  'intake/index',
  'intake/ids',
  'hosting/index',
])
  execFileSync(process.execPath, ['--check', 'dist/' + file + '.mjs'], { stdio: 'inherit' })
await rm('dist/web/dist', { recursive: true, force: true })
await cp('apps/web/dist', 'dist/web/dist', { recursive: true })
