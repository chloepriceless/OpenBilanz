import { useState } from 'react'
import { ArrowRight, CalendarRange } from 'lucide-react'
import { openingPlan } from '../../packages/accounting/rollover.ts'
import type { State } from '../../packages/core/schema.ts'
import { Button, Panel, money } from '../../packages/ui/index.tsx'
export type Transfer = { mode: 'local' | 'server' | 'demo' | 'vault'; run: () => Promise<void> }

export function Rollover({ s, transfer }: { s: State; transfer: Transfer }) {
  const [show, set] = useState(false),
    [accepted, accept] = useState(false),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const info = openingPlan(s),
    server = transfer.mode === 'server'
  function close() {
    set(false)
    accept(false)
    warn('')
  }
  async function create() {
    wait(true)
    try {
      await transfer.run()
      close()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Übernahme fehlgeschlagen')
    } finally {
      wait(false)
    }
  }
  return (
    <section>
      <div className="tools">
        <CalendarRange />
        <h2>Jahreswechsel</h2>
      </div>
      <p>
        Kontensalden, offene Posten und Anlagen für {info.year} vorbereiten. Das Vorjahr bleibt
        erhalten.
      </p>
      <Button onClick={() => set(true)}>
        Folgejahr vorbereiten
        <ArrowRight />
      </Button>
      {show && (
        <Panel title={'Eröffnung ' + info.year} onClose={close}>
          <h3>
            {s.company} · Stand {s.revision}
          </h3>
          <div className="note">
            <div className="row">
              Saldo Konto 9000<b>{money(info.control)}</b>
            </div>
            <div className="row">
              Ergebnisvortrag<b>{money(info.result)}</b>
            </div>
            <div className="row">
              Forderungen<b>{money(info.receivables)}</b>
            </div>
            <div className="row">
              Verbindlichkeiten<b>{money(info.payables)}</b>
            </div>
          </div>
          <details open>
            <summary>{info.rows.length} Eröffnungsbuchungen prüfen</summary>
            {info.rows.map((r, i) => (
              <div className="listline" key={i}>
                <span>
                  {r.text}
                  <small>
                    Soll {r.debit} an Haben {r.credit}
                  </small>
                </span>
                <b>{money(r.cents)}</b>
              </div>
            ))}
          </details>
          <p>
            {info.invoices} offene Posten und {info.assets} laufende Anlagen werden übernommen. Regeln,
            laufende Serien, fortgeführte Verzeichnispositionen und offene Aufgaben kommen mit.
            Belegdateien, Entwürfe und Bankumsätze bleiben im Vorjahr.
          </p>
          {info.warnings.map((x) => (
            <p className="note" key={x}>
              {x}
            </p>
          ))}
          {info.issues.map((x) => (
            <p role="alert" key={x}>
              {x}
            </p>
          ))}
          <p>
            {server
              ? 'Die V3-Datei enthält Firmendaten im Klartext. Geschützt speichern und als neuen Mandanten auf dem Server wiederherstellen.'
              : transfer.mode === 'vault'
                ? 'Das Folgejahr wird als eigener verschlüsselter Arbeitsbereich angelegt. Freigaben separat vergeben.'
                : transfer.mode === 'demo'
                  ? 'Das Folgejahr öffnet sich als flüchtiges Beispiel. Beim Neuladen werden die Beispieldaten zurückgesetzt.'
                  : 'Ein eigener Arbeitsbereich wird in diesem Browser angelegt. Spätere Änderungen im Vorjahr werden nicht synchronisiert.'}
          </p>
          <label className="check">
            <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
            Ich habe Salden und Übernahme geprüft.
          </label>
          {error && <p role="alert">{error}</p>}
          <Button
            disabled={!accepted || !!info.issues.length || busy}
            className="primary"
            onClick={create}
          >
            {server
              ? 'Folgejahr herunterladen'
              : transfer.mode === 'demo'
                ? 'Folgejahr ausprobieren'
                : 'Folgejahr anlegen'}
          </Button>
        </Panel>
      )}
    </section>
  )
}
