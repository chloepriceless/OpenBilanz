import { Sourcing, type SourcesHandle } from './sourcing.tsx'
import { MaterialFields, parseRule, materialInput } from './pricing.tsx'
import { saleCents, matchGroup, discountedCents } from '../../packages/invoices/pricing.ts'
import type { State } from '../../packages/core/schema.ts'
import { useState, useRef } from 'react'
import { Button, download, money } from '../../packages/ui/index.tsx'
import { units } from '../../packages/invoices/ledger.ts'
import {
  cartItems,
  singlePrice,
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
  catalog = false,
  capacity,
  lines,
  update,
  insert,
  close,
}: {
  s: State
  outgoing: boolean
  discountBps?: number
  catalog?: boolean
  capacity: number
  lines: Input[]
  update: (lines: Input[]) => void
  insert: (items: Input[]) => void
  close: () => void
}) {
  const sourcing = useRef<SourcesHandle>(null)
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
  const docs = s.documents.filter((d) => d.mime === 'application/pdf' || d.mime === 'application/xml')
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
      if (file && sourcing.current) {
        const header = await file.slice(0, 4096).text()
        if (
          /^(?:DATANORM|DATPREIS)\.\d+$/i.test(file.name) ||
          /\.(?:x8[12346]|datanorm)$/i.test(file.name) ||
          /^[AP];[ANL];|<(?:[\w.-]+:)?(?:GAEB|Warenkorb)\b|^warenkorb=/im.test(header)
        ) {
          await sourcing.current.open(file)
          return
        }
      }
      if (file && file.size > 5242880) throw Error('PDF bis 5 MB oder Textdatei bis 1 MB auswählen.')
      const bytes = doc
        ? Uint8Array.from(atob(doc.base64), (c) => c.charCodeAt(0))
        : new Uint8Array(await file!.arrayBuffer())
      if (doc?.mime === 'application/pdf' || new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-') {
        const { invoiceData } = await import('../../packages/documents/pdf.ts')
        const result = await invoiceData(bytes)
        if (typeof result !== 'string') {
          tax(result.vatRate == null ? '' : String(result.vatRate))
          if (!defaults) adjust({ method: 'markup', percent: '0' })
          return set(result)
        }
        const invoice = readCart(result)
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
  const single = !!sheet && singlePrice(sheet)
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
  const unitText = (r: CartItem) => {
    const active = groupFor(r)?.rule ?? calc
    if (
      !catalog &&
      (sheet?.vatRate != null || source.startsWith('invoice-')) &&
      r.purchase &&
      active?.bps === 0
    )
      return numberText(r.purchase)
    return price(r) ? numberText(price(r) / 100) : ''
  }
  const costOf = (r: CartItem) =>
    r.purchase && (!ambiguous || confirmed) ? numberText(Math.round(r.purchase * 100) / 100) : undefined
  const selected = items.filter((_, idx) => !skip.includes(idx))
  const checkedTotal =
    selected.length && selected.every((r) => r.totalCents !== undefined)
      ? selected.reduce((sum, r) => sum + r.totalCents!, 0)
      : undefined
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
    (!single || confirmed) &&
    (!rule.percent || !!calc) &&
    (!rate || (/^\d{1,3}$/.test(rate) && +rate <= 100))
  return (
    <div className="cart-import stack">
      <div className="row">
        <h3>Einkauf übernehmen</h3>
        <Button onClick={close}>Abbrechen</Button>
      </div>
      <small>
        E-Rechnung als XML (UBL, CII) oder PDF mit Rechnungs-XML, PDF-Tabellen von Weinmann &amp; Schanz
        und GC Online Plus, Excel (.xlsx mit einem Blatt ohne Formeln), CSV, TSV, OCI-Formulardaten, UBL
        Order, Peppol Punch Out oder cXML PunchOut. Bis 100 Positionen, 1 MB (PDF 5 MB). Dateien werden
        lokal gelesen. Der Import prüft und ändert keinen Zahlungsstatus.
      </small>
      <Sourcing
        ref={sourcing}
        useSheet={(next) => {
          assign({})
          omit([])
          warn('')
          choose('')
          confirmPrice(false)
          adjust(materialInput(defaults))
          tax('')
          set(next)
        }}
      />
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
              <optgroup label="PDF und XML aus dem Belegarchiv">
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
          accept=".xlsx,.csv,.tsv,.txt,.oci,.xml,.cxml,.pdf,.001,.002,.003,.datanorm,.x81,.x82,.x83,.x84,.x86"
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
              {checkedTotal !== undefined && (
                <div className="note">
                  <b>Auswahl · {money(checkedTotal)}</b>
                  <small>
                    {selected.length} Positionssummen mit Menge und Einzelpreis abgeglichen.
                  </small>
                </div>
              )}
              {sheet.vatRate === null && (
                <p className="note">
                  Die Einkaufspreise stammen aus der Spalte „Nettopreis“. Der Warenkorb enthält keinen
                  Steuersatz. Bitte die USt für die Auswahl prüfen und bei Bedarf eintragen.
                </p>
              )}
              {sheet.vatRate != null && (
                <p className="note">
                  Rabatte sind in den Positionssummen enthalten. Für die genaue Summe können
                  Einzelpreise bis zu vier Nachkommastellen haben. Steuersatz und Aufschlag für den
                  Verkauf prüfen. {catalog && 'Im Artikelstamm werden Stückpreise auf Cent gerundet.'}
                </p>
              )}
              {ambiguous && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => {
                      confirmPrice(e.target.checked)
                      const next = materialInput(defaults)
                      if (single && !defaults && e.target.checked) next.percent = '0'
                      adjust(next)
                    }}
                  />
                  Die Spalte „{sheet.headers[sheet.mapping.price]}“ enthält Nettopreise je Preiseinheit.
                  {single
                    ? 'Bitte vor der Übernahme prüfen. Ohne eigene Kalkulation wird nach Bestätigung 0 % Aufschlag vorbelegt.'
                    : 'Ohne Bestätigung bleiben Verkaufspreise offen.'}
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
                          {r.totalCents !== undefined && <>· Position {money(r.totalCents)} </>}
                          {match(r)?.unit && <>· Bisher {match(r)?.unit} € </>}· VK{' '}
                          {price(r)
                            ? /,\d{3,4}$/.test(unitText(r))
                              ? unitText(r) + ' €'
                              : money(price(r))
                            : 'offen'}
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
                                unit: unitText(selected[index]),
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
                      unit: unitText(r),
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
