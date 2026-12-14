import { useEffect, useState } from 'react'
import { Timer as Clock, Pause, Play, Square } from 'lucide-react'
import { today, timeKinds, type State } from '../../packages/core/schema.ts'
import { followingDay } from '../../packages/invoices/worktime.ts'
import { timerMinutes, settled, type Timer, type Job } from '../../packages/invoices/jobs.ts'
import { Button, day, Panel } from '../../packages/ui/index.tsx'
import { errorText, readForm } from './letters.tsx'
import { TimeEditor, type Props } from './job-forms.tsx'

export const hours = (n: number) =>
  Math.floor(n / 60) + ' Std. ' + String(n % 60).padStart(2, '0') + ' Min.'
const clock = (date: Date) => date.toTimeString().slice(0, 5)
export function ClockLink({ s, open }: { s: State; open: (id: string) => void }) {
  const jobs = s.jobs.filter((j) => j.timers?.length)
  if (!jobs.length) return null
  const count = jobs.reduce((n, j) => n + j.timers!.length, 0)
  return (
    <Button onClick={() => open(jobs.length === 1 ? jobs[0].id : '')}>
      <Clock />
      {count === 1 ? '1 offene Stempelzeit' : count + ' offene Stempelzeiten'}
    </Button>
  )
}
export function JobClock({
  s,
  j,
  save,
  openJob,
}: {
  s: State
  j: Job
  save: Props['save']
  openJob: (id: string) => void
}) {
  const [switching, switchTask] = useState<string>()
  const target = j.timers?.find((t) => t.id === switching && t.status !== 'stopped')
  const [now, setNow] = useState(() => new Date())
  const [start, show] = useState(false),
    [selected, select] = useState<string>()
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const timers = j.timers ?? []
  const current = timers.find((t) => t.id === selected)
  useEffect(() => {
    if (!timers.length) return
    const refresh = () => setNow(new Date())
    const id = setInterval(refresh, 10000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [timers.length])
  async function send(a: Parameters<Props['save']>[0]) {
    if (busy) return
    wait(true)
    warn('')
    try {
      await save(a)
      if (a.type === 'tickTimer' && a.next && a.next.job !== j.id) openJob(a.next.job)
      show(false)
      switchTask(undefined)
      setNow(new Date())
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  function tick(t: Timer, command: 'pause' | 'resume' | 'stop') {
    const date = new Date()
    void send({ type: 'tickTimer', id: j.id, timer: t.id, at: clock(date), date: today(date), command })
  }
  return (
    <>
      {timers.map((t) => {
        const old = t.date < today(now)
        const stale = old && !followingDay(t.date, today(now))
        return (
          <div key={t.id} className="job-clock">
            <div className="row">
              <b>
                {t.worker} · {t.task}
              </b>
              <strong>{hours(timerMinutes(t, today(now), clock(now)))}</strong>
            </div>
            <small>
              {day(t.date)} · {t.kind ?? 'Arbeit'} · {t.from} Uhr ·{' '}
              {t.status === 'running'
                ? 'Läuft'
                : t.status === 'paused'
                  ? 'Pause seit ' + t.last
                  : 'Gestoppt um ' + t.last}
            </small>
            {old && t.status !== 'stopped' && (
              <p>
                {stale
                  ? 'Mehrere Tage oder Jahreswechsel. Die Uhr endet um 24 Uhr am Starttag. Weitere Zeiten bitte manuell erfassen.'
                  : 'Nachtschicht · Beim nächsten Schritt werden beide Tage getrennt zur Prüfung gespeichert.'}
              </p>
            )}
            {!!t.breaks?.length && (
              <small>Pausen · {t.breaks.map((b) => b.from + '–' + b.to).join(', ')}</small>
            )}
            <div className="tools">
              {t.status === 'stopped' ? (
                <Button disabled={busy} className="primary" onClick={() => select(t.id)}>
                  Zeit prüfen
                </Button>
              ) : (
                <>
                  {!stale &&
                    (t.status === 'running' ? (
                      <Button disabled={busy} onClick={() => tick(t, 'pause')}>
                        <Pause />
                        Pause
                      </Button>
                    ) : (
                      <Button disabled={busy} onClick={() => tick(t, 'resume')}>
                        <Play />
                        Fortsetzen
                      </Button>
                    ))}
                  {!stale && (
                    <Button
                      disabled={busy}
                      onClick={() => {
                        warn('')
                        switchTask(t.id)
                      }}
                    >
                      Wechseln
                    </Button>
                  )}
                  <Button disabled={busy} onClick={() => tick(t, 'stop')}>
                    <Square />
                    Stoppen
                  </Button>
                </>
              )}
              {old && !stale && t.status !== 'stopped' && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    send({
                      type: 'tickTimer',
                      id: j.id,
                      timer: t.id,
                      at: '00:00',
                      date: today(new Date()),
                      command: 'stop',
                    })
                  }
                >
                  Nur bis Mitternacht
                </Button>
              )}
              <Button
                disabled={busy}
                onClick={() => {
                  if (window.confirm('Stempelzeit für ' + t.worker + ' endgültig verwerfen?'))
                    void send({ type: 'discardTimer', id: j.id, timer: t.id })
                }}
              >
                Verwerfen
              </Button>
            </div>
          </div>
        )
      })}
      {s.year === new Date().getFullYear() && j.status !== 'Fertig' && (
        <Button
          className="clock-start"
          onClick={() => {
            warn('')
            show(true)
          }}
        >
          <Clock />
          Stempeluhr starten
        </Button>
      )}
      {target && (
        <Panel title="Auftrag oder Tätigkeit wechseln" onClose={() => switchTask(undefined)}>
          <form
            className="job-form"
            onSubmit={(e) => {
              e.preventDefault()
              const f = readForm(e.currentTarget),
                d = new Date()
              void send({
                type: 'tickTimer',
                command: 'stop',
                id: j.id,
                timer: target.id,
                date: today(d),
                at: clock(d),
                next: { job: f.job, task: f.task, kind: f.kind as (typeof timeKinds)[number] },
              })
            }}
          >
            <p>
              Die aktuelle Zeit von {target.worker} bleibt zur Prüfung erhalten. Die nächste Tätigkeit
              beginnt in derselben Minute.
            </p>
            <label>
              Zielauftrag
              <select name="job" defaultValue={j.id}>
                {s.jobs
                  .filter((p) => p.status !== 'Fertig' && !settled(p))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.number} · {p.customer} · {p.title}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Zeitart
              <select name="kind" defaultValue={target.kind}>
                {timeKinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Neue Tätigkeit
              <input name="task" required maxLength={400} />
            </label>
            {error && <p role="alert">{error}</p>}
            <Button type="submit" className="primary" disabled={busy}>
              Jetzt wechseln
            </Button>
          </form>
        </Panel>
      )}
      {start ? (
        <Panel title="Stempeluhr" onClose={() => show(false)}>
          <form
            className="job-form"
            onSubmit={(e) => {
              e.preventDefault()
              const f = readForm(e.currentTarget),
                d = new Date()
              void send({
                type: 'startTimer',
                id: j.id,
                worker: f.worker,
                kind: f.kind as (typeof timeKinds)[number],
                task: f.task,
                date: today(d),
                from: clock(d),
              })
            }}
          >
            <b>
              {j.number} · {j.title}
            </b>
            <label>
              Person oder Kürzel
              <input required name="worker" maxLength={120} list="clock-workers" />
            </label>
            <datalist id="clock-workers">
              {[
                ...new Set(
                  s.jobs.flatMap((p) => p.items.flatMap((r) => (r.shift ? [r.shift.worker] : [])))
                ),
              ].map((w) => (
                <option key={w}>{w}</option>
              ))}
            </datalist>
            <label>
              Zeitart
              <select name="kind">
                {timeKinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Tätigkeit
              <input required name="task" maxLength={400} />
            </label>
            <p>
              Die Uhr läuft nach dem Schließen weiter. Stoppe sie und prüfe die Zeit, bevor du sie als
              Leistung übernimmst.
            </p>
            {error && <p role="alert">{error}</p>}
            <Button type="submit" className="primary" disabled={busy}>
              Jetzt starten
            </Button>
          </form>
        </Panel>
      ) : (
        !target && error && <p role="alert">{error}</p>
      )}
      {current && (
        <TimeEditor s={s} j={j} save={save} timer={current} close={() => select(undefined)} />
      )}
    </>
  )
}
