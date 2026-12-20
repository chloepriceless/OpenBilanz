import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { resolve, join } from 'node:path'
import { z } from 'zod'
import { key } from '../../packages/core/schema.ts'
import {
  defaults,
  features,
  preferences,
  navigation,
  type Navigation,
} from '../../packages/accounting/preferences.ts'

// Bewusst begrenzter HOCON-Teilumfang: Objekte, Punktpfade, skalare Werte,
// Kommentare. Keine includes, Substitutionen, Arrays oder Konkatenation.
export function parse(src: string) {
  const tokens: string[] = []
  let i = 0
  while (i < src.length) {
    const s = src.slice(i)
    let m
    if ((m = /^(?:\s+|#[^\n]*|\/\/[^\n]*)/.exec(s))) {
      i += m[0].length
      continue
    }
    if ((m = /^(?:"(?:[^"\\]|\\.)*"|[{}=:,]|[A-Za-z0-9_.-]+)/.exec(s))) {
      tokens.push(m[0])
      i += m[0].length
      continue
    }
    throw Error('Nicht unterstützte HOCON-Syntax an Position ' + i)
  }
  let p = 0
  const result: Record<string, unknown> = Object.create(null)
  function object(prefix: string, nested: boolean) {
    while (p < tokens.length) {
      let k = tokens[p++]
      if (k === ',') continue
      if (k === '}') {
        if (!nested) throw Error('Unerwartete }')
        return
      }
      if (!/^[\w.-]+$/.test(k)) throw Error('Ungültiger Schlüssel: ' + k)
      k = prefix + k
      if (tokens[p] === '=' || tokens[p] === ':') p++
      if (tokens[p] === '{') {
        p++
        object(k + '.', true)
        continue
      }
      const v = tokens[p++]
      if (v === undefined || /^[{}=:,]$/.test(v)) throw Error('Wert fehlt: ' + k)
      if ((k === 'storage.database' || k === 'storage.data-directory') && v.startsWith('"')) {
        const hint = 'Pfad für ' + k + ' mit / oder doppelten Rückstrichen angeben.'
        let value: string
        try {
          value = JSON.parse(v)
        } catch {
          throw Error(hint)
        }
        if (/[\u0000-\u001f]/.test(value)) throw Error(hint)
        result[k] = value
      } else {
        result[k] = v[0] === '"' || /^(true|false|null|-?\d+(?:\.\d+)?)$/.test(v) ? JSON.parse(v) : v
      }
    }
    if (nested) throw Error('Fehlende }')
  }
  if (tokens[0] === '{') {
    p++
    object('', true)
    if (p !== tokens.length) throw Error('Unerwartete Tokens')
  } else object('', false)
  return result
}

const reference: Record<string, unknown> = {
  'server.host': '127.0.0.1',
  'server.port': 3300,
  'storage.data-directory': '.',
  'storage.database': null,
  'datev.import.encoding': 'utf-8',
  'display.date-format': 'dd.MM.yyyy',
  'booking-search.max-results': 10,
  ...Object.fromEntries(Object.keys(features).map((f) => ['features.' + f, f === 'booking-templates'])),
  'api.enabled': false,
  'api.token': null,
  'api.workspace': null,
}

function readConfig(file: string) {
  return parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)))
}

function storage(config: Record<string, unknown>, root: string) {
  const directory = resolve(root, z.string().min(1).parse(config['storage.data-directory']))
  const database =
    config['storage.database'] === null
      ? join(directory, 'openbilanz.sqlite')
      : z.string().min(1).parse(config['storage.database'])
  return { directory, database }
}

// Local clients without an explicit connection must not silently open or create
// a second workspace when the default server has been moved to another file.
export function checkDatabaseTarget(env: NodeJS.ProcessEnv, root: string) {
  if (env.DATABASE_URL || env.OB_DB) return
  const file = resolve(root, 'config/openbilanz.conf')
  if (!existsSync(file)) return
  const target = storage({ ...reference, ...readConfig(file) }, root)
  if (resolve(root, target.database) !== resolve(root, 'openbilanz.sqlite'))
    throw Error(
      'Abweichender Datenbankpfad in config/openbilanz.conf. OB_DB für den gewünschten Bestand ausdrücklich setzen.'
    )
}

export function serverConfig(argv: string[] = [], env: NodeJS.ProcessEnv = {}, root?: string) {
  const cli: Record<string, unknown> = Object.create(null)
  let path = ''
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag !== '--config' && flag !== '--set') throw Error('Unbekannte Serveroption')
    if (!argv[++i]) throw Error('Wert fehlt für ' + flag)
    if (flag === '--config') path = argv[i]
    else Object.assign(cli, parse(argv[i]))
  }
  const file = resolve(root || process.cwd(), path || 'config/openbilanz.conf')
  const config = {
    ...reference,
    ...(path || (root && existsSync(file)) ? readConfig(file) : {}),
  }
  if (env.PORT !== undefined) config['server.port'] = Number(env.PORT)
  if (env.OB_HOST) config['server.host'] = env.OB_HOST
  if (env.OB_DB) config['storage.database'] = env.OB_DB
  if (env.OPENBILANZ_API_TOKEN) config['api.token'] = env.OPENBILANZ_API_TOKEN
  if (env.OPENBILANZ_API_WORKSPACE) config['api.workspace'] = env.OPENBILANZ_API_WORKSPACE
  for (const [k, v] of Object.entries(cli)) {
    if (!Object.hasOwn(reference, k)) throw Error('Unbekannter Konfigurationsschlüssel')
    config[k] = v
  }
  for (const [k, v] of Object.entries(config)) {
    if (!Object.hasOwn(reference, k)) throw Error('Unbekannter Konfigurationsschlüssel: ' + k)
    if (reference[k] === null ? v !== null && typeof v !== 'string' : typeof v !== typeof reference[k])
      throw Error('Falscher Typ: ' + k)
  }
  const options = preferences.parse({
    ...defaults,
    features: Object.fromEntries(Object.keys(features).map((f) => [f, config['features.' + f]])),
    maxResults: config['booking-search.max-results'],
    datevEncoding: config['datev.import.encoding'],
    dateFormat: config['display.date-format'],
    customDates: true,
  })
  const api = config['api.enabled']
    ? {
        tenant: key.parse(config['api.workspace']),
        token: z
          .string()
          .min(24)
          .max(256)
          .regex(/^[!-~]+$/)
          .parse(config['api.token']),
      }
    : undefined
  return {
    host: z.string().min(1).parse(config['server.host']),
    port: z.int().min(0).max(65535).parse(config['server.port']),
    ...storage(config, root || process.cwd()),
    api,
    options,
  }
}
export type Config = ReturnType<typeof serverConfig>

// One file per authenticated credential and workspace. Never persist the token or company data.
export function contextStore(directory: string, token: string, tenant: string) {
  const name = createHash('sha256')
    .update(JSON.stringify([tenant, token]))
    .digest('hex')
  const dir = join(directory, 'navigation-context'),
    file = join(dir, name + '.json')
  return {
    read() {
      try {
        return navigation.parse(JSON.parse(readFileSync(file, 'utf8')))
      } catch {
        return undefined
      }
    },
    write(c: Navigation) {
      const temp = file + '.' + randomUUID()
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(temp, JSON.stringify(navigation.parse(c)), { mode: 0o600, flag: 'wx' })
      renameSync(temp, file)
    },
  }
}
