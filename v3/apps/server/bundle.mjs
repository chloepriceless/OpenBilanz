import { build } from 'esbuild'
import { cp, rm } from 'node:fs/promises'
await build({
  entryPoints: ['apps/server/index.ts', 'apps/server/manage.ts', 'apps/mcp/index.ts'],
  outbase: 'apps',
  outdir: 'dist',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  banner: {
    js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);",
  },
  outExtension: { '.js': '.mjs' },
  legalComments: 'eof',
})
await rm('dist/web/dist', { recursive: true, force: true })
await cp('apps/web/dist', 'dist/web/dist', { recursive: true })
