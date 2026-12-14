import { MailDraft } from './mail.tsx'
import { QuoteProgress } from './sales.tsx'
import { quoteInfo } from '../../packages/invoices/sales.ts'
import { QuoteEditor } from './document-drafts.ts'
import { useState, useContext } from 'react'
import { Button, day, money, download } from '../../packages/ui/index.tsx'
import { type State } from '../../packages/core/schema.ts'
import { totals } from '../../packages/invoices/ledger.ts'
import type { Quote } from '../../packages/invoices/quotes.ts'
import { Stationery, errorText } from './letters.tsx'
import { LineSummary } from './invoice-lines.tsx'
import type { Save } from './forms.tsx'

type Props = { s: State; save: Save }
export function Quotes({
  follow,
  s,
  approve,
  save,
  openJob,
}: Props & { follow: boolean; approve: boolean; openJob: (id: string) => void }) {
  const show = useContext(QuoteEditor)
  const [paper, setup] = useState(false),
    [error, warn] = useState(''),
    [filter, limit] = useState(follow ? 'Nachfassen' : 'Alle'),
    [query, search] = useState('')
  const rows = s.quotes
    .filter((q) => {
      const i = quoteInfo(s, q)
      return (
        filter === 'Alle' ||
        (filter === 'Nachfassen' ? i.due : filter === 'Abgelaufen' ? i.expired : i.status === filter)
      )
    })
    .filter((q) =>
      [q.number, q.customer, q.description].join(' ').toLowerCase().includes(query.trim().toLowerCase())
    )
    .reverse()
  async function pdf(q: Quote) {
    warn('')
    try {
      const bytes = await (await import('../../packages/invoices/pdf.ts')).quotePDF(q, s)
      download(
        bytes.slice(),
        'Angebot-' + q.number.replace(/[^a-zA-Z0-9._-]/g, '-') + '.pdf',
        'application/pdf'
      )
    } catch (e) {
      warn(errorText(e))
    }
  }
  return (
    <section className="stack">
      <div className="row">
        <h2>Angebote</h2>
        {approve && (
          <div className="tools">
            <Button onClick={() => setup(true)}>Briefpapier</Button>
            <Button className="primary" onClick={() => show({})}>
              Angebot erstellen
            </Button>
          </div>
        )}
      </div>
      <small>
        Warenkorb, Artikel und Arbeitszeit kombinieren. Erst eine freigegebene Rechnung erzeugt eine
        Forderung.
      </small>
      {paper && <Stationery s={s} save={save} close={() => setup(false)} />}
      {!!s.quotes.length && (
        <div className="tools">
          <select aria-label="Angebote filtern" value={filter} onChange={(e) => limit(e.target.value)}>
            {[
              'Alle',
              'Nachfassen',
              'Offen',
              'Versendet',
              'Angenommen',
              'Abgelehnt',
              'Abgelaufen',
              'Auftrag',
              'Rechnung',
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            type="search"
            aria-label="Angebote suchen"
            placeholder="Kunde, Nummer oder Betreff"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!rows.length && <p>Keine passenden Angebote.</p>}
      {rows.map((q) => (
        <div key={q.id} className="block">
          <div className="row">
            <b>
              {q.number} · {q.customer}
            </b>
            <b>{money(totals(q.lines)!.gross)}</b>
          </div>
          <p>
            {q.description} · {day(q.date)} · gültig bis {day(q.validUntil)}
          </p>
          <QuoteProgress q={q} s={s} approve={approve} save={save} />
          <LineSummary lines={q.lines} />
          <div className="tools">
            {q.paper || s.stationery ? (
              <Button onClick={() => pdf(q)}>Angebots-PDF laden</Button>
            ) : (
              <small>Für den PDF-Download Briefpapier einrichten.</small>
            )}
            {approve && (q.paper || s.stationery) && (
              <MailDraft
                title={'Angebot ' + q.number}
                company={s.company}
                email={s.contacts.find((c) => c.id === q.contactId)?.email}
                make={async () => (await import('../../packages/invoices/pdf.ts')).quotePDF(q, s)}
              />
            )}
            {approve && <Button onClick={() => show({ source: q })}>Als neues Angebot kopieren</Button>}
            {s.jobs.some((j) => j.quoteId === q.id) ? (
              <Button onClick={() => openJob(q.id)}>Auftrag öffnen</Button>
            ) : q.invoice ? (
              <span className="badge">
                {s.drafts.some((d) => d.id === q.invoice) ? 'In Prüfung' : 'In Rechnung übernommen'}
              </span>
            ) : (
              approve &&
              quoteInfo(s, q).status !== 'Abgelehnt' && (
                <>
                  <Button onClick={() => openJob(q.id)}>Als Auftrag übernehmen</Button>
                  <Button onClick={() => show({ source: q, convert: true })}>
                    In Rechnung übernehmen
                  </Button>
                </>
              )
            )}
          </div>
        </div>
      ))}
    </section>
  )
}
