import { useState } from 'react'
import { Button, day, download, Panel } from '../../packages/ui/index.tsx'
import { timeRows, timeCSV } from '../../packages/invoices/timesheet.ts'
import type { State } from '../../packages/core/schema.ts'
import type { Job } from '../../packages/invoices/jobs.ts'
import { hours } from './job-clock.tsx'
import { PDFPreview, errorText } from './letters.tsx'
export function TimeReport({ s, j }: { s: State; j?: Job }) {
  const [worker, person] = useState(''),
    [from, start] = useState(''),
    [to, end] = useState(''),
    [status, kind] = useState('')
  const [data, preview] = useState<Uint8Array<ArrayBuffer>>(),
    [ready, allow] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const jobs = j ? [j] : s.jobs
  const workers = new Set(
    jobs.flatMap((p) => p.items.flatMap((r) => (r.shift ? [r.shift.worker] : [])))
  )
  const filter = { worker, from, to, status }
  const rows = timeRows(jobs, filter)
  const minutes = rows.reduce((n, r) => n + r.minutes, 0)
  const external = rows.filter((r) => r.status !== 'Intern')
  const count = external.length
  const billable = external.reduce((n, r) => n + r.minutes, 0)
  async function build() {
    if (!j) return
    wait(true)
    warn('')
    allow(false)
    try {
      const { timePDF } = await import('../../packages/invoices/pdf.ts')
      preview(new Uint8Array(await timePDF(s.company, j, filter)))
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="stack">
      <div className="row">
        <h2>Stundenübersicht</h2>
        <Button
          disabled={!rows.length}
          onClick={() =>
            download(timeCSV(rows), 'Stunden-' + s.year + '.csv', 'text/csv;charset=utf-8')
          }
        >
          Interne Stunden-CSV
        </Button>
      </div>
      <small>
        Gespeicherte Schichten mit Beginn und Ende. Pausen sind abgezogen. Pauschale Stundenpositionen
        und offene Stempelzeiten bleiben außen vor.
      </small>
      <fieldset className="time-filters" disabled={busy}>
        <label>
          Person
          <select value={worker} onChange={(e) => person(e.target.value)}>
            <option value="">Alle</option>
            {[...workers].sort().map((w) => (
              <option key={w}>{w}</option>
            ))}
          </select>
        </label>
        <label>
          Zeitraum von
          <input type="date" value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          Zeitraum bis
          <input type="date" value={to} onChange={(e) => end(e.target.value)} />
        </label>
        <label>
          Abrechnungsstatus
          <select value={status} onChange={(e) => kind(e.target.value)}>
            <option value="">Alle</option>
            <option>Intern</option>
            <option>Abrechenbar</option>
            <option>In Rechnung oder Entwurf</option>
          </select>
        </label>
      </fieldset>
      {from && to && to < from && <p role="alert">Das Ende liegt vor dem Beginn.</p>}
      <div className="job-metrics">
        {[
          ['Schichten', rows.length],
          ['Gesamt', hours(minutes)],
          ['Für Kunden', hours(billable)],
          ['Intern', hours(minutes - billable)],
        ].map(([key, value]) => (
          <div key={key}>
            <small>{key}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {j ? (
        <>
          <div className="tools">
            <Button disabled={!count || count > 500 || busy} onClick={build}>
              Stundennachweis prüfen ({count})
            </Button>
            <small>
              PDF ohne interne Zeiten, Namen der Mitarbeitenden, Preise und Berichte. Maximal 500
              Schichten.
            </small>
          </div>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <small>Für einen Kundennachweis öffne den einzelnen Auftrag und wähle „Stunden“.</small>
      )}
      {!rows.length && <p>Keine gespeicherten Schichten in dieser Auswahl.</p>}
      {rows.map((r) => (
        <div key={r.job + ':' + r.id} className="job-entry">
          <div className="row">
            <b>
              {day(r.date)} · {r.number} · {r.shift.worker}
            </b>
            <strong>{hours(r.minutes)}</strong>
          </div>
          <div className="row">
            <span>{r.task}</span>
            <small>{r.status}</small>
          </div>
          <small>
            {r.shift.from}–{r.shift.to} · {r.shift.pause} Min. Pause
          </small>
        </div>
      ))}
      {data && j && (
        <Panel title="Stundennachweis" onClose={() => preview(undefined)}>
          <PDFPreview data={data} ready={allow} />
          <Button
            className="primary"
            disabled={!ready}
            onClick={() =>
              download(
                data,
                'Stundennachweis-' + j.number.replace(/[^a-z0-9_-]/gi, '-') + '.pdf',
                'application/pdf'
              )
            }
          >
            Stundennachweis laden
          </Button>
        </Panel>
      )}
    </section>
  )
}
