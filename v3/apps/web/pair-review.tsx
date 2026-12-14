import { useState } from 'react'
import { Paperclip, ScanLine } from 'lucide-react'
import { Button, day, money } from '../../packages/ui/index.tsx'
import type { State, Action } from '../../packages/core/schema.ts'
import type { review } from '../../packages/automation/review.ts'
import { DocumentButton } from './preview.tsx'

type Results = ReturnType<typeof review>
type Props = { s: State; doIt: (a: Action) => void }
type Pair = { document: string; text: string; date: string; cents: number; detail: string }
function Review<T extends Pair>({
  s,
  rows,
  title,
  detail,
  action,
  submit,
}: {
  s: State
  rows: T[]
  title: string
  detail: string
  action: string
  submit: (rows: T[]) => void
}) {
  const [selected, choose] = useState<string[]>([])
  if (!rows.length) return null
  const chosen = rows.filter((r) => selected.includes(r.document))
  return (
    <details className="match-box pair-review">
      <summary>
        <ScanLine />
        {title} · {rows.length}
      </summary>
      <p>{detail}</p>
      <div className="tools">
        <Button onClick={() => choose(rows.slice(0, 100).map((r) => r.document))}>
          {rows.length > 100 ? 'Erste 100 auswählen' : 'Alle auswählen'}
        </Button>
        <Button disabled={!chosen.length} onClick={() => choose([])}>
          Auswahl leeren
        </Button>
      </div>
      {rows.map((r) => (
        <div key={r.document} className="review-item">
          <label className="check">
            <input
              type="checkbox"
              checked={selected.includes(r.document)}
              onChange={(e) =>
                choose(
                  e.target.checked
                    ? [...selected, r.document]
                    : selected.filter((d) => d !== r.document)
                )
              }
            />
            <span>
              <b>{r.text}</b>
              <small>
                {day(r.date)} · {r.detail}
              </small>
            </span>
            <b>{money(r.cents)}</b>
          </label>
          <DocumentButton s={s} id={r.document} />
        </div>
      ))}
      <div className="row">
        <small>{money(chosen.reduce((t, r) => t + r.cents, 0))} ausgewählt · maximal 100</small>
        <Button
          className="primary"
          disabled={!chosen.length || chosen.length > 100}
          onClick={() => submit(chosen)}
        >
          {action} ({chosen.length})
        </Button>
      </div>
    </details>
  )
}
export function BankReview({ s, rows, doIt }: Props & { rows: Results['bank'] }) {
  const pairs = rows.flatMap((r) =>
    r.receipt?.reference && r.proposal
      ? [
          {
            bank: r.id,
            document: r.receipt.document,
            account: r.proposal.account,
            date: r.date,
            cents: r.cents,
            text: r.text,
            detail:
              'Nr. ' +
              r.receipt.reference +
              ' · Soll ' +
              r.proposal.debit +
              ' an Haben ' +
              r.proposal.credit +
              ' · ' +
              (r.proposal.rule
                ? 'Regel „' + r.proposal.rule + '“'
                : r.proposal.history + ' frühere Buchungen'),
          },
        ]
      : []
  )
  return (
    <Review
      s={s}
      rows={pairs}
      title="Bankentwürfe mit Beleg"
      detail="Betrag und Rechnungsnummer passen zu genau einem Beleg. Prüfe Konten und Originale. Die Auswahl landet zur Freigabe im Posteingang."
      action="Entwürfe vorbereiten"
      submit={(chosen) =>
        doIt({
          type: 'prepareBank',
          rows: chosen.map(({ bank, document, account }) => ({ bank, document, account })),
        })
      }
    />
  )
}
export function ProofReview({ s, rows, doIt }: Props & { rows: Results['proofs'] }) {
  const entries = new Map(s.entries.map((e) => [e.id, e]))
  const pairs = rows.map((r) => {
    const e = entries.get(r.entry)!
    return { ...r, text: e.text, detail: 'Soll ' + e.debit + ' an Haben ' + e.credit }
  })
  return (
    <Review
      s={s}
      rows={pairs}
      title="Belege zum Journal zuordnen"
      detail="Datum und Betrag stimmen jeweils mit genau einer Buchung überein. Vergleiche die Originale vor dem Zuordnen. Die Auswahl ergänzt nur die Nachweise."
      action="Belege zuordnen"
      submit={(chosen) =>
        doIt({ type: 'linkProofs', rows: chosen.map(({ entry, document }) => ({ entry, document })) })
      }
    />
  )
}
export function ReceiptHint({ receipt }: { receipt: NonNullable<Results['bank'][number]['receipt']> }) {
  return (
    <small>
      <Paperclip />{' '}
      {receipt.reference
        ? 'Nr. ' +
          receipt.reference +
          ' · Betrag stimmt · ' +
          (receipt.days ? receipt.days + ' Tage nach Belegdatum' : 'gleicher Tag')
        : 'Nur Datum und Betrag stimmen überein. Bitte manuell prüfen.'}
    </small>
  )
}
