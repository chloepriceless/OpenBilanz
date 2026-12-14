import { createHmac, randomBytes } from 'node:crypto'
const secret = randomBytes(32)
export function securityEvent(
  area: 'private' | 'vault',
  event: string,
  status: number,
  scope?: string
) {
  // No raw identifiers, requests, errors, headers, filenames or secrets.
  const tenant = scope
    ? createHmac('sha256', secret).update(scope).digest('hex').slice(0, 16)
    : undefined
  console.info(JSON.stringify({ at: new Date().toISOString(), area, event, status, tenant }))
}
