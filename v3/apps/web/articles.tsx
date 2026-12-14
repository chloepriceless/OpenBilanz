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
  const price = useRef<HTMLInputElement>(null)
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
    show(value)
  }
  return (
    <section className="stack">
      <div className="row">
        <h2>Artikel und Freitextvorlagen</h2>
        {approve && (
          <div className="tools">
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
          <small>{[a.sku, a.text].filter(Boolean).join(' · ')}</small>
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
                  sku: f.sku.trim() || undefined,
                  name: f.name,
                  text: f.text,
                  quantity: Number(f.quantity.replace(',', '.')),
                  measure: f.measure,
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
              <input name="sku" required={!template} maxLength={80} defaultValue={original?.sku} />
            </label>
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
            <MaterialCalculator
              defaults={s.pricing}
              apply={(v) => {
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
