import { check } from '../core/schema.ts'
import { z } from 'zod'
const encode = (value: Uint8Array) => {
  let binary = ''
  for (let i = 0; i < value.length; i += 8192)
    binary += String.fromCharCode(...value.subarray(i, i + 8192))
  return btoa(binary)
}
const lines = (data: Uint8Array) =>
  encode(data)
    .match(/.{1,76}/g)
    ?.join('\r\n') ?? ''
const utf8 = new TextEncoder()
function encodedWords(subject: string) {
  const words: string[] = []
  let part = ''
  for (const ch of subject) {
    if (utf8.encode(part + ch).length > 39) {
      words.push(part)
      part = ''
    }
    part += ch
  }
  words.push(part)
  return words.map((w) => '=?UTF-8?B?' + encode(utf8.encode(w)) + '?=').join('\r\n ')
}
export function draftMail(
  to: string,
  subject: string,
  body: string,
  filename: string,
  pdf: Uint8Array
) {
  check(z.email().max(254).safeParse(to).success && !/[\r\n]/.test(to), 'Empfängeradresse prüfen.')
  check(subject.trim() && !/[\r\n]/.test(subject) && subject.length <= 240, 'Betreff prüfen.')
  check(/^[A-Za-z0-9._-]+\.pdf$/.test(filename) && pdf.length, 'PDF-Anhang prüfen.')
  const boundary = 'openbilanz-' + crypto.randomUUID()
  return [
    'X-Unsent: 1',
    'To: ' + to,
    'Subject: ' + encodedWords(subject),
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    lines(utf8.encode(body.replace(/\r?\n/g, '\r\n'))),
    '--' + boundary,
    'Content-Type: application/pdf; name="' + filename + '"',
    'Content-Transfer-Encoding: base64',
    'Content-Disposition: attachment; filename="' + filename + '"',
    '',
    lines(pdf),
    '--' + boundary + '--',
    '',
  ].join('\r\n')
}
