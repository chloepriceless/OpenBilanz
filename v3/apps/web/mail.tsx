import { useState } from 'react'
import { Mail } from 'lucide-react'
import { Button, download, Panel } from '../../packages/ui/index.tsx'
import { draftMail } from '../../packages/invoices/mail.ts'
export const safeName = (n: string) => n.replace(/[^A-Za-z0-9._-]+/g, '-')
export function MailDraft({
  title,
  company,
  email,
  make,
}: {
  title: string
  company: string
  email?: string
  make: () => Promise<Uint8Array>
}) {
  const [open, show] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const base = safeName(title)
  return (
    <>
      <Button
        onClick={() => {
          warn('')
          show(true)
        }}
      >
        <Mail />
        E-Mail vorbereiten
      </Button>
      {open && (
        <Panel title="E-Mail mit PDF vorbereiten" onClose={() => show(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              wait(true)
              warn('')
              try {
                const pdf = await make()
                const content = draftMail(
                  String(f.get('to')).trim(),
                  String(f.get('subject')),
                  String(f.get('body')),
                  base + '.pdf',
                  pdf
                )
                download(content, base + '.eml', 'message/rfc822')
                show(false)
              } catch (e) {
                warn(e instanceof Error ? e.message : 'Anhang prüfen.')
              } finally {
                wait(false)
              }
            }}
          >
            <label>
              Empfängeradresse
              <input type="email" name="to" required defaultValue={email} />
            </label>
            <label>
              Betreff
              <input name="subject" required maxLength={240} defaultValue={title} />
            </label>
            <label>
              Nachricht
              <textarea
                name="body"
                rows={8}
                required
                maxLength={10000}
                defaultValue={[
                  'Guten Tag,',
                  '',
                  'im Anhang erhalten Sie das Dokument „' +
                    title +
                    '“. Bei Fragen melden Sie sich gerne.',
                  '',
                  'Freundliche Grüße',
                  company,
                ].join('\n')}
              />
            </label>
            <div className="note">Anhang · {base}.pdf</div>
            <small>
              Öffne die EML-Datei in einem kompatiblen Mailprogramm und prüfe Empfänger und Anhang. Der
              Download versendet keine E-Mail.
            </small>
            {error && <p role="alert">{error}</p>}
            <Button type="submit" className="primary" disabled={busy}>
              E-Mail-Entwurf laden
            </Button>
          </form>
        </Panel>
      )}
    </>
  )
}
