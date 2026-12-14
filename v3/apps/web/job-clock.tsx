import { useEffect, useState } from 'react'
import { Timer as Clock, Pause, Play, Square } from 'lucide-react'
import { today, type State } from '../../packages/core/schema.ts'
import { timerMinutes, type Timer, type Job } from '../../packages/invoices/jobs.ts'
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
export function JobClock({ s, j, save }: { s: State; j: Job; save: Props['save'] }) {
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
      show(false)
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
        return (
          <div key={t.id} className="job-clock">
            <div className="row">
              <b>
                {t.worker} · {t.task}
              </b>
              <strong>{hours(timerMinutes(t, today(now), clock(now)))}</strong>
            </div>
            <small>
              {day(t.date)} · {t.from} Uhr ·{' '}
              {t.status === 'running'
                ? 'Läuft'
                : t.status === 'paused'
                  ? 'Pause seit ' + t.last
                  : 'Gestoppt um ' + t.last}
            </small>
            {old && t.status !== 'stopped' && (
              <p>
                Beim Stoppen endet die Zeit um 24:00 Uhr. Ende vor dem Speichern prüfen und Folgezeit
                getrennt erfassen.
              </p>
            )}
            <div className="tools">
              {t.status === 'stopped' ? (
                <Button disabled={busy} className="primary" onClick={() => select(t.id)}>
                  Zeit prüfen
                </Button>
              ) : (
                <>
                  {!old &&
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
                  <Button disabled={busy} onClick={() => tick(t, 'stop')}>
                    <Square />
                    Stoppen
                  </Button>
                </>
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
        error && <p role="alert">{error}</p>
      )}
      {current && (
        <TimeEditor s={s} j={j} save={save} timer={current} close={() => select(undefined)} />
      )}
    </>
  )
}
