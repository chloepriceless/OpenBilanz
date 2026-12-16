import { z } from 'zod'
import { ImapFlow } from 'imapflow'
import { readMail, receiptFile } from '../../packages/documents/incoming.ts'
import type { Receipt } from '../../packages/vault/intake.ts'
import { check } from '../../packages/core/schema.ts'
import { createHash } from 'node:crypto'

const envName = z.string().regex(/^OB_[A-Z][A-Z0-9_]{0,76}$/)
const from = z.iso.date()
const url = z.url().refine((s) => {
  const u = new URL(s)
  return (
    !u.username &&
    !u.password &&
    !u.search &&
    !u.hash &&
    (u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname)))
  )
})
export const mailbox = z
  .strictObject({
    type: z.literal('imap'),
    host: z.string().regex(/^[A-Za-z0-9.-]{1,253}$/),
    user: z.string().min(1),
    folder: z.string().min(1).default('INBOX'),
    since: from,
    senders: z.union([z.literal('*'), z.array(z.email()).min(1)]),
    passwordEnv: envName.optional(),
    accessTokenEnv: envName.optional(),
    oauth: z
      .strictObject({
        provider: z.enum(['google', 'microsoft']),
        clientId: z.string().min(1),
        clientSecretEnv: envName.optional(),
        refreshEnv: envName,
        tenant: z
          .string()
          .regex(/^[A-Za-z0-9.-]+$/)
          .optional(),
      })
      .optional(),
    archive: z.boolean().default(false),
  })
  .refine(
    (m) =>
      [m.passwordEnv, m.accessTokenEnv, m.oauth].filter(Boolean).length === 1 &&
      (!m.oauth ||
        m.host === (m.oauth.provider === 'google' ? 'imap.gmail.com' : 'outlook.office365.com'))
  )
export const paperless = z.strictObject({
  type: z.literal('paperless'),
  url,
  tokenEnv: envName,
  tag: z.int().positive(),
  since: from,
})
export const settings = z.strictObject({
  minutes: z.int().min(5).max(1440).default(15),
  sources: z
    .array(z.discriminatedUnion('type', [mailbox, paperless]))
    .min(1)
    .max(25),
})
type Mail = z.infer<typeof mailbox>
type Paperless = z.infer<typeof paperless>
export type Source = Mail | Paperless
export type Progress = {
  get: (key: string) => string | undefined
  put: (key: string, value: string) => void
  accept: (doc: Receipt) => Promise<void>
  archive: (data: Uint8Array) => Promise<void>
  skip: (reason: string) => void
}
export function fingerprint(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
function secret(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name]
  check(value && value.trim(), 'Zugang fehlt')
  return value
}
export async function oauthAccess(
  m: Mail,
  env: NodeJS.ProcessEnv,
  state: Progress,
  request: typeof fetch = fetch
) {
  const o = m.oauth!
  const url =
    o.provider === 'google'
      ? 'https://oauth2.googleapis.com/token'
      : 'https://login.microsoftonline.com/' + (o.tenant ?? 'common') + '/oauth2/v2.0/token'
  const initial = secret(env, o.refreshEnv)
  const key = fingerprint(['refresh', o.provider, o.clientId, m.user, initial])
  const form = new URLSearchParams({
    client_id: o.clientId,
    grant_type: 'refresh_token',
    refresh_token: state.get(key) || initial,
  })
  if (o.clientSecretEnv) form.set('client_secret', secret(env, o.clientSecretEnv))
  const response = await request(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    body: form,
  })
  check(response.ok, 'OAuth-Zugang prüfen')
  const result = z
    .object({ access_token: z.string().min(1), refresh_token: z.string().min(1).optional() })
    .parse(await response.json())
  if (result.refresh_token) state.put(key, result.refresh_token)
  return result.access_token
}
export async function collectMail(m: Mail, state: Progress, env: NodeJS.ProcessEnv, test = false) {
  const auth = m.passwordEnv
    ? { user: m.user, pass: secret(env, m.passwordEnv) }
    : {
        user: m.user,
        accessToken: m.oauth ? await oauthAccess(m, env, state) : secret(env, m.accessTokenEnv!),
      }
  const client = new ImapFlow({
    host: m.host,
    port: 993,
    secure: true,
    auth,
    logger: false,
    disableAutoIdle: true,
    socketTimeout: 30000,
    connectionTimeout: 15000,
  })
  client.on('error', () => client.close())
  try {
    await client.connect()
    const box = await client.mailboxOpen(m.folder, { readOnly: true })
    if (test || !box.exists) return
    const key = fingerprint([m, box.uidValidity.toString()])
    const next = Number(state.get(key) ?? 0) + 1
    if (next >= box.uidNext) return
    const ids = await client.search(
      { uid: next + ':' + (box.uidNext - 1), since: new Date(m.since + 'T12:00:00Z') },
      { uid: true }
    )
    check(Array.isArray(ids), 'Suche fehlgeschlagen')
    for (const uid of ids
      .filter((uid) => uid >= next && uid < box.uidNext)
      .sort((a, b) => a - b)
      .slice(0, 40)) {
      const meta = await client.fetchOne(String(uid), { size: true }, { uid: true })
      // A message that cannot be read consistently must not block every later message.
      if (!meta || !meta.size) state.skip('Mail ' + uid + ' ohne Größenangabe übersprungen')
      else if (meta.size > 12000000) state.skip('Mail über 12 MB')
      else {
        const msg = await client.fetchOne(
          String(uid),
          { source: { maxLength: 12000000 } },
          { uid: true }
        )
        if (!msg || !msg.source || msg.source.length !== meta.size)
          state.skip('Mail ' + uid + ' übersprungen: Größe weicht von der Serverangabe ab')
        else {
          const { documents, skipped, filtered } = await readMail(
            msg.source,
            'IMAP',
            m.senders === '*' ? undefined : m.senders.map((s) => s.toLowerCase())
          )
          if (skipped) state.skip('Nicht unterstützte Anhänge')
          if (!filtered && m.archive && documents.length) await state.archive(msg.source)
          for (const doc of documents) await state.accept(doc)
        }
      }
      // A retry can only repeat a delivery. Never acknowledge a failed batch.
      state.put(key, String(uid))
    }
  } finally {
    client.close()
  }
}

