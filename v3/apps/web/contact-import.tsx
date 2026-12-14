import { useState } from 'react'
import { Button, Panel, download } from '../../packages/ui/index.tsx'
import { check, type State } from '../../packages/core/schema.ts'
import {
  fields,
  fieldNames,
  readContacts,
  reviewContacts,
  template,
} from '../../packages/invoices/contact-import.ts'
import type { Save } from './forms.tsx'
import { errorText } from './letters.tsx'
export function ContactImport({ s, save, close }: { s: State; save: Save; close: () => void }) {
  const [sheet, set] = useState<ReturnType<typeof readContacts>>(),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const [choice, select] = useState<Record<number, boolean>>({})
  const rows = sheet ? reviewContacts(s, sheet) : []
  const selected = rows.flatMap((r) => (r.item && (choice[r.index] ?? !r.duplicate) ? [r.item] : []))
  const indexes = sheet ? Object.values(sheet.mapping).filter((i) => i >= 0) : []
  const conflict = indexes.length !== new Set(indexes).size
  return (
    <Panel title="Kontakte importieren" onClose={close}>
      <p>
        CSV oder TSV mit Überschriften, maximal 500 Kontakte und 1 MB. Bestehende Namen werden
        übersprungen. Ohne Kontaktart wird „Kunde“ verwendet.
      </p>
      <Button onClick={() => download(template, 'Kontakte-Vorlage.csv', 'text/csv;charset=utf-8')}>
        CSV-Vorlage laden
      </Button>
      <label>
        Kontaktdatei
        <input
          type="file"
          accept=".csv,.tsv,.txt"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0]
            warn('')
            set(undefined)
            select({})
            if (!file) return
            try {
              wait(true)
              check(file.size <= 1_000_000, 'Datei größer als 1 MB.')
              const bytes = await file.arrayBuffer()
              let text: string
              try {
                text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
              } catch {
                text = new TextDecoder('windows-1252').decode(bytes)
              }
              set(readContacts(text))
            } catch (e) {
              warn(
                e instanceof Error && e.name === 'CsvError'
                  ? 'Trennzeichen, Anführungszeichen und Spaltenzahl prüfen.'
                  : errorText(e)
              )
            } finally {
              wait(false)
            }
          }}
        />
      </label>
      {sheet && (
        <>
          <details>
            <summary>Spalten zuordnen · {indexes.length} erkannt</summary>
            <div className="pair contact-map">
              {fields.map((k) => (
                <label key={k}>
                  {fieldNames[k]}
                  <select
                    value={sheet.mapping[k]}
                    onChange={(e) => {
                      select({})
                      set({ ...sheet, mapping: { ...sheet.mapping, [k]: +e.target.value } })
                    }}
                  >
                    <option value={-1}>Nicht übernehmen</option>
                    {sheet.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || 'Spalte ' + (i + 1)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </details>
          {conflict && <p role="alert">Jede Spalte nur einmal zuordnen.</p>}
          <div>
            <b>
              {selected.length} von {rows.length} ausgewählt
            </b>
            <small> · {rows.filter((r) => r.error).length} übersprungen</small>
          </div>
          <div className="tools">
            <Button onClick={() => select({})}>Vorauswahl</Button>
            <Button onClick={() => select(Object.fromEntries(rows.map((r) => [r.index, false])))}>
              Alle abwählen
            </Button>
          </div>
          <div className="contact-preview">
            {rows.map((r) => (
              <label className="check" key={r.index}>
                <input
                  type="checkbox"
                  disabled={!r.item}
                  checked={!!r.item && (choice[r.index] ?? !r.duplicate)}
                  onChange={(e) => select({ ...choice, [r.index]: e.target.checked })}
                />
                <span>
                  {r.index + 2} · {r.name || 'Ohne Name'}
                  <small>
                    {r.error ??
                      [
                        r.item?.kind,
                        r.item?.email,
                        r.item?.phone,
                        r.item?.address &&
                          [r.item.address.street, r.item.address.zip, r.item.address.city].join(' '),
                        r.item?.discount ? String(r.item.discount.bps / 100) + ' % Rabatt' : '',
                        r.duplicate ? 'E-Mail bereits vorhanden, Zuordnung prüfen' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                  </small>
                </span>
              </label>
            ))}
          </div>
          <Button
            disabled={busy || !selected.length || conflict}
            className="primary"
            onClick={async () => {
              try {
                wait(true)
                await save({ type: 'importContacts', payload: selected })
                close()
              } catch (e) {
                warn(errorText(e))
              } finally {
                wait(false)
              }
            }}
          >
            Kontakte übernehmen ({selected.length})
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Panel>
  )
}
