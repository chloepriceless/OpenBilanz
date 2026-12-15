import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, generateKeyPairSync } from 'node:crypto'
import { Storage, hash, organization, issue } from './storage.ts'
import { aliasName, confirmed } from './aliases.ts'
import { edgeConfig } from './network.ts'
import { monthly } from './billing.ts'
import { hosting } from './server.ts'
import { smtp2go } from './owner-mail.ts'
import { readSandbox } from './stripe.ts'

process.umask(0o077)
const cmd = process.argv[2]
if (
  cmd &&
  ![
    'monthly',
    'domains',
    'verify',
    'support-fingerprint',
    'init',
    'support-keys',
    'recover-admin',
    'backup',
  ].includes(cmd)
)
  throw Error('Unbekannter Befehl.')
const home = process.env.OB_VAULT_DIR ?? '.runtime'
const file = (name: string) => resolve(home, name)
const domain = process.env.OB_VAULT_DOMAIN
if (
  !domain ||
  (domain !== 'localhost' && !domain.includes('.')) ||
  domain.includes('/') ||
  domain.includes(':')
)
  throw Error('OB_VAULT_DOMAIN setzen.')
const edge =
  domain === 'localhost'
    ? undefined
    : edgeConfig(process.env.OB_PORTAL_DOMAIN, process.env.OB_PORTAL_IP, process.env.OB_PROXY_IP)
const admin = edge?.portal ?? 'verwaltung.' + domain
const keyfile = process.env.OB_VAULT_KEY_FILE ?? file('storage.key')
const database = file('vault.sqlite')
const write = (name: string, data: Buffer | string) =>
  writeFileSync(name, data, { flag: 'wx', mode: 0o600 })
if (cmd === 'support-keys') {
  const pair = generateKeyPairSync('rsa', { modulusLength: 3072 })
  write(
    file('support.private'),
    pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url')
  )
  write(
    file('support.public'),
    pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
  )
}
if (cmd === 'support-keys' || cmd === 'support-fingerprint') {
  console.log(
    hash(
      readFileSync(
        cmd === 'support-keys'
          ? file('support.public')
          : (process.env.OB_SUPPORT_PUBLIC ?? file('support.public')),
        'utf8'
      ).trim()
    )
  )
  process.exit(0)
}
if (cmd === 'init') {
  if (existsSync(file('bootstrap.txt'))) throw Error('Bootstrap-Datei bereits vorhanden.')
  if (existsSync(database) && !existsSync(keyfile)) throw Error('Betriebsschlüssel fehlt.')
  if (!existsSync(keyfile)) write(keyfile, randomBytes(32))
} else if (!existsSync(database)) throw Error('Zuerst init ausführen.')
const db = new Storage(database, readFileSync(keyfile))
if (cmd === 'monthly') {
  if (!db.get(admin)) throw Error('Anbieter fehlt.')
  console.log('Neue Monatsentwürfe', monthly(db, admin))
  db.close()
} else if (cmd === 'domains') {
  if (!db.get(admin)) throw Error('Anbieter fehlt.')
  for (const name of db.domains()) {
    if (name === admin) continue
    const label = name.split('.')[0]
    if (!/^k-(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4})$/.test(label) || name !== label + '.' + domain)
      throw Error('Kundendomain ungültig.')
    console.log(name)
    const org = db.get(name)!
    if (
      org.plan.status === 'active' &&
      org.alias?.active &&
      aliasName(org.alias.name, domain, admin) === org.alias.name &&
      (await confirmed(org.alias, name))
    )
      console.log('alias:' + org.alias.name)
  }
  db.close()
} else if (cmd === 'verify') {
  db.verify()
  if (!db.get(admin)) throw Error('Anbieter fehlt.')
  db.close()
  console.log('Datenbank und Versionsketten geprüft.')
} else if (cmd === 'backup') {
  const path = process.env.OB_VAULT_BACKUP
  if (!path || existsSync(path)) throw Error('Neuen Sicherungspfad wählen.')
  await db.backup(path)
  const copy = new Storage(path, readFileSync(keyfile))
  copy.verify()
  if (!copy.get(admin)) throw Error('Ungültige Kopie')
  for (const domain of copy.domains())
    for (const head of copy.get(domain)!.files) {
      if (!copy.read(domain, head.box, head.seq)) throw Error('Unvollständige Kopie.')
    }
  copy.close()
  db.close()
} else if (cmd === 'init' || cmd === 'recover-admin') {
  const current = db.get(admin)
  if (cmd === 'init' && db.domains().length) throw Error('Installation existiert bereits.')
  if (cmd === 'recover-admin' && !current) throw Error('Anbieter fehlt.')
  const { org, code } = current
    ? { org: current, code: issue(current.users[0]) }
    : organization(admin, { cents: 0, status: 'active', paidThrough: '' })
  write(file('bootstrap.txt'), code)
  db.save(org)
  db.close()
  console.log('Einmalcode in bootstrap.txt. Nach Einrichtung entfernen.')
} else {
  const support = process.env.OB_SUPPORT_PUBLIC ?? file('support.public')
  if (!db.get(admin) || existsSync(file('support.private')))
    throw Error('Domain prüfen und privaten Supportschlüssel offline aufbewahren.')
  const loopbackPort =
    domain === 'localhost' ? Number(process.env.OB_VAULT_LOCAL_PORT || 13338) : undefined
  const app = await hosting({
    db,
    host: domain,
    sendMail: smtp2go(process.env.OB_SMTP2GO_FILE ?? '/keys/smtp2go.json'),
    sandbox: readSandbox(process.env.OB_STRIPE_TEST_FILE ?? '/keys/stripe-test.json'),
    registration: process.env.OB_SIGNUP === 'direct' ? 'direct' : process.env.OB_SIGNUP === '1',
    edge,
    testPort: loopbackPort,
    assets: fileURLToPath(new URL('../web/dist/', import.meta.url)),
    supportKey: existsSync(support) ? readFileSync(support, 'utf8').trim() : undefined,
  })
  await app.listen({
    host: process.env.OB_VAULT_LISTEN ?? '127.0.0.1',
    port: Number(process.env.PORT ?? 3338),
  })
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, async () => {
      await app.close()
      db.close()
    })
}
