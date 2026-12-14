import { useState } from 'react'
import { Button, Panel, day, money, download } from '../../packages/ui/index.tsx'
import { check, dispatch, numbering, today, type State } from '../../packages/core/schema.ts'
import {
  defaultRules,
  nextNumber,
  seriesNames,
  quoteInfo,
  deliveryRows,
  preparePaper,
  type Touch,
  type Rules,
  type Dispatch,
  type Paper,
} from '../../packages/invoices/sales.ts'
import { totals, lineUnit } from '../../packages/invoices/ledger.ts'
import type { Job } from '../../packages/invoices/jobs.ts'
import type { Quote } from '../../packages/invoices/quotes.ts'
import type { Save } from './forms.tsx'
import { numberText } from './articles.tsx'
import { readForm, Address, Stationery, PDFPreview, errorText } from './letters.tsx'
import { MailDraft, safeName } from './mail.tsx'
type Props = { s: State; save: Save; approve: boolean }
const localDate = (s: State) => (today().startsWith(s.year + '-') ? today() : s.year + '-01-01')
export function Numbers({ s, save, approve }: Props) {
  const [rules, set] = useState(s.numbering ?? defaultRules),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  return (
    <section className="stack">
      <h2>Nummernkreise</h2>
      <p>
        Die Vorschläge kombinieren Kürzel, Geschäftsjahr und laufende Zahl. Ein höherer Startwert
        überspringt bereits extern vergebene Nummern. Bestehende Belege bleiben unverändert.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          warn('')
          wait(true)
          try {
            await save({ type: 'numbering', payload: numbering.parse(rules) })
          } catch (e) {
            warn(errorText(e))
          } finally {
            wait(false)
          }
        }}
      >
        {(Object.keys(rules) as (keyof Rules)[]).map((k) => {
          const r = rules[k],
            name = seriesNames[k]
          const update = (patch: Partial<typeof r>) => set({ ...rules, [k]: { ...r, ...patch } })
          return (
            <fieldset disabled={!approve} key={k} className="sales-number">
              <div>
                <b>{name}</b>
                <small>{nextNumber(s, k, rules)}</small>
              </div>
              <label>
                Kürzel
                <input
                  required
                  aria-label={name + ' Kürzel'}
                  value={r.prefix}
                  maxLength={14}
                  pattern="[a-zA-Z0-9_\\-]+"
                  onChange={(e) => update({ prefix: e.target.value.toUpperCase() })}
                />
              </label>
              <label>
                Startwert
                <input
                  required
                  aria-label={name + ' Startwert'}
                  type="number"
                  min={1}
                  max={999999999}
                  value={r.start || ''}
                  onChange={(e) => update({ start: +e.target.value })}
                />
              </label>
              <label>
                Stellen
                <input
                  required
                  aria-label={name + ' Stellen'}
                  type="number"
                  min={1}
                  max={9}
                  value={r.digits || ''}
                  onChange={(e) => update({ digits: Math.min(+e.target.value, 9) })}
                />
              </label>
            </fieldset>
          )
        })}
        <small>
          Jedes Kürzel darf nur einmal vorkommen. Vorschläge berücksichtigen auch manuell vergebene
          Nummern im selben Format. Eine Nummer wird erst beim Speichern oder Ausstellen belegt.
        </small>
        {error && <p role="alert">{error}</p>}
        {approve && (
          <Button disabled={busy} className="primary" type="submit">
            Nummernkreise speichern
          </Button>
        )}
      </form>
    </section>
  )
}
export function QuoteProgress({ s, q, approve, save }: Props & { q: Quote }) {
  const info = quoteInfo(s, q),
    last = q.history?.at(-1)
  const [open, show] = useState(false),
    [status, mark] = useState<Touch['status']>('Offen'),
    [error, warn] = useState('')
  const date = [last?.date ?? q.date, localDate(s)].sort().at(-1)!
  return (
    <div className="sales-status">
      <div className="tools">
        <span className={info.status === 'Angenommen' ? 'pill' : 'badge'}>{info.status}</span>
        {info.expired && <span className="late">Abgelaufen</span>}
        {info.followUp && (
          <span className={info.due ? 'late' : 'badge'}>Nachfassen · {day(info.followUp)}</span>
        )}
        {approve && !q.invoice && info.status !== 'Auftrag' && (
          <Button
            onClick={() => {
              mark(last?.status ?? 'Offen')
              warn('')
              show(true)
            }}
          >
            Status und Wiedervorlage
          </Button>
        )}
      </div>
      {!!q.history?.length && (
        <details>
          <summary>Verlauf · {q.history.length}</summary>
          {q.history
            .slice()
            .reverse()
            .map((t, i) => (
              <div className="block" key={i}>
                <b>
                  {day(t.date)} · {t.status}
                </b>
                {t.followUp && <small> · Nachfassen am {day(t.followUp)}</small>}
                <p>{t.note}</p>
              </div>
            ))}
        </details>
      )}
      {open && (
        <Panel title="Angebot nachverfolgen" onClose={() => show(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const f = readForm(e.currentTarget)
              try {
                await save({
                  type: 'quoteStatus',
                  id: q.id,
                  payload: { status, date: f.date, followUp: f.follow || undefined, note: f.note },
                })
                show(false)
              } catch (e) {
                warn(errorText(e))
              }
            }}
          >
            <b>
              {q.number} · {q.customer}
            </b>
            <label>
              Angebotsstatus
              <select value={status} onChange={(e) => mark(e.target.value as Touch['status'])}>
                {['Offen', 'Versendet', 'Angenommen', 'Abgelehnt'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>
              Statusdatum
              <input required name="date" type="date" min={last?.date ?? q.date} defaultValue={date} />
            </label>
            {(status === 'Offen' || status === 'Versendet') && (
              <label>
                Nachfassen am
                <input type="date" name="follow" defaultValue={last?.followUp} />
              </label>
            )}
            <label>
              Interne Gesprächsnotiz
              <textarea name="note" maxLength={300} />
            </label>
            <small>
              Die Angabe dokumentiert den tatsächlichen Stand. Es wird keine Nachricht verschickt.
            </small>
            {error && <p role="alert">{error}</p>}
            <Button type="submit" className="primary">
              Status speichern
            </Button>
          </form>
        </Panel>
      )}
    </div>
  )
}
const print = async (p: Paper) => (await import('../../packages/invoices/pdf.ts')).jobPDF(p)
const file = (p: Paper, data: Uint8Array) =>
  download(data.slice(), safeName(seriesNames[p.kind] + '-' + p.number) + '.pdf', 'application/pdf')
export function JobDocuments({ s, j, approve, save }: Props & { j: Job }) {
  const [mode, choose] = useState<Dispatch['kind']>(),
    [setup, paper] = useState(false),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const [preview, set] = useState<{
      p: Paper
      data: Uint8Array
      revision: number
      payload: Dispatch
    }>(),
    [ready, rendered] = useState(false)
  const q = s.quotes.find((q) => q.id === j.quoteId)
  const contact = s.contacts.find((c) => c.id === j.contactId)
  const rows = deliveryRows(j).filter((r) => r.left > 0)
  const delivery = mode === 'delivery'
  const address = delivery
    ? (j.site ?? q?.address ?? contact?.address)
    : (q?.address ?? contact?.address)
  const lines = q?.lines ?? j.items.filter((r) => r.billable).map((r) => r.line)
  const confirmed = j.papers?.some((d) => d.kind === 'confirmation')
  const close = () => {
    choose(undefined)
    set(undefined)
    rendered(false)
    warn('')
  }
  async function attempt(fn: () => Promise<void>) {
    wait(true)
    warn('')
    try {
      await fn()
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="stack">
      <div className="row">
        <h2>Auftragsdokumente</h2>
        {approve && <Button onClick={() => paper(true)}>Briefpapier</Button>}
      </div>
      {setup && <Stationery s={s} save={save} close={() => paper(false)} />}
      {approve && (
        <div className="sales-docs">
          <div className="note">
            <b>Auftragsbestätigung</b>
            <p>
              {confirmed
                ? 'Bereits ausgestellt.'
                : q
                  ? 'Grundlage ist Angebot ' + q.number + ' mit den vereinbarten Preisen.'
                  : lines.length > 100
                    ? 'Mehr als 100 Leistungen. Die Auftragsbestätigung unterstützt bis zu 100 Positionen.'
                    : lines.length
                      ? 'Grundlage sind die berechenbaren Leistungen dieses Auftrags.'
                      : 'Erfasse zuerst berechenbare Leistungen.'}
            </p>
            {!confirmed && (
              <Button
                disabled={!s.stationery || !lines.length || lines.length > 100}
                onClick={() => choose('confirmation')}
              >
                Auftragsbestätigung erstellen
              </Button>
            )}
          </div>
          <div className="note">
            <b>Lieferschein</b>
            <p>
              {rows.length
                ? rows.length + ' Positionen mit offenen Mengen. Teillieferungen sind möglich.'
                : 'Keine offenen Materialmengen. Erfasse Material unter Leistungen.'}
            </p>
            <Button disabled={!s.stationery || !rows.length} onClick={() => choose('delivery')}>
              Lieferschein erstellen
            </Button>
          </div>
        </div>
      )}
      {!s.stationery && <small>Bitte zuerst das Briefpapier einrichten.</small>}
      {!mode && error && <p role="alert">{error}</p>}
      {j.papers
        ?.slice()
        .reverse()
        .map((p) => (
          <div key={p.id} className="block">
            <div className="row">
              <b>
                {seriesNames[p.kind]} · {p.number}
              </b>
              <span>{day(p.date)}</span>
            </div>
            <p>
              {p.customer} · {p.address.street}, {p.address.zip} {p.address.city}
            </p>
            <details>
              <summary>{p.lines.length} Positionen</summary>
              {p.lines.map((l, i) => (
                <p key={i}>
                  {numberText(l.quantity)} {lineUnit(l)} · {l.text}
                </p>
              ))}
            </details>
            <div className="tools">
              <Button disabled={busy} onClick={() => attempt(async () => file(p, await print(p)))}>
                PDF laden
              </Button>
              {approve && (
                <MailDraft
                  title={seriesNames[p.kind] + ' ' + p.number}
                  company={p.company}
                  email={contact?.email}
                  make={() => print(p)}
                />
              )}
            </div>
          </div>
        ))}
      {mode && (
        <Panel
          title={seriesNames[mode]}
          onClose={() => {
            if (!busy) close()
          }}
        >
          <form
            style={preview ? { display: 'none' } : undefined}
            onSubmit={async (e) => {
              e.preventDefault()
              const f = readForm(e.currentTarget)
              await attempt(async () => {
                const picks = delivery
                  ? rows.flatMap((r, i) => {
                      const raw = f['qty' + i].trim()
                      if (!raw || raw === '0') return []
                      check(
                        /^\d+([.,]\d{1,3})?$/.test(raw),
                        'Menge mit bis zu drei Nachkommastellen eingeben.'
                      )
                      return [{ item: r.item, quantity: Number(raw.replace(',', '.')) }]
                    })
                  : []
                const payload = dispatch.parse({
                  number: f.number,
                  kind: mode,
                  date: f.date,
                  address: { street: f.street, zip: f.zip, city: f.city },
                  note: f.note,
                  picks,
                })
                const p = preparePaper(s, j, payload)
                set({ p, payload, data: await print(p), revision: s.revision })
              })
            }}
          >
            <b>
              {j.customer} · {j.number}
            </b>
            <label>
              Dokumentnummer
              <input name="number" required defaultValue={nextNumber(s, mode)} maxLength={60} />
            </label>
            <label>
              {delivery ? 'Lieferdatum' : 'Bestätigungsdatum'}
              <input type="date" required name="date" defaultValue={localDate(s)} />
            </label>
            <Address value={address} />
            {delivery ? (
              <>
                <small>
                  Je Artikel die tatsächlich gelieferte Menge eintragen. 0 oder leer lässt die Position
                  aus. Das PDF enthält keine Preise. Nach dem Ausstellen sind die gelieferten Positionen
                  gesperrt.
                </small>
                {rows.map(({ line, left, item }, i) => (
                  <label className="sales-pick" key={item}>
                    <span>
                      {line.sku} {line.text}
                      <small>
                        Offen · {numberText(left)} {lineUnit(line)}
                      </small>
                    </span>
                    <input
                      aria-label={'Liefermenge ' + (i + 1)}
                      inputMode="decimal"
                      name={'qty' + i}
                      defaultValue={numberText(left)}
                    />
                  </label>
                ))}
              </>
            ) : (
              <b>
                {lines.length} Positionen · {money(totals(lines)?.gross ?? 0)} brutto
              </b>
            )}
            <label>
              Hinweis auf dem PDF
              <textarea name="note" maxLength={400} />
            </label>
            <Button type="submit" disabled={busy}>
              PDF-Vorschau
            </Button>
          </form>
          {preview && (
            <>
              <PDFPreview data={preview.data} ready={rendered} />
              <small>
                Prüfe Anschrift und Positionen. Mit der Ausstellung wird der Stand im Auftrag
                gespeichert. Eine Rechnung entsteht dadurch nicht.
              </small>
              <Button
                disabled={busy}
                onClick={() => {
                  set(undefined)
                  rendered(false)
                  warn('')
                }}
              >
                Angaben ändern
              </Button>
              <Button
                disabled={busy || !ready}
                className="primary"
                onClick={() =>
                  attempt(async () => {
                    check(
                      preview.revision === s.revision,
                      'Stand geändert. Bitte Vorschau neu erstellen.'
                    )
                    await save({ type: 'dispatch', id: j.id, payload: preview.payload })
                    file(preview.p, preview.data)
                    close()
                  })
                }
              >
                Ausstellen und PDF laden
              </Button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </Panel>
      )}
    </section>
  )
}
