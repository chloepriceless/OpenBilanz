import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { Button, day, money } from '../../packages/ui/index.tsx'
import type { Action, State } from '../../packages/core/schema.ts'
import type { reconciliation } from '../../packages/banking/index.ts'

export function Matches({
  s,
  rows,
  doIt,
  approve,
}: {
  s: State
  rows: ReturnType<typeof reconciliation>
  doIt: (a: Action) => void
  approve: boolean
}) {
  const [exclude, set] = useState<string[]>([])
  const pairs = rows.flatMap((r) => (r.entry ? [{ id: r.id, entry: r.entry }] : []))
  if (!pairs.length) return null
  const selected = pairs.filter((r) => !exclude.includes(r.id))
  return (
    <details className="match-box">
      <summary>
        <ArrowLeftRight />
        {pairs.length} {pairs.length === 1 ? 'eindeutiger Treffer' : 'eindeutige Treffer'} · Abgleich
        prüfen
      </summary>
      <p>
        Datum, Betrag und Richtung passen zu genau einer freien Buchung und einem Umsatz. Prüfe die
        Texte vor dem Verknüpfen. Es entstehen keine neuen Buchungen.
      </p>
      {pairs.map(({ id, entry }) => {
        const r = s.bank.find((x) => x.id === id)!,
          e = s.entries.find((x) => x.id === entry)!
        return (
          <label key={id} className="check">
            <input
              type="checkbox"
              disabled={!approve}
              checked={!exclude.includes(id)}
              onChange={(x) =>
                set(x.target.checked ? exclude.filter((k) => k !== id) : [...exclude, id])
              }
            />
            <span>
              {r.text}
              <small>
                Journal · {e.text} · {day(e.date)}
              </small>
            </span>
            <b>{money(r.cents * (r.incoming ? 1 : -1))}</b>
          </label>
        )
      })}
      {approve && (
        <Button
          disabled={!selected.length || selected.length > 2000}
          className="primary"
          onClick={() => doIt({ type: 'reconcile', rows: selected })}
        >
          Auswahl verknüpfen ({selected.length})
        </Button>
      )}
    </details>
  )
}
