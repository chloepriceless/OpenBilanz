import { Sourcing } from './sourcing.tsx'
import { useState } from 'react'
import { Button, day, money } from '../../packages/ui/index.tsx'
import { cents, check, sum } from '../../packages/core/schema.ts'
import { units } from '../../packages/invoices/ledger.ts'
import { inventory } from '../../packages/reporting/business.ts'
import { purchases } from '../../packages/reporting/purchases.ts'
import { number, csv, euro, dateOf, Form, Stats, type View } from './business-ui.tsx'

const qty = (value: number) => number(value / 1000)
const milli = (value: string) => Math.round(Number(value) * 1000)
type Order = ReturnType<typeof purchases>[number]
function orderCSV(order: Order) {
  csv('Bestellung-' + order.number.replace(/[^A-Za-z0-9_-]/g, '-'), [
    [
      'Bestellung',
      'Lieferant',
      'Datum',
      'Liefertermin',
      'Artikelnummer',
      'Artikel',
      'Einheit',
      'Bestellmenge',
      'Netto je Einheit EUR',
      'Eingegangen',
      'Offen',
      'Status',
    ],
    ...order.items.map((i) => [
      order.number,
      order.vendor,
      order.date,
      order.expected ?? '',
      i.sku,
      i.name,
      units[i.measure],
      i.units / 1000,
      i.price ? i.price / 100 : '',
      i.delivered / 1000,
      i.open / 1000,
      order.status,
    ]),
  ])
}
function OrderDetails({ order, s, edit, save }: { order: Order } & View) {
  const [mode, pick] = useState('')
  const rows = order.items.filter((i) => i.open > 0)
  const deliveries = s.business?.moves.filter((m) => m.order === order.id) ?? []
  const net = order.items.every((i) => i.price)
    ? sum(order.items.map((i) => Number((BigInt(i.units) * BigInt(i.price!) + 500n) / 1000n)))
    : undefined
  return (
    <section className="stack">
      <div className="row">
        <div>
          <h2>
            {order.number} · {order.vendor}
          </h2>
          <small>
            Bestellt am {day(order.date)}
            {order.expected ? ' · Lieferung bis ' + day(order.expected) : ''}
          </small>
        </div>
        <span className="badge">
          {order.status}
          {order.overdue ? ' · überfällig' : ''}
        </span>
      </div>
      {order.items.map((i) => (
        <div className="row block" key={i.article}>
          <span>
            <b>
              {i.sku} · {i.name}
            </b>
            <small>
              {qty(i.units)} {units[i.measure]} bestellt ·{' '}
              {i.price ? money(i.price) + ' netto je Einheit' : 'Preis offen'}
            </small>
          </span>
          <span>
            {qty(i.delivered)} geliefert · {qty(i.open)} offen
          </span>
        </div>
      ))}
      <div className="row">
        <b>{net === undefined ? 'Einkaufspreise unvollständig' : money(net) + ' Bestellwert netto'}</b>
        <Button onClick={() => orderCSV(order)}>Bestellung als CSV</Button>
      </div>
      {!!deliveries.length && (
        <details>
          <summary>Wareneingänge anzeigen</summary>
          {deliveries.map((m) => (
            <p key={m.id}>
              {day(m.date)} · {m.reason} · {order.items.find((i) => i.article === m.article)?.name} ·{' '}
              {qty(m.units)}
            </p>
          ))}
        </details>
      )}
      {order.cancel && <p>Stornogrund · {order.cancel}</p>}
      {edit && order.open && (
        <>
          <div className="tools">
            <Button
              aria-pressed={mode === 'receive'}
              onClick={() => pick(mode === 'receive' ? '' : 'receive')}
            >
              Wareneingang erfassen
            </Button>
            <Button
              aria-pressed={mode === 'cancel'}
              onClick={() => pick(mode === 'cancel' ? '' : 'cancel')}
            >
              Restmenge stornieren
            </Button>
          </div>
          {mode === 'receive' && (
            <Form
              submit={async (f) => {
                const items = rows.flatMap((i, n) =>
                  f['qty' + n] && +f['qty' + n] > 0
                    ? [{ article: i.article, units: milli(f['qty' + n]) }]
                    : []
                )
                check(items.length, 'Mindestens eine Liefermenge eingeben.')
                await save({
                  type: 'receivePurchase',
                  id: order.id,
                  date: f.date,
                  reference: f.reference,
                  items,
                })
                pick('')
              }}
            >
              <div className="pair">
                <label>
                  Lieferdatum
                  <input
                    name="date"
                    type="date"
                    min={order.date}
                    defaultValue={dateOf(s) < order.date ? order.date : dateOf(s)}
                    required
                  />
                </label>
                <label>
                  Lieferscheinnummer
                  <input name="reference" maxLength={60} required />
                </label>
              </div>
              <small>
                Nur die tatsächlich eingegangenen Mengen eintragen. Leere Felder bleiben offen.
              </small>
              {rows.map((i, n) => (
                <label key={i.article}>
                  {i.name} · Eingang in {units[i.measure]}
                  <input
                    name={'qty' + n}
                    type="number"
                    step=".001"
                    min="0"
                    max={i.open / 1000}
                    placeholder={'Offen · ' + qty(i.open)}
                  />
                </label>
              ))}
              <Button className="primary" type="submit">
                Ins Lager übernehmen
              </Button>
            </Form>
          )}
          {mode === 'cancel' && (
            <Form submit={(f) => save({ type: 'cancelPurchase', id: order.id, reason: f.reason })}>
              <label>
                Stornogrund
                <input required name="reason" maxLength={120} />
              </label>
              <small>
                Bereits erfasste Lieferungen bleiben im Lager. Die Änderung gilt nur in OpenBilanz.
              </small>
              <Button type="submit">Storno bestätigen</Button>
            </Form>
          )}
        </>
      )}
    </section>
  )
}
export function Purchasing(p: View) {
  const { s, save, edit, go } = p
  const stock = inventory(s).filter((r) => !r.article.archived)
  const suggested = stock.filter((r) => r.reorder > 0)
  const suppliers = s.contacts.filter((c) => c.kind !== 'Kunde' && !c.archived)
  const orders = purchases(s).reverse()
  const [basket, select] = useState<string[]>([]),
    [adding, toggle] = useState(false),
    [filter, set] = useState('Offen'),
    [search, find] = useState('')
  const rows = orders.filter(
    (o) =>
      (filter === 'Alle' ||
        (filter === 'Überfällig' ? o.overdue : filter === 'Offen' ? o.open : !o.open)) &&
      [o.number, o.vendor, ...o.items.map((i) => i.sku + ' ' + i.name)]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase())
  )
  const items = stock.filter((r) => basket.includes(r.article.id))
  const available = !!(stock.length && suppliers.length)
  return (
    <>
      <section className="stack">
        <div className="row">
          <h2>Einkauf und Liefertermine</h2>
          {edit && available && (
            <Button
              className="primary"
              onClick={() => {
                toggle(!adding)
                select([])
              }}
            >
              {adding ? 'Verwerfen' : 'Neue Bestellung'}
            </Button>
          )}
        </div>
        <Stats
          data={{
            Nachbestellen: suggested.length,
            'Offene Bestellungen': orders.filter((o) => o.open).length,
            Teillieferungen: orders.filter((o) => o.status === 'Teillieferung').length,
            Überfällig: orders.filter((o) => o.overdue).length,
          }}
        />
        <Sourcing />
        {!available && (
          <div className="tools">
            {!suppliers.length && <Button onClick={() => go('Kontakte')}>Lieferanten anlegen</Button>}
            {!stock.length && <Button onClick={() => go('Rechnungen')}>Lagerartikel anlegen</Button>}
          </div>
        )}
        {!!suggested.length && (
          <>
            <h3>Bestellvorschläge</h3>
            <small>
              Vom Mindestbestand sind Lagerbestand und offene Bestellungen bereits abgezogen.
            </small>
            {suggested.map((r) => (
              <div className="row" key={r.article.id}>
                <div>
                  {r.article.sku} · {r.article.name}
                  <small>
                    {qty(r.units)} verfügbar · {qty(r.ordered)} bestellt · Minimum {qty(r.min)}
                  </small>
                </div>
                <b>
                  {qty(r.reorder)} {units[r.article.measure ?? 'C62']} fehlen
                </b>
                {edit && available && (
                  <Button
                    disabled={basket.includes(r.article.id) || basket.length >= 100}
                    onClick={() => {
                      select([...basket, r.article.id])
                      toggle(true)
                    }}
                  >
                    Hinzufügen
                  </Button>
                )}
              </div>
            ))}
            {edit && available && !adding && (
              <Button
                onClick={() => {
                  select(suggested.slice(0, 100).map((r) => r.article.id))
                  toggle(true)
                }}
              >
                {suggested.length === 1
                  ? 'Vorschlag übernehmen'
                  : Math.min(100, suggested.length) + ' Vorschläge übernehmen'}
              </Button>
            )}
          </>
        )}
      </section>
      {adding && edit && (
        <section className="stack">
          <h2>Lieferantenbestellung erfassen</h2>
          <Form
            submit={async (f) => {
              check(items.length, 'Mindestens einen Artikel auswählen.')
              await save({
                type: 'purchase',
                payload: {
                  number: f.number,
                  supplier: f.supplier,
                  date: f.date,
                  expected: f.expected || undefined,
                  items: items.map((r) => ({
                    article: r.article.id,
                    units: milli(f['qty' + r.article.id]),
                    price: f['price' + r.article.id] ? cents(f['price' + r.article.id]) : undefined,
                  })),
                },
              })
              select([])
              toggle(false)
              find('')
              set('Offen')
            }}
          >
            <div className="pair">
              <label>
                Lieferant
                <select name="supplier" required defaultValue="">
                  <option value="">Bitte auswählen</option>
                  {suppliers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Bestellnummer
                <input name="number" required maxLength={50} />
              </label>
              <label>
                Bestellt am
                <input name="date" type="date" required defaultValue={dateOf(s)} />
              </label>
              <label>
                Erwartete Lieferung
                <input name="expected" type="date" />
              </label>
            </div>
            <label>
              Artikel hinzufügen
              <select
                disabled={basket.length >= 100}
                value=""
                onChange={(e) => {
                  if (e.target.value) select([...basket, e.target.value])
                }}
              >
                <option value="">Artikel auswählen</option>
                {stock
                  .filter((r) => !basket.includes(r.article.id))
                  .map((r) => (
                    <option value={r.article.id} key={r.article.id}>
                      {r.article.sku} · {r.article.name}
                    </option>
                  ))}
              </select>
            </label>
            {items.map(({ article: r, reorder, ordered, units: onHand }) => (
              <div className="block" key={r.id}>
                <div className="row">
                  <div>
                    <b>
                      {r.sku} · {r.name}
                    </b>
                    <small>
                      Bestand {qty(onHand)} · bestellt {qty(ordered)}
                    </small>
                  </div>
                  <Button onClick={() => select(basket.filter((x) => x !== r.id))}>Entfernen</Button>
                </div>
                <div className="pair">
                  <label>
                    Menge in {units[r.measure ?? 'C62']}
                    <input
                      name={'qty' + r.id}
                      type="number"
                      required
                      min=".001"
                      step=".001"
                      max="100000"
                      defaultValue={reorder ? reorder / 1000 : 1}
                    />
                  </label>
                  <label>
                    Netto je Einheit in €
                    <input
                      inputMode="decimal"
                      name={'price' + r.id}
                      defaultValue={r.purchaseCents ? euro(r.purchaseCents) : ''}
                    />
                  </label>
                </div>
              </div>
            ))}
            <p className="note">
              Speichern dokumentiert die Bestellung in OpenBilanz. Es wird keine Bestellung an den
              Lieferanten gesendet.
            </p>
            <Button type="submit" className="primary" disabled={!items.length}>
              Bestellung speichern
            </Button>
          </Form>
        </section>
      )}
      <section className="stack">
        <div className="row">
          <h2>Bestellungen</h2>
          <div className="tools">
            <select aria-label="Bestellstatus" value={filter} onChange={(e) => set(e.target.value)}>
              {['Offen', 'Überfällig', 'Erledigt', 'Alle'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <input
              type="search"
              aria-label="Bestellungen durchsuchen"
              value={search}
              onChange={(e) => find(e.target.value)}
              placeholder="Nummer, Lieferant, Artikel"
            />
          </div>
        </div>
        {!rows.length && <small>Keine Bestellungen für diese Auswahl.</small>}
      </section>
      {rows.map((o) => (
        <OrderDetails key={o.id} order={o} {...p} />
      ))}
    </>
  )
}
