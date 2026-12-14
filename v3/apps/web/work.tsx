import { Forecast, Holdings } from './holdings.tsx'
import { InvoiceExport } from './invoice.tsx'
import { useState } from 'react'
import { balance, missing, valid } from '../../packages/accounting/index.ts'
import { suggest } from '../../packages/automation/index.ts'
import { candidates } from '../../packages/banking/index.ts'
import { open, reminder } from '../../packages/invoices/index.ts'
import { estimate, deadlines } from '../../packages/tax/index.ts'
import { dashboard, cashflow } from '../../packages/reporting/index.ts'
import { Button, day, download, money } from '../../packages/ui/index.tsx'
import type { State, Action, Row } from '../../packages/core/schema.ts'
import { months } from './months.ts'
import { comparison } from '../../packages/database/migration.ts'
export function Work({
  s,
  page,
  doIt,
  show,
  approve,
  owner,
}: {
  s: State
  page: string
  doIt: (a: Action) => void
  show: (kind: string, row?: Row, document?: string) => void
  approve: boolean
  owner: boolean
}) {
  const [selection, setSelection] = useState<Record<string, string>>({})
  const [month, setMonth] = useState(new Date().getMonth() + 1)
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
        <h2>Zur Freigabe · {s.drafts.length}</h2>
        <p>Erst nach Prüfung werden Vorschläge in diesen Arbeitsbereich übernommen.</p>
        {s.drafts.map((d) => {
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
              <small>Vorgeschlagen von {d.by}</small>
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
                    {v.payload.description} ·{' '}
                    {v.payload.direction === 'in' ? 'Verbindlichkeit' : 'Forderung'} ·{' '}
                    {day(v.payload.due)}
                  </p>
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
        {!s.drafts.length && blank}
      </section>
    )
  if (page === 'Bank')
    return (
      <section>
        <div className="row">
          <h2>Bank · Konto 1800</h2>
          <Button onClick={() => show('Bankimport')}>Importieren</Button>
        </div>
        <p>Kontosaldo aus dem Journal {money(k.cash)}</p>
        {s.bank.map((r) => {
          const ids = candidates(s, r).map((e) => e.id)
          return (
            <div className="block" key={r.id}>
              <div className="row">
                <b>{r.text}</b>
                <b>{money(r.cents * (r.incoming ? 1 : -1))}</b>
              </div>
              <small>
                {day(r.date)} · {r.entry ? 'Zugeordnet' : suggest(s, r).rule ? 'Regel greift' : 'Offen'}
              </small>
              {!r.entry && (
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
                  <Button onClick={() => show('Buchung', r)}>Buchung vorschlagen</Button>
                </div>
              )}
            </div>
          )
        })}
        {!s.bank.length && blank}
      </section>
    )
  if (page === 'Belege')
    return (
      <section>
        <div className="row">
          <h2>Belegarchiv</h2>
          <Button onClick={() => show('Beleg')}>Hochladen</Button>
        </div>
        {s.documents.map((d) => (
          <div className="block" key={d.id}>
            <h3>{d.name}</h3>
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
              <Button onClick={() => show('Buchung', undefined, d.id)}>Neue Buchung</Button>
            </div>
          </div>
        ))}
        {!s.documents.length && blank}
      </section>
    )
  if (page === 'Rechnungen')
    return (
      <section>
        <div className="row">
          <h2>Offene Posten</h2>
          <Button onClick={() => show('Rechnung')}>Posten erfassen</Button>
        </div>
        {open(s).map((i) => (
          <div className="block" key={i.id}>
            <div className="row">
              <b>{i.customer}</b>
              <b>{money(i.cents)}</b>
            </div>
            <p>
              {i.description} · {i.direction === 'out' ? 'Forderung' : 'Verbindlichkeit'} · {day(i.due)}{' '}
              {i.overdue ? ' · Überfällig' : ''}
            </p>
            {approve && !!i.candidates.length && (
              <div className="tools">
                {pick(i.id, i.candidates)}
                <Button
                  disabled={!selection[i.id]}
                  onClick={() => doIt({ type: 'payment', id: i.id, entry: selection[i.id] })}
                >
                  Zahlung zuordnen
                </Button>
              </div>
            )}
            {i.direction === 'out' && approve && <InvoiceExport s={s} i={i} />}
            {i.direction === 'out' && i.overdue && (
              <details>
                <summary>
                  Zahlungserinnerung {i.reminded && ' · Vermerkt am ' + day(i.reminded)}
                </summary>
                <pre>{reminder(s, i)}</pre>
                <Button onClick={() => download(reminder(s, i), 'Erinnerung.txt', 'text/plain')}>
                  Text herunterladen
                </Button>
                {approve && (
                  <Button onClick={() => doIt({ type: 'remind', id: i.id })}>
                    Als erinnert markieren
                  </Button>
                )}
              </details>
            )}
          </div>
        ))}
        {!k.open && blank}
        <h3>Bezahlt</h3>
        {s.invoices
          .filter((i) => i.paidBy)
          .map((i) => (
            <p key={i.id}>
              {i.customer} · {money(i.cents)}
            </p>
          ))}
      </section>
    )
  if (page === 'Automationen')
    return (
      <section>
        <div className="row">
          <h2>Kontierungsregeln</h2>
          <Button onClick={() => show('Regel')}>Regel erstellen</Button>
        </div>
        <p>Die erste passende Regel schlägt ein Gegenkonto vor.</p>
        {s.rules.map((r) => (
          <div className="block" key={r.id}>
            Enthält <b>{r.contains}</b> · bis {money(r.maxCents)} → Konto {r.account}
          </div>
        ))}
        {!s.rules.length && blank}
      </section>
    )
  if (page === 'Verzeichnis') return <Holdings s={s} canEdit={approve} add={() => show('Position')} />
  if (page === 'Auswertungen')
    return (
      <>
        <section>
          <h2>Liquidität</h2>
          <p>Bankguthaben plus alle offenen Forderungen abzüglich Verbindlichkeiten</p>
          <strong>{money(k.forecast)}</strong>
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
  if (page === 'Abschluss') {
    const b = balance(s),
      tax = estimate(s),
      diff = comparison(s),
      closed = s.closed.includes(month)
    return (
      <>
        <section>
          <h2>Vorläufige Journalbilanz</h2>
          {diff && (
            <p className="note">
              Importierte Aktiva {money(diff.previous * 100)} ·{' '}
              {diff.equal ? 'Summen stimmen überein' : 'Abweichung zum importierten Stand prüfen'}
            </p>
          )}
          {k.unknown.length > 0 && <p role="alert">Ohne Zuordnung · {k.unknown.join(', ')}</p>}
          {Object.entries({
            Aktiva: b.bilanz.summeAktiva,
            Passiva: b.bilanz.summePassiva,
            Differenz: b.bilanz.differenz,
            Ergebnis: b.guv.jahresergebnis,
          }).map(([name, value]) => (
            <div className="listline" key={name}>
              <span>{name}</span>
              <b>{money(value * 100)}</b>
            </div>
          ))}
          <details>
            <summary>Steuermodell · unverbindliche Vorschau</summary>
            <p>
              Vereinfachte Berechnung mit Standardannahmen des bisherigen Rechenkerns und dem
              Journalergebnis. Individuelle Anpassungen sind nicht berücksichtigt.
            </p>
            <p>
              KSt {money(tax.kst.betrag * 100)} · Soli {money(tax.kst.soli * 100)} · GewSt{' '}
              {money(tax.gewst.betrag * 100)}
            </p>
          </details>
        </section>
        <section>
          <h2>Monat prüfen</h2>
          <p>Die interne Monatssperre verhindert neue Buchungen. Sie ersetzt keine Festschreibung.</p>
          <div className="tools">
            <select
              aria-label="Abschlussmonat"
              value={month}
              onChange={(e) => setMonth(+e.target.value)}
            >
              {months.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <Button
              disabled={closed ? !owner : !approve}
              onClick={() => doIt({ type: closed ? 'reopenMonth' : 'closeMonth', month })}
            >
              {closed ? 'Wieder öffnen' : 'Monat sperren'}
            </Button>
          </div>
        </section>
        <section>
          <h2>Fristen</h2>
          {deadlines(s).map((f, i) => (
            <p key={i}>
              {day(f.frist)} · {f.titel}
            </p>
          ))}
        </section>
      </>
    )
  }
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
