import { Plus, Trash2 } from 'lucide-react'
import { cents, invoiceLine } from '../../packages/core/schema.ts'
import { totals, type Line } from '../../packages/invoices/ledger.ts'
import { Button, money } from '../../packages/ui/index.tsx'
export const newLine = () => ({ text: '', quantity: '1', unit: '', rate: '' })
type Input = ReturnType<typeof newLine>
export function parseLines(lines: Input[]) {
  if (!lines.length) return null
  try {
    const items = lines.map((r) =>
      invoiceLine.parse({
        text: r.text,
        quantity: Number(r.quantity),
        unitCents: cents(r.unit),
        rate: r.rate === '' ? NaN : Number(r.rate),
      })
    )
    const result = totals(items)
    return result ? { ...result, items } : null
  } catch {
    return null
  }
}
export function LineEditor({ lines, change }: { lines: Input[]; change: (v: Input[]) => void }) {
  const result = parseLines(lines)
  return (
    <>
      <Button aria-pressed={!!lines.length} onClick={() => change(lines.length ? [] : [newLine()])}>
        {lines.length ? 'Zum Gesamtbetrag wechseln' : 'Einzelpositionen erfassen'}
      </Button>
      {lines.map((r, i) => {
        function field(key: keyof Input, title: string) {
          return (
            <label>
              {title}
              <input
                required
                value={r[key]}
                inputMode={key === 'text' ? 'text' : 'decimal'}
                onChange={(e) =>
                  change(lines.map((x, j) => (i === j ? { ...x, [key]: e.target.value } : x)))
                }
              />
            </label>
          )
        }
        return (
          <div key={i} className="line-editor">
            <div className="row">
              <b>Position {i + 1}</b>
              <Button
                aria-label={'Position ' + (i + 1) + ' entfernen'}
                onClick={() => change(lines.filter((_, j) => i !== j))}
              >
                <Trash2 />
              </Button>
            </div>
            {field('text', 'Bezeichnung')}
            <div className="line-inputs">
              {field('quantity', 'Menge')}
              {field('unit', 'Einzelpreis netto (€)')}
              {field('rate', 'USt (%)')}
            </div>
          </div>
        )
      })}
      {!!lines.length && (
        <>
          <Button disabled={lines.length >= 100} onClick={() => change([...lines, newLine()])}>
            <Plus />
            Position hinzufügen
          </Button>
          {result ? (
            <div aria-live="polite">
              <small>
                Netto {money(result.net)} · USt {money(result.tax)}
              </small>
              <strong>{money(result.gross)}</strong>
            </div>
          ) : (
            <small>Ganze Mengen, Nettopreise in EUR und Steuersätze in ganzen Prozent eingeben.</small>
          )}
        </>
      )}
    </>
  )
}
export function LineSummary({ lines }: { lines: Line[] }) {
  return (
    <details>
      <summary>
        {lines.length} {lines.length === 1 ? 'Position' : 'Positionen'} anzeigen
      </summary>
      {lines.map((l, i) => (
        <div className="listline" key={i}>
          <span>
            {l.text}
            <small>
              {l.quantity} × {money(l.unitCents)} · {l.rate} % USt
            </small>
          </span>
          <b>{money(l.unitCents * l.quantity)} netto</b>
        </div>
      ))}
      <small>
        Netto {money(totals(lines)!.net)} · USt {money(totals(lines)!.tax)}
      </small>
    </details>
  )
}
