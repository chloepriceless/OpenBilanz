import { useMemo, useState, useRef } from 'react'
import { Download, Landmark } from 'lucide-react'
import { Button, Jump, download } from '../../packages/ui/index.tsx'
import type { State } from '../../packages/core/schema.ts'
import { auditSelection } from '../../packages/reporting/audit-selection.ts'

export function AuditExport({ s, archive }: { s: State; archive: () => void }) {
  const container = useRef<HTMLElement>(null)
  const [extras, select] = useState(new Set<string>())
  const [rules, includeRules] = useState(false)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const a = useMemo(() => auditSelection(s, extras), [s, extras])
  async function save() {
    wait(true)
    fail('')
    try {
      const { auditZip } = await import('../../packages/reporting/audit.ts')
      const bytes = await auditZip(s, extras, undefined, { rules })
      if (!container.current) return
      download(bytes.slice(), 'OpenBilanz-GoBD-' + s.year + '.zip', 'application/zip')
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Prüfungsexport fehlgeschlagen')
    } finally {
      wait(false)
    }
  }
  return (
    <section ref={container} className="stack audit-export">
      <div className="row">
        <h2>GoBD-Prüfungsexport</h2>
        <Landmark />
      </div>
      <div>
        <strong>Finanzamt · Geschäftsjahr {s.year}</strong>
        <p>
          {s.company} · Das Paket umfasst immer das ganze Jahr. Verknüpfte Originaldateien sind samt
          allen bestätigten Belegtexten automatisch dabei. Vor der Weitergabe den angeforderten
          Zeitraum, die enthaltenen Geschäftspartner und den Umfang der Änderungen prüfen.
        </p>
      </div>
      <div className="handover" aria-live="polite">
        <div>
          <small>Buchungen</small>
          <strong>{a.rows.length}</strong>
        </div>
        <div>
          <small>Belegdateien · davon {a.pdfs} PDF</small>
          <strong>{a.documents.length}</strong>
        </div>
        <div>
          <small>Ausgangs-XML inkl. Stornos</small>
          <strong>{a.outgoingXml}</strong>
        </div>
      </div>
      <details>
        <summary>Inhalt und Prüfhilfen</summary>
        <p>
          Journal, Konten, zugeordnete Bankumsätze, Anlagen, Geschäftsfahrten, Rechnungen, Zahlungen und
          Festschreibungen sowie Steuerparameter, erfasste Voranmeldungen, Bestellungen, Lagerbewegungen
          und zugehörige Stammdaten, soweit vorhanden. Dazu ein Protokollauszug mit Änderungen,
          CSV-Tabellen, index.xml und SHA-256-Prüfsummen.
        </p>
        <p>
          Nach dem Entpacken öffnet <b>Belegverzeichnis.html</b> die Originale zur Buchung.{' '}
          {s.letters.length} ausgestellte Rechnungen werden als neue PDF-Kopien gekennzeichnet.
        </p>
        <p>
          Gespeicherte XML-Dateien ausgestellter Rechnungen und Stornos liegen unter E-Rechnungen.
          {!!a.annualXml && (
            <>
              {' '}
              Darin sind {a.annualXml} UBL- und CII-Varianten aus Jahresakten enthalten. Original des
              Versands und Versandnachweis getrennt beilegen.
            </>
          )}
          Verknüpfte Eingangsrechnungen sind auch vor der Zahlung enthalten. Fehlende Originale bitte
          separat ergänzen.
        </p>
      </details>
      {a.income && <p>EÜR-Arbeitsübersicht enthalten · {a.income.open} ungeklärte Zuordnungen</p>}
      {!!(a.unmatchedBank || a.drafts) && (
        <p role="status">
          Außerhalb der Auswahl · Unzugeordnete Bankumsätze {a.unmatchedBank} · Entwürfe {a.drafts}. Vor
          der Weitergabe abstimmen und angeforderte Unterlagen ergänzen.
        </p>
      )}
      {!!a.unlocked && (
        <small>
          {a.unlocked} Buchungen ohne V3-Monatsnachweis, davon {a.lockedOnly} mit Bearbeitungssperre.
          Alte Nachweise gesondert prüfen.
        </small>
      )}
      {!!a.missing.length && (
        <details>
          <summary>{a.missing.length} Buchungen ohne eigene Belegdatei</summary>
          <small>Ohne Stornos. Ein Dateiname oder Vermerk allein enthält kein Original.</small>
          <ul>
            {a.missing.map(({ e, hash }) => (
              <li key={e.id}>
                {e.date} · {e.text}
                {e.proof ? ' · ' + e.proof : ''}
                {hash && <small>Datei · SHA-256 {hash}</small>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!a.unlinked.length && (
        <details>
          <summary>{a.unlinked.length} weitere Dateien zur Auswahl</summary>
          <p>
            Ohne Zuordnung zu Buchung oder Geschäftsfahrt. Bitte nur angeforderte Dateien auswählen.
          </p>
          <label className="check">
            <input
              type="checkbox"
              disabled={busy}
              checked={a.unlinked.every((d) => extras.has(d.id))}
              onChange={(e) => select(new Set(e.target.checked ? a.unlinked.map((d) => d.id) : []))}
            />
            Alle weiteren Dateien einschließen
          </label>
          <ul>
            {a.unlinked.map((d) => (
              <li key={d.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={extras.has(d.id)}
                    onChange={(e) => {
                      const next = new Set(extras)
                      if (e.target.checked) next.add(d.id)
                      else next.delete(d.id)
                      select(next)
                    }}
                  />
                  {d.name} · {d.hash.slice(0, 8)}
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!a.broken.length && <p role="alert">Verknüpfte Datei fehlt · {a.broken.join(', ')}</p>}
      {!!a.conflicts.length && (
        <p role="alert">
          Bei {a.conflicts.length} Buchungen weicht die Datei vom gespeicherten Prüfwert ab. Original
          prüfen.
        </p>
      )}
      {!!s.rules.length && (
        <label className="check">
          <input
            type="checkbox"
            checked={rules}
            disabled={busy}
            onChange={(e) => includeRules(e.target.checked)}
          />
          Kontierungsregeln und Verlauf einschließen · {s.rules.length} Regeln, Suchtexte vor Weitergabe
          prüfen
        </label>
      )}
      <Jump text="Belege prüfen" onClick={archive} />
      {error && <p role="alert">{error}</p>}
      <Button
        className="primary"
        onClick={save}
        disabled={
          busy ||
          !!a.broken.length ||
          !!a.conflicts.length ||
          !(
            a.rows.length ||
            a.documents.length ||
            (rules && s.rules.length) ||
            s.invoices.length ||
            a.drives.length ||
            s.assets.length ||
            s.business?.filings?.length ||
            s.business?.orders?.length ||
            s.business?.moves?.length ||
            s.log.some((event) =>
              event.changes?.some((c) => c.area === 'Buchung' || c.area === 'Einstellungen')
            )
          )
        }
      >
        <Download />
        {busy ? 'Dateien werden geprüft …' : 'Prüfungspaket herunterladen'}
      </Button>
      <small>
        Unverschlüsseltes ZIP. Vor der Weitergabe Umfang prüfen und einen geschützten Übertragungsweg
        wählen. Kein automatischer Versand.
      </small>
    </section>
  )
}
