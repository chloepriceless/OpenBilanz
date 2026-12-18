import { isSmallBusiness } from '../../packages/accounting/company.ts'
import { workerNames } from '../../packages/invoices/time-account.ts'
import { ShiftFields, dayInput, readShift } from './shift-fields.tsx'
import { useState, type ReactNode } from 'react'
import { Button, Panel, money, day } from '../../packages/ui/index.tsx'
import { cents, check, today, timeKinds, type State, type Action } from '../../packages/core/schema.ts'
import {
  activeBills,
  billState,
  lockedItems,
  shiftHours,
  type Job,
  type Timer,
  type Item,
} from '../../packages/invoices/jobs.ts'
import { totals, lineLabel, lineNet, lineUnit } from '../../packages/invoices/ledger.ts'
import { plusDays } from '../../packages/automation/calendar.ts'
import { exactMinutes } from '../../packages/invoices/worktime.ts'
import { nextNumber } from '../../packages/invoices/sales.ts'
import type { Quote } from '../../packages/invoices/quotes.ts'
import { Address, readForm, errorText } from './letters.tsx'
import { numberText } from './articles.tsx'
import { inputLine, LineEditor, newLine, parseLines, TaxFields, type Input } from './invoice-lines.tsx'
import type { Line } from '../../packages/invoices/ledger.ts'
import { travelInput } from './pricing.tsx'

export type Props = {
  s: State
  save: (a: Action, done?: (next: State) => void) => Promise<void>
  close: () => void
}
type ForJob = Props & { j: Job }
const dateOf = (s: State) => (today().startsWith(s.year + '-') ? today() : s.year + '-01-01')
const eur = (n?: number | null) => (n == null ? '' : numberText(n / 100))
const value = (v?: string) => (!v?.trim() ? undefined : /^0([,.]00?)?$/.test(v.trim()) ? 0 : cents(v))
const costLabel = (r: Item) =>
  r.line.labor
    ? 'Interne Kosten je Stunde (€)'
    : r.line.travel
      ? 'Interne Kosten je Einsatz (€)'
      : 'EK netto je Einheit (€)'
