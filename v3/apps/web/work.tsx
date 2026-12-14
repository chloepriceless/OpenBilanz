import { Recurring } from './series.tsx'
import { suggestion } from '../../packages/documents/suggestions.ts'
import { Matches } from './reconcile.tsx'
import { Forecast, Holdings } from './holdings.tsx'
import { LineSummary } from './invoice-lines.tsx'
import { Receivables } from './receivables.tsx'
import { useState } from 'react'
import { missing, valid } from '../../packages/accounting/index.ts'
import { bankSuggestions } from '../../packages/automation/index.ts'
import { dashboard, cashflow } from '../../packages/reporting/index.ts'
import { Button, day, download, money } from '../../packages/ui/index.tsx'
import type { State, Action, Row } from '../../packages/core/schema.ts'
import { months } from './months.ts'
import { monthOf } from '../../packages/accounting/seal.ts'
import { pending } from '../../packages/accounting/closing.ts'
export function Work({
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
            {day(b.date)} · {b.text} · {money(b.cents)}
          </option>
        )
      })}
    </select>
  )
  const blank = <p>Keine Einträge vorhanden.</p>
  if (page === 'Posteingang')
    return (
      <section>
        <h2>Zur Freigabe · {drafts.length}</h2>
        {filterLabel}
        <p>Erst nach Prüfung werden Vorschläge in diesen Arbeitsbereich übernommen.</p>
        {drafts.map((d) => {
          const v = d.value
          let warning = ''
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
                  </p>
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
                  {v.payload.lines && <LineSummary lines={v.payload.lines} />}
                </>
              )}
              {v.type === 'rule' && (
                <p>
                  Regel „{v.payload.contains}“ bis {money(v.payload.maxCents)} auf {v.payload.account}
                </p>
              )}
              {v.type === 'bank' && (
                <details>
                  <summary>{v.payload.length} Bankumsätze anzeigen</summary>
                  <p>
                    Identische Referenzen oder gleiche Umsätze ohne Referenz werden nur einmal
                    übernommen.
                  </p>
                  {v.payload.map((r, j) => (
                    <p key={j}>
                      {day(r.date)} · {r.text} · {money(r.cents * (r.incoming ? 1 : -1))}
                    </p>
                  ))}
                </details>
              )}
              {warning && <p className="note">{warning}</p>}
              {approve && (
                <div className="tools">
                  <Button className="primary" onClick={() => doIt({ type: 'approve', id: d.id })}>
                    Freigeben
                  </Button>
                  <Button onClick={() => doIt({ type: 'reject', id: d.id })}>Ablehnen</Button>
                </div>
              )}
            </div>
          )
        })}
        {!drafts.length && blank}
      </section>
    )
  if (page === 'Bank') {
    const results = bankSuggestions(s).filter((r) => !month || +r.date.slice(5, 7) === month)
    const byId = new Map(results.map((r) => [r.id, r]))
    return (
      <section>
        <div className="row">
          <h2>Bank · Konto 1800</h2>
          {canDraft && <Button onClick={() => show('Bankimport')}>Importieren</Button>}
        </div>
        <p>Kontosaldo aus dem Journal {money(k.cash)}</p>
        {filterLabel}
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
                  {canDraft && <Button onClick={() => show('Buchung', r)}>Buchung vorschlagen</Button>}
                </div>
              )}
            </div>
          )
        })}
        {!rows.length && blank}
      </section>
    )
  }
  if (page === 'Belege')
    return (
      <section>
        <div className="row">
          <h2>Belegarchiv</h2>
          {approve && <Button onClick={() => show('Beleg')}>Hochladen</Button>}
        </div>
        {s.documents.map((d) => {
          const hint = suggestion(s, d)
          const match = s.entries.find((e) => e.id === hint.entry)
          return (
            <div className="block" key={d.id}>
              <div className="row">
                <h3>{d.name}</h3>
                {hint.used && <span className="pill">Zugeordnet oder im Entwurf</span>}
              </div>
              {(hint.amount || hint.date || hint.account) && (
                <div className="tools receipt-hints">
                  {hint.amount && <b>{money(hint.amount)}</b>}
                  {hint.date && <span>{day(hint.date)}</span>}
                  {hint.account && (
                    <span>
                      Regel „{hint.rule}“ · Konto {hint.account}
                    </span>
                  )}
                </div>
              )}
              {hint.ambiguous && <p>Mehrere Werte erkannt. Bitte den Beleg prüfen.</p>}
              {hint.foreign && <p>Andere Währung erkannt. EUR-Betrag manuell prüfen.</p>}
              {!hint.used && match && approve && (
                <div className="month-volume">
                  <div>
                    <small>Passend nach Datum und Betrag</small>
                    <b>{match.text}</b>
                  </div>
                  <Button onClick={() => doIt({ type: 'link', document: d.id, id: match.id })}>
                    Mit Treffer verknüpfen
                  </Button>
                </div>
              )}
              <small>SHA-256 · {d.hash}</small>
              {d.text && (
                <details>
                  <summary>Erkannter Text</summary>
                  <pre>{d.text}</pre>
                </details>
              )}
              <div className="tools">
                <Button
                  onClick={() =>
                    download(
                      Uint8Array.from(atob(d.base64), (c) => c.charCodeAt(0)),
                      d.name,
                      d.mime
                    )
                  }
                >
                  Datei laden
                </Button>
                {approve && (
                  <>
                    {pick(
                      d.id,
                      s.entries
                        .filter((e) => missing(e) && (!d.cents || d.cents === e.cents))
                        .map((e) => e.id)
                    )}
                    <Button
                      disabled={!selection[d.id]}
                      onClick={() => doIt({ type: 'link', document: d.id, id: selection[d.id] })}
                    >
                      Zuordnen
                    </Button>
                  </>
                )}
                {canDraft && (
                  <Button onClick={() => show('Buchung', undefined, d.id)}>
                    {hint.used
                      ? 'Weitere Buchung'
                      : hint.amount || hint.date
                        ? 'Vorschlag prüfen'
                        : 'Neue Buchung'}
                  </Button>
                )}
              </div>
            </div>
          )
        })}
        {!s.documents.length && blank}
      </section>
    )
  if (page === 'Rechnungen')
    return (
      <Receivables
        s={s}
        doIt={doIt}
        approve={approve}
        add={canDraft ? () => show('Rechnung') : undefined}
      />
    )
  if (page === 'Automationen')
    return (
      <>
        {' '}
        <Recurring s={s} save={save} approve={approve} />
        <section>
          <div className="row">
            <h2>Kontierungsregeln</h2>
            {canDraft && <Button onClick={() => show('Regel')}>Regel erstellen</Button>}
          </div>
          <p>
            Die erste passende Regel schlägt ein Gegenkonto vor. Ohne Regel vergleicht OpenBilanz den
            Verwendungszweck und die Zahlungsrichtung mit früheren Buchungen dieser Firma. Das Konto
            muss an mindestens zwei Tagen übereinstimmen. Jeder Vorschlag bleibt bearbeitbar.
          </p>
          {s.rules.map((r) => (
            <div className="block" key={r.id}>
              Enthält <b>{r.contains}</b> · bis {money(r.maxCents)} → Konto {r.account}
            </div>
          ))}
          {!s.rules.length && blank}
        </section>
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
