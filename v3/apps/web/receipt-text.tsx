import { useState } from 'react'
import type { State } from '../../packages/core/schema.ts'
import type { Save } from './forms.tsx'
import { Button } from '../../packages/ui/index.tsx'

export function ReceiptText({
  s,
  doc,
  save,
  approve,
}: {
  s: State
  doc: State['documents'][number]
  save: Save
  approve: boolean
}) {
  const versions = doc.verifiedTexts ?? []
  const current = versions.at(-1)?.text
  const [editing, edit] = useState(false)
  const [text, set] = useState('')
  const [checked, confirm] = useState(false)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  function update(value: string) {
    set(value)
    confirm(false)
    fail('')
  }
  return (
    <>
      {doc.text && (
        <details>
          <summary>Erkannter Text</summary>
          <p>
            Suchhilfe mit bis zu 20.000 Zeichen. PDF-Erkennung bis Seite acht. Für die vollständige
            Fassung alle Seiten am Original prüfen.
          </p>
          <pre>{doc.text}</pre>
        </details>
      )}
      {!!versions.length && (
        <details>
          <summary>Bestätigte Belegtexte · {versions.length}</summary>
          {versions.map((v, i) => {
            const event = s.log[v.revision - 1]
            return (
              <details key={v.revision}>
                <summary>
                  Fassung {i + 1} · {event.by} · {new Date(event.at).toLocaleString('de-DE')}
                </summary>
                <small>
                  Revision {v.revision} · SHA-256 · {v.hash}
                </small>
                <pre>{v.text}</pre>
              </details>
            )
          })}
        </details>
      )}
      {approve && !editing && (
        <Button
          onClick={() => {
            update(current ?? doc.text)
            edit(true)
          }}
        >
          {current ? 'Belegtext ergänzen oder korrigieren' : 'Vollständigen Belegtext prüfen'}
        </Button>
      )}
      {approve && editing && (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!checked || busy) return
            wait(true)
            try {
              await save({ type: 'verifyReceiptText', id: doc.id, text, confirm: true })
              edit(false)
            } catch (e) {
              fail(e instanceof Error ? e.message : 'Belegtext konnte nicht gesichert werden.')
            } finally {
              wait(false)
            }
          }}
        >
          <p>
            Vergleiche den vollständigen Text mit dem Original. Du kannst einen geprüften Volltext
            einfügen oder als UTF-8-Datei einlesen. Jede bestätigte Fassung bleibt erhalten und wird bei
            Auswahl dieses Belegs im GoBD-Prüfungsexport mitgegeben.
          </p>
          <label>
            Textdatei einlesen
            <input
              type="file"
              accept=".txt,text/plain"
              disabled={busy}
              onChange={async (e) => {
                const f = e.currentTarget.files?.[0]
                if (!f) return
                wait(true)
                confirm(false)
                try {
                  if (f.size > 4_000_000) throw Error()
                  const submitted = new TextDecoder('utf-8', { fatal: true }).decode(
                    await f.arrayBuffer()
                  )
                  if (!submitted.trim() || submitted.length > 1_000_000 || submitted.includes('\0'))
                    throw Error()
                  update(submitted)
                } catch {
                  fail(
                    'Textdatei prüfen. UTF-8 und höchstens 1.000.000 Zeichen verwenden. Der bisherige Text bleibt erhalten.'
                  )
                } finally {
                  wait(false)
                }
              }}
            />
          </label>
          <label>
            Vollständiger Belegtext
            <textarea rows={9} disabled={busy} value={text} onChange={(e) => update(e.target.value)} />
          </label>
          {text.length > 1_000_000 && (
            <p role="alert">
              Mehr als 1.000.000 Zeichen. Volltext getrennt mit dem Original archivieren.
            </p>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={checked}
              disabled={busy}
              onChange={(e) => confirm(e.target.checked)}
            />
            Vollständigkeit und Inhalt am Original geprüft
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="tools">
            <Button
              type="submit"
              disabled={!checked || !text.trim() || text.length > 1_000_000 || text === current || busy}
            >
              Geprüfte Fassung sichern
            </Button>
            <Button type="button" disabled={busy} onClick={() => edit(false)}>
              Abbrechen
            </Button>
          </div>
        </form>
      )}
    </>
  )
}
