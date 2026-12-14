import { createHash } from 'node:crypto'
export function receiptBytes(n: string | Buffer) {
  const b = typeof n === 'string' ? Buffer.from('%PDF-1.6 test ' + n) : n
  return { hash: createHash('sha256').update(b).digest('hex'), base64: b.toString('base64') }
}
