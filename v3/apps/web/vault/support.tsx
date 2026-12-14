import { useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import { seal, unseal, randomKey, encode, decode, digest } from '../../../packages/vault/crypto.ts'
import type { Call, Ticket } from '../../../packages/vault/types.ts'
import { SupportReport } from '../support.tsx'
const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' }
export async function packReport(key: string, org: string, id: string, text: string) {
  const pub = await crypto.subtle.importKey('spki', decode(key), rsa, false, ['encrypt'])
  const secret = randomKey()
  const wrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pub, decode(secret))
  return encode(new Uint8Array(wrapped)) + '.' + (await seal(secret, ['support', org, id], text))
}
export async function openReport(key: string, t: Ticket) {
  const priv = await crypto.subtle.importKey('pkcs8', decode(key), rsa, false, ['decrypt'])
  const [wrapped, data] = t.cipher.split('.')
  const secret = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, priv, decode(wrapped))
  return unseal(encode(new Uint8Array(secret)), ['support', t.org, t.id], data)
}
export function Reports({
  call,
  org,
  tickets,
  admin,
  reload,
}: {
  call: Call
  org: string
  tickets: Ticket[]
  admin: boolean
  reload: () => Promise<void>
}) {
  const [reference, check] = useState('')
  const [to, setTo] = useState<{ key: string; fingerprint: string }>()
  const [preview, setPreview] = useState('')
  const [note, setNote] = useState('')
  const [error, warn] = useState('')
  const [opened, show] = useState<{ id: string; text: string }>()
  async function run(task: () => Promise<void>) {
    try {
      warn('')
      await task()
    } catch {
      warn('Supportschlüssel oder Verbindung prüfen.')
    }
  }
  const full = preview + (note ? '\n\n' + note : '')
  return (
    <details>
      <summary>Support · {tickets.length} offene Berichte</summary>
      {!admin && (
        <>
          <SupportReport
            prepare={(report) =>
              run(async () => {
                const { key } = await call<{ key: string }>('supportKey')
                check('')
                setTo({ key, fingerprint: await digest(key) })
                setPreview(report)
              })
            }
          />
          {to && (
            <section>
              <label>
                Optionale Schritte mit erfundenen Daten
                <textarea maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <h3>Diese Nachricht kann der Support lesen</h3>
              <pre>{full}</pre>
              <p>
                Vergleiche den Fingerabdruck über einen zweiten Kanal. Gib keine Schlüssel oder echten
                Kundendaten weiter. Der Bericht ist höchstens sieben Tage abrufbar. Bereits gelesene
                Inhalte kann der Empfänger behalten.
              </p>
              <label>
                Support-Fingerabdruck aus zweiter Quelle
                <input value={reference} onChange={(e) => check(e.target.value.trim())} />
              </label>
              {reference && reference !== to.fingerprint && (
                <p role="alert">Fingerabdruck stimmt nicht überein.</p>
              )}
              <Button
                disabled={reference !== to.fingerprint}
                onClick={() =>
                  run(async () => {
                    if (reference !== to.fingerprint) throw Error('Fingerabdruck fehlt.')
                    const id = crypto.randomUUID()
                    await call('report', { id, cipher: await packReport(to.key, org, id, full) })
                    setTo(undefined)
                    setPreview('')
                    setNote('')
                    await reload()
                  })
                }
              >
                Vorschau verschlüsselt an Support senden
              </Button>
            </section>
          )}
        </>
      )}
      {tickets.map((t) => (
        <section key={t.id}>
          <b>
            {t.org} · {t.id.slice(0, 8)}
          </b>
          <p>Verfügbar bis {new Date(t.expires).toLocaleString('de-DE')}</p>
          {admin && (
            <label>
              Mit lokalem Supportschlüssel öffnen
              <input
                type="file"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file && file.size < 16000)
                    run(async () =>
                      show({ id: t.id, text: await openReport((await file.text()).trim(), t) })
                    )
                }}
              />
            </label>
          )}
          {admin && opened?.id === t.id && <pre>{opened.text}</pre>}
          <Button
            onClick={() =>
              run(async () => {
                await call(
                  admin ? 'closeTicket' : 'withdraw',
                  admin ? { id: t.id, domain: t.org } : { id: t.id }
                )
                show(undefined)
                await reload()
              })
            }
          >
            {admin ? 'Schließen und löschen' : 'Bericht zurückziehen'}
          </Button>
        </section>
      ))}
      {error && <p role="alert">{error}</p>}
    </details>
  )
}
