import { MailDraft } from './mail.tsx'
import { QuoteProgress } from './sales.tsx'
import { quoteInfo, nextNumber } from '../../packages/invoices/sales.ts'
import { useState } from 'react'
import { Button, Panel, day, money, download } from '../../packages/ui/index.tsx'
import { cents, quote, check, today, type State } from '../../packages/core/schema.ts'
import { plusDays } from '../../packages/automation/calendar.ts'
import { totals } from '../../packages/invoices/ledger.ts'
import type { Quote } from '../../packages/invoices/quotes.ts'
import { Address, Stationery, readForm, errorText } from './letters.tsx'
import { LineEditor, LineSummary, inputLine, parseLines, type Input } from './invoice-lines.tsx'
import type { Save } from './forms.tsx'

type Props = { s: State; save: Save }
type Edit = { source?: Quote; convert?: boolean }

function Editor({ s, save, edit, close }: { edit: Edit; close: () => void } & Props) {
  const { source, convert } = edit
  const [lines, change] = useState<Input[]>(
    () =>
      source?.lines.map((l, i) => ({
        ...inputLine(l),
        cost: source.costs?.[i] != null ? String(source.costs[i]! / 100).replace('.', ',') : undefined,
      })) ?? []
  )
  const [cart, show] = useState(false),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const [contact, select] = useState(source?.contactId ?? '')
  const available = s.contacts.filter((c) => !c.archived && c.kind !== 'Lieferant')
  const c = available.find((x) => x.id === contact)
  const [edited, revise] = useState<Partial<Quote['address']>>({})
  const initial =
    contact === source?.contactId || (!contact && !source?.contactId) ? source?.address : c?.address
  const destination = { street: '', zip: '', city: '', ...initial, ...edited }
  const date = today().startsWith(s.year + '-') ? today() : s.year + '-01-01'
  return (
    <Panel page title={convert ? 'Rechnung aus Angebot' : 'Angebot erstellen'} onClose={close}>
      <form
        onChange={(e) => {
          const el = e.target
          if (el instanceof HTMLInputElement && ['street', 'zip', 'city'].includes(el.name))
            revise({ ...edited, [el.name]: el.value })
        }}
        onSubmit={async (e) => {
          e.preventDefault()
          if (cart || busy) return
          const f = readForm(e.currentTarget)
          wait(true)
          warn('')
          try {
            const result = parseLines(lines, c?.discount, true, s.business?.small)
            check(result, 'Bitte alle Positionen ausfüllen und Platzhalter ersetzen.')
            if (convert && source)
              await save({ type: 'convertQuote', id: source.id, due: f.due, lines: result.items })
            else
              await save({
                type: 'quote',
                payload: quote.parse({
                  costs: lines.some((l) => l.cost)
                    ? lines.map((l) =>
                        l.cost?.trim()
                          ? /^0([,.]00?)?$/.test(l.cost.trim())
                            ? 0
                            : cents(l.cost)
                          : null
                      )
                    : undefined,
                  contactId: c?.id,
                  customer: c?.name ?? f.customer,
                  number: f.number,
                  date: f.date,
                  validUntil: f.until,
                  address: { street: f.street, zip: f.zip, city: f.city },
                  description: f.description,
                  lines: result.items,
                }),
              })
            close()
          } catch (e) {
            warn(errorText(e))
          } finally {
            wait(false)
          }
        }}
      >
        <div className="document-fields">
          {convert && source ? (
            <>
              <b>
                {source.number} · {source.customer} · {source.description}
              </b>
              <small>
                Arbeitszeit und Material anpassen. Das gespeicherte Angebot bleibt unverändert.
              </small>
              <label>
                Fällig am
                <input
                  type="date"
                  name="due"
                  required
                  min={source.date}
                  defaultValue={plusDays(date < source.date ? source.date : date, 14)}
                />
              </label>
            </>
          ) : (
            <>
              <label>
                Angebotsnummer
                <input name="number" maxLength={60} required defaultValue={nextNumber(s, 'quote')} />
              </label>
              <div className="pair">
                <label>
                  Angebotsdatum
                  <input type="date" name="date" required defaultValue={date} />
                </label>
                <label>
                  Gültig bis
                  <input type="date" name="until" required defaultValue={plusDays(date, 30)} />
                </label>
              </div>
              {!!available.length && (
                <label>
                  Kundenkontakt
                  <select
                    value={contact}
                    onChange={(e) => {
                      change(lines.map((l) => ({ ...l, rebate: undefined })))
                      select(e.target.value)
                      revise({})
                    }}
                  >
                    <option value="">Manuell eingeben</option>
                    {available.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!c && (
                <label>
                  Kundenname
                  <input name="customer" required defaultValue={source?.customer} />
                </label>
              )}
              <Address key={contact} value={initial} />
              <label>
                Betreff
                <input name="description" required defaultValue={source?.description} />
              </label>
            </>
          )}
        </div>
        <LineEditor
          costs={!convert}
          s={s}
          customer={c}
          destination={destination}
          outgoing
          lines={lines}
          change={change}
          cart={cart}
          show={show}
        />
        {error && <p role="alert">{error}</p>}
        <Button type="submit" className="primary" disabled={busy || cart}>
          {convert ? 'Rechnungsentwurf anlegen' : 'Angebot speichern'}
        </Button>
      </form>
    </Panel>
  )
}
export function Quotes({
  follow,
  s,
  approve,
  save,
  openJob,
}: Props & { follow: boolean; approve: boolean; openJob: (id: string) => void }) {
  const [edit, show] = useState<Edit>(),
    [paper, setup] = useState(false),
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
      {edit && <Editor s={s} save={save} edit={edit} close={() => show(undefined)} />}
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
