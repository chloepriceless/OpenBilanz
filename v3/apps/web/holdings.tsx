import legacy from '../../packages/fachlogik/index.cjs'
import { useState } from 'react'
import { Button, day, money } from '../../packages/ui/index.tsx'
import type { State } from '../../packages/core/schema.ts'
import { annualInterest, planning, valuations } from '../../packages/reporting/plan.ts'
import { today } from '../../packages/core/schema.ts'
export function Holdings({ s, add, canEdit }: { s: State; add: () => void; canEdit: boolean }) {
  const value = valuations(s)
  return (
    <>
      <section>
        <div className="row">
          <h2>Vermögen & Verträge</h2>
          {canEdit && <Button onClick={add}>Position hinzufügen</Button>}
        </div>
        <div className="listline">
          <span>Depot, Beteiligungen, Immobilien & Devisen</span>
          <b>{money(value.current)}</b>
        </div>
        <div className="listline">
          <span>Wertänderung gegenüber der Anschaffung</span>
          <b>{money(value.delta)}</b>
        </div>
        <div className="listline">
          <span>Darlehensvolumen</span>
          <b>{money(value.loans)}</b>
        </div>
        <p>
          Eigene Angaben in EUR ohne Journalwirkung. Fehlt der aktuelle Wert, wird der Anschaffungspreis
          verwendet.
        </p>
      </section>
      <Currency />
      <section>
        <h2>Einzelpositionen</h2>
        {!s.items.length && <p>Noch keine Positionen erfasst.</p>}
        {s.items.map((i) => (
          <div className="block row" key={i.id}>
            <span>
              {i.kind} · {i.name}
              <small>
                {day(i.date)} {i.end && ' bis ' + day(i.end)} · {i.notes}
              </small>
              {i.kind === 'Darlehen' && (
                <small>Jahreszinsen bei konstantem Betrag · {money(annualInterest(i))}</small>
              )}
              {i.current !== undefined && <small>Wertänderung · {money(i.current - i.cents)}</small>}
            </span>
            <b>
              {money(i.current ?? i.cents)}
              {i.monthly && ' / Monat'}
            </b>
          </div>
        ))}
      </section>
    </>
  )
}
export function Forecast({ s }: { s: State }) {
  const date = today().startsWith(String(s.year)) ? today() : s.year + '-12-31'
  return (
    <section>
      <h2>Sechsmonatsplanung</h2>
      <p>
        Ausgehend vom gesamten gebuchten Bankbestand. Überfällige Posten zählen im ersten Monat.
        Monatliche Verträge werden im Start- und Endmonat voll angesetzt. Doppelerfassung mit offenen
        Rechnungen prüfen.
      </p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Monat</th>
              <th>Forderungen</th>
              <th>Verbindlichkeiten</th>
              <th>Verträge</th>
              <th>Planbestand</th>
            </tr>
          </thead>
          <tbody>
            {planning(s, date).map((r) => (
              <tr key={r.month}>
                <td>{r.month}</td>
                <td>{money(r.income)}</td>
                <td>{money(r.expense)}</td>
                <td>{money(r.recurring)}</td>
                <td>{money(r.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// Die Vorschau arbeitet wie V2 nur mit Eingaben und ändert weder Verzeichnis noch Journal.
function Currency() {
  const [values, set] = useState({ amount: '', rate: '', book: '', side: 'vermoegen', months: '12' })
  const field = (name: keyof typeof values) => ({
    value: values[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      set({ ...values, [name]: event.target.value }),
  })
  const input = legacy.fx.eingabe(values.amount, values.rate, values.book)
  const result =
    input &&
    legacy.fx.stichtagsbewertung({
      ...input,
      art: values.side === 'schulden' ? 'schulden' : 'vermoegen',
      restlaufzeitMonate: Number(values.months),
    })
  return (
    <section>
      <details>
        <summary>Währungsrechner · Stichtagsbewertung</summary>
        <p>
          Vergleiche den Buchwert einer Forderung oder Verbindlichkeit mit ihrem Wert am
          Abschlussstichtag. Die Vorschau ändert das Journal nicht.
        </p>
        <div className="pair">
          <label>
            Posten
            <select {...field('side')}>
              <option value="vermoegen">Forderung</option>
              <option value="schulden">Verbindlichkeit</option>
            </select>
          </label>
          <label>
            Restlaufzeit
            <select {...field('months')}>
              <option value="12">Bis einschließlich ein Jahr</option>
              <option value="13">Über ein Jahr</option>
            </select>
          </label>
          <label>
            Betrag in Fremdwährung
            <input inputMode="decimal" placeholder="1.000,00" {...field('amount')} />
          </label>
          <label>
            Kurs in EUR je Einheit am Stichtag
            <input inputMode="decimal" placeholder="0,9245" {...field('rate')} />
          </label>
          <label>
            Buchwert in EUR
            <input inputMode="decimal" placeholder="900,00" {...field('book')} />
          </label>
        </div>
        <div role="status">
          {result ? (
            <>
              <div className="listline">
                Stichtagswert <b>{money(Math.round(result.stichtagswertEur * 100))}</b>
              </div>
              <div className="listline">
                Wertänderung <b>{money(Math.round(result.delta * 100))}</b>
              </div>
              <div className="listline">
                GuV-Wirkung <b>{money(Math.round(result.guvWirkung * 100))}</b>
              </div>
              <p>{result.begruendung}</p>
            </>
          ) : (
            <p>
              Gib positive Beträge mit höchstens zwei Nachkommastellen und einen positiven Kurs ein.
            </p>
          )}
        </div>
        <small>
          Vereinfachte Berechnung nach{' '}
          <a
            href="https://www.gesetze-im-internet.de/hgb/__256a.html"
            target="_blank"
            rel="noopener noreferrer"
          >
            § 256a HGB
          </a>
          . Für langfristige Posten den ursprünglichen Eurobetrag als Buchwert ansetzen. Frühere
          Wertänderungen und Sonderfälle gesondert prüfen.
        </small>
      </details>
    </section>
  )
}
