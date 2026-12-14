import { createHmac, randomBytes } from 'node:crypto'
const secret = randomBytes(32)
export function securityEvent(
  area: 'private' | 'vault',
  event: string,
  status: number,
  scope?: string,
  actor?: string,
  subject?: string
) {
  // No raw identifiers, requests, errors, headers, filenames or secrets.
  function pseudonym(value?: string) {
    return value ? createHmac('sha256', secret).update(value).digest('hex').slice(0, 16) : undefined
  }
  console.info(
    JSON.stringify({
      at: new Date().toISOString(),
      area,
      event,
      status,
      tenant: pseudonym(scope),
      actor: pseudonym(actor),
      subject: pseudonym(subject),
    })
  )
}
