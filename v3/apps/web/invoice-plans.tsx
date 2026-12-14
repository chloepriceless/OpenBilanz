import { useState } from 'react'
import { CalendarRange, Plus, Pause, Play } from 'lucide-react'
import { day, money, Button, Panel } from '../../packages/ui/index.tsx'
import { today, type State } from '../../packages/core/schema.ts'
import { calendar, plusDays } from '../../packages/automation/calendar.ts'
import { invoiceDates, type Plan, type Schedule } from '../../packages/invoices/plans.ts'
import { LineSummary } from './invoice-lines.tsx'
import { errorText } from './letters.tsx'
import type { Save } from './forms.tsx'

const labels = { 1: 'Monatlich', 3: 'Vierteljährlich', 12: 'Jährlich' }
type Props = { s: State; save: Save; approve: boolean }
function Create({ s, save, close }: { s: State; save: Save; close: () => void }) {
  const options = s.invoices.filter((i) => i.direction === 'out' && !i.slot)
  const [source, pick] = useState(options[0].id),
    [name, rename] = useState(''),
    [date, start] = useState(today().startsWith(s.year + '-') ? today() : s.year + '-01-01'),
    [end, stop] = useState(''),
    [terms, setTerms] = useState('14'),
    [interval, repeat] = useState<Schedule['interval']>(1),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const invoice = options.find((i) => i.id === source)!
  const payload = { date, end: end || undefined, terms: Number(terms), name, interval }
  const dates = date && +terms >= 0 && +terms <= 120 ? calendar(s.year, payload) : []
  return (
    <Panel title="Rechnungsserie anlegen" onClose={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          warn('')
          wait(true)
          try {
            await save({ type: 'invoicePlan', invoice: source, payload })
            close()
          } catch (e) {
            warn(errorText(e))
          } finally {
            wait(false)
          }
        }}
      >
        <label>
          Ausgangsrechnung als Vorlage
          <select value={source} onChange={(e) => pick(e.target.value)}>
            {options.map((i) => (
              <option key={i.id} value={i.id}>
                {i.customer} · {i.number ?? i.description} · {money(i.cents)}
              </option>
            ))}
          </select>
        </label>
        <div className="note">
          <b>{invoice.description}</b>
          <small>
            {invoice.customer} · {money(invoice.cents)}
          </small>
          {invoice.lines && <LineSummary lines={invoice.lines} />}
        </div>
        <label>
          Name der Rechnungsserie
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => rename(e.target.value)}
            placeholder="z. B. Wartung Nord"
          />
        </label>
        <div className="pair">
          <label>
            Erster Termin
            <input
              type="date"
              min={s.year + '-01-01'}
              max={s.year + '-12-31'}
              value={date}
              required
              onChange={(e) => start(e.target.value)}
            />
          </label>
          <label>
            Ende (optional)
            <input type="date" min={date} value={end} onChange={(e) => stop(e.target.value)} />
          </label>
        </div>
        <div className="pair">
          <label>
            Turnus
            <select value={interval} onChange={(e) => repeat(+e.target.value as Schedule['interval'])}>
              {Object.entries(labels).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Zahlungsziel in Tagen
            <input
              type="number"
              min={0}
              max={120}
              required
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
            />
          </label>
        </div>
        <div>
          <h3>
            Vorschau · {dates.length} Termine in {s.year}
          </h3>
          {dates.slice(0, 3).map((d) => (
            <div key={d} className="row">
              <b>{day(d)}</b>
              <small>Fällig am {day(plusDays(d, +terms))}</small>
            </div>
          ))}
        </div>
        <small>
          Übernommen werden Kunde, Beschreibung und Beträge. Die Nummer wird erst beim Ausstellen
          vergeben. Es erfolgt kein automatischer Versand.
        </small>
        {error && <p role="alert">{error}</p>}
        <Button type="submit" className="primary" disabled={busy || !dates.length}>
          Rechnungsserie speichern
        </Button>
      </form>
    </Panel>
  )
}
function PlanCard({ s, plan, save, approve }: Props & { plan: Plan }) {
  const dates = invoiceDates(s, plan)
  const [picked, select] = useState<string[]>([]),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const due = dates.filter((x) => x.status === 'Fällig')
  const client = s.contacts.find((c) => c.id === plan.template.contactId)
  async function submit(action: Parameters<Save>[0]) {
    wait(true)
    warn('')
    try {
      await save(action)
      select([])
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="block stack">
      <div className="row">
        <div>
          <h3>{plan.name}</h3>
          <small>
            {client?.name ?? plan.template.customer} · {labels[plan.interval]} · Zahlungsziel{' '}
            {plan.terms} Tage
          </small>
        </div>
        <b>{money(plan.template.cents)} je Termin</b>
      </div>
      <p>{plan.template.description}</p>
      {plan.template.lines && <LineSummary lines={plan.template.lines} />}
      <div className="row">
        <span className={due.length ? 'badge' : 'pill'}>
          {plan.paused ? 'Pausiert' : due.length + ' fällig'}
        </span>
        {approve && (
          <Button
            disabled={busy}
            onClick={() => submit({ type: 'pauseInvoicePlan', id: plan.id, paused: !plan.paused })}
          >
            {plan.paused ? <Play /> : <Pause />}
            {plan.paused ? 'Serie fortsetzen' : 'Serie pausieren'}
          </Button>
        )}
      </div>
      <div className="plan-dates">
        {dates.map((x) => (
          <label key={x.date} className={picked.includes(x.date) ? 'picked' : ''}>
            <input
              type="checkbox"
              disabled={!approve || busy || !x.available}
              checked={picked.includes(x.date)}
              onChange={(e) =>
                select(e.target.checked ? [...picked, x.date] : picked.filter((d) => d !== x.date))
              }
            />
            <span>
              <b>{day(x.date)}</b>
              <small>
                {x.status} · Ziel {day(x.due)}
              </small>
            </span>
          </label>
        ))}
      </div>
      {!dates.length && <small>Keine weiteren Termine in diesem Geschäftsjahr.</small>}
      {approve && !plan.paused && (
        <div className="tools">
          <Button disabled={!due.length || busy} onClick={() => select(due.map((x) => x.date))}>
            Fällige auswählen
          </Button>
          <Button
            disabled={!picked.length || busy}
            className="primary"
            onClick={() =>
              submit({ type: 'prepareInvoices', id: plan.id, dates: picked.slice().sort() })
            }
          >
            Rechnungsentwürfe vorbereiten ({picked.length})
          </Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
export function InvoicePlans(props: Props) {
  const { s, approve } = props
  const [adding, show] = useState(false)
  const hasSource = s.invoices.some((i) => i.direction === 'out' && !i.slot)
  return (
    <section>
      <div className="row">
        <h2>
          <CalendarRange /> Rechnungsserien
        </h2>
        {approve && hasSource && (
          <Button className="primary" onClick={() => show(true)}>
            <Plus />
            Rechnungsserie anlegen
          </Button>
        )}
      </div>
      <p>
        {hasSource || s.invoicePlans.length
          ? 'Wähle die Termine für den Posteingang. Prüfe jeden Entwurf vor der Freigabe und stelle die Rechnung anschließend unter „Posten“ aus.'
          : 'Erfasse zuerst eine Forderung und gib sie im Posteingang frei. Sie dient als Vorlage für deine Serie.'}
      </p>
      {adding && <Create s={s} save={props.save} close={() => show(false)} />}
      {s.invoicePlans.map((p) => (
        <PlanCard key={p.id + ':' + s.revision} plan={p} {...props} />
      ))}
    </section>
  )
}
