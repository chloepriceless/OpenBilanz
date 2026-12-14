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
