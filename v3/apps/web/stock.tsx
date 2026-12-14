import { useState } from 'react'
import { Button, day, money } from '../../packages/ui/index.tsx'

import { sum } from '../../packages/core/schema.ts'
import { inventory, consumption } from '../../packages/reporting/business.ts'
import { units } from '../../packages/invoices/ledger.ts'
import { number, csv, dateOf, Form, Stats, type View } from './business-ui.tsx'
export function Stock({ s, edit, save, run, go }: View) {
  const all = inventory(s),
    [selected, select] = useState(''),
    [only, filter] = useState(false),
    [search, find] = useState('')
  const rows = all.filter(
    (r) =>
      (!only || r.shortfall) &&
      [r.article.sku, r.article.name].join(' ').toLowerCase().includes(search.toLowerCase())
  )
  const current = rows.find((r) => r.article.id === selected) ?? rows[0]
  const stock = consumption(s)
  const qty = (n: number) => number(n / 1000)
  const unit = (r: typeof current) => units[r.article.measure ?? 'C62']
  return (
    <>
      <section className="stack">
        <div className="row">
          <h2>Materialbestand</h2>
          <Button onClick={() => go('Rechnungen')}>Zum Artikelstamm</Button>
        </div>
        <Stats
          data={{
            Artikel: all.length,
            'Unter Minimum': all.filter((r) => r.shortfall).length,
            'Wert zu Einkaufspreisen': money(sum(all.map((r) => r.cost ?? 0))),
            'Ohne Einkaufspreis': all.filter((r) => r.units && r.cost === undefined).length,
          }}
        />
        <div className="tools">
          <input
            type="search"
            aria-label="Lager durchsuchen"
            placeholder="Artikel oder Nummer"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <label className="check">
            <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
            Unter Minimum
          </label>
          <Button
            onClick={() =>
              csv('Bestand-' + s.year, [
                ['SKU', 'Artikel', 'Einheit', 'Bestand', 'Minimum', 'Nachbestellen'],
                ...rows.map((r) => [
                  r.article.sku!,
                  r.article.name,
                  unit(r),
                  r.units / 1000,
                  r.min / 1000,
                  r.shortfall / 1000,
                ]),
              ])
            }
          >
            Bestand als CSV
          </Button>
        </div>
        {!rows.length && (
          <p className="note">
            {all.length
              ? 'Keine Treffer.'
              : 'Zuerst unter Rechnungen einen Artikel mit Artikelnummer anlegen.'}
          </p>
        )}
        {rows.map((r) => (
          <button
            key={r.article.id}
            aria-pressed={r === current}
            className="stock-row row"
            onClick={() => select(r.article.id)}
          >
            <span>
              {r.article.sku} · {r.article.name}
            </span>
            <b>
              {qty(r.units)} {unit(r)}
            </b>
            <span>{r.shortfall ? 'Fehlen ' + qty(r.shortfall) : 'Minimum ' + qty(r.min)}</span>
          </button>
        ))}
      </section>
      {current && (
        <section key={current.article.id} className="stack">
          <h2>
            {current.article.name} · {qty(current.units)} {unit(current)}
          </h2>
          {edit && (
            <>
              <Form
                key={s.business?.moves.length}
                submit={async (f) => {
                  await save({
                    type: 'movement',
                    payload: {
                      date: f.date,
                      article: current.article.id,
                      units: Math.round(+f.quantity * 1000) * Number(f.sign),
                      reason: f.reason,
                    },
                  })
                }}
              >
                <div className="pair">
                  <label>
                    Bewegung
                    <select name="sign">
                      <option value="1">Zugang</option>
                      <option value="-1">Abgang</option>
                    </select>
                  </label>
                  <label>
                    Menge in {unit(current)}
                    <input name="quantity" type="number" step=".001" min=".001" max="100000" required />
                  </label>
                  <label>
                    Datum
                    <input name="date" type="date" defaultValue={dateOf(s)} required />
                  </label>
                  <label>
                    Grund oder Referenz
                    <input name="reason" maxLength={120} required />
                  </label>
                </div>
                <Button type="submit" className="primary">
                  Bewegung speichern
                </Button>
              </Form>
              <Form
                submit={(f) =>
                  save({
                    type: 'minimum',
                    payload: { article: current.article.id, units: Math.round(+f.min * 1000) },
                  })
                }
              >
                <div className="tools">
                  <label>
                    Mindestbestand
                    <input
                      name="min"
                      required
                      type="number"
                      step=".001"
                      min="0"
                      max="100000"
                      defaultValue={current.min / 1000}
                    />
                  </label>
                  <Button type="submit">Minimum ändern</Button>
                </div>
              </Form>
            </>
          )}
          {s.business?.moves
            .filter((m) => m.article === current.article.id)
            .slice()
            .reverse()
            .map((m) => (
              <div className="row block" key={m.id}>
                <span>
                  {day(m.date)} · {m.reason}
                </span>
                <b>
                  {m.units > 0 ? '+' : ''}
                  {qty(m.units)} {unit(current)}
                </b>
              </div>
            ))}
        </section>
      )}
      {!!stock.length && (
        <section className="stack">
          <h2>Material aus Aufträgen</h2>
          <small>
            Passende Artikelnummer und Einheit. Bereits manuell gebuchte Entnahmen nicht erneut
            übernehmen.
          </small>
          {stock.map(({ job, item, article, units }) => (
            <div className="row" key={item.id}>
              <span>
                {job} · {article.name} · {day(item.date)}
              </span>
              {edit && (
                <Button
                  disabled={units < Math.round(item.line.quantity * 1000)}
                  onClick={() =>
                    run({
                      type: 'movement',
                      payload: {
                        article: article.id,
                        date: item.date,
                        units: -Math.round(item.line.quantity * 1000),
                        reason: 'Auftrag ' + job,
                        jobItem: item.id,
                      },
                    })
                  }
                >
                  {number(item.line.quantity)} entnehmen
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  )
}
