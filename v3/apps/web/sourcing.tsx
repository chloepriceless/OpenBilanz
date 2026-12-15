import { useState, useRef, useImperativeHandle, type Ref } from 'react'
import { Button, download, money } from '../../packages/ui/index.tsx'
import { check } from '../../packages/core/schema.ts'
import { units } from '../../packages/invoices/ledger.ts'
import {
  amount,
  compare,
  decodeTrade,
  netPrice,
  parseTrade,
  selectedSheet,
  shopXML,
  type Product,
  type Vendor,
} from '../../packages/invoices/trade.ts'
import { errorText } from './letters.tsx'
type Pick = { v: Vendor; p: Product }
const price = (n: number | undefined) =>
  n == null
    ? 'offen'
    : n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 6 }) + ' €'
const qty = (n: number) => String(n).replace('.', ',')
const terms = (p: Product) => [p.sku, p.text, p.gtin, p.group].join(' ').toLowerCase()
export type SourcesHandle = { open: (f: File) => Promise<void> }
export function Sourcing({
  useSheet,
  ref,
}: {
  ref?: Ref<SourcesHandle>
  useSheet?: (s: ReturnType<typeof selectedSheet>) => void
}) {
  const [vendors, set] = useState<Vendor[]>([])
  const [current, focus] = useState(0)
  const [query, search] = useState('')
  const [selected, select] = useState<Array<Pick & { quantity: string }>>([])
  const [offers, add] = useState<Pick[]>([])
  const [quantity, change] = useState('1')
  const [encoding, charset] = useState('auto')
  const [error, warn] = useState('')
  const [limit, more] = useState(30)
  const [busy, wait] = useState(false)
  const detail = useRef<HTMLDetailsElement>(null)
  const vendor = vendors[current]
  const [reference, base] = useState<number>()
  async function load(files: File[]) {
    if (!files.length) return
    wait(true)
    warn('')
    try {
      check(vendors.length + files.length <= 12, 'Maximal zwölf Dateien gleichzeitig öffnen.')
      check(files.reduce((n, f) => n + f.size, 0) <= 25_000_000, 'Maximal 25 MB je Upload.')
      const batch: Vendor[] = []
      let size = vendors.reduce((n, v) => n + v.catalog.rows.length, 0)
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const text = decodeTrade(bytes, encoding)
        const ref = reference === undefined ? undefined : vendors[reference]
        const patch = /^P;[AN];/m.test(text) && !/^A;[AN];/m.test(text)
        if (patch)
          check(
            ref?.catalog.format === 'DATANORM 4',
            'Bei DATPREIS zuerst die passende Bezugsdatei wählen.'
          )
        const catalog = parseTrade(
          text,
          patch || /<(?:[\w.-]+:)?GAEB\b/.test(text) ? ref?.catalog : undefined
        )
        size += catalog.rows.length
        check(size <= 150000, 'Maximal 150.000 Artikel über alle geöffneten Dateien.')
        batch.push({
          catalog,
          name: patch ? ref!.name + ' · ' + file.name : file.name,
          discount: '',
          freight: '0',
        })
      }
      focus(vendors.length)
      set([...vendors, ...batch])
      search('')
      more(30)
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  useImperativeHandle(ref, () => ({
    async open(f: File) {
      if (detail.current) detail.current.open = true
      await load([f])
    },
  }))
  function tryRun(fn: () => void) {
    warn('')
    try {
      fn()
    } catch (e) {
      warn(errorText(e))
    }
  }
  function toggle(v: Vendor, p: Product, q = qty(p.qty)) {
    if (selected.some((x) => x.p === p)) select(selected.filter((x) => x.p !== p))
    else {
      check(selected.length < 100, 'Maximal 100 Positionen.')
      select([...selected, { v, p, quantity: q }])
    }
  }
  function compareProduct(v: Vendor, p: Product) {
    if (offers.some((x) => x.p === p)) {
      add(offers.filter((x) => x.p !== p))
      return
    }
    if (!offers.length) {
      change(qty(p.qty))
      const linked = vendors
        .filter((w) => w !== v)
        .flatMap((w) => {
          if (!p.gtin && !p.oz) return []
          const candidates = w.catalog.rows.filter(
            (r) =>
              r.measure === p.measure &&
              ((p.gtin && r.gtin === p.gtin) ||
                (p.oz && r.oz === p.oz && v.catalog.boqName && w.catalog.boqName === v.catalog.boqName))
          )
          return candidates.length === 1 ? [{ v: w, p: candidates[0] }] : []
        })
      add([{ v, p }, ...linked])
    } else {
      check(p.measure === offers[0].p.measure, 'Nur identische Einheiten vergleichen.')
      add([...offers, { v, p }])
    }
  }
  function patch(v: Vendor, fields: Partial<Vendor>) {
    const changed = { ...v, ...fields }
    set(vendors.map((w) => (w === v ? changed : w)))
    add(offers.map((x) => (x.v === v ? { ...x, v: changed } : x)))
    select(selected.map((x) => (x.v === v ? { ...x, v: changed } : x)))
  }
  const filters = query.toLowerCase().trim().split(/\s+/)
  const hits = !query.trim()
    ? (vendor?.catalog.rows ?? [])
    : (vendor?.catalog.rows.filter((p) => {
        const key = terms(p)
        return filters.every((t) => key.includes(t))
      }) ?? [])
  const compared = offers
    .map((x) => {
      try {
        return { ...x, total: compare(x.v, x.p, quantity) }
      } catch {
        return { ...x, total: undefined }
      }
    })
    .sort((a, b) => (a.total ?? Infinity) - (b.total ?? Infinity))
  const product = ({ p, v, quantity }: Pick & { quantity: string }) => ({
    ...p,
    qty: amount(quantity),
    net: netPrice(v, p),
  })
  function reset() {
    set([])
    select([])
    add([])
    focus(0)
    search('')
    base(undefined)
    warn('')
    more(30)
  }
  return (
    <details className="sourcing" ref={detail}>
      <summary>Lieferanten vergleichen · DATANORM, GAEB und IDS Connect</summary>
      <div className="stack">
        <small>
          Öffne je Lieferant einen Katalog oder Warenkorb. Dateien bleiben bis zum Schließen dieser
          Ansicht im Arbeitsspeicher. Bis 25 MB pro Upload.
        </small>
        <div className="source-fields">
          <label>
            Kataloge und Angebote
            <input
              type="file"
              multiple
              disabled={busy}
              onChange={(e) => {
                void load(Array.from(e.target.files ?? []))
                e.target.value = ''
              }}
            />
          </label>
          <label>
            Zeichensatz
            <select value={encoding} onChange={(e) => charset(e.target.value)}>
              <option value="auto">UTF-8, sonst DOS</option>
              <option value="dos">DOS 850</option>
              <option value="windows-1252">Windows 1252</option>
            </select>
          </label>
          {vendor && (
            <label>
              Bezugsdatei für DATPREIS oder X84
              <select
                value={reference ?? ''}
                onChange={(e) => base(e.target.value === '' ? undefined : +e.target.value)}
              >
                <option value="">Keine</option>
                {vendors.map(
                  (v, i) =>
                    ['GAEB X83', 'DATANORM 4'].includes(v.catalog.format) && (
                      <option key={i} value={i}>
                        {v.name}
                      </option>
                    )
                )}
              </select>
            </label>
          )}
        </div>
        <small>
          DATANORM 4 und DATPREIS · GAEB DA XML · IDS-Warenkörbe · CSV mit Netto-Spalte · OCI und
          weitere Warenkorbformate.{' '}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://github.com/chloepriceless/OpenBilanz/blob/main/v3/EINKAUF.md"
          >
            Anleitung und Shop-Anbindung
          </a>
        </small>
        {busy && <p role="status">Dateien werden gelesen …</p>}
        {error && <p role="alert">{error}</p>}
        {vendor && (
          <>
            <div className="source-fields">
              <label>
                Geöffnete Datei
                <select
                  value={current}
                  onChange={(e) => {
                    focus(+e.target.value)
                    more(30)
                    warn('')
                  }}
                >
                  {vendors.map((v, i) => (
                    <option key={i} value={i}>
                      {i + 1} · {v.name} ({v.catalog.rows.length})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Lieferant
                <input
                  maxLength={100}
                  value={vendor.name}
                  onChange={(e) => patch(vendor, { name: e.target.value })}
                />
              </label>
              <label>
                Fracht netto in EUR
                <input
                  inputMode="decimal"
                  value={vendor.freight}
                  onChange={(e) => patch(vendor, { freight: e.target.value })}
                />
              </label>
              {vendor.catalog.format === 'DATANORM 4' && (
                <label>
                  Rabatt auf Listenpreise (%)
                  <input
                    placeholder="Offen · 0 für Listenpreis"
                    inputMode="decimal"
                    value={vendor.discount}
                    onChange={(e) => patch(vendor, { discount: e.target.value })}
                  />
                </label>
              )}
            </div>
            {vendor.catalog.format.startsWith('GAEB') &&
              vendor.catalog.rows.some((p) => p.net !== undefined) && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!vendor.confirmed}
                    onChange={(e) => patch(vendor, { confirmed: e.target.checked })}
                  />
                  Einheitspreise als Netto-Einkaufspreise übernehmen
                </label>
              )}
            <b>
              {vendor.catalog.format} · {hits.length} Treffer
            </b>
            {vendor.catalog.hints.map((h) => (
              <small key={h}>{h}</small>
            ))}
            <label>
              Artikel oder Position suchen
              <input
                type="search"
                value={query}
                placeholder="Text, Artikelnummer, GTIN, Rabattgruppe oder OZ"
                onChange={(e) => {
                  search(e.target.value)
                  more(30)
                }}
              />
            </label>
            <div className="cart-rows" key={current}>
              {hits.slice(0, limit).map((p, i) => (
                <div className="source-row" key={i}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={selected.some((x) => x.p === p)}
                      onChange={() => tryRun(() => toggle(vendor, p))}
                    />
                    <span>
                      {p.special && <b>Sonderposition prüfen · </b>}
                      {p.sku} {p.text}
                      <small>
                        {qty(p.qty)} {units[p.measure]} · EK {price(netPrice(vendor, p))} je{' '}
                        {units[p.measure]} {p.list && ' · Liste ' + price(p.list)}{' '}
                        {vendor.catalog.format.startsWith('GAEB') &&
                          p.net !== undefined &&
                          !vendor.confirmed &&
                          ' · EP ' + price(p.net)}{' '}
                        {p.group && ' · Rabattgruppe ' + p.group} {p.gtin && ' · GTIN ' + p.gtin}
                      </small>
                    </span>
                  </label>
                  <Button onClick={() => tryRun(() => compareProduct(vendor, p))}>
                    {offers.some((x) => x.p === p) ? 'Aus Vergleich entfernen' : 'Vergleichen'}
                  </Button>
                </div>
              ))}
              {hits.length > limit && (
                <Button onClick={() => more(limit + 50)}>Weitere anzeigen</Button>
              )}
            </div>
            <div className="tools">
              <Button
                disabled={!hits.length || hits.length > 100 || hits.some((p) => p.special)}
                onClick={() =>
                  tryRun(() => {
                    const next = [
                      ...selected,
                      ...hits
                        .filter((p) => !selected.some((x) => x.p === p))
                        .map((p) => ({ p, v: vendor, quantity: qty(p.qty) })),
                    ]
                    check(next.length <= 100, 'Maximal 100 Positionen auswählen.')
                    select(next)
                  })
                }
              >
                Treffer auswählen
              </Button>
              <Button disabled={busy} onClick={reset}>
                Alle Dateien schließen
              </Button>
            </div>
            {!!offers.length && (
              <section className="stack">
                <h3>Preisvergleich</h3>
                <small>
                  Gleiche GTIN oder Ordnungszahl und Einheit werden vorgeschlagen. Andere Artikel über
                  „Vergleichen“ ergänzen. Gleichwertigkeit und Preisstaffeln prüfen. Hier zählt die
                  Fracht einmal je Alternative.
                </small>
                <label>
                  Vergleichsmenge in {units[offers[0].p.measure]}
                  <input
                    inputMode="decimal"
                    value={quantity}
                    onChange={(e) => change(e.target.value)}
                  />
                </label>
                {compared.map(({ v, p, total }, i) => (
                  <div key={i} className="source-row">
                    <div>
                      <b>
                        {v.name} ·{' '}
                        {total === undefined ? 'Preis, Fracht oder Menge prüfen' : money(total)}
                      </b>
                      <small>
                        {p.sku} {p.text} · je {units[p.measure]} {price(netPrice(v, p))} · Fracht{' '}
                        {v.freight} €
                      </small>
                      {i > 0 && total !== undefined && compared[0].total !== undefined && (
                        <small>+ {money(total - compared[0].total)} zur günstigsten Alternative</small>
                      )}
                    </div>
                    <Button
                      disabled={total === undefined}
                      onClick={() =>
                        tryRun(() => {
                          const next = selected.filter((x) => !offers.some((y) => y.p === x.p))
                          check(next.length < 100, 'Maximal 100 Positionen.')
                          select([...next, { v, p, quantity }])
                          add([])
                        })
                      }
                    >
                      Angebot wählen
                    </Button>
                  </div>
                ))}
                <Button onClick={() => add([])}>Vergleich leeren</Button>
              </section>
            )}
            {!!selected.length && (
              <>
                <h3>Materialauswahl · {selected.length}</h3>
                <div className="cart-rows">
                  {selected.map(({ p, v, quantity }, i) => (
                    <div className="source-row" key={i}>
                      <div>
                        {p.text}
                        <small>
                          {v.name} · {p.sku} · EK {price(netPrice(v, p))} je {units[p.measure]}
                        </small>
                      </div>
                      <label>
                        Menge
                        <input
                          inputMode="decimal"
                          value={quantity}
                          onChange={(e) =>
                            select(
                              selected.map((x) => (x.p === p ? { ...x, quantity: e.target.value } : x))
                            )
                          }
                        />
                      </label>
                      <Button onClick={() => toggle(v, p)}>Entfernen</Button>
                    </div>
                  ))}
                </div>
                <small>
                  Fracht bleibt separat. Prüfe offene Preise und Sonderpositionen. Die Kalkulation
                  erhält eine Kopie der Auswahl.
                </small>
                <div className="tools">
                  {useSheet && (
                    <Button
                      className="primary"
                      onClick={() =>
                        tryRun(() => {
                          useSheet(selectedSheet(selected.map(product)))
                          if (detail.current) detail.current.open = false
                        })
                      }
                    >
                      Zur Kalkulation
                    </Button>
                  )}
                  <Button
                    onClick={() =>
                      tryRun(() => {
                        check(
                          new Set(selected.map((x) => x.v)).size === 1,
                          'IDS-Warenkorb für genau einen Lieferanten zusammenstellen.'
                        )
                        download(shopXML(selected.map(product)), 'IDS-Warenkorb.xml', 'application/xml')
                      })
                    }
                  >
                    IDS-Warenkorb laden
                  </Button>
                  <Button onClick={() => select([])}>Auswahl leeren</Button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </details>
  )
}
