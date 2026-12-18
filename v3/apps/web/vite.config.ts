import { yearFiles, validationFiles } from './year-files/build.ts'
import { createHash } from 'node:crypto'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { buildSync } from 'esbuild'
const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))
const validator = validationFiles()
const assets = {
  'stadt.svg': '../../../public/assets/stadt.svg',
  'pyodide-worker.js': './year-files/pyodide-worker.js',
  'vendor/pdf-lib.min.js': '../../node_modules/pdf-lib/dist/pdf-lib.min.js',
  'vendor/LiberationSans-Regular.ttf': './fonts/LiberationSans-Regular.ttf',
  'vendor/LiberationSans-Bold.ttf': './fonts/LiberationSans-Bold.ttf',
  'fonts/regular.ttf': './fonts/LiberationSans-Regular.ttf',
  'fonts/bold.ttf': './fonts/LiberationSans-Bold.ttf',
  'fonts/LICENSE.txt': './fonts/LiberationSans-LICENSE.txt',
  'ocr/pdf.worker.min.js': '../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
  'ocr/worker.min.js': '../../node_modules/tesseract.js/dist/worker.min.js',
  'ocr/tesseract-core-lstm.wasm.js': '../../node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  'ocr/deu.traineddata.gz':
    '../../node_modules/@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz',
  'marke.png': '../../../public/assets/marke.png',
  'apple-touch-icon.png': '../../../public/assets/apple-touch-icon.png',
  'icon-192.png': '../../../public/assets/icon-192.png',
  'icon-512.png': '../../../public/assets/icon-512.png',
  'favicon.png': '../../../public/assets/favicon.png',
}
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      output: {
        manualChunks(module) {
          if (module.includes('/echarts/') || module.includes('/zrender/')) return 'charts'
          if (
            module.includes('/react-dom/') ||
            module.includes('/react/') ||
            module.includes('@radix-ui/')
          )
            return 'react'
          if (module.includes('ob-legacy')) return 'shared'
        },
      },
    },
  },
  plugins: [
    yearFiles(!!validator['taxonomie/taxonomie.zip'], !!validator['taxonomie/taxonomy-6.10.zip']),
    react(),
    tailwindcss(),
    {
      name: 'openbilanz-shared',
      enforce: 'pre',
      resolveId(source) {
        if (source.endsWith('/fachlogik/index.cjs')) return '\0ob-legacy'
      },
      load(module) {
        if (module === '\0ob-legacy')
          return buildSync({
            entryPoints: [path('../../packages/fachlogik/index.cjs')],
            platform: 'browser',
            external: ['zlib', 'pdf-lib'],
            format: 'esm',
            bundle: true,
            write: false,
          }).outputFiles[0].text
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const entry = Object.entries({ ...assets, ...validator }).find(
            ([name]) => req.url === '/' + name
          )
          if (!entry) return next()
          res.setHeader(
            'Content-Type',
            entry[0].endsWith('.wasm')
              ? 'application/wasm'
              : entry[0].endsWith('.svg')
                ? 'image/svg+xml'
                : entry[0].endsWith('js')
                  ? 'text/javascript'
                  : entry[0].endsWith('png')
                    ? 'image/png'
                    : 'application/octet-stream'
          )
          res.end(readFileSync(path(entry[1])))
        })
      },
      generateBundle(_, bundle) {
        for (const [fileName, relative] of Object.entries({ ...assets, ...validator }))
          this.emitFile({ type: 'asset', fileName, source: readFileSync(path(relative)) })
        const files = [
          './',
          './index.html',
          'manifest.webmanifest',
          ...Object.keys(bundle).filter((f) => f.startsWith('assets/')),
          ...Object.keys(assets),
        ]
        // Fixed URLs must also invalidate installed offline copies when their content changes.
        const hash = createHash('sha256').update(JSON.stringify(files))
        for (const relative of [
          './index.html',
          './public/manifest.webmanifest',
          ...Object.values(assets),
        ])
          hash.update(readFileSync(path(relative)))
        const cache = hash.digest('hex').slice(0, 16)
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: `
 const PREFIX='openbilanz3-'+new URL(self.registration.scope).pathname+'-', CACHE=PREFIX+${JSON.stringify(cache)}, files=${JSON.stringify(files)};
 self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c=>c.addAll(files.map(p=>new Request(new URL(p,self.registration.scope),{cache:'reload'})))).then(()=>self.skipWaiting())));
 self.addEventListener('activate', e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
 self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
 const path=e.request.url.slice(self.registration.scope.length).split('?')[0];
 if(!files.includes(path)&&!['','index.html'].includes(path))return;
 e.respondWith(fetch(e.request,{cache:'no-cache'}).catch(()=>caches.open(CACHE).then(c=>c.match(path||'./'))));
 });`,
        })
      },
    },
  ],
})
