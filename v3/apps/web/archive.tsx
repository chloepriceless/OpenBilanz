import { ReceiptText } from './receipt-text.tsx'
import { displayEntries } from '../../packages/documents/links.ts'
import { gross } from '../../packages/accounting/split.ts'
import { IncomingInvoice, ReceiptInbox } from './intake.tsx'
import { Preview } from './preview.tsx'
import { ProofReview, ReceiptHint } from './pair-review.tsx'
import { review } from '../../packages/automation/review.ts'
import { useMemo, useRef, useState, useEffect } from 'react'
import { FileText, Image as ImageIcon, Upload, ChevronRight } from 'lucide-react'
import { Button, day, money } from '../../packages/ui/index.tsx'
import type { State, Action, Entry } from '../../packages/core/schema.ts'
import { missing } from '../../packages/accounting/index.ts'
import { catalog, findDocuments, suggestion } from '../../packages/documents/suggestions.ts'
type Props = {
  save: import('./forms.tsx').Save
  intake?: import('../../packages/vault/intake.ts').Intake
  s: State
  approve: boolean
  canDraft: boolean
  show: (kind: string, row?: State['bank'][number], doc?: string) => void
  doIt: (a: Action) => void
  inspect: (e: Entry) => void
  month?: number
  focus?: string
  target?: Entry
  cancel: () => void
}
function Receipt({
  s,
  approve,
  show,
  doIt,
  canDraft,
  save,
  inspect,
  target,
  d,
  entries,
  state,
  index,
  bank,
}: Props &
  ReturnType<typeof catalog>[number] & {
    index: ReturnType<typeof review>['documents']
    bank?: ReturnType<typeof review>['bank'][number]
  }) {
  const hint = suggestion(s, d, index)
  const match = s.entries.find((e) => e.id === hint.entry)
  const [selection, choose] = useState('')
  const available = displayEntries(s).filter((e) => missing(e) && (!d.cents || d.cents === gross(e)))
  return (
    <section className="stack receipt">
      <div>
        <div className="row">
          <h2>{d.name}</h2>
          <span className="pill">{state}</span>
        </div>
        <div className="tools receipt-hints">
          {hint.reference && <span>Rechnungsnr. {hint.reference}</span>}
          {hint.amount && <b>{money(hint.amount)}</b>}
          {hint.date && <span>{day(hint.date)}</span>}
          {hint.account && (
            <span>
              Regel „{hint.rule}“ · Konto {hint.account}
            </span>
          )}
        </div>
        {hint.ambiguous && <p>Mehrere Werte erkannt. Bitte den Beleg prüfen.</p>}
        {hint.foreign && <p>Andere Währung erkannt. EUR-Betrag manuell prüfen.</p>}
      </div>
      {!target && bank?.receipt && (
        <div className="note">
          <b>
            Bank · {bank.text} · {money(bank.cents)}
          </b>
          <ReceiptHint receipt={bank.receipt} />
          {canDraft && (
            <Button onClick={() => show('Buchung', bank, d.id)}>Mit Bankumsatz vorbereiten</Button>
          )}
        </div>
      )}
      {d.source && (
        <small>
          {[
            d.source.via,
            d.source.filename !== d.name && d.source.filename,
            d.source.paperlessId && '#' + d.source.paperlessId,
            d.source.sender,
            d.source.subject,
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      )}
      <Preview d={d} />
      {canDraft && !target && (
        <IncomingInvoice key={d.id + '-' + (d.verifiedTexts?.length ?? 0)} s={s} d={d} save={save} />
      )}
      {entries.map((e) => (
        <button key={e.id} className="listline" onClick={() => inspect(e)}>
          <FileText />
          <span>
            {e.text}
            <small>
              {day(e.date)} · {money(gross(e))}
            </small>
          </span>
          <ChevronRight />
        </button>
      ))}
      {target && approve && (
        <div className="note">
          <b>
            {target.text} · {day(target.date)} · {money(gross(target))}
          </b>
          {hint.used && <p>Dieser Beleg ist bereits in Verwendung. Wähle einen offenen Beleg aus.</p>}
          {hint.amount && hint.amount !== gross(target) && (
            <p>Der Belegbetrag weicht von der Buchung ab. Bitte prüfen.</p>
          )}
          <Button
            disabled={hint.used}
            onClick={() => doIt({ type: 'link', document: d.id, id: target.id })}
          >
            Mit ausgewählter Buchung verknüpfen
          </Button>
        </div>
      )}
      {!target && !hint.used && match && approve && (
        <div className="note">
          <b>Treffer nach Datum und Betrag</b>
          <p>
            {match.text} · {day(match.date)} · {money(gross(match))}
          </p>
          <Button
            onClick={() => doIt({ type: 'linkProofs', rows: [{ document: d.id, entry: match.id }] })}
          >
            Mit Treffer verknüpfen
          </Button>
        </div>
      )}
      {!target && canDraft && (
        <Button className="primary" onClick={() => show('Buchung', undefined, d.id)}>
          {hint.used
            ? 'Weitere Buchung'
            : hint.amount || hint.date
              ? 'Vorschlag prüfen'
              : 'Neue Buchung'}
        </Button>
      )}
      {!target && approve && (
        <details>
          <summary>Manuell zuordnen</summary>
          <label>
            Offene Buchung
            <select value={selection} onChange={(e) => choose(e.target.value)}>
              <option value="">Buchung auswählen</option>
              {available.map((e) => (
                <option key={e.id} value={e.id}>
                  {day(e.date)} · {e.text} · {money(gross(e))}
                </option>
              ))}
            </select>
          </label>
          <Button
            disabled={!available.some((e) => e.id === selection)}
            onClick={() => doIt({ type: 'link', document: d.id, id: selection })}
          >
            Zuordnen
          </Button>
        </details>
      )}
      <ReceiptText s={s} doc={d} approve={approve} save={save} />
      <details>
        <summary>Dateiinformationen</summary>
        <small>
          {d.mime} · SHA-256 · {d.hash}
        </small>
      </details>
    </section>
  )
}

export function Archive(props: Props) {
  const { s, show, approve, focus } = props
  const [search, query] = useState(''),
    [state, filter] = useState(''),
    [format, restrict] = useState(''),
    [selected, select] = useState(focus)
  useEffect(() => {
    if (focus) {
      select(focus)
      query('')
      filter('')
      restrict('')
    }
  }, [focus])
  const rows = useMemo(() => catalog(s), [s])
  const matches = useMemo(() => review(s), [s])
  const results = findDocuments(rows, search, state, format)
  const visible = new Set(results.map((r) => r.d.id))
  const current = results.find((r) => r.d.id === selected) ?? results[0]
  const detail = useRef<HTMLDivElement>(null)
  return (
    <div className="stack">
      <section>
        <div className="row">
          <h2>Belegarchiv</h2>
          {approve && (
            <Button className="primary" onClick={() => show('Beleg')}>
              <Upload />
              Hochladen
            </Button>
          )}
        </div>
        {props.target && (
          <div className="row note">
            <span>
              Beleg auswählen für{' '}
              <b>
                {props.target.text} · {money(gross(props.target))}
              </b>
            </span>
            <Button onClick={props.cancel}>Auswahl aufheben</Button>
          </div>
        )}
        <div className="tools archive-filters">
          {['', 'Offen', 'Im Entwurf', 'Zugeordnet'].map((x) => (
            <Button
              aria-roledescription="Filter"
              key={x}
              aria-pressed={x === state}
              onClick={() => filter(x)}
            >
              {x || 'Alle'} · {rows.filter((r) => !x || r.state === x).length}
            </Button>
          ))}
        </div>
        <div className="tools">
          <input
            type="search"
            aria-label="Belege durchsuchen"
            placeholder="Dateiname, Text, Betrag oder Buchung"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
          <select aria-label="Dateityp" value={format} onChange={(e) => restrict(e.target.value)}>
            <option value="">Alle Dateitypen</option>
            <option value="application/pdf">PDF</option>
            <option value="image/jpeg">JPEG</option>
            <option value="application/xml">XML</option>
            <option value="image/png">PNG</option>
          </select>
        </div>
      </section>
      {approve && !props.target && <ReceiptInbox s={s} save={props.save} intake={props.intake} />}
      {approve && !props.target && (
        <ProofReview
          key={JSON.stringify([s.revision, props.month, search, state, format])}
          s={s}
          rows={matches.proofs.filter(
            (p) => (!props.month || +p.date.slice(5, 7) === props.month) && visible.has(p.document)
          )}
          doIt={props.doIt}
        />
      )}
      {current ? (
        <div className="receipt-grid">
          <section className="file-list">
            <h2>
              {results.length} {results.length === 1 ? 'Datei' : 'Dateien'}
            </h2>
            {results.map(({ d, state, date, amount }) => (
              <button
                key={d.id}
                aria-pressed={current.d.id === d.id}
                className="listline"
                onClick={() => {
                  select(d.id)
                  if (matchMedia('(max-width:740px)').matches)
                    detail.current?.scrollIntoView({ block: 'start' })
                }}
              >
                <span className="ico">
                  {d.mime === 'application/pdf' || d.mime === 'application/xml' ? (
                    <FileText />
                  ) : (
                    <ImageIcon />
                  )}
                </span>
                <span>
                  <b>{d.name}</b>
                  <small>
                    {state}
                    {date ? ' · ' + day(date) : ''}
                  </small>
                </span>
                {amount && <b>{money(amount)}</b>}
              </button>
            ))}
          </section>
          <div ref={detail}>
            <Receipt
              index={matches.documents}
              bank={matches.bank.find((r) => r.receipt?.document === current.d.id)}
              key={current.d.id}
              {...props}
              {...current}
            />
          </div>
        </div>
      ) : (
        <section>
          <h2>{rows.length ? 'Keine passenden Belege' : 'Noch keine Belege'}</h2>
          <p>
            {rows.length
              ? 'Prüfe Suchbegriff, Dateityp und Status.'
              : 'PDF, PNG und JPEG lassen sich gemeinsam hochladen und lokal auslesen.'}
          </p>
        </section>
      )}
    </div>
  )
}
