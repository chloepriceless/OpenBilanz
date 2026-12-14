import { CartImport } from './cart-import.tsx'
import type { Input } from './invoice-lines.tsx'
import { matchGroup } from '../../packages/invoices/pricing.ts'
import { MaterialCalculator } from './pricing.tsx'
import { useState, useRef } from 'react'
import { Plus, Package, TextCursorInput } from 'lucide-react'
import { Button, Panel, money } from '../../packages/ui/index.tsx'
import { article, cents, type State } from '../../packages/core/schema.ts'
import { units } from '../../packages/invoices/ledger.ts'
import { errorText, readForm } from './letters.tsx'
import type { Save } from './forms.tsx'

export type Article = State['articles'][number]
export const numberText = (n: number) => String(n).replace('.', ',')
export const measures = Object.entries(units).map(([v, label]) => (
  <option key={v} value={v}>
    {label}
  </option>
))
export function Articles({ s, approve, save }: { s: State; approve: boolean; save: Save }) {
  const groups = s.pricing?.groups ?? []
  const [groupId, group] = useState('')
  const [sku, setSku] = useState('')
  const autoGroup = matchGroup(groups, sku, [])
  const effective = groups.find((g) => g.id === groupId) ?? autoGroup
  const price = useRef<HTMLInputElement>(null),
    purchase = useRef<HTMLInputElement>(null)
  const [importing, load] = useState(false)
  const [edit, show] = useState<Article | 'Artikel' | 'Vorlage'>(),
    [query, search] = useState(''),
    [archived, archive] = useState(false),
    [error, warn] = useState('')
  const original = typeof edit === 'object' ? edit : undefined
  const kind = typeof edit === 'string' ? edit : original?.kind
  const template = kind === 'Vorlage'
  const items = s.articles.filter(
    (a) =>
      !!a.archived === archived &&
      [a.name, a.sku, a.text].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  )
  function open(value: typeof edit) {
    warn('')
    group(typeof value === 'object' ? (value.groupId ?? '') : '')
    setSku(typeof value === 'object' ? (value.sku ?? '') : '')
    show(value)
  }
  return (
    <section className="stack">
      <div className="row">
        <h2>Artikel und Freitextvorlagen</h2>
        {approve && (
          <div className="tools">
            <Button onClick={() => load(true)}>Artikel importieren</Button>
            <Button onClick={() => open('Vorlage')}>
              <TextCursorInput />
              Vorlage anlegen
            </Button>
            <Button className="primary" onClick={() => open('Artikel')}>
              <Plus />
              Artikel anlegen
            </Button>
          </div>
        )}
      </div>
      <small>
        Positionen werden als Kopie in die Rechnung eingefügt und können dort angepasst werden.
      </small>
      <div className="tools">
        <input
          type="search"
          aria-label="Artikel suchen"
          placeholder="Artikelnummer oder Text"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Button aria-pressed={archived} onClick={() => archive(!archived)}>
          {archived ? 'Aktive Artikel' : 'Archiv anzeigen'}
        </Button>
      </div>
      {!items.length && <p>Keine passenden Artikel oder Vorlagen.</p>}
      {error && !edit && <p role="alert">{error}</p>}
      {items.map((a) => (
        <div key={a.id} className="block">
          <div className="row">
            <b>
              {a.kind === 'Artikel' ? <Package /> : <TextCursorInput />} {a.name}
            </b>
            <span>
              {a.unitCents ? money(a.unitCents) + ' netto' : 'Preis offen'} /{' '}
              {units[a.measure ?? 'C62']}
            </span>
          </div>
          <small>
            {[groups.find((g) => g.id === a.groupId)?.name, a.sku, a.text].filter(Boolean).join(' · ')}
          </small>
          {approve && (
            <div className="tools">
              <Button onClick={() => open(a)}>Bearbeiten</Button>
              <Button
                onClick={() =>
                  save({ type: 'archiveArticle', id: a.id, archived: !a.archived }).catch((e) =>
                    warn(errorText(e))
                  )
                }
              >
                {a.archived ? 'Aktivieren' : 'Archivieren'}
              </Button>
            </div>
          )}
        </div>
      ))}
      {importing && <CatalogImport s={s} save={save} close={() => load(false)} />}
      {edit && (
        <Panel title={kind + (original ? ' bearbeiten' : ' anlegen')} onClose={() => open(undefined)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              warn('')
              try {
                const f = readForm(e.currentTarget)
                const payload = article.parse({
                  kind,
                  groupId: groupId || undefined,
                  sku: f.sku.trim() || undefined,
                  name: f.name,
                  text: f.text,
                  quantity: Number(f.quantity.replace(',', '.')),
                  measure: f.measure,
                  purchaseCents: f.purchase?.trim() ? cents(f.purchase) : undefined,
                  unitCents: f.price.trim() ? cents(f.price) : undefined,
                  rate: f.rate === '' ? undefined : Number(f.rate),
                })
                await save({ type: 'article', id: original?.id, payload })
                open(undefined)
              } catch (e) {
                warn(errorText(e))
              }
            }}
          >
            <label>
              Interner Name
              <input name="name" required maxLength={100} defaultValue={original?.name} />
            </label>
            <label>
              Artikelnummer{template ? ' (optional)' : ''}
              <input
                name="sku"
                required={!template}
                maxLength={80}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
              />
            </label>
            {!!groups.length && (
              <label>
                Warengruppe
                <select value={groupId} onChange={(e) => group(e.target.value)}>
                  <option value="">Automatisch · {autoGroup?.name ?? 'Allgemeine Kalkulation'}</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} · {g.rule.method === 'margin' ? 'Marge' : 'Aufschlag'}{' '}
                      {numberText(g.rule.bps / 100)} %
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Rechnungstext
              <textarea
                name="text"
                rows={3}
                required
                maxLength={400}
                defaultValue={original?.text}
                placeholder={template ? 'Wartung für {{Projekt}} im {{Monat}}' : 'Artikelbezeichnung'}
              />
            </label>
            {template && (
              <small>
                {
                  'Setze Platzhalter wie {{Projekt}} in den Text. Sie müssen in der Rechnung ersetzt werden. Preis und Steuersatz können offen bleiben.'
                }
              </small>
            )}
            <div className="pair">
              <label>
                Vorgabemenge
                <input
                  name="quantity"
                  required
                  inputMode="decimal"
                  defaultValue={numberText(original?.quantity ?? 1)}
                />
              </label>
              <label>
                Einheit
                <select name="measure" defaultValue={original?.measure ?? 'C62'}>
                  {measures}
                </select>
              </label>
            </div>
            <div className="pair">
              <label>
                Verkaufspreis netto (€)
                <input
                  ref={price}
                  name="price"
                  inputMode="decimal"
                  required={!template}
                  defaultValue={original?.unitCents ? numberText(original.unitCents / 100) : ''}
                />
              </label>
              <label>
                USt (%)
                <input
                  type="number"
                  name="rate"
                  min={0}
                  max={100}
                  required={!template}
                  defaultValue={original?.rate}
                />
              </label>
            </div>
            <label>
              Interner Einkaufspreis je Einheit (€)
              <input
                ref={purchase}
                defaultValue={original?.purchaseCents ? numberText(original.purchaseCents / 100) : ''}
                inputMode="decimal"
                name="purchase"
                placeholder="Optional"
              />
            </label>
            <MaterialCalculator
              key={effective?.id ?? 'standard'}
              defaults={
                s.pricing && {
                  ...s.pricing,
                  material: effective?.rule ?? s.pricing.material,
                }
              }
              apply={(v, cost) => {
                if (purchase.current) purchase.current.value = cost
                if (price.current) {
                  price.current.value = v
                  price.current.focus()
                }
              }}
            />
            {error && <p role="alert">{error}</p>}
            <Button type="submit" className="primary">
              {kind} speichern
            </Button>
          </form>
        </Panel>
      )}
    </section>
  )
}

