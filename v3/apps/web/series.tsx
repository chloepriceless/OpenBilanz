import { useState } from 'react'
import { Plus, Repeat2 } from 'lucide-react'
import { occurrences } from '../../packages/automation/recurring.ts'
import { accounts, ownAccounts } from '../../packages/accounting/index.ts'
import { cents, today, type State, type Action } from '../../packages/core/schema.ts'
import { Button, day, money, Panel } from '../../packages/ui/index.tsx'
type Props = { s: State; approve: boolean; save: (a: Action) => Promise<void> }

function Calendar({ s, approve, save, r }: Props & { r: State['series'][number] }) {
  const rows = occurrences(s, r)
  const [selection, select] = useState<string[]>(
    rows.filter((x) => x.status === 'Fällig').map((x) => x.date)
  )
  const [error, warn] = useState('')
  const available = rows.filter((x) => ['Fällig', 'Geplant', 'Ähnlicher Satz'].includes(x.status))
  const dates = available.filter((x) => selection.includes(x.date)).map((x) => x.date)
  const due = rows.filter((x) => x.status === 'Fällig').length
  const send = (a: Action) => save(a).catch((e) => warn(e.message))
  return (
    <div className="block">
      <div className="row">
        <b>{r.text}</b>
        <b>{money(r.cents)}</b>
      </div>
      <small>
        {r.interval === 1 ? 'Monatlich' : r.interval === 3 ? 'Quartalsweise' : 'Jährlich'} · Soll{' '}
        {r.debit} an Haben {r.credit} · ab {day(r.date)}
        {r.end && ' bis ' + day(r.end)}
      </small>
      <details>
        <summary>{r.paused ? 'Pausiert' : due + ' fällig'} · Termine prüfen</summary>
        <p>
          Vorausgewählt sind fällige Termine. Ähnliche Sätze mit anderem Buchungstext bitte im Journal
          prüfen und bei Bedarf einzeln auswählen.
        </p>
        <div className="schedule">
          {rows.map((x) => (
            <label key={x.date} className="check">
              <input
                type="checkbox"
                disabled={!approve || !available.includes(x)}
                checked={dates.includes(x.date)}
                onChange={(e) =>
                  select(
                    e.target.checked ? [...selection, x.date] : selection.filter((d) => d !== x.date)
                  )
                }
              />
              <span>{day(x.date)}</span>
              <small>{x.status}</small>
            </label>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        {approve && (
          <div className="tools">
            {!r.paused && (
              <Button
                disabled={!dates.length}
                className="primary"
                onClick={() => send({ type: 'schedule', id: r.id, dates })}
              >
                Entwürfe erstellen ({dates.length})
              </Button>
            )}
            <Button onClick={() => send({ type: 'pauseSeries', id: r.id, paused: !r.paused })}>
              {r.paused ? 'Fortsetzen' : 'Pausieren'}
            </Button>
          </div>
        )}
      </details>
    </div>
  )
}
export function Recurring(props: Props) {
  const { s, save, approve } = props
  const [panel, set] = useState(false),
    [error, warn] = useState('')
  const start = today().startsWith(s.year + '-') ? today() : s.year + '-01-01'
  return (
    <section>
      <div className="row">
        <div className="tools">
          <Repeat2 />
          <h2>Wiederkehrende Buchungen</h2>
        </div>
        {approve && (
          <Button
            onClick={() => {
              warn('')
              set(true)
            }}
          >
            <Plus />
            Serie anlegen
          </Button>
        )}
      </div>
      <p>
        Serien für Miete, Hosting oder Mitgliedsbeiträge vorbereiten. Alle Entwürfe werden im
        Posteingang einzeln geprüft.
      </p>
      {s.series.map((r) => (
        <Calendar key={r.id + ':' + s.revision} {...props} r={r} />
      ))}
      {panel && (
        <Panel title="Neue Buchungsserie" onClose={() => set(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
              try {
                await save({
                  type: 'series',
                  payload: {
                    text: f.text,
                    cents: cents(f.amount),
                    date: f.date,
                    end: f.end || undefined,
                    interval: Number(f.interval) as 1 | 3 | 12,
                    debit: f.debit,
                    credit: f.credit,
                  },
                })
                set(false)
              } catch (e) {
                warn(
                  e instanceof Error && e.name !== 'ZodError' ? e.message : 'Betrag und Zeitraum prüfen'
                )
              }
            }}
          >
            <label>
              Serienname
              <input name="text" required />
            </label>
            <div className="pair">
              <label>
                Betrag in EUR
                <input name="amount" inputMode="decimal" required />
              </label>
              <label>
                Rhythmus
                <select name="interval">
                  <option value="1">Monatlich</option>
                  <option value="3">Quartalsweise</option>
                  <option value="12">Jährlich</option>
                </select>
              </label>
            </div>
            <label>
              Erster Termin
              <input
                type="date"
                name="date"
                defaultValue={start}
                min={s.year + '-01-01'}
                max={s.year + '-12-31'}
                required
              />
            </label>
            <label>
              Ende (optional)
              <input type="date" name="end" />
            </label>
            {['debit', 'credit'].map((k) => (
              <label key={k}>
                {k === 'debit' ? 'Soll' : 'Haben'}
                <select name={k} defaultValue={k === 'debit' ? '6310' : '1800'}>
                  {[...accounts, ...ownAccounts(s)]
                    .filter((a) => a.nr !== '9000')
                    .map((a) => (
                      <option key={a.nr} value={a.nr}>
                        {a.nr} · {a.name}
                      </option>
                    ))}
                </select>
              </label>
            ))}
            <p>
              Fehlt der gewählte Tag in einem Monat, wird der letzte Kalendertag verwendet. Die Serie
              selbst erzeugt keine Buchung.
            </p>
            {error && <p role="alert">{error}</p>}
            <Button className="primary" type="submit">
              Serie speichern
            </Button>
          </form>
        </Panel>
      )}
    </section>
  )
}
