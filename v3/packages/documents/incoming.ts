import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import { attachment, check, invoiceXML } from '../core/schema.ts'
import type { Receipt } from '../vault/intake.ts'

export function receiptFile(
  bytes: Uint8Array,
  filename: string,
  source: Receipt['source'],
  text = ''
): Receipt | undefined {
  if (bytes.length < 8 || bytes.length > 5_000_000) return
  const magic = bytesToHex(bytes.slice(0, 8))
  const type = magic.startsWith('255044462d')
    ? ['pdf', 'application/pdf']
    : magic.startsWith('ffd8ff')
      ? ['jpg', 'image/jpeg']
      : magic === '89504e470d0a1a0a'
        ? ['png', 'image/png']
        : invoiceXML(bytes)
          ? ['xml', 'application/xml']
          : null
  if (!type) return
  const original = filename.split(/[\\/]/).at(-1) || ''
  const label = original || (source?.via === 'Paperless-ngx' && source.subject) || ''
  const clean =
    label
      .replace(/\.[^.]+$/, '')
      .replace(/[^\p{L}\d _.-]/gu, '_')
      .trim()
      .slice(0, 120) || 'Beleg'
  let binary = ''
  for (let i = 0; i < bytes.length; i += 16384)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return attachment.parse({
    name: clean + '.' + type[0],
    hash: bytesToHex(sha256(bytes)),
    mime: type[1],
    base64: btoa(binary),
    text: text.slice(0, 20000),
    source:
      source && original && original.length <= 1024 && !/[\u0000-\u001f]/u.test(original)
        ? { ...source, filename: original }
        : source,
  })
}

export async function readMail(data: Uint8Array, via: 'IMAP' | 'EML', senders?: string[]) {
  check(data.length <= 12_000_000, 'E-Mail größer als 12 MB.')
  const { default: PostalMime } = await import('postal-mime')
  const mail = await PostalMime.parse(data, { maxNestingDepth: 12, maxHeadersSize: 128000 })
  const from = mail.from?.address?.trim().toLowerCase() ?? ''
  if (senders && !senders.includes(from)) return { documents: [], skipped: 0, filtered: true }
  const documents: Receipt[] = []
  let skipped = 0
  for (const file of mail.attachments) {
    if (file.disposition === 'inline' && !/\.(?:xml|pdf)$/i.test(file.filename ?? '')) continue
    if (typeof file.content === 'string') {
      skipped++
      continue
    }
    const doc = receiptFile(new Uint8Array(file.content), file.filename ?? '', {
      via,
      sender: from.slice(0, 254),
      subject: (mail.subject ?? '').slice(0, 250),
    })
    if (doc) documents.push(doc)
    else skipped++
  }
  return { documents, skipped, filtered: false }
}
