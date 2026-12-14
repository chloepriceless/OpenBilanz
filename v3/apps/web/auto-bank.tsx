import { Button } from '../../packages/ui/index.tsx'
import type { State, Action } from '../../packages/core/schema.ts'
import { automatic } from '../../packages/automation/auto.ts'
export function AutoBank({ s, month, doIt }: { s: State; month: number; doIt: (a: Action) => void }) {
  const { matches, drafts } = automatic(s, month)
  if (!matches.length && !drafts.length) return null
  return (
    <details className="match-box">
      <summary>
        Automatischer Abgleich · {matches.length} Zuordnungen · {drafts.length} Entwürfe
      </summary>
      <p>
        Verknüpft eindeutige Umsätze mit gleichem Betrag, Datum, Text und gleicher Richtung. Belege mit
        passender Rechnungsnummer, Betrag und Kontierungsregel werden nur als Entwurf vorgeschlagen.
      </p>
      {[...matches.map((r) => r.id), ...drafts.map((r) => r.bank)].map((id) => (
        <p key={id}>
          {s.bank.find((r) => r.id === id)?.text} ·{' '}
          {matches.some((m) => m.id === id) ? 'Verknüpfen' : 'Entwurf'}
        </p>
      ))}
      <Button onClick={() => doIt({ type: 'autoReconcile', month, revision: s.revision })}>
        Gezeigte Treffer verarbeiten
      </Button>
    </details>
  )
}
