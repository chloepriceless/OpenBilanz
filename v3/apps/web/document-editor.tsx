import { isSmallBusiness } from '../../packages/accounting/company.ts'
import { useState } from 'react'
import { Button, money } from '../../packages/ui/index.tsx'
import { check, cents, quote, type State } from '../../packages/core/schema.ts'
import { plusDays } from '../../packages/automation/calendar.ts'
import { totals } from '../../packages/invoices/ledger.ts'
import { quoteInfo } from '../../packages/invoices/sales.ts'
import type { Quote } from '../../packages/invoices/quotes.ts'
import { LineEditor, parseLines, inputLine } from './invoice-lines.tsx'
import { errorText } from './letters.tsx'
import { DocumentPicker } from './document-picker.tsx'
import type { DocumentDraft } from './document-drafts.ts'
import type { Save } from './forms.tsx'

export function DocumentEditor({
  s,
  draft,
  change,
  save,
  approve,
}: {
  s: State
  draft: DocumentDraft
  change: (draft: DocumentDraft) => void
  save: Save
  approve: boolean
}) {
  const { fields: f, lines, contact, kind } = draft
  const [cart, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [replace, confirm] = useState<Quote>()
  const isQuote = kind === 'quote'
  const linked = !isQuote && !!draft.source
  const source = linked ? s.quotes.find((q) => q.id === draft.source) : undefined
  const active = s.contacts.filter((c) => !c.archived && (!isQuote || c.kind !== 'Lieferant'))
  const chosen = active.find((c) => c.id === contact)
  const customer = chosen?.name ?? f.customer ?? ''
  const outgoing = f.direction !== 'in'
  const address = { street: f.street ?? '', zip: f.zip ?? '', city: f.city ?? '' }
  const options =
    approve && outgoing && !isQuote
      ? s.quotes
          .filter((q) => {
            if (['Rechnung', 'Auftrag', 'Abgelehnt'].includes(quoteInfo(s, q).status)) return false
            if (q.contactId && !active.some((c) => c.id === q.contactId)) return false
            if (contact && q.contactId) return contact === q.contactId
            return !customer.trim() || q.customer.trim().toLowerCase() === customer.trim().toLowerCase()
          })
          .reverse()
      : []
  function patch(fields: Record<string, string>) {
    change({ ...draft, fields: { ...f, ...fields } })
  }
  function partner(id: string, name: string) {
    confirm(undefined)
    const c = active.find((c) => c.id === id)
    change({
      ...draft,
      contact: id,
      fields: {
        ...f,
        customer: c?.name ?? name,
        ...(c && c.kind !== 'Beides' ? { direction: c.kind === 'Lieferant' ? 'in' : 'out' } : {}),
        ...(isQuote && (c || contact)
          ? {
              street: c?.address?.street ?? '',
              city: c?.address?.city ?? '',
              zip: c?.address?.zip ?? '',
            }
          : {}),
      },
      lines: contact !== id ? lines.map((l) => ({ ...l, rebate: undefined })) : lines,
    })
  }
  function link(q: Quote) {
    confirm(undefined)
    change({
      ...draft,
      source: q.id,
      contact: q.contactId ?? '',
      previous: { contact, fields: f, lines },
      fields: {
        ...f,
        customer: q.customer,
        description: q.description,
        due: f.date >= q.date ? f.date : plusDays(q.date, 14),
        direction: 'out',
      },
      lines: q.lines.map(inputLine),
    })
  }
  const input = (key: string, label: string, type = 'text', required = true, maxLength?: number) => (
    <label>
      {label}
      <input
        name={key}
        type={type}
        required={required}
        maxLength={maxLength}
        value={f[key] ?? ''}
        min={key === 'due' ? source?.date : undefined}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    </label>
  )
  const partnerField = (
    <DocumentPicker
      label={isQuote ? 'Kundenname' : 'Geschäftspartner'}
      value={customer}
      options={active.map((c) => ({
        id: c.id,
        title: c.name,
        detail: [c.kind, c.address?.city, c.email].filter(Boolean).join(' · '),
      }))}
      onText={(text) => partner('', text)}
      select={(id) => partner(id, '')}
      empty="Kein Treffer. Du kannst einen Namen frei eingeben."
      placeholder="Auswählen oder eingeben"
    />
  )
  async function submit() {
    if (cart || busy || replace) return
    wait(true)
    warn('')
    try {
      check(!contact || chosen, 'Kontakt nicht mehr verfügbar. Bitte erneut auswählen.')
      const result = parseLines(lines, chosen?.discount, outgoing, isSmallBusiness(s))
      check(
        !lines.length || result,
        'Bitte Platzhalter ersetzen und alle Positionen und Mengen prüfen.'
      )
      const number = f.number?.trim() || undefined
      if (linked) {
        check(
          source && options.some((q) => q.id === source.id),
          'Dieses Angebot kann nicht mehr abgerechnet werden.'
        )
        check(result, 'Bitte Positionen erfassen.')
        await save({ type: 'convertQuote', id: source.id, number, due: f.due, lines: result.items })
      } else if (isQuote) {
        check(result, 'Bitte alle Positionen ausfüllen und Platzhalter ersetzen.')
        await save({
          type: 'quote',
          payload: quote.parse({
            costs: lines.some((l) => l.cost)
              ? lines.map((l) =>
                  l.cost?.trim() ? (/^0([,.]00?)?$/.test(l.cost.trim()) ? 0 : cents(l.cost)) : null
                )
              : undefined,
            contactId: chosen?.id,
            customer,
            number,
            date: f.date,
            validUntil: f.until,
            address,
            description: f.description,
            lines: result.items,
          }),
        })
      } else {
        await save({
          type: 'invoice',
          payload: {
            direction: outgoing ? 'out' : 'in',
            customer,
            contactId: chosen?.id,
            description: f.description,
            number,
            lines: result?.items,
            cents: result?.gross ?? cents(f.price),
            due: f.date,
          },
        })
      }
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="document-page">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div
          className={
            'document-fields ' +
            (isQuote ? 'quote-fields' : linked ? 'linked-fields' : 'invoice-fields')
          }
        >
          {isQuote ? (
            <>
              {input('number', 'Angebotsnummer', 'text', true, 60)}
              <div className="pair">
                {input('date', 'Angebotsdatum', 'date')}
                {input('until', 'Gültig bis', 'date')}
              </div>
              {partnerField}
              {input('street', 'Straße und Hausnummer', 'text', true, 120)}
              <div className="pair">
                {input('zip', 'Postleitzahl', 'text', true, 16)}
                {input('city', 'Stadt', 'text', true, 120)}
              </div>
              {input('description', 'Betreff')}
            </>
          ) : linked ? (
            <>
              <div className="quote-reference">
                <small>Aus Angebot {source?.number}</small>
                <b>{customer}</b>
                <span>{source?.description}</span>
                {draft.previous && (
                  <Button
                    onClick={() =>
                      change({ ...draft, ...draft.previous, source: undefined, previous: undefined })
                    }
                  >
                    Vorherige Eingaben wiederherstellen
                  </Button>
                )}
              </div>
              {input('number', 'Rechnungsnummer (optional)', 'text', false, 60)}
              {input('due', 'Fällig am', 'date')}
            </>
          ) : (
            <>
              <label>
                Offener Posten
                <select
                  value={f.direction}
                  onChange={(e) => {
                    confirm(undefined)
                    patch({ direction: e.target.value })
                  }}
                >
                  <option value="out">Forderung</option>
                  <option value="in">Verbindlichkeit</option>
                </select>
              </label>
              {partnerField}
              {input('number', 'Rechnungsnummer (optional)', 'text', false, 60)}
              {outgoing && approve ? (
                <DocumentPicker
                  label="Leistung oder Referenz"
                  value={f.description ?? ''}
                  placeholder="Angebot oder Freitext"
                  options={options.map((q) => ({
                    id: q.id,
                    title: q.number + ' · ' + q.description,
                    detail: [
                      q.customer,
                      money(totals(q.lines)!.gross),
                      quoteInfo(s, q).expired ? 'Abgelaufen' : quoteInfo(s, q).status,
                    ].join(' · '),
                  }))}
                  onText={(description) => {
                    confirm(undefined)
                    patch({ description })
                  }}
                  select={(id) => {
                    const q = options.find((q) => q.id === id)!
                    if (lines.length || f.price || cart) confirm(q)
                    else link(q)
                  }}
                  empty="Kein passendes Angebot. Freitext ist möglich."
                />
              ) : (
                input('description', 'Leistung oder Referenz')
              )}
              {input('date', 'Fällig am', 'date')}
            </>
          )}
        </div>
        {replace && (
          <div className="note row">
            <span>Bestehende Positionen und Betrag durch Angebot {replace.number} ersetzen?</span>
            <div className="tools">
              <Button onClick={() => confirm(undefined)}>Abbrechen</Button>
              <Button
                onClick={() => {
                  show(false)
                  link(replace)
                }}
              >
                Angebot übernehmen
              </Button>
            </div>
          </div>
        )}
        {linked && (
          <small>
            Die Rechnung bleibt mit dem Angebot verknüpft. Änderungen an Positionen gelten nur für diese
            Rechnung.
          </small>
        )}
        <LineEditor
          s={s}
          costs={isQuote}
          customer={chosen}
          destination={isQuote ? address : source?.address}
          outgoing={outgoing}
          cart={cart}
          show={show}
          lines={lines}
          change={(lines) => change({ ...draft, lines })}
        />
        {!lines.length && !cart && !isQuote && !linked && input('price', 'Betrag in EUR')}
        {!isQuote && (
          <small>Erstellt einen Entwurf im Posteingang. Kein Versand und keine Buchung.</small>
        )}
        {error && <p role="alert">{error}</p>}
        <Button className="primary" type="submit" disabled={busy || cart || !!replace}>
          {busy
            ? 'Verarbeitung …'
            : isQuote
              ? 'Angebot speichern'
              : linked
                ? 'Rechnungsentwurf anlegen'
                : 'Zur Prüfung vorlegen'}
        </Button>
      </form>
    </div>
  )
}
