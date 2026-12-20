import { TaxChoice, chosenRate } from './booking-tax.tsx'
import { settings } from '../../packages/tax/ustva.ts'
import { gross } from '../../packages/accounting/split.ts'
import { Recurring } from './series.tsx'
import { Rules, Route } from './rules.tsx'
import { AutoBank } from './auto-bank.tsx'
import { Matches } from './reconcile.tsx'
import { Forecast, Holdings } from './holdings.tsx'
import { LineSummary } from './invoice-lines.tsx'
import { Receivables } from './receivables.tsx'
import { useState } from 'react'
import { valid } from '../../packages/accounting/index.ts'
import { review } from '../../packages/automation/review.ts'
import { BankReview, ReceiptHint } from './pair-review.tsx'
import { DocumentButton } from './preview.tsx'
import { dashboard, cashflow } from '../../packages/reporting/index.ts'
import { Button, day, money } from '../../packages/ui/index.tsx'
import type { State, Action, Row } from '../../packages/core/schema.ts'
import { months } from './months.ts'
import { monthOf } from '../../packages/accounting/seal.ts'
import { pending, validateBank } from '../../packages/accounting/closing.ts'
import { bankComparison } from '../../packages/banking/index.ts'
export function Work({
  openJob,
  focus,
  save,
  s,
  page,
  doIt,
  show,
  approve,
  canDraft,
  month,
  reset,
}: {
  s: State
  save: (a: Action) => Promise<void>
  openJob: (id: string) => void
  focus: string
  page: string
  doIt: (a: Action) => void
  show: (kind: string, row?: Row, document?: string) => void
  canDraft: boolean
  approve: boolean
  month: number
  reset: () => void
}) {
  const [selection, setSelection] = useState<Record<string, string>>({})
  const filterLabel = month > 0 && (
    <Button onClick={reset}>{months[month - 1]} · Alle Monate zeigen</Button>
  )
  const { drafts, rows } = month ? pending(s, month) : { drafts: s.drafts, rows: s.bank }
  const k = dashboard(s)
  const pick = (key: string, ids: string[]) => (
    <select
      aria-label="Buchung zuordnen"
      value={selection[key] || ''}
      onChange={(e) => setSelection({ ...selection, [key]: e.target.value })}
    >
      <option value="">Buchung auswählen</option>
      {ids.map((id) => {
        const b = s.entries.find((x) => x.id === id)!
        return (
          <option value={id} key={id}>
            {day(b.date)} · {b.text} · {money(gross(b))}
          </option>
        )
      })}
    </select>
  )
  const blank = <p>Keine Einträge vorhanden.</p>
  if (page === 'Posteingang') {
    const compare = bankComparison(s.bank)
    return (
      <section>
        <h2>Zur Freigabe · {drafts.length}</h2>
        {filterLabel}
        <p>Erst nach Prüfung werden Vorschläge in diesen Arbeitsbereich übernommen.</p>
        {drafts.map((d) => {
          const v = d.value
          let warning = ''
          const plan = v.type === 'bank' ? compare(v.payload) : []
          const additions = plan.filter((item) => item === 'neu').length
          if (v.type === 'bank') {
            try {
              validateBank(s, v.payload)
              if (additions === 0) warning = 'Alle Bankumsätze bereits vorhanden.'
            } catch (e) {
              warning = e instanceof Error ? e.message : 'Bankumsätze prüfen.'
            }
          }
          if (v.type === 'booking')
            try {
              warning = valid(s, v.payload).join(' · ')
            } catch {
              warning = 'Angaben oder abgeschlossenen Monat prüfen.'
            }
          return (
            <div key={d.id} className="block">
              <small>
                Vorgeschlagen von {d.by}
                {d.series && ' · Buchungsserie'}
              </small>
              {v.type === 'booking' && (
                <>
                  <h3>
                    {v.payload.text} · {money(v.payload.cents)}
                  </h3>
                  <p>
                    {day(v.payload.date)} · Soll {v.payload.debit} an Haben {v.payload.credit}
                    {v.payload.bank && ' · Bankumsatz'}
                  </p>
                  {(v.payload.receiptDate || v.payload.receiptReference) && (
                    <p>
                      {[
                        'Beleg',
                        v.payload.receiptDate && day(v.payload.receiptDate),
                        v.payload.receiptReference,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {v.payload.taxRate !== undefined && !settings(s).small && (
                    <TaxChoice {...v.payload} price={v.payload.cents} fixed={v.payload.taxRate} />
                  )}
                  {v.payload.document && <DocumentButton s={s} id={v.payload.document} />}
                </>
              )}
              {v.type === 'invoice' && (
                <>
                  <h3>
                    {v.payload.customer} · {money(v.payload.cents)}
                  </h3>
                  <p>
                    {v.payload.number && v.payload.number + ' · '}
                    {v.payload.description} ·{' '}
                    {v.payload.direction === 'in' ? 'Verbindlichkeit' : 'Forderung'} ·{' '}
                    {day(v.payload.due)}
                  </p>
                  {v.payload.receipt && <DocumentButton s={s} id={v.payload.receipt} />}
                  {d.slot && (
                    <small>
                      Serientermin {day(d.slot.date)} ·{' '}
                      {s.invoicePlans.find((p) => p.id === d.slot?.plan)?.name}
                    </small>
                  )}
                  {v.payload.lines && <LineSummary lines={v.payload.lines} />}
                </>
              )}
              {v.type === 'rule' && (
                <div>
                  <h3>{v.replace ? 'Regel ändern' : 'Neue Regel'}</h3>
                  {v.replace &&
                    s.rules
                      .filter((r) => r.id === v.replace)
                      .map((r) => (
                        <div key={r.id}>
                          <small>Bisher</small>
                          <Route s={s} r={r} />
                          <small>Vorgeschlagen</small>
                        </div>
                      ))}
                  <Route s={s} r={v.payload} />
                </div>
              )}
              {v.type === 'bank' && (
                <details>
                  <summary>
                    {v.payload.length} Bankumsätze anzeigen ·{' '}
                    {warning
                      ? 'Freigabe gesperrt'
                      : additions + ' neu · ' + (plan.length - additions) + ' übersprungen'}
                  </summary>
                  <p>
                    Gleiche Referenz, Datum, Betrag und Richtung zählen einmal. Ohne Referenz bleibt die
                    Anzahl identischer Zeilen eines Auszugs erhalten. Getrennte Auszüge mit
                    gleichlautenden Zahlungen bitte vor der Freigabe auf Überschneidungen prüfen.
                  </p>
                  {v.payload.map((r, j) => (
                    <p key={j} style={{ overflowWrap: 'anywhere' }}>
                      {day(r.date)} · {r.text} · {money(r.cents * (r.incoming ? 1 : -1))} ·{' '}
                      {r.sourceId ? 'Referenz ' + r.sourceId : 'ohne Referenz'} ·{' '}
                      <b>
                        {plan[j] === 'wiederholt'
                          ? 'gleiche Referenz im Auszug'
                          : plan[j] === 'vorhanden'
                            ? 'bereits vorhanden'
                            : 'neu'}
                      </b>
                    </p>
                  ))}
                </details>
              )}
              {v.type === 'bank' && month > 0 && v.payload.some((r) => monthOf(r.date) !== month) && (
                <p className="note">
                  Die Freigabe gilt für den gesamten Auszug, auch für andere Monate.
                </p>
              )}
              {warning && <p className="note">{warning}</p>}
              {approve && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const taxRate = chosenRate(e.currentTarget)
                    doIt({ type: 'approve', id: d.id, ...(taxRate ? { taxRate } : {}) })
                  }}
                >
                  {v.type === 'booking' &&
                    v.payload.bank &&
                    v.payload.taxRate === undefined &&
                    !settings(s).small && <TaxChoice {...v.payload} price={v.payload.cents} />}
                  <div className="tools">
                    <Button className="primary" type="submit" disabled={v.type === 'bank' && !!warning}>
                      Freigeben
                    </Button>
                    <Button onClick={() => doIt({ type: 'reject', id: d.id })}>Ablehnen</Button>
                  </div>
                </form>
              )}
            </div>
          )
        })}
        {!drafts.length && blank}
      </section>
    )
  }
  if (page === 'Bank') {
    const results = review(s).bank.filter((r) => !month || +r.date.slice(5, 7) === month)
    const byId = new Map(results.map((r) => [r.id, r]))
    return (
      <section>
        <div className="row">
          <h2>Bank · Konto 1800</h2>
          {canDraft && <Button onClick={() => show('Bankimport')}>Importieren</Button>}
        </div>
        <p>Kontosaldo aus dem Journal {money(k.cash)}</p>
        {filterLabel}
        {canDraft && <BankReview key={s.revision} s={s} rows={results} doIt={doIt} />}
        {approve && <AutoBank s={s} month={month} doIt={doIt} />}
        <Matches s={s} rows={results} approve={approve} doIt={doIt} />
        {rows.map((r) => {
          const matched = r.entry ? s.entries.find((e) => e.id === r.entry) : undefined
          const info = byId.get(r.id)
          const ids = info?.candidates ?? []
          return (
            <div className="block" key={r.id}>
              <div className="row">
                <b>{r.text}</b>
                <b>{money(r.cents * (r.incoming ? 1 : -1))}</b>
              </div>
              {r.sourceId && <small style={{ overflowWrap: 'anywhere' }}>Referenz {r.sourceId}</small>}
              <small>
                {day(r.date)} ·{' '}
                {r.entry
                  ? 'Zugeordnet · ' + matched?.text
                  : info?.pending
                    ? 'Entwurf im Posteingang'
                    : info?.entry
                      ? 'Eindeutiger Treffer'
                      : ids.length
                        ? 'Manuell prüfen'
                        : info?.proposal
                          ? 'Konto ' +
                            info.proposal.account +
                            ' · ' +
                            (info.proposal.rule
                              ? 'Regel greift'
                              : info.proposal.history + ' frühere Buchungen')
                          : 'Offen'}
              </small>
              {info?.receipt && (
                <div className="tools">
                  <DocumentButton s={s} id={info.receipt.document} />
                  <ReceiptHint receipt={info.receipt} />
                  {canDraft && (
                    <Button onClick={() => show('Buchung', r, info.receipt!.document)}>
                      Mit Beleg vorbereiten
                    </Button>
                  )}
                </div>
              )}
              {info?.ambiguous && !info.pending && (
                <small>Mehrere mögliche Zuordnungen. Beleg manuell auswählen.</small>
              )}
              {approve && matched && !matched.bank && !s.closed.includes(monthOf(r.date)) && (
                <details>
                  <summary>Zuordnung korrigieren</summary>
                  <p>Die Buchung bleibt erhalten. Der Umsatz wird wieder zur Prüfung angezeigt.</p>
                  <Button onClick={() => doIt({ type: 'undoMatch', id: r.id, entry: matched.id })}>
                    Bankzuordnung lösen
                  </Button>
                </details>
              )}
              {!r.entry && !info?.pending && (
                <div className="tools">
                  {!!ids.length && approve && (
                    <>
                      {pick(r.id, ids)}
                      <Button
                        disabled={!selection[r.id]}
                        onClick={() => doIt({ type: 'match', id: r.id, entry: selection[r.id] })}
                      >
                        Verknüpfen
                      </Button>
                    </>
                  )}
                  {canDraft && !s.closed.includes(monthOf(r.date)) && (
                    <Button onClick={() => show('Buchung', r)}>Buchung vorschlagen</Button>
                  )}
                </div>
              )}
            </div>
          )
        })}
        {!rows.length && blank}
      </section>
    )
  }
  if (page === 'Rechnungen')
    return (
      <Receivables
        openJob={openJob}
        key={focus}
        focus={focus}
        save={save}
        s={s}
        doIt={doIt}
        approve={approve}
        add={canDraft ? () => show('Rechnung') : undefined}
      />
    )
  if (page === 'Automationen')
    return (
      <>
        <Rules s={s} canDraft={canDraft} approve={approve} save={save} doIt={doIt} />
        <Recurring s={s} save={save} approve={approve} />
      </>
    )
  if (page === 'Verzeichnis') return <Holdings s={s} canEdit={approve} add={() => show('Position')} />
  if (page === 'Auswertungen')
    return (
      <>
        <section>
          <h2>Liquidität</h2>
          <p>Bankguthaben plus alle offenen Forderungen abzüglich Verbindlichkeiten</p>
          <strong>{money(k.forecast)}</strong>
          <p>Die Monatswerte lassen Stornopaare auf beiden Seiten aus.</p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Monat</th>
                  <th>Eingänge</th>
                  <th>Ausgänge</th>
                  <th>Netto</th>
                </tr>
              </thead>
              <tbody>
                {cashflow(s).map((x) => (
                  <tr key={x.month}>
                    <td>{months[x.month - 1]}</td>
                    <td>{money(x.incoming)}</td>
                    <td>{money(x.outgoing)}</td>
                    <td>{money(x.incoming - x.outgoing)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <Forecast s={s} />
      </>
    )
  return (
    <section>
      <h2>Änderungen</h2>
      {s.log
        .slice()
        .reverse()
        .map((l) => (
          <div key={l.revision} className="block">
            <b>
              {l.action} · {l.by}
            </b>
            <small>
              {new Date(l.at).toLocaleString('de-DE')} · {l.ref}
            </small>
          </div>
        ))}
      {!s.log.length && blank}
    </section>
  )
}
