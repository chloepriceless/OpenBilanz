import { gross } from '../../packages/accounting/split.ts'
import { useState } from 'react'
import { Undo2 } from 'lucide-react'
import { today, type Entry, type State, type Action } from '../../packages/core/schema.ts'
import { reversalLinks, monthOf, period, sourceRow } from '../../packages/accounting/seal.ts'
import { reversalBlock } from '../../packages/accounting/closing.ts'
import { Button, day, money } from '../../packages/ui/index.tsx'
export function EntryDetails({
  s,
  entry,
  approve,
  inspect,
  archive,
  save,
}: {
  s: State
  entry: Entry
  approve: boolean
  inspect: (e: Entry) => void
  archive: () => void
  save: (a: Action) => Promise<void>
}) {
  const links = reversalLinks(s)
  const original = links.get(entry.id)
  const paired = s.entries.find((e) => e.id === original || links.get(e.id) === entry.id)
  const related = entry.split
    ? s.entries.find((e) => e.taxOf === entry.id)
    : entry.taxOf
      ? s.entries.find((e) => e.id === entry.taxOf)
      : undefined
  const month = monthOf(entry.date)
  const source = sourceRow(s)(entry)
  const receiptDate = entry.receiptDate ? day(entry.receiptDate) : source?.belegdatum
  const reference = entry.receiptReference ?? source?.belegreferenz
  const sealed = s.seals.some((x) => x.month === month)
  const available = Array.from({ length: 12 }, (_, i) => i + 1).find(
    (m) => m >= month && !s.closed.includes(m)
  )
  const block =
    reversalBlock(s, entry) || (!available ? 'Kein offener Folgemonat im Geschäftsjahr.' : '')
  const first = available === month ? entry.date : available ? period(s.year, available) + '-01' : ''
  const now = today()
  const [date, setDate] = useState(
    now.startsWith(s.year + '-') && now >= first && !s.closed.includes(monthOf(now)) ? now : first
  )
  const [reason, setReason] = useState(''),
    [error, setError] = useState('')
  const closed = s.closed.includes(monthOf(date))
  return (
    <>
      <h3>{entry.text}</h3>
      <strong>{money(entry.cents)}</strong>
      <p>
        {day(entry.date)} · Soll {entry.debit} an Haben {entry.credit}
      </p>
      <small>
        {sealed
          ? 'Festgeschrieben'
          : s.closed.includes(month)
            ? 'Monat gesperrt'
            : entry.locked
              ? 'Gesperrter Eintrag'
              : 'Gebucht'}
      </small>
      {(receiptDate || reference) && (
        <p>{['Beleg', receiptDate, reference].filter(Boolean).join(' · ')}</p>
      )}
      {related && (
        <Button onClick={() => inspect(related)}>
          {entry.split ? 'Steueranteil' : 'Nettobuchung'} · {money(related.cents)} · Gesamt{' '}
          {money(gross(entry.split ? entry : related))}
        </Button>
      )}
      {paired && (
        <Button onClick={() => inspect(paired)}>
          {original ? 'Original' : 'Gegenbuchung'} · {day(paired.date)} · {paired.text}
        </Button>
      )}
      {!original && !entry.taxOf && (
        <>
          <p>
            {entry.proof || s.documents.find((d) => d.id === entry.document)?.name || 'Beleg fehlt'}
          </p>
          <Button onClick={archive}>Zum Belegarchiv</Button>
        </>
      )}
      {approve &&
        !paired &&
        (block ? (
          <p className="note">{block}</p>
        ) : (
          <details>
            <summary>Buchung stornieren</summary>
            <div className="stack">
              <p>
                Das Original bleibt erhalten.{' '}
                {entry.split
                  ? 'Netto und Steuer werden gemeinsam storniert.'
                  : 'Die Gegenbuchung tauscht Soll und Haben.'}{' '}
                Gesamtbetrag {money(gross(entry))}.
              </p>
              <label>
                Stornodatum
                <input
                  type="date"
                  min={first}
                  max={s.year + '-12-31'}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label>
                Stornogrund
                <input value={reason} maxLength={180} onChange={(e) => setReason(e.target.value)} />
              </label>
              {entry.bank && (
                <p>
                  Der Bankumsatz wird für eine neue Zuordnung freigegeben. Die ursprüngliche Buchung
                  bleibt nachvollziehbar.
                </p>
              )}
              {closed && <p role="alert">Bitte einen offenen Monat auswählen.</p>}
              {error && <p role="alert">{error}</p>}
              <Button
                disabled={!reason.trim() || closed || date < first || !date.startsWith(s.year + '-')}
                onClick={() =>
                  save({ type: 'reverseEntry', id: entry.id, date, reason }).catch((e) =>
                    setError(e.message)
                  )
                }
              >
                <Undo2 />
                Gegenbuchung erstellen
              </Button>
            </div>
          </details>
        ))}
    </>
  )
}
