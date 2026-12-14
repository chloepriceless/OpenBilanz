import { useState } from 'react'
import { Button, day, money } from '../../packages/ui/index.tsx'

import { check, sum } from '../../packages/core/schema.ts'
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
  const [correction, correct] = useState<string>()
  const [counting, count] = useState(false),
    [values, change] = useState<Record<string, string>>({})
  const counts = all.flatMap((r) => {
    const input = values[r.article.id]
    return input !== undefined && input !== ''
      ? [{ article: r.article.id, units: Math.round(Number(input) * 1000), expected: r.units }]
      : []
  })
  const qty = (n: number) => number(n / 1000)
  const unit = (r: typeof current) => units[r.article.measure ?? 'C62']
  return (
    <>
      <section className="stack">
        <div className="row">
          <h2>Materialbestand</h2>
          <div className="tools">
            {edit && !!all.length && (
              <Button
                aria-pressed={counting}
                onClick={() => {
                  correct(undefined)
                  count(!counting)
                  change({})
                }}
              >
                {counting ? 'Inventur abbrechen' : 'Inventur starten'}
              </Button>
            )}
            <Button onClick={() => go('Rechnungen')}>Zum Artikelstamm</Button>
          </div>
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
                ['SKU', 'Artikel', 'Einheit', 'Bestand', 'Minimum', 'Offen bestellt', 'Nachbestellen'],
                ...rows.map((r) => [
                  r.article.sku!,
                  r.article.name,
                  unit(r),
                  r.units / 1000,
                  r.min / 1000,
                  r.ordered / 1000,
                  r.reorder / 1000,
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
        {counting && edit ? (
          <Form
            submit={async (f) => {
              check(counts.length && counts.length <= 100, 'Zwischen 1 und 100 Zählwerte eingeben.')
              await save({
                type: 'countStock',
                correction,
                date: f.date,
                reason: f.reason,
                items: counts,
              })
              correct(undefined)
              count(false)
              change({})
            }}
          >
            <p className="note">
              {correction && (
                <strong>
                  Inventurkorrektur · Nur den gewählten Artikel zählen und den Grund angeben.{' '}
                </strong>
              )}
              Leere Felder bleiben unverändert. Die Zahl 0 setzt den Bestand auf null. Auch ausgefüllte,
              durch den Filter ausgeblendete Artikel zählen mit.
            </p>
            {rows
              .filter(
                (r) =>
                  !correction ||
                  s.business?.moves.some((m) => m.id === correction && m.article === r.article.id)
              )
              .map((r) => (
                <div className="row block" key={r.article.id}>
                  <div>
                    <b>
                      {r.article.sku} · {r.article.name}
                    </b>
                    <small>
                      Soll {qty(r.units)} {unit(r)}
                    </small>
                  </div>
                  <label>
                    Gezählt · {r.article.name}
                    <input
                      type="number"
                      step=".001"
                      min="0"
                      max="100000"
                      value={values[r.article.id] ?? ''}
                      onChange={(e) => change({ ...values, [r.article.id]: e.target.value })}
                    />
                  </label>
                  <span>
                    {values[r.article.id]
                      ? 'Differenz ' + qty(Math.round(Number(values[r.article.id]) * 1000) - r.units)
                      : 'Ungezählt'}
                  </span>
                </div>
              ))}
            <div className="pair">
              <label>
                Zähltag
                <input type="date" name="date" defaultValue={dateOf(s)} required />
              </label>
              <label>
                Inventurvermerk
                <input name="reason" maxLength={120} required placeholder="z. B. Hauptlager" />
              </label>
            </div>
            <small>
              {counts.length} gezählt · {counts.filter((i) => i.expected !== i.units).length}{' '}
              Abweichungen
            </small>
            <Button className="primary" type="submit" disabled={!counts.length || counts.length > 100}>
              Inventur speichern
            </Button>
          </Form>
        ) : (
          rows.map((r) => (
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
              <span>
                {r.ordered ? qty(r.ordered) + ' bestellt · ' : ''}
                {r.shortfall ? 'Fehlen ' + qty(r.shortfall) : 'Minimum ' + qty(r.min)}
              </span>
            </button>
          ))
        )}
      </section>
      {!counting && current && (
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
                  {day(m.date)} ·{' '}
                  {m.order
                    ? 'Bestellung ' + s.business?.orders?.find((o) => o.id === m.order)?.number + ' · '
                    : ''}
                  {m.counted !== undefined ? 'Inventur · gezählt ' + qty(m.counted) + ' · ' : ''}
                  {m.reason}
                  {m.previousCounts?.map((old) => (
                    <small key={old.id}>
                      {' '}
                      · Korrigiert von {day(old.date)} · {qty(old.counted)} · {old.reason}
                    </small>
                  ))}
                  {edit &&
                    m.counted !== undefined &&
                    s.business?.moves.findLast((x) => x.article === m.article)?.id === m.id && (
                      <Button
                        onClick={() => {
                          correct(m.id)
                          change({ [m.article]: String(m.counted! / 1000) })
                          count(true)
                        }}
                      >
                        Zählung korrigieren
                      </Button>
                    )}
                </span>
                <b>
                  {m.units > 0 ? '+' : ''}
                  {qty(m.units)} {unit(current)}
                </b>
              </div>
            ))}
        </section>
      )}
      {!counting && !!stock.length && (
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
