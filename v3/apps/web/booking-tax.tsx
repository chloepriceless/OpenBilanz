import { useState } from 'react'
import { Button, money } from '../../packages/ui/index.tsx'
import legacy from '../../packages/fachlogik/index.cjs'
import { bankAccount, rates, splitBooking } from '../../packages/accounting/split.ts'
import { cents, type Booking } from '../../packages/core/schema.ts'
import { accounts } from '../../packages/accounting/index.ts'

export function AccountHelp({
  choose,
  expert,
}: {
  choose: (field: string, value: string) => void
  expert: boolean
}) {
  const [query, search] = useState('')
  const [limit, show] = useState(10)
  const { treffer, gesamt } = legacy.glossary.suche(accounts, query, limit)
  return (
    <details>
      <summary>SKR04-Konten und Buchungshilfe</summary>
      <label>
        Konto oder Stichwort
        <input
          type="search"
          value={query}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
          onChange={(e) => {
            search(e.target.value)
            show(10)
          }}
        />
      </label>
      <small>
        {gesamt} {query.trim() ? 'Treffer' : 'Konten mit Erklärung'} · Suche in Nummer, Name und
        Erklärung
      </small>
      {treffer.map((k) => (
        <div className="block" key={k.nr}>
          <b>
            {k.nr} · {k.name}
          </b>
          <p>{legacy.glossary.erklaerung(k.nr)}</p>
          {k.nr !== '9000' &&
            (expert ? (
              <div className="tools">
                <Button onClick={() => choose('debit', k.nr)}>Als Soll</Button>
                <Button onClick={() => choose('credit', k.nr)}>Als Haben</Button>
              </div>
            ) : (
              k.nr !== '1800' && <Button onClick={() => choose('counter', k.nr)}>Als Gegenkonto</Button>
            ))}
        </div>
      ))}
      {gesamt > limit && <Button onClick={() => show(limit + 20)}>Weitere Konten anzeigen</Button>}
    </details>
  )
}

export function chosenRate(form: HTMLFormElement) {
  const value = new FormData(form).get('taxRate')
  return value === '7' ? 7 : value === '19' ? 19 : value === '0' ? 0 : undefined
}

type Amount = Pick<Booking, 'debit' | 'credit'> & { price: string | number }
export function TaxChoice({ debit, credit, price, fixed }: Amount & { fixed?: Booking['taxRate'] }) {
  const incoming = bankAccount(debit)
  const options = rates({ debit, credit })
  const [choice, set] = useState(incoming ? (credit === '4000' ? '' : String(options[0] ?? 0)) : '0')
  const rate = fixed ?? (choice === '19' ? 19 : choice === '7' ? 7 : 0)
  if (!options.length) return null
  let amount = 0
  try {
    amount = typeof price === 'number' ? price : cents(price)
  } catch {
    /* Eingabe noch unvollständig */
  }
  const split =
    amount && rate && options.includes(rate)
      ? splitBooking({ debit, credit, cents: amount, date: '', text: '', taxRate: rate }, false)
      : undefined
  return (
    <>
      {fixed === undefined && (
        <label>
          Steuer im Bruttobetrag
          <select name="taxRate" required value={choice} onChange={(e) => set(e.target.value)}>
            {incoming && credit === '4000' && <option value="">Bitte Steuersatz prüfen</option>}
            <option value="0">Ohne Aufteilung</option>
            {options.map((r) => (
              <option key={r} value={r}>
                {incoming ? 'Umsatzsteuer' : 'Abziehbare Vorsteuer'} {r} %
              </option>
            ))}
          </select>
        </label>
      )}
      {incoming && credit === '4000' && (
        <small>
          OpenBilanz zählt 4000 wie 4400 zu 19 %. Für 7 % das Gegenkonto 4300 wählen. Bereits gebuchte
          Forderungen über 1200 ausgleichen.
        </small>
      )}
      {incoming && !rate && (fixed === 0 || choice === '0') && (
        <p className="note">
          Der ganze Betrag zählt als Nettoerlös. Die Umsatzsteuer muss separat gebucht sein.
        </p>
      )}
      {!incoming && fixed === undefined && (
        <small>Vorsteuer nur bei bestehendem Abzugsrecht und passendem Beleg auswählen.</small>
      )}
      {split && (
        <p className="note">
          Netto {money(split.base.cents)} · {incoming ? 'USt' : 'Vorsteuer'} {rate} % ·{' '}
          {money(split.tax?.cents ?? 0)}
          {split.tax && ' auf ' + (incoming ? split.tax.credit : split.tax.debit)}
        </p>
      )}
    </>
  )
}
