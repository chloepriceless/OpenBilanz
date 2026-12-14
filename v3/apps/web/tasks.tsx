import { useState } from 'react'
import { ArrowRight, Plus, Check, RotateCcw, CalendarDays } from 'lucide-react'
import { Button, day } from '../../packages/ui/index.tsx'
import { today, type State, type Action } from '../../packages/core/schema.ts'
import { workload } from '../../packages/reporting/tasks.ts'
import { deadlines } from '../../packages/tax/index.ts'
export function Tasks({
  s,
  go,
  approve,
  save,
}: {
  s: State
  go: (page: string) => void
  approve: boolean
  save: (a: Action) => Promise<void>
}) {
  const list = workload(s),
    [done, set] = useState(false),
    [error, warn] = useState('')
  const tasks = done ? s.tasks.filter((t) => t.done) : list.personal
  const pending = list.work.filter((t) => t.count).sort((a, b) => b.count - a.count)
  return (
    <div className="closing-grid">
      <div className="stack">
        <section>
          <div className="row">
            <h2>Offene Vorgänge</h2>
            <span className="pill">{pending.length} Bereiche</span>
          </div>
          {pending.map((t) => (
            <button className="listline" key={t.label} onClick={() => go(t.page)}>
              <span className="datebox">{t.count}</span>
              <b>{t.label}</b>
              <ArrowRight />
            </button>
          ))}
          {!pending.length && <p>Keine offenen Vorgänge aus der Buchhaltung.</p>}
          <div className="export-row">
            <div>
              <b>Geschäftsjahr {s.year}</b>
              <small>Prüfliste und Jahreswechsel</small>
            </div>
            <Button onClick={() => go('Abschluss')}>
              Jahresabschluss
              <ArrowRight />
            </Button>
          </div>
        </section>
        <section>
          <div className="tools">
            <CalendarDays />
            <h2>Nächste Termine</h2>
          </div>
          {s.profile === 'solo' && (
            <small>
              Automatische Steuerfristen sind für Einzelunternehmen deaktiviert. Eigene Termine unter
              Aufgaben anlegen.
            </small>
          )}
          {deadlines(s)
            .slice(0, 5)
            .map((d, i) => (
              <div className="listline" key={i}>
                <span>{d.titel}</span>
                <b>{day(d.frist)}</b>
              </div>
            ))}
          <small>Berechnete Orientierungswerte ohne Erledigungsstatus.</small>
        </section>
      </div>
      <section>
        <div className="row">
          <h2>Eigene Aufgaben</h2>
          {!!list.overdue && <span className="late">{list.overdue} überfällig</span>}
        </div>
        {approve && (
          <form
            className="taskform"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget,
                fields = new FormData(form)
              try {
                await save({
                  type: 'task',
                  payload: { title: String(fields.get('title')), due: String(fields.get('due')) },
                })
                form.reset()
                set(false)
                warn('')
              } catch {
                warn('Aufgabe konnte nicht gespeichert werden. Eingabe und Datenstand prüfen.')
              }
            }}
          >
            <label>
              Aufgabe
              <input
                name="title"
                placeholder="z. B. Unterlagen für die Kanzlei"
                maxLength={400}
                required
              />
            </label>
            <label>
              Fällig am
              <input type="date" name="due" required defaultValue={today()} />
            </label>
            <Button className="primary" type="submit">
              <Plus />
              Aufgabe hinzufügen
            </Button>
          </form>
        )}
        <div className="segments">
          <Button aria-pressed={!done} onClick={() => set(false)}>
            Offen ({list.personal.length})
          </Button>
          <Button aria-pressed={done} onClick={() => set(true)}>
            Erledigt ({list.done})
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
        {tasks.map((t) => (
          <div key={t.id} className="listline">
            <span>
              <b>{t.title}</b>
              <small>
                {day(t.due)}
                {!done && t.due < list.asOf ? ' · Überfällig' : ''}
              </small>
            </span>
            {approve && (
              <Button
                aria-label={(done ? 'Wieder öffnen · ' : 'Erledigen · ') + t.title}
                onClick={() =>
                  save({ type: 'setDone', id: t.id, done: !done }).catch((e) => warn(e.message))
                }
              >
                {done ? <RotateCcw /> : <Check />}
              </Button>
            )}
          </div>
        ))}
        {!tasks.length && <p>Keine Aufgaben in dieser Ansicht.</p>}
      </section>
    </div>
  )
}
