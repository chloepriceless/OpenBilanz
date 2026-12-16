import { useState } from 'react'
import { Button, day, download, Panel } from '../../packages/ui/index.tsx'
import { timeRows, timeCSV, dailyTime } from '../../packages/invoices/timesheet.ts'
import { timeKinds, type State } from '../../packages/core/schema.ts'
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
  const workers = new Map<string, string>()
  for (const p of jobs)
    for (const r of p.items) {
      if (r.shift && !workers.has(r.shift.worker.toLowerCase()))
        workers.set(r.shift.worker.toLowerCase(), r.shift.worker)
    }
  const [category, choose] = useState('')
  const filter = { worker, from, to, status, kind: category }
  const rows = timeRows(jobs, filter, s)
  const days = dailyTime(rows)
  const charged = days.reduce((n, r) => n + r.billed, 0)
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
            {[...workers.values()].sort().map((w) => (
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
          Zeitart
          <select value={category} onChange={(e) => choose(e.target.value)}>
            <option value="">Alle</option>
            {timeKinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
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
          ['Rechnungszeit', hours(charged)],
          ['Gesamt', hours(minutes)],
          ['Kundeneinsatz', hours(billable)],
          ['Intern', hours(minutes - billable)],
        ].map(([key, value]) => (
          <div key={key}>
            <small>{key}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {!!days.length && (
        <details>
          <summary>Tagessummen je Person · {days.length}</summary>
          {days.map((x) => (
            <div key={x.date + x.worker} className="job-entry">
              <div className="row">
                <b>
                  {day(x.date)} · {x.worker}
                </b>
                <strong>{hours(x.minutes)}</strong>
              </div>
              <small>
                {x.count} Abschnitte · {x.pause} Min. erfasste Pausen · {hours(x.billed)} Rechnungszeit
              </small>
            </div>
          ))}
        </details>
      )}
      {charged !== billable && (
        <p className="note">
          Die Rechnungszeit weicht vom Kundeneinsatz ab. Der Stundennachweis dokumentiert die
          tatsächlich geleistete Arbeit.
        </p>
      )}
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
              {day(r.date)} · {r.number} · {r.shift.worker} · {r.shift.kind ?? 'Arbeit'}
            </b>
            <strong>{hours(r.minutes)}</strong>
          </div>
          <div className="row">
            <span>{r.task}</span>
            <small>{r.status}</small>
          </div>
          <small>
            {r.shift.from}–{r.shift.to} · {r.shift.pause} Min. Pause
            {r.shift.breaks?.length
              ? ' (' + r.shift.breaks.map((b) => b.from + '–' + b.to).join(', ') + ')'
              : ''}
            {r.shift.clockChange ? ' · Zeitumstellung ' + r.shift.clockChange + ' Min.' : ''}
            {r.shift.billedMinutes ? ' · Rechnung ' + hours(r.billed) : ''}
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
