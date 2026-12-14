import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { sum, today, type State } from '../../packages/core/schema.ts'
import { partnerReport } from '../../packages/reporting/partners.ts'
import { day, money, Button } from '../../packages/ui/index.tsx'
export function Partners({ s, open }: { s: State; open: (id: string) => void }) {
  const [mode, set] = useState('Alle'),
    [search, query] = useState('')
  const report = partnerReport(s)
  const values = report.filter((r) => r.name.toLowerCase().includes(search.toLowerCase().trim()))
  const visible = values.filter(
    (r) =>
      mode === 'Alle' ||
      (mode === 'Überfällig'
        ? r.overdue + r.overduePayable
        : mode === 'Forderungen'
          ? r.receivable
          : r.payable)
  )
  const top = Math.max(1, ...visible.map((r) => Math.max(r.receivable, r.payable)))
  return (
    <section className="stack">
      <div className="row">
        <h2>Geschäftspartner</h2>
        <input
          type="search"
          aria-label="Geschäftspartner suchen"
          placeholder="Name oder Firma"
          value={search}
          onChange={(e) => query(e.target.value)}
        />
      </div>
      <div className="partner-stats">
        {(['Alle', 'Forderungen', 'Verbindlichkeiten', 'Überfällig'] as const).map((label, i) => (
          <button key={label} aria-pressed={mode === label} onClick={() => set(label)}>
            <small>{label}</small>
            <strong>
              {i
                ? money(
                    sum(
                      values.map((r) =>
                        i === 1 ? r.receivable : i === 2 ? r.payable : r.overdue + r.overduePayable
                      )
                    )
                  )
                : values.length}
            </strong>
          </button>
        ))}
      </div>
      <small>
        Offene Beträge nach Teilzahlungen. „Überfällig“ umfasst beide Zahlungsrichtungen. Manuell
        erfasste Namen bleiben von verknüpften Kontakten getrennt.
      </small>
      {!visible.length && <p>Keine Posten für diese Auswahl.</p>}
      {visible.map((r) => (
        <details key={r.key} className="partner">
          <summary>
            <span>
              <b>{r.name}</b>
              <small>
                {r.contactId ? 'Kontakt' : 'Manuell'} · {r.count} offen
                {r.next ? ' · Fällig ab ' + day(r.next) : ''}
              </small>
            </span>
            <span>
              <small>Forderungen</small>
              {money(r.receivable)}
              <i style={{ width: (100 * r.receivable) / top + '%' }} />
            </span>
            <span>
              <small>Verbindlichkeiten</small>
              {money(r.payable)}
              <i style={{ width: (100 * r.payable) / top + '%' }} />
            </span>
            <ChevronRight />
          </summary>
          {r.rows.map(({ i, amount }) => (
            <Button className="listline" key={i.id} onClick={() => open(i.id)}>
              <span>
                {[i.number, i.description].filter(Boolean).join(' · ')}
                <small>
                  {i.direction === 'out' ? 'Forderung' : 'Verbindlichkeit'} · {day(i.due)} ·{' '}
                  {money(i.cents - amount)} bezahlt
                </small>
              </span>
              <b className={amount && i.due < today() ? 'late' : ''}>
                {amount ? money(amount) + ' offen' : 'Bezahlt'}
              </b>
              <ChevronRight />
            </Button>
          ))}
        </details>
      ))}
    </section>
  )
}
