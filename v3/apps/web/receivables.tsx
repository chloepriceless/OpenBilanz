import { useState } from 'react'
import { Plus, ArrowDownLeft, ArrowUpRight, Clock3 } from 'lucide-react'
import { sum, today, type State, type Action } from '../../packages/core/schema.ts'
import { availablePayments, directionFits, remaining, reminder } from '../../packages/invoices/index.ts'
import { payments, type Invoice } from '../../packages/invoices/ledger.ts'
import { Button, money, day, download } from '../../packages/ui/index.tsx'
import { Stationery, PrintInvoice } from './letters.tsx'
import type { Save } from './forms.tsx'
import { InvoiceExport } from './invoice.tsx'
import { LineSummary } from './invoice-lines.tsx'

type Props = { save: Save; s: State; approve: boolean; doIt: (a: Action) => void }
function Account({ s, i, approve, doIt, save, setup }: { i: Invoice; setup: () => void } & Props) {
  const [entry, pick] = useState('')
  const last = payments(i).at(-1)
  const due = remaining(s, i),
    late = !!due && i.due < today()
  const options = availablePayments(s)
    .filter((e) => directionFits(e, i) && e.cents <= due)
    .sort((a, b) => Number(b.cents === due) - Number(a.cents === due) || b.date.localeCompare(a.date))
  const selected = options.find((e) => e.id === entry)
  const partial = selected && selected.cents < due
  const status = !due ? 'Bezahlt' : due < i.cents ? 'Teilbezahlt' : 'Offen'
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
      {i.lines && <LineSummary lines={i.lines} />}
      {!!i.priorPaid && <small>Bis zum Vorjahr bezahlt · {money(i.priorPaid)}</small>}
      {payments(i).map((key) => {
        const e = s.entries.find((x) => x.id === key)!
        return (
          <small key={key}>
            Zahlung · {day(e.date)} · {e.text} · {money(e.cents)}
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
                      {money(e.cents)} · {day(e.date)} · {e.text}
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
              {selected && <p>Danach offen · {money(due - selected.cents)}</p>}
            </>
          )}
        </details>
      )}
      {i.direction === 'out' && (
        <PrintInvoice s={s} i={i} save={save} approve={approve} setup={setup} />
      )}
      {i.direction === 'out' && approve && !last && !i.priorPaid && (
        <InvoiceExport
          key={JSON.stringify([i.number, s.letters.length, s.stationery?.address])}
          s={s}
          i={i}
        />
      )}
      {i.direction === 'out' && late && (
        <details>
          <summary>Zahlungserinnerung {i.reminded && ' · Vermerkt am ' + day(i.reminded)}</summary>
          <pre>{reminder(s, i)}</pre>
          <div className="tools">
            <Button onClick={() => download(reminder(s, i), 'Erinnerung.txt', 'text/plain')}>
              Text herunterladen
            </Button>
            {approve && (
              <Button onClick={() => doIt({ type: 'remind', id: i.id })}>Als erinnert markieren</Button>
            )}
          </div>
        </details>
      )}
    </div>
  )
}
export function Receivables({ save, s, approve, doIt, add }: Props & { add?: () => void }) {
  const [paper, setup] = useState(false)
  const [filter, set] = useState('Offen'),
    [query, search] = useState('')
  const rows = s.invoices.map((i) => ({ i, due: remaining(s, i), late: !i.paidBy && i.due < today() }))
  const visible = rows
    .filter(
      ({ i, due, late }) =>
        (filter === 'Alle' ||
          (filter === 'Überfällig'
            ? late
            : filter === 'Teilbezahlt'
              ? due && due < i.cents
              : filter === 'Bezahlt'
                ? !due
                : due)) &&
        [i.customer, i.number, i.description].join(' ').toLowerCase().includes(query.toLowerCase())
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
      <section>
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
            onChange={(e) => search(e.target.value)}
          />
          <select aria-label="Zahlungsstatus" value={filter} onChange={(e) => set(e.target.value)}>
            {['Offen', 'Teilbezahlt', 'Überfällig', 'Bezahlt', 'Alle'].map((x) => (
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
    </>
  )
}
