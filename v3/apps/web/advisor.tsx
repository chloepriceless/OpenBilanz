import { AuditExport } from './audit.tsx'
import { useState } from 'react'
import { Download, FileArchive, ShieldCheck } from 'lucide-react'
import { Button, download, Jump } from '../../packages/ui/index.tsx'
import type { State } from '../../packages/core/schema.ts'
import type { ReceiptOptions } from '../../packages/accounting/datev.ts'
import { advisorZip, selection } from '../../packages/reporting/advisor.ts'

export function Advisor({
  s,
  receipts,
  month,
  owner,
  archive,
  close,
}: {
  s: State
  receipts?: ReceiptOptions
  month: number
  owner: boolean
  archive: () => void
  close: (month: number) => void
}) {
  const [selected, select] = useState(month),
    [attachments, include] = useState(false),
    [datev, enable] = useState(false)
  const [advisor, setAdvisor] = useState(''),
    [client, setClient] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  const { entries, scope, documents, seals, missingCount } = selection(s, selected)
  async function save() {
    wait(true)
    fail('')
    try {
      const bytes = await advisorZip(s, selected, {
        attachments,
        receipts,
        datev: datev ? { advisor, client } : undefined,
      })
      download(bytes.slice(), 'Kanzlei-' + scope + '.zip', 'application/zip')
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Export fehlgeschlagen')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="dashboard">
      <section className="stack">
        <div className="row">
          <h2>Kanzleipaket vorbereiten</h2>
          <FileArchive />
        </div>
        <label>
          Zeitraum der Übergabe
          <select
            value={selected}
            onChange={(e) => {
              select(+e.target.value)
              include(false)
              fail('')
            }}
          >
            <option value={0}>Geschäftsjahr {s.year}</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {new Date(s.year, i, 1).toLocaleString('de-DE', { month: 'long', year: 'numeric' })}
              </option>
            ))}
          </select>
        </label>
        <div className="handover">
          <div>
            <small>Buchungen</small>
            <strong>{entries.length}</strong>
          </div>
          <div>
            <small>Belegdateien</small>
            <strong>{documents.size}</strong>
          </div>
          <div>
            <small>Ohne Nachweis</small>
            <strong>{missingCount}</strong>
          </div>
        </div>
        <div>
          <h3>Inhalt der ZIP-Datei</h3>
          <p>
            Journal, Kontensummen und Belegindex als CSV sowie ein Verzeichnis der SHA-256-Prüfsummen.{' '}
            {seals.length
              ? seals.length + ' Festschreibungsnachweis(e) enthalten.'
              : 'Keine Festschreibung im Zeitraum.'}
          </p>
          <p>
            Bei geteilten Buchungen wird der Beleg der Grundbuchung mitgeführt. Eine gespeicherte
            Prüfsumme kann ein später abgelegtes Original eindeutig zuordnen. Originale vor dem
            Einschließen prüfen.
          </p>
          {receipts?.receiptNumber && (
            <p>
              Das Journal enthält gespeicherte Belegnummern
              {receipts.receiptPosition ? ' und Positionen' : ''}.
              {datev &&
                receipts.receiptPosition &&
                ' Beim DATEV-Import wird auch „1. Rate“ als Position 1 und Text „Rate“ erkannt.'}
            </p>
          )}
          <Jump text="Abschluss prüfen" onClick={() => close(selected)} />
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={attachments}
            disabled={!documents.size}
            onChange={(e) => include(e.target.checked)}
          />
          Verknüpfte Belegdateien einschließen
        </label>
        <label className="check">
          <input type="checkbox" checked={datev} onChange={(e) => enable(e.target.checked)} />
          DATEV-Stapel je gebuchtem Monat ergänzen
        </label>
        {datev && (
          <div className="pair">
            <label>
              Beraternummer
              <input inputMode="numeric" value={advisor} onChange={(e) => setAdvisor(e.target.value)} />
            </label>
            <label>
              Mandantennummer
              <input inputMode="numeric" value={client} onChange={(e) => setClient(e.target.value)} />
            </label>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {!entries.length && <p>Für diesen Zeitraum liegen keine Buchungen vor.</p>}
        <Button
          className="primary"
          disabled={
            busy || !entries.length || (datev && (!/^\d+$/.test(client) || !/^\d+$/.test(advisor)))
          }
          onClick={save}
        >
          <Download />
          {busy ? 'Paket wird erstellt …' : 'Kanzleipaket herunterladen'}
        </Button>
        <small>
          Die ZIP-Datei ist unverschlüsselt. Bitte nur über einen geschützten Kanal weitergeben.
          OpenBilanz versendet keine Daten.
        </small>
      </section>
      <div className="stack">
        {owner && <AuditExport s={s} archive={archive} />}
        <section>
          <div className="row">
            <h2>Monatlicher Abruf</h2>
            <ShieldCheck />
          </div>
          <p>
            Im privaten Serverbetrieb kann die Kanzlei einzelne freigegebene Monate abrufen. Dafür
            braucht sie einen eigenen Schlüssel mit Monatsfreigabe.
          </p>
          {selected > 0 && <code className="api-path">GET /api/advisor/{scope}</code>}
          <p>
            Dieser Zugang liefert ausschließlich das Monatspaket ohne Belegdateien und DATEV-Stapel. Er
            erlaubt keine Änderungen und keinen MCP-Zugriff.
          </p>
        </section>
      </div>
    </div>
  )
}
