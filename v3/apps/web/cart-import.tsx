import type { State } from '../../packages/core/schema.ts'
import { useState } from 'react'
import { Button, download, money } from '../../packages/ui/index.tsx'
import { units } from '../../packages/invoices/ledger.ts'
import {
  cartItems,
  paidCart,
  readCart,
  columns,
  type Mapping,
  type CartItem,
} from '../../packages/invoices/cart.ts'
import { numberText } from './articles.tsx'
import { errorText } from './letters.tsx'
import type { Input } from './invoice-lines.tsx'
type Sheet = ReturnType<typeof readCart>
export function CartImport({
  s,
  outgoing,
  capacity,
  insert,
  close,
}: {
  s: State
  outgoing: boolean
  capacity: number
  insert: (items: Input[]) => void
  close: () => void
}) {
  const [sheet, set] = useState<Sheet>(),
    [error, warn] = useState(''),
    [skip, omit] = useState<number[]>([]),
    [markup, adjust] = useState(''),
    [rate, tax] = useState(''),
    [busy, wait] = useState(false)
  const paid = outgoing
    ? s.invoices.filter((i) => i.direction === 'in' && i.paidBy && i.lines?.length)
    : []
  const docs = s.documents.filter((d) => d.mime === 'application/pdf')
  const [source, choose] = useState('')
  async function read(key: string, file?: File) {
    set(undefined)
    choose(key)
    warn('')
    omit([])
    adjust('')
    tax('')
    try {
      wait(true)
      const invoice = paid.find((i) => 'invoice-' + i.id === key)
      if (invoice) return set(paidCart(invoice))
      const doc = docs.find((d) => 'pdf-' + d.id === key)
      if (!doc && !file) return
      if (file && file.size > 5242880) throw Error('PDF bis 5 MB oder Textdatei bis 1 MB auswählen.')
      const bytes = doc
        ? Uint8Array.from(atob(doc.base64), (c) => c.charCodeAt(0))
        : new Uint8Array(await file!.arrayBuffer())
      if (doc || new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-') {
        const { invoiceXML } = await import('../../packages/documents/pdf.ts')
        const invoice = readCart(await invoiceXML(bytes))
        if (!['CII-Rechnung', 'UBL-Rechnung'].includes(invoice.format))
          throw Error('Keine unterstützte Rechnung im PDF.')
        return set(invoice)
      }
      if (bytes.length > 1000000) throw Error('Textdatei ist größer als 1 MB.')
      let text: string
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        text = new TextDecoder('windows-1252').decode(bytes)
      }
      set(readCart(text))
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  let items: CartItem[] = []
  let problem = ''
  if (sheet)
    try {
      items = cartItems(sheet)
    } catch (e) {
      problem = errorText(e)
    }
  const validMarkup = /^\d{1,4}([.,]\d{1,2})?$/.test(markup)
  const price = (r: CartItem) =>
    validMarkup && r.purchase
      ? Math.round(r.purchase * (100 + Number(markup.replace(',', '.'))) + 1e-8)
      : 0
  const selected = items.filter((_, idx) => !skip.includes(idx))
  const ok =
    selected.length > 0 &&
    selected.length <= capacity &&
    (!markup || validMarkup) &&
    (!rate || (/^\d{1,3}$/.test(rate) && +rate <= 100))
  return (
    <div className="cart-import stack">
      <div className="row">
        <h3>Einkauf übernehmen</h3>
        <Button onClick={close}>Abbrechen</Button>
      </div>
      <small>
        E-Rechnung als XML (UBL, CII) oder PDF mit Rechnungs-XML, CSV, TSV, OCI-Formulardaten, UBL
        Order, Peppol Punch Out oder cXML PunchOut. Bis 100 Positionen, 1 MB (PDF 5 MB). Dateien werden
        lokal gelesen. Der Import prüft und ändert keinen Zahlungsstatus.
      </small>
      {(!!paid.length || !!docs.length) && (
        <label>
          Aus OpenBilanz
          <select value={source} disabled={busy} onChange={(e) => read(e.target.value)}>
            <option value="">Datei auswählen</option>
            {!!paid.length && (
              <optgroup label="Bezahlte Eingangsrechnungen">
                {paid.map((i) => (
                  <option key={i.id} value={'invoice-' + i.id}>
                    {i.customer} · {i.number ?? i.description} · {money(i.cents)}
                  </option>
                ))}
              </optgroup>
            )}
            {!!docs.length && (
              <optgroup label="PDF aus dem Belegarchiv">
                {docs.map((d) => (
                  <option key={d.id} value={'pdf-' + d.id}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      )}
      <label>
        Warenkorbdatei oder Rechnung
        <input
          type="file"
          disabled={busy}
          accept=".csv,.tsv,.txt,.oci,.xml,.cxml,.pdf"
          onChange={(e) => {
            read('', e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      <Button
        onClick={() =>
          download(
            'Artikelnummer;Bezeichnung;Menge;Einheit;Netto;Preiseinheit;Währung\r\nK-42;Kabel;2,5;m;240,00;100;EUR\r\n',
            'Warenkorb-Beispiel.csv',
            'text/csv'
          )
        }
      >
        CSV-Beispiel laden
      </Button>
      {sheet && (
        <>
          <b>
            {sheet.format} · {sheet.rows.length} Positionen
          </b>
          {sheet.format === 'CSV' && (
            <details open={!!problem}>
              <summary>Spalten zuordnen</summary>
              <div className="pair">
                {(Object.keys(columns) as (keyof Mapping)[]).map((k) => (
                  <label key={k}>
                    {columns[k]}
                    <select
                      value={sheet.mapping[k]}
                      onChange={(e) => {
                        set({ ...sheet, mapping: { ...sheet.mapping, [k]: +e.target.value } })
                        omit([])
                      }}
                    >
                      <option value={-1}>
                        {k === 'name' || k === 'qty' ? 'Bitte wählen' : 'Nicht übernehmen'}
                      </option>
                      {sheet.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
          )}
          {!!items.length && (
            <>
              <small>
                Prüfe EUR-Nettopreise und Einheiten. Ohne Einheit gilt Stück, ohne Währung EUR. Versand
                und Rabatte außerhalb der Positionen werden nicht übernommen.
              </small>
              <div className="pair">
                <label>
                  Aufschlag in %
                  <input
                    inputMode="decimal"
                    placeholder="VK offen"
                    value={markup}
                    onChange={(e) => adjust(e.target.value)}
                  />
                </label>
                <label>
                  USt für Auswahl (%)
                  <input
                    inputMode="numeric"
                    placeholder="Offen"
                    value={rate}
                    onChange={(e) => tax(e.target.value)}
                  />
                </label>
              </div>
              <small>
                Leer lässt den Verkaufspreis offen. Mit 0 übernimmst du den Einkaufspreis.
                Lieferanten-Artikelnummern werden auf der Rechnung sichtbar und können entfernt werden.
              </small>
              {items.length > 1 && (
                <div className="tools">
                  <Button onClick={() => omit([])}>Alle auswählen</Button>
                  <Button onClick={() => omit(items.map((_, i) => i))}>Alle abwählen</Button>
                </div>
              )}
              <div className="cart-rows">
                {items.map((r, j) => (
                  <label className="check" key={j}>
                    <input
                      type="checkbox"
                      checked={!skip.includes(j)}
                      onChange={(e) =>
                        omit(e.target.checked ? skip.filter((i) => i !== j) : [...skip, j])
                      }
                    />
                    <span>
                      {r.quantity} {units[r.measure]} · {r.text}
                      <small>
                        {r.sku} · EK{' '}
                        {r.purchase
                          ? r.purchase.toLocaleString('de-DE', { maximumFractionDigits: 6 }) + ' €'
                          : 'offen'}{' '}
                        · VK {price(r) ? money(price(r)) : 'offen'}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
              {selected.length > capacity && <p>Nur noch {capacity} Positionen frei.</p>}
              <Button
                className="primary"
                disabled={!ok}
                onClick={() =>
                  insert(
                    selected.map((r) => ({
                      text: r.text,
                      sku: r.sku,
                      quantity: r.quantity,
                      measure: r.measure,
                      unit: price(r) ? numberText(price(r) / 100) : '',
                      rate,
                    }))
                  )
                }
              >
                Auswahl übernehmen ({selected.length})
              </Button>
            </>
          )}
        </>
      )}
      {(error || problem) && <p role="alert">{error || problem}</p>}
    </div>
  )
}