function CatalogImport({ s, save, close }: { s: State; save: Save; close: () => void }) {
  const [rows, set] = useState<Input[]>([]),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const seen = new Set(s.articles.map((a) => a.sku?.toLowerCase()))
  const review = rows.map((r, i) => {
    const sku = r.sku.trim()
    let error = ''
    try {
      if (!sku) error = 'Artikelnummer fehlt'
      else if (seen.has(sku.toLowerCase())) error = 'Artikelnummer bereits vorhanden'
      else if (!r.unit || !r.rate) error = 'Verkaufspreis und USt prüfen'
      else {
        const item = article.parse({
          kind: 'Artikel',
          name: r.text.slice(0, 100),
          text: r.text,
          quantity: 1,
          sku,
          groupId: r.groupId,
          measure: r.measure,
          unitCents: cents(r.unit),
          rate: Number(r.rate),
          purchaseCents: r.cost && r.cost !== '0' ? cents(r.cost) : undefined,
        })
        seen.add(sku.toLowerCase())
        return { r, i, item }
      }
    } catch {
      error = 'Text, Nummer oder Preis prüfen'
    }
    return { r, i, error }
  })
  const payload = review.flatMap((r) => (r.item ? [r.item] : []))
  return (
    <Panel title="Artikel importieren" onClose={close}>
      <p>
        Übernimm Artikel aus dem Lieferantenwarenkorb oder einer Eingangsrechnung. Der Artikelstamm
        erhält pro Artikel eine Vorgabemenge von 1. Bereits vergebene Artikelnummern bleiben
        unverändert.
      </p>
      {!rows.length ? (
        <CartImport
          s={s}
          outgoing
          catalog
          capacity={100}
          lines={[]}
          update={set}
          insert={set}
          close={close}
        />
      ) : (
        <>
          <b>
            {payload.length} neue Artikel · {rows.length - payload.length} übersprungen
          </b>
          <div className="contact-preview">
            {review.map(({ r, item, i, error }) => (
              <div key={i} className="note">
                <b>
                  {r.sku} · {r.text}
                </b>
                <small>
                  {item
                    ? 'VK ' +
                      money(item.unitCents!) +
                      ' / ' +
                      units[r.measure] +
                      ' · ' +
                      item.rate +
                      ' % USt' +
                      (item.purchaseCents ? ' · EK ' + money(item.purchaseCents) : '')
                    : error}
                </small>
              </div>
            ))}
          </div>
          <Button
            onClick={() => {
              set([])
              warn('')
            }}
          >
            Neu auswählen
          </Button>
          <Button
            className="primary"
            disabled={!payload.length || busy}
            onClick={async () => {
              try {
                wait(true)
                await save({ type: 'importArticles', payload })
                close()
              } catch (e) {
                warn(errorText(e))
              } finally {
                wait(false)
              }
            }}
          >
            Artikel übernehmen ({payload.length})
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Panel>
  )
}
