import { TimeAccounts } from './time-accounts.tsx'
import { TimeReport } from './time-report.tsx'
import { hours, JobClock } from './job-clock.tsx'
import { JobDocuments } from './sales.tsx'
import { useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  Clock3,
  MapPin,
  Plus,
  Package,
  Car,
  ClipboardList,
  FileDown,
  ReceiptText,
} from 'lucide-react'
import { type State, today } from '../../packages/core/schema.ts'
import {
  completed,
  jobReport,
  billState,
  itemCost,
  duration,
  settled,
  lockedItems,
  billLabel,
  type Job,
  type Item,
} from '../../packages/invoices/jobs.ts'
import { lineLabel, lineUnit, lineNet, totals } from '../../packages/invoices/ledger.ts'
import { Button, day, money, download, Panel } from '../../packages/ui/index.tsx'
import { cell } from '../../packages/reporting/index.ts'
import { numberText } from './articles.tsx'
import { errorText } from './letters.tsx'
import {
  BillEditor,
  CostEditor,
  JobEditor,
  ItemsEditor,
  TimeEditor,
  type Mode,
  type Props,
} from './job-forms.tsx'
type Screen = {
  s: State
  approve: boolean
  save: Props['save']
  go: (target: string, id?: string) => void
}
type Dialog = 'new' | 'edit' | 'time' | 'bill' | 'cost' | 'remove' | Mode
const address = (j: Job) => (j.site ? [j.site.street, j.site.zip + ' ' + j.site.city].join(', ') : '')
const kind = (r: Item) => (r.line.labor ? 'Arbeit' : r.line.travel ? 'Anfahrt' : 'Material')
function exportJob(s: State, j: Job) {
  const rows = j.items.map((r) => {
    const b = j.bills.find((b) => b.items.includes(r.id))
    const state = b && billState(s, b)
    const cost = itemCost(r)
    const net = r.billable ? lineNet(r.line) : 0
    return [
      j.number,
      j.title,
      r.date,
      kind(r),
      lineLabel(r.line),
      r.shift?.worker ?? '',
      r.shift?.from ?? '',
      r.shift?.to ?? '',
      String(r.shift?.pause ?? ''),
      numberText(r.line.quantity),
      lineUnit(r.line),
      r.billable ? 'Ja' : 'Nein',
      numberText(net / 100),
      cost === undefined ? '' : numberText(cost / 100),
      cost === undefined ? '' : numberText((net - cost) / 100),
      state?.number ?? '',
      state?.status ?? '',
    ]
  })
  const heading = [
    'Auftrag',
    'Titel',
    'Datum',
    'Art',
    'Text',
    'Person',
    'Von',
    'Bis',
    'Pause in Min.',
    'Menge',
    'Einheit',
    'Berechenbar',
    'Netto EUR',
    'Kosten EUR',
    'Deckungsbeitrag EUR',
    'Rechnung',
    'Status',
  ]
  download(
    '\ufeff' + [heading, ...rows].map((r) => r.map(cell).join(';')).join('\r\n'),
    'Nachkalkulation-' + j.number.replace(/[^a-z0-9_-]/gi, '-') + '.csv',
    'text/csv;charset=utf-8'
  )
}
function Metrics({ values }: { values: [string, string][] }) {
  return (
    <div className="job-metrics">
      {values.map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}
function Analysis({ s, j }: { s: State; j: Job }) {
  const r = jobReport(s, j)
  return (
    <section className="stack">
      <div className="row">
        <h2>Nachkalkulation</h2>
        <Button disabled={!j.items.length} onClick={() => exportJob(s, j)}>
          <FileDown />
          Interne CSV
        </Button>
      </div>
      <Metrics
        values={[
          ['Leistungen netto', money(r.net)],
          ['Erfasste Kosten', money(r.cost)],
          ['Deckungsbeitrag', r.margin === null ? 'Offen' : money(r.margin)],
          ['Marge', r.percent === null ? '–' : numberText(r.percent) + ' %'],
        ]}
      />
      {r.missing > 0 && (
        <div className="note">
          Kosten fehlen bei {r.missing} {r.missing === 1 ? 'Position' : 'Positionen'}. Ergänze sie unter
          Leistungen. Bei kostenfreien Positionen 0 eintragen.
        </div>
      )}
      <div className="job-result">
        <b>Bereich</b>
        <b>Netto</b>
        <b>Kosten</b>
        <b>Beitrag</b>
        {r.parts.map((x) => (
          <div key={x.kind}>
            <span>{x.kind}</span>
            <span>{money(x.net)}</span>
            <span>{x.missing ? 'Offen' : money(x.cost)}</span>
            <b>{x.margin === null ? '–' : money(x.margin)}</b>
          </div>
        ))}
      </div>
      {(
        [
          ['Erlös', j.budget, r.net],
          ['Kosten', j.plannedCost, r.missing ? undefined : r.cost],
          [
            'Deckungsbeitrag',
            j.budget != null && j.plannedCost != null ? j.budget - j.plannedCost : undefined,
            r.margin ?? undefined,
          ],
        ] as const
      ).map(
        ([label, plan, actual]) =>
          plan !== undefined && (
            <div key={label} className="job-plan">
              <div className="row">
                <b>
                  {label} · Plan {money(plan)}
                </b>
                <span>
                  {actual === undefined ? 'Kosten offen' : 'Abweichung ' + money(actual - plan)}
                </span>
              </div>
              {actual !== undefined && plan > 0 && (
                <progress
                  aria-label={label + ' im Planvergleich'}
                  className={(label === 'Kosten' ? actual > plan : actual < plan) ? 'shortfall' : ''}
                  value={Math.max(0, actual)}
                  max={Math.max(plan, actual)}
                />
              )}
            </div>
          )
      )}
      <small>
        Der Deckungsbeitrag umfasst alle berechenbaren Leistungen, auch vor der Freigabe, abzüglich der
        erfassten Kosten einschließlich interner Arbeit. Gemeinkosten sind nur enthalten, soweit du sie
        in den Kostensätzen berücksichtigt hast. Kein automatischer Journaleintrag.
      </small>
    </section>
  )
}
export function Jobs({ s, approve, save, focus, go }: Screen & { focus: string }) {
  const origin = s.quotes.find((q) => q.id === focus)
  const initial = s.jobs.find((j) => j.id === focus || j.quoteId === focus)
  const [selected, select] = useState(initial?.id),
    [query, search] = useState(''),
    [status, filter] = useState('Alle')
  const [tab, view] = useState('Leistungen'),
    [mode, open] = useState<Dialog | undefined>(origin && !initial && approve ? 'new' : undefined),
    [item, choose] = useState<Item>(),
    [error, warn] = useState('')
  function show(m?: Dialog, r?: Item) {
    warn('')
    choose(r)
    open(m)
  }
  const props = { s, save, close: () => show() }
  const j = s.jobs.find((j) => j.id === selected)
  const [report, toggle] = useState<'hours' | 'accounts'>()
  const [only, limit] = useState('Alle')
  const all = s.jobs
    .slice()
    .reverse()
    .filter(
      (p) =>
        (status === 'Alle' ||
          (status === 'Abgerechnet' ? completed(s, p) : !completed(s, p) && p.status === status)) &&
        [p.number, p.customer, p.title, address(p)]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
    )
  if (!j)
    return (
      <section className="stack jobs">
        <div className="row">
          <div>
            <h2>Aufträge und Baustellen</h2>
            <p>Vom ersten Einsatz bis zur Abrechnung</p>
          </div>
          {approve && (
            <Button className="primary" onClick={() => show('new')}>
              <Plus />
              Auftrag anlegen
            </Button>
          )}
        </div>
        <div className="tools">
          {!!s.jobs.length && (
            <Button
              aria-expanded={report === 'hours'}
              onClick={() => toggle(report === 'hours' ? undefined : 'hours')}
            >
              Stundenübersicht {report === 'hours' ? 'schließen' : 'öffnen'}
            </Button>
          )}
          <Button
            aria-expanded={report === 'accounts'}
            onClick={() => toggle(report === 'accounts' ? undefined : 'accounts')}
          >
            <Clock3 />
            Zeitkonten {report === 'accounts' ? 'schließen' : 'öffnen'}
          </Button>
        </div>
        {report === 'hours' && <TimeReport s={s} />}
        {report === 'accounts' && <TimeAccounts s={s} save={save} approve={approve} />}
        {mode === 'new' && (
          <JobEditor
            {...props}
            source={origin && !s.jobs.some((p) => p.quoteId === origin.id) ? origin : undefined}
            select={(id) => {
              select(id)
              view('Leistungen')
            }}
          />
        )}
        {s.jobs.length > 0 ? (
          <div className="tools job-filters">
            <input
              type="search"
              aria-label="Aufträge suchen"
              placeholder="Kunde, Nummer, Ort oder Titel"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label="Auftragsstatus" value={status} onChange={(e) => filter(e.target.value)}>
              {['Alle', 'Geplant', 'In Arbeit', 'Fertig', 'Abgerechnet'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
        ) : (
          <div className="job-empty">
            <ClipboardList />
            <h2>Dein erster Auftrag</h2>
            <p>
              Starte mit einem gespeicherten Angebot oder erfasse einen Auftrag direkt. Halte vor Ort
              Zeiten, Material und Fahrten fest und berechne sie anschließend gemeinsam oder in
              Abschlägen.
            </p>
          </div>
        )}
        {!all.length && !!s.jobs.length && <p>Keine passenden Aufträge.</p>}
        {all.map((p) => {
          const r = jobReport(s, p),
            done = completed(s, p)
          return (
            <button
              type="button"
              className="job-tile"
              key={p.id}
              onClick={() => {
                select(p.id)
                view('Leistungen')
                limit('Alle')
              }}
            >
              <div>
                <small>
                  {p.number} · {p.customer}
                </small>
                <h2>{p.title}</h2>
                <small>{address(p)}</small>
              </div>
              <div>
                <span className={done ? 'pill' : 'badge'}>{done ? 'Abgerechnet' : p.status}</span>
                {!!p.timers?.length && <small>Stempelzeiten offen · {p.timers.length}</small>}
                {p.target && (
                  <small className={!done && p.status !== 'Fertig' && p.target < today() ? 'late' : ''}>
                    Ziel {day(p.target)}
                  </small>
                )}
              </div>
              <div>
                <b>{money(r.net)} netto</b>
                <small>{hours(r.minutes)}</small>
              </div>
              <ChevronRight />
            </button>
          )
        })}
      </section>
    )
  const q = s.quotes.find((q) => q.id === j.quoteId)
  const r = jobReport(s, j),
    used = lockedItems(j, s)
  const available = approve && !settled(j, s)
  const draft = j.bills.some((b) => billState(s, b).draft)
  const rows = j.items.filter(
    (r) =>
      only === 'Alle' ||
      kind(r) === only ||
      (only === 'Kosten offen' && r.cost === undefined) ||
      (only === 'Abrechenbar' && r.billable && !used.has(r.id))
  )
  return (
    <div className="stack jobs">
      <div className="row">
        <Button
          onClick={() => {
            select(undefined)
            show()
          }}
        >
          <ArrowLeft />
          Alle Aufträge
        </Button>
        {approve && <Button onClick={() => show('edit')}>Auftrag bearbeiten</Button>}
      </div>
      <section className="stack job-heading">
        <div className="row">
          <div>
            <small>
              {j.number} · {j.customer} {q && ' · ' + q.number}
            </small>
            <h2>{j.title}</h2>
          </div>
          <span className="pill">{completed(s, j) ? 'Abgerechnet' : j.status}</span>
        </div>
        <div className="row">
          <div>
            {j.site && (
              <p className="tools">
                <MapPin />
                {address(j)}
              </p>
            )}
            <small>
              Beginn {day(j.start)}
              {j.target && ' · Ziel ' + day(j.target)}
            </small>
          </div>
          {draft ? (
            <Button onClick={() => go('Posteingang')}>Entwurf prüfen</Button>
          ) : (
            available &&
            r.unbilled > 0 && (
              <Button className="primary" onClick={() => show('bill')}>
                <ReceiptText />
                Auftrag abrechnen
              </Button>
            )
          )}
        </div>
        {j.notes && (
          <details>
            <summary>Interne Notiz</summary>
            <p>{j.notes}</p>
          </details>
        )}
        <Metrics
          values={[
            ['Arbeitszeit', hours(r.minutes)],
            ['Abrechenbar netto', money(r.unbilled)],
            ['Freigegeben netto', money(r.billed)],
            ['Offen brutto', money(r.outstanding)],
          ]}
        />
      </section>
      <div className="segments job-tabs">
        {['Leistungen', 'Stunden', 'Dokumente', 'Abrechnung', 'Nachkalkulation'].map((k) => (
          <Button aria-pressed={tab === k} key={k} onClick={() => view(k)}>
            {k}
          </Button>
        ))}
      </div>
      {tab === 'Stunden' ? (
        <TimeReport s={s} j={j} />
      ) : tab === 'Dokumente' ? (
        <JobDocuments j={j} s={s} save={save} approve={approve} />
      ) : tab === 'Nachkalkulation' ? (
        <Analysis s={s} j={j} />
      ) : tab === 'Abrechnung' ? (
        <section className="stack">
          <h2>Abschläge und Abrechnung</h2>
          <Metrics
            values={[
              ['Leistungen netto', money(r.net)],
              ['In Prüfung netto', money(r.net - r.billed - r.unbilled)],
              ['Bezahlt brutto', money(r.paid)],
              ['Offen brutto', money(r.outstanding)],
            ]}
          />
          {!!j.bills.length && !draft && !settled(j, s) && !r.unbilled && j.status !== 'Fertig' && (
            <p className="note">
              Alle erfassten Leistungen sind abgerechnet. Wenn keine Leistungen mehr hinzukommen, setze
              den Status im Auftrag auf „Fertig“.
            </p>
          )}
          {!j.bills.length && (
            <p>
              Noch keine Abrechnung. Wähle oben „Auftrag abrechnen“, sobald eine berechenbare Leistung
              vorliegt.
            </p>
          )}
          {j.bills.map((b) => {
            const info = billState(s, b)
            const amount = totals(b.items.map((k) => j.items.find((x) => x.id === k)!.line))!
            return (
              <div className="block" key={b.invoice}>
                <div className="row">
                  <b>{billLabel(j, b)}</b>
                  <span className="badge">{info.status}</span>
                </div>
                <p>
                  {info.number && info.number + ' · '}
                  {money(amount.net)} netto · {money(amount.tax)} USt · {money(amount.gross)} brutto
                </p>
                {b.carried ? (
                  <small>Bezahlt im Vorjahr · {b.carried.year}</small>
                ) : (
                  <Button
                    onClick={() => (info.draft ? go('Posteingang') : go('Rechnungen', b.invoice))}
                  >
                    {info.draft ? 'Zum Posteingang' : 'Rechnung öffnen'}
                  </Button>
                )}
              </div>
            )
          })}
          <small>
            Ein Abschlag umfasst die ausgewählten Leistungen. Die Restrechnung enthält nur die übrigen
            Positionen. Für die Kundendokumente zuerst den Entwurf freigeben, dann unter Rechnungen das
            PDF ausstellen.
          </small>
        </section>
      ) : (
        <section className="stack">
          {available && (
            <JobClock
              key={j.id}
              j={j}
              s={s}
              save={save}
              openJob={(id) => {
                select(id)
                limit('Alle')
              }}
            />
          )}
          {available && (
            <div className="tools job-actions">
              <Button className="primary" onClick={() => show('time')}>
                <Clock3 />
                Zeit erfassen
              </Button>
              <Button onClick={() => show('Material')}>
                <Package />
                Material erfassen
              </Button>
              <Button onClick={() => show('Anfahrt')}>
                <Car />
                Anfahrt erfassen
              </Button>
              {q && q.lines.some((_, i) => !j.items.some((r) => r.source === i)) && (
                <Button onClick={() => show('Angebot')}>Aus Angebot übernehmen</Button>
              )}
            </div>
          )}
          <div className="row">
            <h2>Leistungen · {rows.length}</h2>
            <select
              aria-label="Leistungen filtern"
              value={only}
              onChange={(e) => limit(e.target.value)}
            >
              {['Alle', 'Arbeit', 'Material', 'Anfahrt', 'Kosten offen', 'Abrechenbar'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          {!rows.length && <p>Keine Leistungen in dieser Auswahl.</p>}
          {rows.map((x) => {
            const b = j.bills.find((b) => b.items.includes(x.id))
            const cost = itemCost(x)
            const shipped = j.papers?.some((d) => d.picks.some((p) => p.item === x.id))
            return (
              <div className="job-entry" key={x.id}>
                <div className="row">
                  <small>
                    {day(x.date)} · {x.shift?.kind ?? kind(x)}{' '}
                    {x.shift &&
                      ' · ' +
                        x.shift.worker +
                        ' · ' +
                        x.shift.from +
                        '–' +
                        x.shift.to +
                        ' · ' +
                        x.shift.pause +
                        ' Min. Pause'}
                  </small>
                  <span className={b ? 'pill' : 'badge'}>
                    {b ? billState(s, b).status : x.billable ? 'Abrechenbar' : 'Intern'}
                  </span>
                </div>
                <div className="row">
                  <b>{lineLabel(x.line)}</b>
                  <b>{money(x.billable ? lineNet(x.line) : 0)} netto</b>
                </div>
                {x.report && (
                  <details>
                    <summary>Baustellenbericht · intern</summary>
                    <p style={{ whiteSpace: 'pre-wrap' }}>{x.report}</p>
                  </details>
                )}
                <small>
                  {x.shift
                    ? hours(duration(x.shift)) +
                      (x.shift.billedMinutes ? ' · Rechnungszeit ' + hours(x.shift.billedMinutes) : '')
                    : numberText(x.line.quantity) + ' ' + lineUnit(x.line)}{' '}
                  · {cost == null ? 'Kosten offen' : 'Kosten ' + money(cost)}
                </small>
                {approve && (
                  <div className="tools">
                    <Button onClick={() => show('cost', x)}>
                      {cost == null ? 'Kosten ergänzen' : 'Kosten ändern'}
                    </Button>
                    {shipped && <small>Im Lieferschein erfasst</small>}
                    {available && !b && !shipped && (
                      <>
                        <Button onClick={() => show(x.shift ? 'time' : 'Material', x)}>
                          Bearbeiten
                        </Button>
                        <Button onClick={() => show('remove', x)}>Entfernen</Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </section>
      )}
      {mode === 'edit' && <JobEditor {...props} j={j} select={select} />}
      {mode === 'time' && <TimeEditor {...props} j={j} item={item} />}
      {(mode === 'Angebot' || mode === 'Material' || mode === 'Anfahrt') && (
        <ItemsEditor {...props} j={j} mode={mode} item={item} />
      )}
      {mode === 'bill' && <BillEditor {...props} j={j} />}
      {mode === 'cost' && item && <CostEditor {...props} j={j} item={item} />}
      {mode === 'remove' && item && (
        <Panel title="Leistung entfernen?" onClose={() => show()}>
          <p>
            {lineLabel(item.line)} · {day(item.date)}
          </p>
          <Button
            onClick={async () => {
              try {
                await save({ type: 'removeJobItem', id: j.id, item: item.id })
                show()
              } catch (e) {
                warn(errorText(e))
              }
            }}
          >
            Endgültig entfernen
          </Button>
          {error && <p role="alert">{error}</p>}
        </Panel>
      )}
    </div>
  )
}
