import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { transformSync } from 'esbuild'
import { type Plugin } from 'vite'
const file = (name: string) => fileURLToPath(new URL(name, import.meta.url))
const views = [
  'overview',
  'navigation',
  'editor',
  'buchhaltung',
  'faktura',
  'ausgabe',
  'editor-tools',
  'tax',
  'reference',
  'resolutions',
  'assets',
  'procedure',
  'export',
  'extensions',
  'mount',
]
// The shared modules publish UMD exports. A private registry per mount keeps account
// lists, active company and dialog state isolated from other V3 workspaces.
export function yearFiles(arelle: boolean, arelle610: boolean): Plugin {
  return {
    name: 'openbilanz-year-files',
    resolveId(id) {
      if (id === 'virtual:year-files') return '\0' + id
    },
    load(id) {
      if (id !== '\0virtual:year-files') return
      const read = (name: string) => {
        const path = file(name)
        this.addWatchFile(path)
        return readFileSync(path, 'utf8')
      }
      const modules = JSON.parse(read('sources.json')) as Record<string, string>
      const source = `export function mount(document,Store,leave,signal,version,initial){
     const self={Version:{app:version,commit:'V3',signatur:()=> 'OpenBilanz v'+version}}
     const Version=self.Version
     Store.arelle=${arelle}
     Store.arelle610=${arelle610}
     ;(function(module,require){
     ${Object.keys(modules)
       .map((n) => read('../../../packages/fachlogik/' + n + '.js'))
       .join('\n;\n')}
     })()
     const {${Object.values(modules).join(',')}}=self
     ${views.map((n) => read(n + '.js')).join('\n;\n')}
   }`
      return transformSync(source, { format: 'esm', target: 'es2023' }).code
    },
  }
}

// Local Arelle distribution is optional, as in the offline edition. Never use a CDN.
export function validationFiles() {
  const base = '../../../../public/'
  const output: Record<string, string> = {}
  if (
    !['pyodide/pyodide.js', 'taxonomie/taxonomie.zip', 'wheels/wheels.json'].every((f) =>
      existsSync(file(base + f))
    )
  )
    return output
  const add = (name: string) => {
    output[name] = '../../../public/' + name
  }
  add('taxonomie/taxonomie.zip')
  if (existsSync(file('../../../../taxonomie/taxonomy-6.10.zip')))
    output['taxonomie/taxonomy-6.10.zip'] = '../../../taxonomie/taxonomy-6.10.zip'
  for (const name of readdirSync(file(base + 'wheels')))
    if (/\.(whl|json)$/.test(name)) add('wheels/' + name)
  for (const name of readdirSync(file(base + 'pyodide')))
    if (
      /^(pyodide(\.asm)?\.(js|wasm)|pyodide-lock.json|python_stdlib.zip|(?:pyrsistent|micropip|packaging|lxml|regex|numpy|pillow|pyparsing|python_dateutil|six|certifi|charset_normalizer|idna|urllib3|requests|pytz|openpyxl|typing_extensions|attrs|jsonschema|referencing|rpds_py|jsonschema_specifications|pyodide_unix_timezones|webencodings|defusedxml|html5lib|cryptography|cffi|pycparser|beautifulsoup4|soupsieve|tzdata|babel|pyyaml)-[0-9].*\.whl(\.metadata)?)$/.test(
        name
      )
    )
      add('pyodide/' + name)
  return output
}
