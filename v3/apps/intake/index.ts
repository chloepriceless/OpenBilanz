import { readFile, mkdir, writeFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { destination, encryptReceipt, uploadToken } from '../../packages/vault/intake.ts'
import { settings, collectMail, collectPaperless, type Progress } from './sources.ts'

async function main() {
  if (process.platform !== 'win32') process.umask(0o077)
  const dir = resolve(process.env.OB_INTAKE_DIR || '.runtime/intake')
  const json = async (name: string) => JSON.parse(await readFile(join(dir, name + '.json'), 'utf8'))
  const target = destination.parse(await json('ziel'))
  const sources = settings.parse(await json('quellen'))
  const test = process.argv.includes('--check'),
    once = test || process.argv.includes('--once')
  const state = resolve(process.env.OB_INTAKE_STATE || join(dir, 'status'))
  await mkdir(state, { mode: 0o700, recursive: true })
  if (!(await stat(state)).isDirectory()) throw Error()
  const db = new DatabaseSync(join(state, 'eingang.sqlite'))
  db.exec(
    'CREATE TABLE IF NOT EXISTS progress(channel TEXT, name TEXT, value TEXT, PRIMARY KEY(channel,name))'
  )
  const get = (key: string) =>
    db.prepare('SELECT value FROM progress WHERE channel=? AND name=?').get(target.channel, key)
      ?.value as string | undefined
  const put = (key: string, value: string) =>
    db.prepare('INSERT OR REPLACE INTO progress VALUES(?,?,?)').run(target.channel, key, value)
  const origin = 'https://' + target.domain
  const token = await uploadToken(target)
  async function send(op: string, args: unknown) {
    const result = await fetch(origin + '/_vault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, Authorization: 'Bearer ' + token },
      body: JSON.stringify({ op, args }),
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
    })
    if (!result.ok) throw Error()
    const response = await result.json()
    if (
      !response ||
      Array.isArray(response) ||
      typeof response !== 'object' ||
      Object.keys(response).length
    )
      throw Error()
  }
  try {
    do {
      let failed = false
      try {
        await send('checkDelivery', { channel: target.channel })
      } catch {
        if (once) throw Error()
        console.error(
          new Date().toISOString(),
          'Ziel nicht erreichbar. Kopplung, IP-Freigabe und Netzwerk prüfen.'
        )
        await delay(sources.minutes * 60000)
        continue
      }
      for (const [index, source] of sources.sources.entries()) {
        let count = 0,
          skips = 0
        const progress: Progress = {
          get,
          put,
          async accept(doc) {
            const key = 'sent:' + doc.hash
            if (get(key)) return
            await send('deliver', await encryptReceipt(target, doc))
            put(key, '1')
            count++
          },
          async archive(data) {
            const folder = join(state, 'Originalmails')
            await mkdir(folder, { mode: 0o700, recursive: true })
            const name = createHash('sha256').update(data).digest('hex') + '.eml'
            const path = join(folder, name)
            try {
              await writeFile(path, data, { mode: 0o600, flag: 'wx' })
            } catch (e) {
              if (
                (e as NodeJS.ErrnoException).code !== 'EEXIST' ||
                !Buffer.from(data).equals(await readFile(path))
              )
                throw e
            }
          },
          skip(reason) {
            skips++
            console.warn('Quelle ' + (index + 1) + ' · ' + reason)
          },
        }
        try {
          if (source.type === 'imap') await collectMail(source, progress, process.env, test)
          else await collectPaperless(source, progress, process.env, test)
          console.log(
            new Date().toISOString(),
            'Quelle',
            index + 1,
            source.type,
            test ? 'Verbindung OK' : count + ' zugestellt · ' + skips + ' Hinweise'
          )
        } catch {
          failed = true
          console.error(
            new Date().toISOString(),
            'Quelle',
            index + 1,
            source.type,
            'Abruf fehlgeschlagen. Zugang, Netzwerk, Filter und freien Speicher prüfen.'
          )
        }
      }
      if (once) {
        if (failed) process.exitCode = 1
        break
      }
      await delay(sources.minutes * 60000)
    } while (true)
  } finally {
    db.close()
  }
}
main().catch(() => {
  console.error('Rechnungseingang nicht verfügbar. Ziel, Dateien, Netzwerk und Berechtigungen prüfen.')
  process.exitCode = 1
})