async function bounded(response: Response, limit: number) {
  check(response.ok && response.body, 'Antwort prüfen')
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > limit) {
        await reader.cancel()
        return
      }
      chunks.push(Buffer.from(value))
    }
    return Buffer.concat(chunks)
  } finally {
    reader.releaseLock()
  }
}

const row = z.object({
  id: z.int().positive(),
  tags: z.array(z.number()),
  title: z.string(),
  modified: z.string(),
  original_file_name: z.string().nullish(),
  content: z.string().nullish(),
})
const list = z.object({ next: z.string().nullish(), results: z.array(row).max(25) })
export async function collectPaperless(
  p: Paperless,
  state: Progress,
  env: NodeJS.ProcessEnv,
  test = false,
  request: typeof fetch = fetch
) {
  const token = secret(env, p.tokenEnv)
  const base = p.url.replace(/\/+$/, '') + '/api/documents/'
  const get = (path: string) =>
    request(base + path, {
      redirect: 'error',
      headers: { Authorization: 'Token ' + token },
      signal: AbortSignal.timeout(30000),
    })
  const key = fingerprint(p)
  const page = test ? 1 : Number(state.get(key) ?? '1')
  const response = await get(
    '?' +
      new URLSearchParams({
        tags__id__all: String(p.tag),
        created__date__gte: p.since,
        ordering: '-id',
        page_size: '15',
        page: String(page),
      })
  )
  if (page > 1 && response.status === 404 && !test) {
    state.put(key, '1')
    return
  }
  const bytes = await bounded(response, 8_000_000)
  check(bytes, 'Liste zu groß')
  const { results, next } = list.parse(JSON.parse(bytes.toString('utf8')))
  check(
    results.every((r) => r.tags.includes(p.tag)),
    'Filter prüfen'
  )
  if (test) return
  for (const r of results) {
    const revision = fingerprint([key, r.id])
    if (state.get(revision) === r.modified) continue
    const data = await bounded(await get(r.id + '/download/?original=true'), 5_000_000)
    const doc =
      data &&
      receiptFile(
        data,
        r.original_file_name || r.title,
        { via: 'Paperless-ngx', paperlessId: r.id, subject: r.title.slice(0, 250) },
        r.content ?? ''
      )
    if (doc) {
      const current = await bounded(await get(r.id + '/'), 8_000_000)
      check(current, 'Dokument prüfen')
      const detail = row.parse(JSON.parse(current.toString('utf8')))
      check(
        detail.id === r.id && detail.tags.includes(p.tag) && detail.modified === r.modified,
        'Dokument zwischenzeitlich geändert'
      )
      await state.accept(doc)
    } else state.skip('Paperless-Original zu groß oder Format unbekannt')
    state.put(revision, r.modified)
  }
  // Do not follow the link supplied by the API with our Authorization header.
  state.put(key, next ? String(page + 1) : '1')
}
