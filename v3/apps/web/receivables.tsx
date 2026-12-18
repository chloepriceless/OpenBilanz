import { invoiceVat } from '../../packages/invoices/annual-vat.ts'
import { isSmallBusiness } from '../../packages/accounting/company.ts'
import { gross } from '../../packages/accounting/split.ts'
import { DocumentButton } from './preview.tsx'
import { jobForInvoice } from '../../packages/invoices/jobs.ts'
import { PricingSettings } from './pricing.tsx'
import { Numbers } from './sales.tsx'
import { Quotes } from './quotes.tsx'
import { Dunning, Notice } from './notices.tsx'
import { InvoicePlans } from './invoice-plans.tsx'
import { Articles } from './articles.tsx'
import { invoiceDates } from '../../packages/invoices/plans.ts'
import { useState } from 'react'
import { Plus, ArrowDownLeft, ArrowUpRight, Clock3 } from 'lucide-react'
import { sum, today, type State, type Action } from '../../packages/core/schema.ts'
import { availablePayments, directionFits, remaining } from '../../packages/invoices/index.ts'
import { settlementKind } from '../../packages/invoices/cancel.ts'
import {
  payments,
  paymentFilters,
  paymentView,
  showsIn,
  type Invoice,
} from '../../packages/invoices/ledger.ts'
import { Button, money, day } from '../../packages/ui/index.tsx'
import { Stationery, PrintInvoice, CancelInvoice } from './letters.tsx'
import type { Save } from './forms.tsx'
import { InvoiceExport, EInvoice } from './invoice.tsx'
import { LineSummary } from './invoice-lines.tsx'

