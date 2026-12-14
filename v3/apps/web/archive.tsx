import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FileText,
  Image as ImageIcon,
  Download,
  Upload,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { Button, day, download, money } from '../../packages/ui/index.tsx'
import type { State, Action, Entry } from '../../packages/core/schema.ts'
import { missing } from '../../packages/accounting/index.ts'
import { catalog, findDocuments, suggestion } from '../../packages/documents/suggestions.ts'
type Doc = State['documents'][number]
type Props = {
  s: State
  approve: boolean
  canDraft: boolean
  show: (kind: string, row?: undefined, doc?: string) => void
  doIt: (a: Action) => void
  inspect: (e: Entry) => void
  focus?: string
  target?: Entry
  cancel: () => void
}
const bytes = (d: Doc) => Uint8Array.from(atob(d.base64), (c) => c.charCodeAt(0))
function Preview({ d }: { d: Doc }) {
  const ref = useRef<HTMLDivElement>(null)
  const [page, turn] = useState(1),
    [pages, total] = useState(1),
    [zoom, scale] = useState(1),
    [error, fail] = useState(false)
  const pdf = d.mime === 'application/pdf'
  useEffect(() => {
    if (!pdf) return
    let active = true
    const el = ref.current
    el?.replaceChildren()
    import('../../packages/documents/pdf.ts')
      .then((m) => m.renderPage(bytes(d), page))
      .then((result) => {
        if (active) {
          el?.replaceChildren(result.canvas)
          total(result.pages)
        }
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [page, d, pdf])
  return (
    <div>
      <div className="row">
        <div className="tools">
          {pages > 1 && (
            <>
              <Button aria-label="Vorige Seite" disabled={page === 1} onClick={() => turn(page - 1)}>
                <ChevronLeft />
              </Button>
              <small>
                {page} / {pages}
              </small>
              <Button
                aria-label="Nächste Seite"
                disabled={page === pages}
                onClick={() => turn(page + 1)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
          <Button aria-label="Verkleinern" disabled={zoom === 1} onClick={() => scale(zoom - 0.5)}>
            <ZoomOut />
          </Button>
          <Button aria-label="Vergrößern" disabled={zoom === 3} onClick={() => scale(zoom + 0.5)}>
            <ZoomIn />
          </Button>
        </div>
        <Button onClick={() => download(bytes(d), d.name, d.mime)}>
          <Download />
          Datei laden
        </Button>
      </div>
      {error ? (
        <p>Vorschau nicht verfügbar. Du kannst die Originaldatei herunterladen.</p>
      ) : (
        <div className="preview-file" aria-label="Belegvorschau">
          <div style={{ width: zoom * 100 + '%' }} ref={ref}>
            {!pdf && (
              <img
                alt={d.name}
                onError={() => fail(true)}
                src={'data:' + d.mime + ';base64,' + d.base64}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
function Receipt({
  s,
  approve,
  show,
  doIt,
  canDraft,
  inspect,
  target,
  d,
  entries,
  state,
}: Props & ReturnType<typeof catalog>[number]) {
  const hint = suggestion(s, d)
  const match = s.entries.find((e) => e.id === hint.entry)
  const [selection, choose] = useState('')
  const available = s.entries.filter((e) => missing(e) && (!d.cents || d.cents === e.cents))
  return (
    <section className="stack receipt">
      <div>
        <div className="row">
          <h2>{d.name}</h2>
          <span className="pill">{state}</span>
        </div>
        <div className="tools receipt-hints">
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
      <Preview d={d} />
      {entries.map((e) => (
        <button key={e.id} className="listline" onClick={() => inspect(e)}>
          <FileText />
          <span>
            {e.text}
            <small>
              {day(e.date)} · {money(e.cents)}
            </small>
          </span>
          <ChevronRight />
        </button>
      ))}
      {target && approve && (
        <div className="note">
          <b>
            {target.text} · {day(target.date)} · {money(target.cents)}
          </b>
          {hint.used && <p>Dieser Beleg ist bereits in Verwendung. Wähle einen offenen Beleg aus.</p>}
          {hint.amount && hint.amount !== target.cents && (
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
            {match.text} · {day(match.date)} · {money(match.cents)}
          </p>
          <Button onClick={() => doIt({ type: 'link', document: d.id, id: match.id })}>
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
                  {day(e.date)} · {e.text} · {money(e.cents)}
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
      {d.text && (
        <details>
          <summary>Erkannter Text</summary>
          <pre>{d.text}</pre>
        </details>
      )}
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
  const rows = useMemo(() => catalog(s), [s])
  const results = findDocuments(rows, search, state, format)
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
                {props.target.text} · {money(props.target.cents)}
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
            <option value="image/png">PNG</option>
          </select>
        </div>
      </section>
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
                  {d.mime === 'application/pdf' ? <FileText /> : <ImageIcon />}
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
            <Receipt key={current.d.id} {...props} {...current} />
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
