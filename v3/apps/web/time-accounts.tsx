import { useState } from 'react'
import { CalendarDays, Plus } from 'lucide-react'
import { absenceKinds, check, today, type Action } from '../../packages/core/schema.ts'
import {
  accountReport,
  accountCSV,
  workerNames,
  type Account,
  type Event,
} from '../../packages/invoices/time-account.ts'
import { day, Button, download } from '../../packages/ui/index.tsx'
import { Sheet, type Props } from './job-forms.tsx'
import { errorText } from './letters.tsx'

const week = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
const fmt = (n: number) =>
  (n < 0 ? '−' : '') + Math.floor(Math.abs(n) / 60) + ':' + String(Math.abs(n) % 60).padStart(2, '0')
const days = (n: number) => String(n / 2).replace('.', ',')
const regular = [480, 480, 480, 480, 480, 0, 0]
const parseTime = (text: string) => {
  if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$|^24:00$/.test(text)) return NaN
  const [h, m] = text.split(':').map(Number)
  return h * 60 + m
}
const localDay = (year: number) => (today().startsWith(year + '-') ? today() : year + '-01-01')
function AccountForm({
  s,
  save,
  close,
  a,
  select,
}: Props & { a?: Account; select: (id: string) => void }) {
  const [plans, set] = useState(() =>
    (a?.plans ?? [{ from: s.year + '-01-01', week: regular }]).map((p) => ({
      ...p,
      week: p.week.map(fmt),
    }))
  )
  const bounds = { min: s.year + '-01-01', max: s.year + '-12-31' }
  return (
    <Sheet
      title={a ? 'Arbeitszeitmodell ändern' : 'Zeitkonto anlegen'}
      button="Zeitkonto speichern"
      close={close}
      submit={async (f) => {
        const opening = Number(f.opening)
        check(Math.abs(opening) <= 1000000, 'Anfangssaldo prüfen.')
        const payload = {
          worker: f.worker,
          opening,
          leaveHalves: f.leave ? Number(f.leave) * 2 : undefined,
          plans: plans.map((p) => ({ ...p, week: p.week.map(parseTime) })),
        }
        await save({ type: 'timeAccount', id: a?.id, payload }, (next) =>
          select(a?.id ?? next.timeBook!.accounts.at(-1)!.id)
        )
      }}
    >
      <label>
        Person oder Kürzel
        <input
          required
          name="worker"
          maxLength={120}
          readOnly={!!a}
          defaultValue={a?.worker}
          list="account-workers"
        />
      </label>
      <datalist id="account-workers">
        {workerNames(s).map((w) => (
          <option key={w}>{w}</option>
        ))}
      </datalist>
      <small>
        Dasselbe eindeutige Kürzel wie bei der Stempeluhr verwenden. Groß- und Kleinschreibung spielen
        keine Rolle.
      </small>
      <div className="pair">
        <label>
          Anfangssaldo (Min.)
          <input
            type="number"
            step="1"
            name="opening"
            required
            min="-1000000"
            max="1000000"
            defaultValue={a?.opening ?? 0}
          />
        </label>
        <label>
          Urlaub inkl. Rest (Tage)
          <input
            type="number"
            min="0"
            max="366"
            step="0.5"
            name="leave"
            placeholder="Optional"
            defaultValue={a?.leaveHalves === undefined ? '' : a.leaveHalves / 2}
          />
        </label>
      </div>
      {plans.map((p, i) => {
        const change = (patch: Partial<typeof p>) =>
          set(plans.map((q, j) => (i === j ? { ...q, ...patch } : q)))
        return (
          <section key={i} className="shift-day">
            <div className="row">
              <strong>
                Modell {i + 1} ·{' '}
                {p.week.every((x) => Number.isFinite(parseTime(x)))
                  ? fmt(p.week.reduce((n, x) => n + parseTime(x), 0))
                  : '–'}{' '}
                Std./Woche
              </strong>
              {plans.length > 1 && (
                <Button onClick={() => set(plans.filter((_, j) => i !== j))}>Modell entfernen</Button>
              )}
            </div>
            <div className="pair">
              <label>
                Gültig ab
                <input
                  type="date"
                  {...bounds}
                  required
                  value={p.from}
                  onChange={(e) => change({ from: e.target.value })}
                />
              </label>
              <label>
                Letzter Tag (optional)
                <input
                  type="date"
                  {...bounds}
                  min={p.from || bounds.min}
                  value={p.until ?? ''}
                  onChange={(e) => change({ until: e.target.value || undefined })}
                />
              </label>
            </div>
            <small>Netto-Sollzeit pro Tag in Stunden und Minuten. 0:00 bedeutet frei.</small>
            <div className="account-week">
              {p.week.map((v, k) => (
                <label key={k}>
                  {week[k]}
                  <input
                    type="text"
                    inputMode="text"
                    required
                    pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]|24:00"
                    title="Stunden und Minuten, z. B. 7:30"
                    value={v}
                    onChange={(e) =>
                      change({ week: p.week.map((x, j) => (k === j ? e.target.value : x)) })
                    }
                  />
                </label>
              ))}
            </div>
          </section>
        )
      })}
      <small>
        Ein neues Modell ersetzt das vorherige ab seinem Startdatum. Ein Enddatum brauchst du nur bei
        einer Unterbrechung oder beim Austritt.
      </small>
      <Button
        disabled={plans.length >= 366}
        onClick={() => set([...plans, { from: '', week: [...plans.at(-1)!.week] }])}
      >
        Modellwechsel hinzufügen
      </Button>
    </Sheet>
  )
}
function EventForm({ s, save, close, a, holiday }: Props & { a: Account; holiday: boolean }) {
  const [kind, set] = useState<(typeof absenceKinds)[number]>('Urlaub')
  const [from, start] = useState(localDay(s.year)),
    [half, toggle] = useState(false)
  const bounds = { min: s.year + '-01-01', max: s.year + '-12-31' }
  return (
    <Sheet
      title={holiday ? 'Feiertag für alle' : 'Abwesenheit · ' + a.worker}
      button={holiday ? 'Feiertag speichern' : 'Abwesenheit speichern'}
      close={close}
      submit={async (f) => {
        const payload: Event = holiday
          ? { kind: 'Feiertag', date: from }
          : { kind, worker: a.worker, from, until: half ? from : f.until || from, half }
        await save({ type: 'timeEvent', payload })
      }}
    >
      {holiday ? (
        <p>
          Gilt für alle Zeitkonten dieses Betriebs. Ein Feiertag ersetzt an diesem Tag eine Abwesenheit
          und erhält den Urlaubstag.
        </p>
      ) : (
        <>
          <label>
            Abwesenheitsart
            <select value={kind} onChange={(e) => set(e.target.value as typeof kind)}>
              {absenceKinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <small>
            {kind === 'Freizeitausgleich'
              ? 'Das Soll bleibt bestehen. Der Saldo sinkt um die fehlende Arbeitszeit.'
              : kind === 'Unbezahlt frei'
                ? 'Das Soll sinkt um den freigestellten Anteil.'
                : 'Gutschrift bis zur Höhe der fehlenden Sollzeit. Planfreie Tage kosten keinen Urlaub.'}
          </small>
          <p className="note">
            Alle mit Lesezugriff auf die Firma können diese Angaben sehen. Bei vertraulichen Gründen
            „Bezahlt frei“ verwenden.
          </p>
        </>
      )}
      <label>
        {holiday ? 'Datum' : 'Erster Tag'}
        <input type="date" {...bounds} required value={from} onChange={(e) => start(e.target.value)} />
      </label>
      {!holiday && (
        <>
          <label className="tools">
            <input type="checkbox" checked={half} onChange={(e) => toggle(e.target.checked)} />
            Halber Tag
          </label>
          {!half && (
            <label>
              Bis einschließlich (leer für einen Tag)
              <input type="date" {...bounds} min={from || bounds.min} name="until" />
            </label>
          )}
        </>
      )}
    </Sheet>
  )
}
type Mode = 'new' | 'edit' | 'absence' | 'holiday'
export function TimeAccounts({ s, save, approve }: Pick<Props, 's' | 'save'> & { approve: boolean }) {
  const list = s.timeBook?.accounts ?? []
  const [selected, select] = useState(''),
    [mode, open] = useState<Mode>()
  const now = today()
  const [cutoff, end] = useState(
    now.startsWith(s.year + '-') ? now : now > s.year + '-12-31' ? s.year + '-12-31' : s.year + '-01-01'
  )
  const [yearly, annual] = useState(false)
  const [error, warn] = useState('')
  const a = list.find((v) => v.id === selected) ?? list[0]
  const start = yearly ? s.year + '-01-01' : cutoff.slice(0, 7) + '-01'
  const report = a && accountReport(s, a, start, cutoff)
  const props = { s, save, close: () => open(undefined) }
  const events = (s.timeBook?.events ?? []).filter(
    ({ value: e }) => e.kind === 'Feiertag' || e.worker.toLowerCase() === a?.worker.toLowerCase()
  )
  async function remove(action: Action, question: string) {
    if (!window.confirm(question)) return
    try {
      warn('')
      await save(action)
    } catch (e) {
      warn(errorText(e))
    }
  }
  return (
    <section className="stack accounts">
      <div className="row">
        <h2>Zeitkonten</h2>
        {approve && (
          <Button onClick={() => open('new')}>
            <Plus />
            Zeitkonto anlegen
          </Button>
        )}
      </div>
      {!a && (
        <p>
          Lege pro Person ein Wochenmodell an. Gespeicherte Schichten aus allen Aufträgen zählen
          automatisch, auch interne Arbeit. Nur die tatsächliche Arbeitszeit zählt.
        </p>
      )}
      {a && report && (
        <>
          <div className="time-filters">
            <label>
              Zeitkonto
              <select value={a.id} onChange={(e) => select(e.target.value)}>
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.worker}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Auswertung
              <select
                value={yearly ? 'year' : 'month'}
                onChange={(e) => annual(e.target.value === 'year')}
              >
                <option value="month">Ab Monatsbeginn</option>
                <option value="year">Ab Jahresbeginn</option>
              </select>
            </label>
            <label>
              Stichtag
              <input
                type="date"
                min={s.year + '-01-01'}
                max={s.year + '-12-31'}
                value={cutoff}
                onChange={(e) => {
                  if (e.target.value && e.target.validity.valid) end(e.target.value)
                }}
              />
            </label>
          </div>
          <div className="job-metrics">
            {[
              ['Kontostand', report.balance],
              ['Arbeit', report.actual],
              ['Gutschrift', report.credit],
              ['Soll', report.scheduled],
            ].map(([label, n]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{fmt(Number(n))} h</strong>
              </div>
            ))}
          </div>
          <div className="row">
            <span>
              {day(start)} – {day(cutoff)}
            </span>
            <b>
              Übertrag {fmt(report.opening)} h · Veränderung {fmt(report.balance - report.opening)} h
            </b>
          </div>
          {cutoff > now && (
            <p className="note">
              Vorschau mit zukünftigem Soll. Noch fehlende Einsätze verringern den angezeigten Saldo.
            </p>
          )}
          <small>
            Alle Zeiten in Stunden und Minuten. Das volle Soll gilt bis einschließlich Stichtag. Offene
            Stempelzeiten und pauschale Stundenpositionen zählen erst nach Erfassung als Schicht.
          </small>
          <div className="account-leave">
            <b>Urlaub {s.year}</b>
            <span>
              {days(report.leave)} Tage bis zum Stichtag · {days(report.booked)} Tage im Jahr
              eingetragen
            </span>
            {a.leaveHalves !== undefined && (
              <strong>{days(a.leaveHalves - report.booked)} Tage verbleibend</strong>
            )}
          </div>
          <div className="tools">
            {approve && (
              <>
                <Button className="primary" onClick={() => open('absence')}>
                  <CalendarDays />
                  Abwesenheit eintragen
                </Button>
                <Button onClick={() => open('holiday')}>Feiertag eintragen</Button>
                <Button onClick={() => open('edit')}>Modell ändern</Button>
              </>
            )}
            <Button
              onClick={() =>
                download(
                  accountCSV(a, report),
                  'Zeitkonto-' + start + '-' + cutoff + '.csv',
                  'text/csv;charset=utf-8'
                )
              }
            >
              Interne Zeitkonto-CSV
            </Button>
          </div>
          {error && <p role="alert">{error}</p>}
          <details>
            <summary>Modelle und Abwesenheiten · {a.plans.length + events.length}</summary>
            {a.plans.map((p) => (
              <div key={p.from} className="job-entry">
                <b>
                  Ab {day(p.from)} {p.until ? 'bis ' + day(p.until) : ''}
                </b>
                <small>{p.week.map((n, i) => week[i].slice(0, 2) + ' ' + fmt(n)).join(' · ')}</small>
              </div>
            ))}
            {events.map(({ id, value: e }) => {
              const text =
                e.kind === 'Feiertag'
                  ? day(e.date) + ' · Feiertag für alle'
                  : day(e.from) +
                    (e.from === e.until ? '' : ' – ' + day(e.until)) +
                    ' · ' +
                    (e.half ? '½ ' : '') +
                    e.kind
              return (
                <div key={id} className="row job-entry">
                  <span>{text}</span>
                  {approve && (
                    <Button
                      onClick={() => void remove({ type: 'removeTimeEvent', id }, text + ' entfernen?')}
                    >
                      Entfernen
                    </Button>
                  )}
                </div>
              )
            })}
            {approve && (
              <Button
                onClick={() =>
                  void remove(
                    { type: 'removeTimeAccount', id: a.id },
                    'Zeitkonto für ' + a.worker + ' entfernen? Die Auftragszeiten bleiben erhalten.'
                  )
                }
              >
                Zeitkonto entfernen
              </Button>
            )}
          </details>
          <details open={!yearly} key={String(yearly)}>
            <summary>
              Tageswerte · {report.rows.filter((r) => r.notes.length).length} Tage mit Hinweisen
            </summary>
            {report.rows.map((r) => (
              <div className="account-day" key={r.date}>
                <span>
                  <b>
                    {week[(new Date(r.date).getUTCDay() + 6) % 7].slice(0, 2)} {day(r.date)}
                  </b>
                  {r.kind && ' · ' + r.kind}
                </span>
                <span>Soll {fmt(r.due)}</span>
                <span>Arbeit {fmt(r.worked)}</span>
                <span>Gut {fmt(r.allowance)}</span>
                <strong>Saldo {fmt(r.balance)}</strong>
                {!!r.notes.length && <small>{r.notes.join(' · ')}</small>}
              </div>
            ))}
          </details>
        </>
      )}
      {(mode === 'new' || mode === 'edit') && (
        <AccountForm {...props} select={select} a={mode === 'edit' ? a : undefined} />
      )}
      {a && (mode === 'absence' || mode === 'holiday') && (
        <EventForm {...props} a={a} holiday={mode === 'holiday'} />
      )}
    </section>
  )
}