type Props = { save: Save; s: State; approve: boolean; doIt: (a: Action) => void }
function Account({ s, i, approve, doIt, save, setup }: { i: Invoice; setup: () => void } & Props) {
  const [entry, pick] = useState(''),
    [rate, setRate] = useState('')
  const job = jobForInvoice(s, i.id)
  const last = payments(i).at(-1)
  const due = remaining(s, i),
    late = !!due && i.due < today()
  const options = availablePayments(s)
    .filter((e) => directionFits(e, i) && gross(e) <= due)
    .sort((a, b) => Number(gross(b) === due) - Number(gross(a) === due) || b.date.localeCompare(a.date))
  const selected = options.find((e) => e.id === entry)
  const partial = selected && gross(selected) < due
  const status = i.cancelled ? 'Storniert' : !due ? 'Bezahlt' : due < i.cents ? 'Teilbezahlt' : 'Offen'
  const gap = selected ? due - gross(selected) : 0
  // Items without lines or issued letter (e.g. taken over from V2) need the rate for the VAT share.
  const annual = invoiceVat(s, i)
  const needsRate =
    annual === undefined &&
    !i.lines &&
    !s.letters.some((l) => l.invoice === i.id) &&
    !(i.direction === 'out' && isSmallBusiness(s))
  const kind = selected && settlementKind(i, selected)
  return (
    <div className="block">
      <div className="row">
        <div>
          <b>{i.customer}</b>
          <small>
            {i.number && i.number + ' · '}
            {i.description}
          </small>
        </div>
        <div className="tools">
          {late && <span className="late">Überfällig</span>}
          <span className={due ? 'badge' : 'pill'}>{status}</span>
          <b>{money(due || i.cents)}</b>
        </div>
      </div>
      <p>
        {i.direction === 'out' ? 'Forderung' : 'Verbindlichkeit'} · Fällig am {day(i.due)}
        {due < i.cents && ' · Gesamt ' + money(i.cents)}
      </p>
      {i.journal && (
        <small>
          {i.cancelled
            ? 'Gegenbuchungen zur Stornorechnung erfasst.'
            : due
              ? 'Forderung auf 1200 gebucht. Zahlung vom Bankkonto an 1200 ohne erneute Umsatzsteuer buchen.'
              : 'Forderung auf 1200 ausgeglichen.'}
        </small>
      )}
      {!i.journal && (i.legacy || s.letters.some((l) => l.invoice === i.id)) && (
        <small>
          Journal vor dem Zahlungsausgleich prüfen. Bereits gebuchte Forderungen über 1200 ausgleichen.
        </small>
      )}
      {i.receipt && <DocumentButton s={s} id={i.receipt} />}
      {i.slot && <small>Serientermin {day(i.slot.date)}</small>}
      {i.lines && <LineSummary lines={i.lines} />}
      {!i.cancelled && !!i.priorPaid && <small>Bis zum Vorjahr bezahlt · {money(i.priorPaid)}</small>}
      {i.allowance && (
        <small>
          {i.allowance.reason} · {money(i.allowance.cents)}
          {i.allowance.split.map(
            (g) => ' · ' + g.rate + ' %: netto ' + money(g.net) + ', USt ' + money(g.tax)
          )}
        </small>
      )}
      {payments(i).map((key) => {
        const e = s.entries.find((x) => x.id === key)!
        return (
          <small key={key}>
            Zahlung · {day(e.date)} · {e.text} · {money(gross(e))}
          </small>
        )
      })}
      {last && approve && (
        <details>
          <summary>Letzte Zahlung korrigieren</summary>
          <p>Die Journalbuchung bleibt erhalten. Der Betrag wird wieder offen.</p>
          <Button onClick={() => doIt({ type: 'undoPayment', id: i.id, entry: last })}>
            Zahlungszuordnung lösen
          </Button>
        </details>
      )}
      {!!due && approve && (
        <details>
          <summary>Zahlung zuordnen</summary>
          {!options.length ? (
            <p>Keine passende freie Bankbuchung im Journal.</p>
          ) : (
            <>
              <div className="tools">
                <select
                  aria-label={'Zahlung für ' + i.customer}
                  value={selected?.id || ''}
                  onChange={(e) => pick(e.target.value)}
                >
                  <option value="">Journalbuchung auswählen</option>
                  {options.map((e) => (
                    <option key={e.id} value={e.id}>
                      {money(gross(e))} · {day(e.date)} · {e.text}
                    </option>
                  ))}
                </select>
                <Button
                  disabled={!selected}
                  onClick={() =>
                    doIt({ type: partial ? 'partialPayment' : 'payment', id: i.id, entry })
                  }
                >
                  {partial ? 'Teilzahlung übernehmen' : 'Vollständig ausgleichen'}
                </Button>
              </div>
              {selected && <p>Danach offen · {money(due - gross(selected))}</p>}
              {partial && gap * 10 <= i.cents && (
                <div className="tools">
                  <small>
                    Differenz {money(gap)} als Preisminderung ausgleichen. Die anteilige Umsatzsteuer
                    wird je Steuersatz ausgewiesen.
                    {kind?.item &&
                      ' Die Zahlung ist auf Konto ' +
                        kind.counter +
                        ' gebucht. Der Rest wird dort als ' +
                        (i.direction === 'out' ? 'Erlösschmälerung' : 'erhaltener Skonto') +
                        ' ausgebucht.'}
                    {kind?.error && ' ' + kind.error}
                  </small>
                  {annual === null && (
                    <p role="alert">
                      Steueraufteilung der Jahresakte prüfen. Ein automatischer Ausgleich ist gesperrt.
                    </p>
                  )}
                  {annual && (
                    <small>
                      Steuersätze aus der Jahresakte · {annual.map((g) => g.rate + ' %').join(' und ')}
                    </small>
                  )}
                  {needsRate && (
                    <label>
                      Steuersatz der Rechnung
                      <select
                        aria-label={'Steuersatz für ' + i.customer}
                        value={rate}
                        onChange={(e) => setRate(e.target.value)}
                      >
                        <option value="">Bitte wählen</option>
                        <option value="19">19 %</option>
                        <option value="7">7 %</option>
                        <option value="0">0 % (ohne Umsatzsteuer)</option>
                      </select>
                    </label>
                  )}
                  {(['Skonto', 'Zahlungsdifferenz'] as const).map((reason) => (
                    <Button
                      key={reason}
                      disabled={annual === null || (needsRate && !rate) || !!kind?.error}
                      onClick={() =>
                        doIt({
                          type: 'settlePayment',
                          id: i.id,
                          entry,
                          reason,
                          ...(needsRate ? { rate: Number(rate) } : {}),
                        })
                      }
                    >
                      {reason === 'Skonto' ? 'Mit Skonto ausgleichen' : 'Differenz ausgleichen'}
                    </Button>
                  ))}
                </div>
              )}
            </>
          )}
        </details>
      )}
      {i.direction === 'out' && (
        <PrintInvoice s={s} i={i} save={save} approve={approve} setup={setup} />
      )}
      {i.direction === 'out' && <CancelInvoice s={s} i={i} save={save} approve={approve} />}
      {i.direction === 'out' && <EInvoice s={s} i={i} />}
      {i.direction === 'out' &&
        !i.legacy &&
        !s.letters.some((l) => l.invoice === i.id) &&
        !(s.letters.find((l) => l.invoice === i.id)?.small ?? isSmallBusiness(s)) &&
        !job?.bills.some((b) => !b.final) &&
        approve &&
        !last &&
        !i.priorPaid && (
          <InvoiceExport
            key={JSON.stringify([i.number, s.letters.length, s.stationery?.address])}
            s={s}
            i={i}
          />
        )}
      <Notice s={s} i={i} approve={approve} save={save} />
    </div>
  )
}
export function Receivables({
  openJob,
  focus,
  save,
  s,
  approve,
  doIt,
  add,
}: Props & { openJob: (id: string) => void; focus: string; add?: () => void }) {
  const [paper, setup] = useState(false)
  const quotes = focus === '!follow' || focus === '!quotes'
  const [view, viewAs] = useState(quotes ? 'Angebote' : 'Posten'),
    [target, focusOn] = useState(quotes ? '' : focus)
  const dueSeries = s.invoicePlans
    .flatMap((p) => invoiceDates(s, p))
    .filter((x) => x.status === 'Fällig').length
  const [filter, set] = useState(focus && !quotes ? 'Alle' : 'Offen'),
    [query, search] = useState('')
  const day = today()
  const rows = s.invoices.map((i) => ({ i, ...paymentView(s, i, day) }))
  const visible = rows
    .filter(
      (row) =>
        (!target || row.i.id === target) &&
        showsIn(row, filter) &&
        [row.i.customer, row.i.number, row.i.cancelled?.number, row.i.description]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase())
    )
    .sort((a, b) => a.i.due.localeCompare(b.i.due))
  return (
    <>
      <div className="metrics invoice-metrics">
        {[
          {
            title: 'Offene Forderungen',
            Icon: ArrowDownLeft,
            list: rows.filter((r) => r.i.direction === 'out'),
          },
          {
            title: 'Offene Verbindlichkeiten',
            Icon: ArrowUpRight,
            list: rows.filter((r) => r.i.direction === 'in'),
          },
          {
            title: 'Überfällige Forderungen',
            Icon: Clock3,
            list: rows.filter((r) => r.late && r.i.direction === 'out'),
          },
        ].map(({ title, Icon, list }) => (
          <section key={title}>
            <div className="tools">
              <Icon />
              <small>{title}</small>
            </div>
            <strong>{money(sum(list.map((r) => r.due)))}</strong>
          </section>
        ))}
      </div>
      <div className="segments invoice-tabs">
        {[
          'Posten',
          'Angebote',
          'Artikel',
          'Rechnungsserien',
          'Mahnwesen',
          'Kalkulation',
          'Nummernkreise',
        ].map((k) => (
          <Button key={k} aria-pressed={view === k} onClick={() => viewAs(k)}>
            {k}
          </Button>
        ))}
      </div>
      {view === 'Nummernkreise' ? (
        <Numbers s={s} approve={approve} save={save} />
      ) : view === 'Kalkulation' ? (
        <PricingSettings s={s} approve={approve} save={save} />
      ) : view === 'Angebote' ? (
        <Quotes follow={focus === '!follow'} openJob={openJob} s={s} approve={approve} save={save} />
      ) : view === 'Artikel' ? (
        <Articles s={s} approve={approve} save={save} />
      ) : view === 'Rechnungsserien' ? (
        <InvoicePlans s={s} approve={approve} save={save} />
      ) : view === 'Mahnwesen' ? (
        <Dunning s={s} approve={approve} save={save} />
      ) : (
        <section>
          {!!dueSeries && (
            <Button onClick={() => viewAs('Rechnungsserien')}>
              Fällige Serientermine · {dueSeries}
            </Button>
          )}
          {target && <Button onClick={() => focusOn('')}>Alle Rechnungen anzeigen</Button>}
          <div className="row">
            <h2>Rechnungen und Zahlungen</h2>
            {approve && <Button onClick={() => setup(true)}>Briefpapier</Button>}
            {paper && <Stationery s={s} save={save} close={() => setup(false)} />}
            {add && (
              <Button className="primary" onClick={add}>
                <Plus />
                Posten erfassen
              </Button>
            )}
          </div>
          <div className="tools invoice-search">
            <input
              type="search"
              aria-label="Rechnungen suchen"
              placeholder="Name, Nummer oder Leistung"
              value={query}
              onChange={(e) => {
                focusOn('')
                search(e.target.value)
              }}
            />
            <select
              aria-label="Zahlungsstatus"
              value={filter}
              onChange={(e) => {
                focusOn('')
                set(e.target.value)
              }}
            >
              {paymentFilters.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          {visible.map(({ i }) => (
            <Account
              save={save}
              setup={() => setup(true)}
              key={i.id}
              s={s}
              i={i}
              approve={approve}
              doIt={doIt}
            />
          ))}
          {!visible.length && <p>Keine Rechnungen für diese Auswahl.</p>}
        </section>
      )}
    </>
  )
}