export function Sheet({
  title,
  button,
  close,
  submit,
  children,
  disabled = false,
}: {
  title: string
  button: string
  close: () => void
  submit: (v: Record<string, string>) => Promise<void>
  children: ReactNode
  disabled?: boolean
}) {
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  return (
    <Panel title={title} onClose={close}>
      <form
        className="job-form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || disabled) return
          wait(true)
          warn('')
          try {
            await submit(readForm(e.currentTarget))
            close()
          } catch (e) {
            warn(errorText(e))
          } finally {
            wait(false)
          }
        }}
      >
        {children}
        {error && <p role="alert">{error}</p>}
        <Button className="primary" type="submit" disabled={busy || disabled}>
          {button}
        </Button>
      </form>
    </Panel>
  )
}
function Amount({
  label,
  name,
  initial,
  required = false,
}: {
  label: string
  name: string
  initial?: number
  required?: boolean
}) {
  return (
    <label>
      {label}
      <input
        required={required}
        name={name}
        inputMode="decimal"
        defaultValue={eur(initial)}
        placeholder={required ? '0,00' : 'Optional'}
      />
    </label>
  )
}
export function JobEditor({
  s,
  save,
  close,
  j,
  source,
  select,
}: Props & { j?: Job; source?: Quote; select: (id: string) => void }) {
  const [quoteId, choose] = useState(j?.quoteId ?? source?.id ?? '')
  const q = s.quotes.find((q) => q.id === quoteId)
  const [contact, pick] = useState(j?.contactId ?? '')
  const customer = s.contacts.find((c) => c.id === (q?.contactId ?? contact))
  const available = s.quotes.filter(
    (q) =>
      q.history?.at(-1)?.status !== 'Abgelehnt' && !q.invoice && !s.jobs.some((j) => j.quoteId === q.id)
  )
  const fixed = !!j?.bills.length || !!j?.papers?.length
  const budget = q ? totals(q.lines)!.net : undefined
  const estimate = q?.costs?.every((x) => x != null)
    ? q.lines.reduce(
        (a, l, i) =>
          a +
          lineNet({
            ...l,
            discount: undefined,
            unitTenThousandths: undefined,
            unitCents: q.costs![i]!,
          }),
        0
      )
    : undefined

  return (
    <Sheet
      title={j ? 'Auftrag bearbeiten' : 'Auftrag anlegen'}
      button="Auftrag speichern"
      close={close}
      submit={async (f) => {
        const site =
          f.street || f.zip || f.city ? { street: f.street, zip: f.zip, city: f.city } : undefined
        check(
          !site || (site.street && site.zip && site.city),
          'Einsatzort vollständig angeben oder alle Adressfelder leeren.'
        )
        await save(
          {
            type: 'job',
            id: j?.id,
            payload: {
              number: f.number,
              title: f.title,
              contactId: j ? j.contactId : q ? q.contactId : customer?.id,
              customer: j?.customer ?? q?.customer ?? customer?.name ?? f.customer,
              quoteId: q?.id,
              start: f.start,
              target: f.target || undefined,
              site,
              status: f.status as Job['status'],
              notes: f.notes,
              budget: value(f.budget),
              plannedCost: value(f.plan),
              hourly: value(f.hourly),
              wage: value(f.wage),
              rate: Number(f.rate),
            },
          },
          (next) => select(j?.id ?? next.jobs.at(-1)!.id)
        )
      }}
    >
      {!j && !!available.length && (
        <label>
          Angebot als Grundlage
          <select
            value={quoteId}
            onChange={(e) => {
              choose(e.target.value)
              pick('')
            }}
          >
            <option value="">Ohne Angebot</option>
            {available.map((q) => (
              <option key={q.id} value={q.id}>
                {q.number} · {q.customer} · {q.description}
              </option>
            ))}
          </select>
        </label>
      )}
      {j || q ? (
        <div className="note">
          {j?.customer ?? q?.customer} {q && ' · ' + q.number}
        </div>
      ) : (
        <>
          <label>
            Kundenkontakt
            <select value={contact} onChange={(e) => pick(e.target.value)}>
              <option value="">Manuell eingeben</option>
              {s.contacts
                .filter((c) => !c.archived && c.kind !== 'Lieferant')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          {!customer && (
            <label>
              Kundenname
              <input name="customer" required maxLength={120} />
            </label>
          )}
        </>
      )}
      <div className="pair">
        <label>
          Auftragsnummer
          <input
            required
            maxLength={40}
            readOnly={fixed}
            name="number"
            defaultValue={j?.number ?? nextNumber(s, 'job')}
          />
        </label>
        <label>
          Status
          <select name="status" defaultValue={j?.status ?? 'Geplant'}>
            {['Geplant', 'In Arbeit', 'Fertig'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Auftragstitel
        <input
          key={quoteId}
          required
          maxLength={120}
          readOnly={fixed}
          name="title"
          defaultValue={j?.title ?? q?.description.slice(0, 120)}
        />
      </label>
      <div className="pair">
        <label>
          Beginn
          <input name="start" type="date" defaultValue={j?.start ?? dateOf(s)} required />
        </label>
        <label>
          Zieltermin
          <input name="target" type="date" defaultValue={j?.target} />
        </label>
      </div>
      <h3>Baustelle oder Einsatzort</h3>
      <small>Optional. Eine abweichende Adresse gilt nur für den Einsatz und die Anfahrt.</small>
      <Address
        key={quoteId + contact}
        optional
        value={j ? j.site : (q?.address ?? customer?.address)}
      />
      <h3>Kalkulation</h3>
      <div className="pair" key={'cost' + quoteId}>
        <Amount name="budget" label="Planerlös netto (€)" initial={j ? j.budget : budget} />
        <Amount name="plan" label="Plankosten (€)" initial={j ? j.plannedCost : estimate} />
      </div>
      <div className="pair">
        <Amount name="hourly" label="Stundensatz netto (€)" initial={j?.hourly} />
        <Amount name="wage" label="Kosten pro Stunde (€)" initial={j?.wage} />
      </div>
      <label>
        USt für neue Leistungen (%)
        <input
          type="number"
          required
          min={0}
          max={100}
          name="rate"
          readOnly={isSmallBusiness(s)}
          defaultValue={isSmallBusiness(s) ? 0 : (j?.rate ?? s.pricing?.rate ?? q?.lines[0].rate ?? '')}
        />
      </label>
      <label>
        Interne Notiz
        <textarea name="notes" maxLength={800} defaultValue={j?.notes} />
      </label>
    </Sheet>
  )
}
function Internal({ item }: { item?: Item }) {
  return (
    <label className="check">
      <input type="checkbox" name="internal" defaultChecked={item && !item.billable} />
      Nur intern erfassen, nicht berechnen
    </label>
  )
}
type Tax = { category?: Line['category']; exemption?: string }
// Billable time as editor input. A 0 % entry carries its tax category and reason, otherwise
// the later bill fails the check for outgoing lines without VAT (§ 14 Abs. 4 Nr. 8 UStG).
export function timeInput(
  f: Record<string, string>,
  date: string,
  hours: number,
  tax: Tax = {}
): Input {
  return {
    ...newLine(),
    text: f.task,
    workedOn: date,
    labor: true,
    measure: 'HUR' as const,
    quantity: numberText(hours),
    unit: f.hourly,
    rate: f.rate,
    rebate: f.rebate,
    ...(tax.category ? { category: tax.category, exemption: tax.exemption } : {}),
  }
}
export function TimeEditor({
  s,
  j,
  save,
  close,
  item,
  timer,
}: ForJob & { item?: Item; timer?: Timer }) {
  const prior = timer ? { ...timer, to: timer.last } : item?.shift
  const [workDate, workDay] = useState(timer?.date ?? item?.date ?? dateOf(s))
  const [stamp, mark] = useState<number>()
  const localClock = (d: Date) =>
    String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
  const localDay = (d: Date) =>
    [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-')
  const [report, setReport] = useState(item?.report ?? '')
  const [from, start] = useState(prior?.from ?? '08:00'),
    [to, end] = useState(prior?.to ?? '')
  const [first, setFirst] = useState(() => dayInput(timer ?? item?.shift))
  const [second, setSecond] = useState(() => dayInput())
  const [overnight, setOvernight] = useState(false)
  const [crew, setCrew] = useState<string[]>([])
  const [internal, setInternal] = useState(!!item && !item.billable)
  const [kind, setKind] = useState(timer?.kind ?? item?.shift?.kind ?? 'Arbeit')
  const [rateText, setRate] = useState(
    String(isSmallBusiness(s) ? 0 : item?.billable ? item.line.rate : j.rate)
  )
  const [tax, setTax] = useState<Tax>({
    category: item?.line.category,
    exemption: item?.line.exemption,
  })
  const free = !internal && !isSmallBusiness(s) && rateText.trim() === '0'
  const following = workDate ? plusDays(workDate, 1) : ''
  const split = overnight && to !== '00:00'
  const customer = s.contacts.find((c) => c.id === j.contactId)
  const discount = item
    ? (item.line.discount?.bps ?? 0)
    : customer?.discount?.labor
      ? customer.discount.bps
      : 0
  return (
    <Sheet
      title="Arbeitszeit erfassen"
      button="Arbeitszeit speichern"
      close={close}
      submit={async (f) => {
        const workers = [f.worker, ...crew].map((w) => w.trim())
        check(
          new Set(workers.map((w) => w.toLowerCase())).size === workers.length &&
            workers.every(Boolean),
          'Personen bitte eindeutig und vollständig eintragen.'
        )
        check(
          !split || following.startsWith(s.year + '-'),
          'Zum Jahreswechsel beide Teile in den jeweiligen Geschäftsjahren erfassen.'
        )
        const sections = [
          { date: workDate, shift: readShift(first, from, overnight ? '24:00' : to, internal) },
        ]
        if (split) sections.push({ date: following, shift: readShift(second, '00:00', to, internal) })
        const parsed = internal
          ? {
              items: sections.map(({ date, shift }) => ({
                text: f.task.trim(),
                workedOn: date,
                labor: true,
                measure: 'HUR' as const,
                quantity: shiftHours(shift),
                unitCents: 0,
                rate: 0,
              })),
            }
          : parseLines(
              sections.map(({ date, shift }) => timeInput(f, date, shiftHours(shift), free ? tax : {})),
              undefined,
              true,
              isSmallBusiness(s)
            )
        check(
          !free || tax.category,
          'Für 0 % die Steuerkategorie und den Grund angeben (§ 14 Abs. 4 Nr. 8 UStG).'
        )
        check(parsed, 'Stundensatz, Tätigkeit, Steuersatz und Rabatt prüfen.')
        await save({
          type: 'recordJob',
          id: j.id,
          replace: item?.id,
          timer: timer?.id,
          payload: workers.flatMap((worker) =>
            sections.map(({ date, shift }, i) => ({
              line: internal ? parsed.items[i] : { ...parsed.items[i], minutes: exactMinutes(shift) },
              date,
              billable: !internal,
              cost: value(f.wage),
              shift: { ...shift, worker, kind },
              report: report.trim() || undefined,
            }))
          ),
        })
      }}
    >
      <div className="note">
        {j.number} · {j.title}
      </div>
      {!item && !timer && s.year === new Date().getFullYear() && (
        <div className="tools">
          <Button
            onClick={() => {
              const now = new Date()
              workDay(localDay(now))
              setOvernight(false)
              start(localClock(now))
              end('')
              mark(now.getTime())
            }}
          >
            Beginn jetzt
          </Button>
          <Button
            disabled={workDate !== localDay(new Date())}
            onClick={() => {
              end(localClock(new Date()))
              mark(undefined)
            }}
          >
            Ende jetzt
          </Button>
          {stamp && <small role="status">Beginn um {from} Uhr · Vor dem Schließen speichern</small>}
        </div>
      )}
      <label>
        Person oder Kürzel
        <input
          required
          name="worker"
          list="workers"
          readOnly={!!timer}
          maxLength={120}
          defaultValue={prior?.worker}
        />
      </label>
      {!item && !timer && (
        <>
          {crew.map((w, i) => (
            <div className="crew-person" key={i}>
              <label>
                Weitere Person {i + 1}
                <input
                  required
                  maxLength={120}
                  list="workers"
                  value={w}
                  onChange={(e) => setCrew(crew.map((v, n) => (n === i ? e.target.value : v)))}
                />
              </label>
              <Button
                aria-label={'Weitere Person ' + (i + 1) + ' entfernen'}
                onClick={() => setCrew(crew.filter((_, n) => n !== i))}
              >
                ×
              </Button>
            </div>
          ))}
          <Button disabled={crew.length >= 49} onClick={() => setCrew([...crew, ''])}>
            Person hinzufügen
          </Button>
          {!!crew.length && (
            <small>
              Für alle {crew.length + 1} Personen gelten dieselben Zeiten und Sätze. Jede Person erhält
              eigene Positionen. Bei einer Überschneidung wird die gesamte Eingabe zurückgehalten.
            </small>
          )}
        </>
      )}
      <datalist id="workers">
        {workerNames(s).map((w) => (
          <option key={w}>{w}</option>
        ))}
      </datalist>
      <label>
        Arbeitstag
        <input
          type="date"
          required
          name="date"
          value={workDate}
          readOnly={!!timer}
          onChange={(e) => {
            workDay(e.target.value)
            setFirst({ ...first, change: 0 })
            setSecond({ ...second, change: 0 })
          }}
        />
      </label>
      <div className="pair">
        <label>
          Von
          <input type="time" required value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          Bis
          <input
            type="time"
            disabled={to === '24:00'}
            required
            value={to === '24:00' ? '' : to}
            onChange={(e) => end(e.target.value)}
          />
        </label>
      </div>
      <label>
        Schichtende
        <select
          value={overnight ? 'next' : to === '24:00' ? 'midnight' : 'same'}
          onChange={(e) => {
            setOvernight(e.target.value === 'next')
            if (e.target.value === 'midnight') end('24:00')
            else if (to === '24:00') end('')
          }}
        >
          <option value="same">Am selben Tag</option>
          <option value="midnight">Bis Mitternacht (24:00)</option>
          {!timer && !item && <option value="next">Am Folgetag</option>}
        </select>
      </label>
      {overnight && (
        <small>
          Pro Kalendertag entsteht eine eigene Position. Pausen über Mitternacht bitte auf beide Tage
          verteilen.
        </small>
      )}
      {!overnight && from && to && to < from && !item && !timer && (
        <Button onClick={() => setOvernight(true)}>Ende am Folgetag übernehmen</Button>
      )}
      <label>
        Zeitart
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          {timeKinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {kind === 'Fahrt' && (
        <small>
          Erfasst die Fahrt als Arbeitszeit. Prüfe, ob Fahrzeit schon in deiner Anfahrtspauschale
          steckt.
        </small>
      )}
      <label className="check">
        <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
        Nur intern erfassen, nicht berechnen
      </label>
      <ShiftFields
        date={workDate}
        from={from}
        to={overnight ? '24:00' : to}
        input={first}
        update={setFirst}
        internal={internal}
        split={split}
      />
      {split && (
        <ShiftFields
          date={following}
          from="00:00"
          to={to}
          input={second}
          update={setSecond}
          internal={internal}
          split
        />
      )}
      <label>
        Tätigkeit
        <input
          required
          name="task"
          maxLength={400}
          defaultValue={timer?.task ?? item?.line.text}
          placeholder="z. B. Heizkreis montiert"
        />
      </label>
      <label>
        Interner Baustellenbericht
        <textarea
          rows={4}
          value={report}
          maxLength={2000}
          onChange={(e) => setReport(e.target.value)}
          placeholder="Arbeiten, Besonderheiten, Restarbeiten oder Abnahme"
        />
        <small>Bleibt am Einsatz und erscheint nicht auf der Rechnung.</small>
      </label>
      <div className="pair">
        {!internal && (
          <Amount
            label="Stundensatz netto (€)"
            name="hourly"
            required
            initial={item?.line.discount?.listCents ?? (item?.line.unitCents || j.hourly)}
          />
        )}
        <Amount label="Kosten pro Stunde (€)" name="wage" initial={item ? item.cost : j.wage} />
      </div>
      {!internal && (
        <div className="pair">
          <label>
            USt (%)
            <input
              type="number"
              required
              min={0}
              max={100}
              name="rate"
              readOnly={isSmallBusiness(s)}
              value={rateText}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>
          <label>
            Rabatt (%)
            <input inputMode="decimal" name="rebate" defaultValue={numberText(discount / 100)} />
          </label>
        </div>
      )}
      {free && <TaxFields category={tax.category} exemption={tax.exemption} change={setTax} />}
      <small>
        Die Rechnung zeigt Tätigkeit, Arbeitstag und Stunden. Personalangaben und interne Kosten bleiben
        im Auftrag.
      </small>
    </Sheet>
  )
}
export type Mode = 'Material' | 'Anfahrt' | 'Angebot'
export function ItemsEditor({ s, j, save, close, item, mode }: ForJob & { item?: Item; mode: Mode }) {
  const q = s.quotes.find((q) => q.id === j.quoteId)
  const [cart, show] = useState(false)
  const [lines, change] = useState<Input[]>(() => {
    if (item) return [{ ...inputLine(item.line), source: item.source, cost: eur(item.cost) }]
    if (mode === 'Angebot' && q)
      return q.lines
        .map((l, i) => ({
          ...inputLine(l),
          source: i,
          cost: eur(q.costs?.[i] ?? (l.labor ? j.wage : undefined)),
        }))
        .filter((l) => !j.items.some((r) => r.source === l.source))
    if (mode === 'Anfahrt')
      return [
        { ...newLine(), text: 'Anfahrt', rate: String(j.rate), travel: travelInput(s.pricing?.travel) },
      ]
    return []
  })
  const c = s.contacts.find((c) => c.id === j.contactId)
  return (
    <Sheet
      title={
        item
          ? 'Leistung bearbeiten'
          : mode === 'Angebot'
            ? 'Aus Angebot übernehmen'
            : mode + ' erfassen'
      }
      button="Leistungen speichern"
      close={close}
      disabled={cart || !lines.length || (!!item && lines.length !== 1)}
      submit={async (f) => {
        const result = parseLines(lines, c?.discount, true, isSmallBusiness(s))
        check(result, 'Bitte Preise, Mengen und Steuersätze aller Positionen prüfen.')
        const payload = result.items.map((l, i) => {
          const date = l.workedOn || f.date
          return {
            source: lines[i].source,
            line: l.labor ? { ...l, workedOn: date } : l,
            date,
            cost: value(lines[i].cost),
            billable: !f.internal,
          }
        })
        await save({ type: 'recordJob', id: j.id, payload, replace: item?.id })
      }}
    >
      {mode === 'Angebot' && (
        <p className="note">
          Nur tatsächlich erbrachte Leistungen übernehmen. Entferne übrige Positionen und passe die
          Mengen an. Bereits übernommene Angebotspositionen sind ausgeblendet. Erfasse zusätzliche
          Mengen separat.
        </p>
      )}
      <label>
        Leistungsdatum
        <input name="date" type="date" required defaultValue={item?.date ?? dateOf(s)} />
      </label>
      <Internal item={item} />
      <small>
        Ein eigener Arbeitstag pro Position geht vor. Fehlende Kosten kannst du später ergänzen. 0
        bedeutet kostenfrei.
      </small>
      <LineEditor
        s={s}
        outgoing
        costs
        lines={lines}
        change={change}
        defaultRate={j.rate}
        cart={cart}
        show={show}
        customer={c}
        destination={j.site}
      />
      {item && lines.length !== 1 && <p role="alert">Beim Bearbeiten genau eine Position behalten.</p>}
    </Sheet>
  )
}
export function CostEditor({ j, item, save, close }: ForJob & { item: Item }) {
  return (
    <Sheet
      title="Interne Kosten"
      button="Kosten speichern"
      close={close}
      submit={(f) => save({ type: 'costJob', id: j.id, item: item.id, cost: value(f.cost)! })}
    >
      <p>
        {item.line.text} · {numberText(item.line.quantity)} {lineUnit(item.line)}
      </p>
      <Amount label={costLabel(item)} name="cost" required initial={item.cost} />
      <small>Der Verkaufspreis und bestehende Rechnungen bleiben unverändert.</small>
    </Sheet>
  )
}
export function BillEditor({ s, j, save, close }: ForJob) {
  const used = lockedItems(j, s)
  const rows = j.items.filter((r) => r.billable && !used.has(r.id))
  const open = j.bills.some((b) => billState(s, b).unpaid)
  const [final, setFinal] = useState(
    !open && rows.length <= 100 && (!activeBills(s, j).length || j.status === 'Fertig')
  )
  const [selected, pick] = useState<string[]>([])
  const list = final ? rows : rows.filter((r) => selected.includes(r.id))
  const value = totals(list.map((r) => r.line))
  const last = list.reduce((d, r) => (r.date > d ? r.date : d), dateOf(s))
  return (
    <Sheet
      title="Auftrag abrechnen"
      button="Rechnungsentwurf anlegen"
      disabled={!list.length || !value || list.length > 100}
      close={close}
      submit={(f) =>
        save({
          type: 'billJob',
          id: j.id,
          items: list.map((r) => r.id),
          final,
          due: f.due,
          milestone: f.milestone,
        })
      }
    >
      <label>
        Abrechnungsart
        <select
          value={final ? 'final' : 'partial'}
          onChange={(e) => setFinal(e.target.value === 'final')}
        >
          <option value="partial">Abschlagsrechnung</option>
          <option value="final" disabled={open || rows.length > 100}>
            {j.bills.some((b) => !b.final) ? 'Restrechnung' : 'Gesamtrechnung'}
          </option>
        </select>
      </label>
      {open && <small>Für die Restrechnung zuerst alle Abschlagszahlungen zuordnen.</small>}
      <p>
        {final
          ? 'Alle noch nicht berechneten Leistungen werden übernommen. Nach der Schlussabrechnung sind keine weiteren Leistungen möglich.'
          : 'Wähle erbrachte Positionen für diesen Abschlag aus. Eine Teilmenge vorher als eigene Position erfassen.'}
      </p>
      <label>
        Leistungsstand
        <input required name="milestone" maxLength={120} placeholder="z. B. Rohmontage abgeschlossen" />
      </label>
      <label>
        Fällig am
        <input
          type="date"
          name="due"
          required
          min={last}
          defaultValue={plusDays(
            rows.reduce((d, r) => (r.date > d ? r.date : d), dateOf(s)),
            14
          )}
        />
      </label>
      {!final && (
        <Button onClick={() => pick(selected.length ? [] : rows.slice(0, 100).map((r) => r.id))}>
          {selected.length ? 'Auswahl aufheben' : 'Bis zu 100 auswählen'}
        </Button>
      )}
      {rows.map((r) => (
        <label key={r.id} className="check job-pick">
          <input
            type="checkbox"
            disabled={final}
            checked={final || selected.includes(r.id)}
            onChange={(e) =>
              pick(e.target.checked ? [...selected, r.id] : selected.filter((k) => k !== r.id))
            }
          />
          <span>
            {lineLabel(r.line)}
            <small>
              {day(r.date)} · {numberText(r.line.quantity)} {lineUnit(r.line)}
            </small>
          </span>
          <b>{money(lineNet(r.line))}</b>
        </label>
      ))}
      {!!list.length && value && (
        <div className="note">
          {money(value.net)} netto · {money(value.tax)} USt<strong>{money(value.gross)}</strong>
        </div>
      )}
      {list.length > 100 && <p role="alert">Höchstens 100 Positionen auswählen.</p>}
      <small>
        Nur diese Positionen werden berechnet. Frühere Abschläge bleiben als eigene Rechnungen erhalten.
        Die Freigabe erfolgt im Posteingang.
      </small>
    </Sheet>
  )
}
