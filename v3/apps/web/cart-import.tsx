import { MaterialFields, parseRule, materialInput } from './pricing.tsx'
import { saleCents, matchGroup, discountedCents } from '../../packages/invoices/pricing.ts'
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
  discountBps = 0,
  capacity,
  lines,
  update,
  insert,
  close,
}: {
  s: State
  outgoing: boolean
  discountBps?: number
  capacity: number
  lines: Input[]
  update: (lines: Input[]) => void
  insert: (items: Input[]) => void
  close: () => void
}) {
  const groups = outgoing ? (s.pricing?.groups ?? []) : []
  const [choices, assign] = useState<Record<number, string>>({})
  const defaults = outgoing ? s.pricing?.material : undefined
  const [sheet, set] = useState<Sheet>(),
    [error, warn] = useState(''),
    [skip, omit] = useState<number[]>([]),
    [rule, adjust] = useState(() => materialInput(defaults)),
    [rate, tax] = useState(''),
    [busy, wait] = useState(false),
    [confirmed, confirmPrice] = useState(false)
  const paid = outgoing
    ? s.invoices.filter((i) => i.direction === 'in' && i.paidBy && i.lines?.length)
    : []
  const docs = s.documents.filter((d) => d.mime === 'application/pdf')
  const [source, choose] = useState('')
  async function read(key: string, file?: File) {
    set(undefined)
    assign({})
    choose(key)
    confirmPrice(false)
    warn('')
    omit([])
    adjust(materialInput(defaults))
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
      if (bytes[0] === 80 && bytes[1] === 75) {
        const { workbook } = await import('../../packages/invoices/workbook.ts')
        return set(workbook(bytes))
      }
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
  const ambiguous =
    sheet &&
    ['CSV', 'XLSX'].includes(sheet.format) &&
    sheet.mapping.price >= 0 &&
    !/netto|net\s*price|net\s*unit|^ek$/i.test(sheet.headers[sheet.mapping.price])
  const calc = parseRule(rule)
  const assigned = new Map(
    items.map((r, j) => [
      r,
      choices[j] === undefined
        ? matchGroup(groups, r.sku, s.articles)
        : groups.find((g) => g.id === choices[j]),
    ])
  )
  const groupFor = (r: CartItem) => assigned.get(r)
  const price = (r: CartItem) => {
    const active = groupFor(r)?.rule ?? calc
    return active && (!ambiguous || confirmed) && r.purchase ? (saleCents(r.purchase, active) ?? 0) : 0
  }
  const costOf = (r: CartItem) =>
    r.purchase && (!ambiguous || confirmed) ? numberText(Math.round(r.purchase * 100) / 100) : undefined
  const selected = items.filter((_, idx) => !skip.includes(idx))
  function match(item: CartItem) {
    if (!item.sku || items.filter((r) => r.sku === item.sku).length !== 1) return
    const matches = lines.filter((l) => l.sku.trim() === item.sku)
    if (matches.length === 1 && matches[0].measure === item.measure && !matches[0].labor)
      return matches[0]
  }
  const matches = selected.map(match)
  const canUpdate =
    selected.length > 0 &&
    selected.every((r, i) => !!matches[i] && price(r) > 0 && price(r) <= 100000000000)
  const overlaps = items.some((r) => r.sku && lines.some((l) => l.sku.trim() === r.sku))
  const ok =
    selected.length > 0 &&
    selected.length <= capacity &&
    (!rule.percent || !!calc) &&
    (!rate || (/^\d{1,3}$/.test(rate) && +rate <= 100))
  return (
    <div className="cart-import stack">
      <div className="row">
        <h3>Einkauf übernehmen</h3>
        <Button onClick={close}>Abbrechen</Button>
      </div>
      <small>
        E-Rechnung als XML (UBL, CII) oder PDF mit Rechnungs-XML, Excel (.xlsx mit einem Blatt ohne
        Formeln), CSV, TSV, OCI-Formulardaten, UBL Order, Peppol Punch Out oder cXML PunchOut. Bis 100
        Positionen, 1 MB (PDF 5 MB). Dateien werden lokal gelesen. Der Import prüft und ändert keinen
        Zahlungsstatus.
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
          accept=".xlsx,.csv,.tsv,.txt,.oci,.xml,.cxml,.pdf"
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
          {['CSV', 'XLSX'].includes(sheet.format) && (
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
                        assign({})
                        confirmPrice(false)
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
              {ambiguous && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => {
                      confirmPrice(e.target.checked)
                      adjust(materialInput(defaults))
                    }}
                  />
                  Die Spalte „{sheet.headers[sheet.mapping.price]}“ enthält Nettopreise je Preiseinheit.
                  Ohne Bestätigung bleiben Verkaufspreise offen.
                </label>
              )}
              <MaterialFields value={rule} change={adjust} disabled={!!ambiguous && !confirmed} />
              <div>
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
                {defaults && (
                  <>
                    Vorgabe aus „Kalkulation“ · {defaults.method === 'margin' ? 'Marge' : 'Aufschlag'}{' '}
                    {numberText(defaults.bps / 100)} %.{' '}
                  </>
                )}
                {!!groups.length && (
                  <>Bei zugeordneten Positionen hat die gewählte Warengruppe Vorrang. </>
                )}
                Ohne Prozentsatz bleibt der Verkaufspreis offen. Mit 0 übernimmst du den Einkaufspreis.
                Lieferanten-Artikelnummern erscheinen auf dem Dokument und können entfernt werden.
              </small>
              {items.length > 1 && (
                <div className="tools">
                  <Button onClick={() => omit([])}>Alle auswählen</Button>
                  <Button onClick={() => omit(items.map((_, i) => i))}>Alle abwählen</Button>
                </div>
              )}
              <div className="cart-rows">
                {items.map((r, j) => (
                  <div key={j} className="cart-row">
                    <label className="check">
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
                          {match(r)?.unit && <>· Bisher {match(r)?.unit} € </>}· VK{' '}
                          {price(r) ? money(price(r)) : 'offen'}
                          {!!discountBps && !!price(r) && (
                            <> · nach Kundenrabatt {money(discountedCents(price(r), discountBps))}</>
                          )}
                        </small>
                      </span>
                    </label>
                    {!!groups.length && (
                      <select
                        aria-label={'Warengruppe Position ' + (j + 1)}
                        value={groupFor(r)?.id ?? ''}
                        onChange={(e) => assign({ ...choices, [j]: e.target.value })}
                      >
                        <option value="">Allgemeine Kalkulation</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} · {g.rule.method === 'margin' ? 'Marge' : 'Aufschlag'}{' '}
                            {numberText(g.rule.bps / 100)} %
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
              {overlaps && (
                <div className="note">
                  <b>Artikelnummer bereits vorhanden</b>
                  <p>
                    Vergleiche Lieferant und Preise. Zum Aktualisieren nur eindeutige Treffer mit
                    gleicher Einheit auswählen und Prozentsatz eintragen. Texte, Mengen und Steuersätze
                    bleiben erhalten.
                  </p>
                  <Button
                    disabled={!canUpdate}
                    onClick={() => {
                      update(
                        lines.map((l) => {
                          const index = matches.indexOf(l)
                          return index === -1
                            ? l
                            : {
                                ...l,
                                cost: costOf(selected[index]),
                                unit: numberText(price(selected[index]) / 100),
                              }
                        })
                      )
                      close()
                    }}
                  >
                    Nur Preise aktualisieren ({matches.filter(Boolean).length})
                  </Button>
                  <small>„Auswahl übernehmen“ fügt zusätzliche Positionen hinzu.</small>
                </div>
              )}
              {selected.length > capacity && <p>Nur noch {capacity} Positionen frei.</p>}
              <Button
                className="primary"
                disabled={!ok}
                onClick={() =>
                  insert(
                    selected.map((r) => ({
                      groupId: groupFor(r)?.id,
                      cost: costOf(r),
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
