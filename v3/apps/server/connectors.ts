import { createHash } from 'node:crypto'
import { ImapFlow } from 'imapflow'
import PostalMime from 'postal-mime'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { check, bankRow, attachment, type State } from '../../packages/core/schema.ts'
import { fingerprint } from '../../packages/banking/index.ts'

const pageSchema = z.object({
  transactions: z.array(
    z.object({
      transaction_id: z.string().min(1),
      bank_account_id: z.string(),
      amount_cents: z.int(),
      status: z.string(),
      side: z.enum(['debit', 'credit']),
      currency: z.string(),
      label: z.string().nullish(),
      reference: z.string().nullish(),
      settled_at: z.iso.datetime({ offset: true }).nullish(),
    })
  ),
  meta: z.object({ current_page: z.int(), next_page: z.int().nullable() }),
})
const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' })
export async function qontoRows(
  s: State,
  month: number,
  account: string,
  token: string,
  request = fetch
) {
  const seen = new Set(
    [...s.bank, ...s.drafts.flatMap((d) => (d.value.type === 'bank' ? d.value.payload : []))].map(
      fingerprint
    )
  )
  const rows: z.infer<typeof bankRow>[] = []
  const period = s.year + '-' + String(month).padStart(2, '0')
  for (let page = 1; page <= 100; page++) {
    const url = new URL('https://thirdparty.qonto.com/v2/transactions')
    // A day of overlap covers German summer and winter time. Filter locally after conversion.
    url.search = new URLSearchParams({
      bank_account_id: account,
      settled_at_from: new Date(Date.UTC(s.year, month - 1, 0)).toISOString(),
      settled_at_to: new Date(Date.UTC(s.year, month, 1)).toISOString(),
      page: String(page),
      per_page: '100',
    }).toString()
    const res = await request(url, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    check(res.ok, 'Qonto-Zugang prüfen')
    const { transactions, meta } = pageSchema.parse(await res.json())
    check(meta.current_page === page, 'Seite prüfen')
    for (const t of transactions) {
      check(t.bank_account_id === account, 'Konto prüfen')
      if (t.status !== 'completed') continue
      check(t.currency === 'EUR' && t.settled_at, 'Nur gebuchte Euro-Umsätze')
      const date = berlin.format(new Date(t.settled_at))
      if (!date.startsWith(period + '-')) continue
      const sourceId = 'qonto:' + t.transaction_id
      const row = bankRow.parse({
        date,
        text: ([t.label, t.reference].filter(Boolean).join(' · ') || t.transaction_id).slice(0, 400),
        sourceId,
        cents: t.amount_cents,
        incoming: t.side === 'credit',
      })
      const key = fingerprint(row)
      if (seen.has(key)) continue
      rows.push(row)
      seen.add(key)
      check(rows.length <= 2000, 'Mehr als 2.000 neue Umsätze')
    }
    if (meta.next_page === null) return rows
    check(meta.next_page === page + 1, 'Seite prüfen')
  }
  throw Error('Zu viele Umsätze')
}
export function permittedSenders(env: NodeJS.ProcessEnv) {
  return (env.OB_IMAP_SENDERS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => z.email().safeParse(s).success)
}
export async function attachments(data: Buffer, senders?: string[]) {
  const mail = await PostalMime.parse(data)
  if (senders && !senders.includes(mail.from?.address?.trim().toLowerCase() ?? '')) return []
  return mail.attachments.flatMap((a) => {
    if (a.disposition !== 'attachment' || typeof a.content === 'string') return []
    const bytes = Buffer.from(new Uint8Array(a.content))
    if (bytes.length > 5_000_000 || bytes.length < 8) return []
    const magic = bytes.subarray(0, 8).toString('hex')
    const ext = magic.startsWith('255044462d')
      ? 'pdf'
      : magic.startsWith('ffd8ff')
        ? 'jpg'
        : magic === '89504e470d0a1a0a'
          ? 'png'
          : null
    if (!ext) return []
    const name =
      (a.filename || 'Beleg')
        .split(/[\\/]/)
        .pop()!
        .replace(/\.[^.]+$/, '')
        .replace(/[^\p{L}\d _.-]/gu, '_')
        .slice(0, 100) || 'Beleg'
    return [
      attachment.parse({
        name: name + '.' + ext,
        hash: createHash('sha256').update(bytes).digest('hex'),
        mime: ext === 'pdf' ? 'application/pdf' : ext === 'jpg' ? 'image/jpeg' : 'image/png',
        base64: bytes.toString('base64'),
        text: '',
      }),
    ]
  })
}
export async function incoming(env: NodeJS.ProcessEnv, s: State) {
  const client = new ImapFlow({
    host: env.OB_IMAP_HOST!,
    port: 993,
    secure: true,
    auth: { user: env.OB_IMAP_USER!, pass: env.OB_IMAP_PASS! },
    logger: false,
    disableAutoIdle: true,
    socketTimeout: 30000,
  })
  client.on('error', () => client.close())
  const seen = new Set(s.documents.map((d) => d.hash))
  const result: z.infer<typeof attachment>[] = []
  let size = 0
  try {
    await client.connect()
    const box = await client.mailboxOpen(env.OB_IMAP_FOLDER || 'INBOX', { readOnly: true })
    if (!box.exists) return result
    const list = await client.fetchAll(Math.max(1, box.exists - 24) + ':*', { uid: true, size: true })
    for (const m of list) {
      if (!m.size || m.size > 7_000_000) continue
      const msg = await client.fetchOne(
        String(m.uid),
        { source: { maxLength: 7_000_000 } },
        { uid: true }
      )
      if (!msg || !msg.source || msg.source.length !== m.size) continue
      for (const file of await attachments(msg.source, permittedSenders(env))) {
        if (seen.has(file.hash)) continue
        if (result.length >= 10 || size + file.base64.length > 7_000_000) return result
        size += file.base64.length
        seen.add(file.hash)
        result.push(file)
      }
    }
    return result
  } finally {
    client.close()
  }
}
export async function outgoing(
  env: NodeJS.ProcessEnv,
  to: string,
  subject: string,
  text: string,
  content: Uint8Array
) {
  const port = Number(env.OB_SMTP_PORT || 465)
  const transport = nodemailer.createTransport({
    host: env.OB_SMTP_HOST!,
    port,
    secure: port === 465,
    requireTLS: true,
    auth: { user: env.OB_SMTP_USER!, pass: env.OB_SMTP_PASS! },
    connectionTimeout: 15000,
    socketTimeout: 30000,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  try {
    const info = await transport.sendMail({
      from: z.email().parse(env.OB_SMTP_FROM),
      to: z.email().parse(to),
      subject,
      text,
      attachments: [{ filename: 'Dokument.pdf', content: Buffer.from(content) }],
    })
    check(info.accepted.length === 1, 'Versand prüfen')
  } finally {
    transport.close()
  }
}
