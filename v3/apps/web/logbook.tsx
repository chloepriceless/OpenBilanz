import { useState } from 'react'
import { Button, day, money } from '../../packages/ui/index.tsx'

import { sum } from '../../packages/core/schema.ts'
import { trips } from '../../packages/reporting/business.ts'
import { amount, csv, euro, dateOf, Form, Stats, type View } from './business-ui.tsx'
export function Logbook({ s, actor, edit, save }: View) {
  const [kind, pick] = useState('Geschäftlich'),
    [vehicle, select] = useState(''),
    [adding, show] = useState(false)
  const all = trips(s),
    list = all.filter((d) => !vehicle || d.vehicle === vehicle)
  const active = list.filter((d) => !d.cancel),
    business = active.filter((d) => d.kind === 'Geschäftlich')
  const vehicles = Array.from(new Set(all.map((d) => d.vehicle)))
  const last = vehicle ? active.at(-1) : undefined
  return (
    <>
      <section className="stack">
        <div className="row">
          <h2>Fahrten und Reisekosten</h2>
          {edit && (
            <Button className="primary" onClick={() => show(!adding)}>
              {adding ? 'Schließen' : 'Fahrt erfassen'}
            </Button>
          )}
        </div>
        <div className="tools">
          <select
            aria-label="Fahrzeug filtern"
            value={vehicle}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">Alle Fahrzeuge</option>
            {vehicles.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <Button
            onClick={() =>
              csv('Fahrten-' + s.year, [
                [
                  'Datum',
                  'Fahrzeug',
                  'Person',
                  'Art',
                  'Start',
                  'Ziel',
                  'Zweck',
                  'km Anfang',
                  'km Ende',
                  'km',
                  'EUR je km',
                  'Hotel',
                  'Parken',
                  'Sonstiges',
                  'Kosten EUR',
                  'Auftrag',
                  'Beleg-ID',
                  'Lücke km',
                  'Stornogrund',
                ],
                ...list.map((d) => [
                  d.date,
                  d.vehicle,
                  d.driver,
                  d.kind,
                  d.from,
                  d.to,
                  d.reason,
                  d.start,
                  d.end,
                  d.km,
                  d.rate / 100,
                  d.hotel / 100,
                  d.parking / 100,
                  d.other / 100,
                  d.cost / 100,
                  s.jobs.find((j) => j.id === d.job)?.number ?? '',
                  d.document ?? '',
                  d.gap,
                  d.cancel ?? '',
                ]),
              ])
            }
          >
            Fahrten als CSV
          </Button>
        </div>
        <Stats
          data={{
            Fahrten: active.length,
            'Kilometer gesamt': sum(active.map((d) => d.km)),
            'Geschäftliche km': sum(business.map((d) => d.km)),
            Reisekosten: money(sum(business.map((d) => d.cost))),
          }}
        />
        <small>
          Interne Aufzeichnung ohne automatische Buchung. Kilometerkosten und Auslagen getrennt prüfen.
          Korrekturen bleiben als Storno sichtbar.
        </small>
      </section>
      {edit && adding && (
        <section key={vehicle}>
          <Form
            submit={async (f) => {
              await save({
                type: 'drive',
                payload: {
                  vehicle: f.vehicle,
                  driver: f.driver,
                  date: f.date,
                  kind: kind as (typeof list)[number]['kind'],
                  from: f.from,
                  to: f.to,
                  reason: f.reason,
                  start: +f.start,
                  end: +f.end,
                  job: f.job || undefined,
                  document: f.document || undefined,
                  rate: amount(f.rate),
                  parking: amount(f.parking),
                  hotel: amount(f.hotel),
                  other: amount(f.other),
                },
              })
              show(false)
              select(f.vehicle.trim())
            }}
          >
            <div className="pair">
              <label>
                Fahrzeug oder Kennzeichen
                <input required name="vehicle" list="vehicles" defaultValue={vehicle} />
                <datalist id="vehicles">
                  {vehicles.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </datalist>
              </label>
              <label>
                Fahrer/in
                <input required name="driver" defaultValue={actor.name} />
              </label>
              <label>
                Fahrtdatum
                <input name="date" type="date" defaultValue={dateOf(s)} required />
              </label>
              <label>
                Art der Fahrt
                <select value={kind} onChange={(e) => pick(e.target.value)}>
                  <option>Geschäftlich</option>
                  <option>Privat</option>
                  <option>Arbeitsweg</option>
                </select>
              </label>
              <label>
                Startort
                <input name="from" required />
              </label>
              <label>
                Zielort
                <input name="to" required />
              </label>
              <label>
                km-Stand Start
                <input type="number" min="0" name="start" defaultValue={last?.end} required />
              </label>
              <label>
                km-Stand Ende
                <input type="number" min="1" name="end" required />
              </label>
            </div>
            <label>
              Zweck und Geschäftspartner
              <input
                name="reason"
                required
                defaultValue={kind === 'Geschäftlich' ? '' : kind}
                key={kind}
              />
            </label>
            {kind === 'Geschäftlich' && (
              <div className="pair">
                <label>
                  Kosten je km in €
                  <input
                    inputMode="decimal"
                    name="rate"
                    defaultValue={last?.rate ? euro(last.rate) : ''}
                  />
                </label>
                <label>
                  Übernachtung in €<input inputMode="decimal" name="hotel" />
                </label>
                <label>
                  Parken in €<input inputMode="decimal" name="parking" />
                </label>
                <label>
                  Sonstiges in €<input inputMode="decimal" name="other" />
                </label>
                <label>
                  Auftrag
                  <select name="job">
                    <option value="">Kein Auftrag</option>
                    {s.jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.number} · {j.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Beleg
                  <select name="document">
                    <option value="">Kein Beleg</option>
                    {s.documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <Button type="submit" className="primary">
              Fahrt speichern
            </Button>
          </Form>
        </section>
      )}
      <section>
        {!list.length && <p>Noch keine Fahrten erfasst.</p>}
        {list
          .slice()
          .reverse()
          .map((d) => (
            <details key={d.id} className="block">
              <summary>
                {day(d.date)} · {d.vehicle} · {d.from} → {d.to} · {d.km} km ·{' '}
                {d.cancel ? 'Storniert' : money(d.cost)} {d.gap ? ' · Lücke von ' + d.gap + ' km' : ''}
              </summary>
              <p>
                {d.driver} · {d.kind} · {d.reason} · km {d.start} – {d.end}
              </p>
              <p>
                {money(d.rate)}/km · Hotel {money(d.hotel)} · Parken {money(d.parking)} · Sonstiges{' '}
                {money(d.other)}
              </p>
              <small>
                {s.jobs.find((j) => j.id === d.job)?.title}{' '}
                {s.documents.find((x) => x.id === d.document)?.name}
              </small>
              {d.cancel ? (
                <p>Storno · {d.cancel}</p>
              ) : (
                edit && (
                  <Form submit={(v) => save({ type: 'cancelDrive', id: d.id, reason: v.reason })}>
                    <div className="tools">
                      <input
                        required
                        name="reason"
                        aria-label="Stornogrund"
                        placeholder="Stornogrund"
                      />
                      <Button type="submit">Fahrt stornieren</Button>
                    </div>
                  </Form>
                )
              )}
            </details>
          ))}
      </section>
    </>
  )
}
