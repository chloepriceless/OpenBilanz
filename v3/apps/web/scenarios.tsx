import { useState } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import { Button, money } from '../../packages/ui/index.tsx'
import { scenario, cents, today, type State } from '../../packages/core/schema.ts'
import { projection, type Scenario } from '../../packages/reporting/plan.ts'
import { errorText } from './letters.tsx'
import type { Action } from '../../packages/core/schema.ts'

const baseline: Scenario = {
  name: 'Meine Planung',
  income: 0,
  expense: 0,
  delay: 0,
  percent: 100,
  once: 0,
  offset: 0,
  reserve: 0,
}
const examples: Scenario[] = [
  baseline,
  { ...baseline, name: 'Späte Zahlungen', delay: 2, percent: 90 },
  { ...baseline, name: 'Investition', once: 500000, offset: 1, reserve: 250000 },
]
const amountFields = {
  income: 'Weitere Einnahmen pro Monat',
  expense: 'Weitere Ausgaben pro Monat',
  once: 'Einmalige Ausgabe',
  reserve: 'Mindestbestand',
}
function fields(x: Scenario) {
  const format = (n: number) => String(n / 100).replace('.', ',')
  return {
    name: x.name,
    income: format(x.income),
    expense: format(x.expense),
    once: format(x.once),
    reserve: format(x.reserve),
    percent: x.percent,
    delay: x.delay,
    offset: x.offset,
  }
}
export function Scenarios({
  s,
  approve,
  save,
}: {
  s: State
  approve: boolean
  save: (a: Action, done?: (next: State) => void) => Promise<void>
}) {
  const [id, select] = useState(''),
    [input, edit] = useState(fields(baseline)),
    [error, warn] = useState(''),
    [removing, remove] = useState(false)
  function load(v: Scenario, key = '') {
    edit(fields(v))
    select(key)
    warn('')
    remove(false)
  }
  const date = today().startsWith(s.year + '-') ? today() : s.year + '-12-31'
  const parse = (v: string) => (!v.trim() || /^0([.,]0{1,2})?$/.test(v.trim()) ? 0 : cents(v))
  function values() {
    try {
      return scenario.parse({
        name: input.name || 'Entwurf',
        delay: input.delay,
        percent: input.percent,
        offset: input.offset,
        income: parse(input.income),
        expense: parse(input.expense),
        once: parse(input.once),
        reserve: parse(input.reserve),
      })
    } catch {
      return
    }
  }
  const v = values()
  const rows = projection(s, date, v ?? baseline)
  const last = rows.at(-1)!
  const low = rows.reduce((a, b) => (a.balance <= b.balance ? a : b))
  const balances = rows.flatMap((r) => [r.base, r.balance])
  const minimum = Math.min(0, ...balances)
  const span = Math.max(1, Math.max(0, ...balances) - minimum)
  const position = (value: number) => (100 * (value - minimum)) / span + '%'
  async function persist(copy: boolean) {
    if (!v) return
    warn('')
    try {
      const target = copy ? undefined : id || undefined
      const payload =
        copy && v.name === s.scenarios.find((x) => x.id === id)?.name
          ? { ...v, name: v.name.slice(0, 52) + ' · Kopie' }
          : v
      await save({ type: 'scenario', id: target, payload }, (next) =>
        load(payload, target ?? next.scenarios.at(-1)!.id)
      )
    } catch (e) {
      warn(errorText(e))
    }
  }
  return (
    <div className="closing-grid planner">
      <section className="stack">
        <div className="row">
          <h2>
            <ChartNoAxesCombined /> Sechs Monate im Vergleich
          </h2>
          <span className="pill">Simulation</span>
        </div>
        <div className="tools">
          {examples.map((x, i) => (
            <Button key={i} onClick={() => load(x)}>
              {i ? x.name : 'Zurücksetzen'}
            </Button>
          ))}
        </div>
        {v ? (
          <>
            <div className="answer-values">
              <div>
                <small>Planbestand · {last.month}</small>
                <strong>{money(last.balance)}</strong>
              </div>
              <div>
                <small>Differenz zur Basis</small>
                <strong>{money(last.balance - last.base)}</strong>
              </div>
              <div>
                <small>Tiefpunkt · {low.month}</small>
                <strong>{money(low.balance)}</strong>
              </div>
            </div>
            {low.headroom < 0 && (
              <div className="note">
                Der Mindestbestand wird um bis zu <b>{money(-low.headroom)}</b> unterschritten. Erstmals
                im Monat {rows.find((x) => x.headroom < 0)?.month}.
              </div>
            )}
            <div>
              <div className="legend">
                <span>Szenario</span>
                <span>Basis</span>
              </div>
              {rows.map((r) => (
                <div className="compare" key={r.month}>
                  <span>{r.month}</span>
                  <div>
                    <span className="zero" style={{ left: position(0) }} />
                    {[r.balance, r.base].map((n, index) => (
                      <div key={index}>
                        <i
                          style={{
                            width: (100 * Math.abs(n)) / span + '%',
                            left: position(Math.min(0, n)),
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <span>
                    <b>{money(r.balance)}</b>
                    <small>{money(r.base)}</small>
                  </span>
                </div>
              ))}
            </div>
            <small>
              Basis sind der gebuchte Bankbestand, offene Rechnungen und monatliche Verträge. Die Quote
              und der Verzug gelten für offene Forderungen. Spätere Eingänge außerhalb der sechs Monate
              bleiben im Diagramm unberücksichtigt.
            </small>
          </>
        ) : (
          <p role="alert">Beträge und Prozentangaben prüfen. Nur positive Werte oder null eingeben.</p>
        )}
        <h3>Gespeicherte Szenarien</h3>
        {!s.scenarios.length && <small>Es sind noch keine Varianten gespeichert.</small>}
        {s.scenarios.map((x) => (
          <Button key={x.id} aria-pressed={x.id === id} onClick={() => load(x, x.id)}>
            {x.name}
          </Button>
        ))}
      </section>
      <section className="stack">
        <h2>Annahmen</h2>
        <label>
          Szenarioname
          <input
            maxLength={60}
            value={input.name}
            onChange={(e) => edit({ ...input, name: e.target.value })}
          />
        </label>
        <div className="pair">
          <label>
            Eingangsquote (%)
            <input
              type="number"
              min={0}
              max={100}
              value={input.percent}
              onChange={(e) => edit({ ...input, percent: +e.target.value })}
            />
          </label>
          <label>
            Verzug
            <select value={input.delay} onChange={(e) => edit({ ...input, delay: +e.target.value })}>
              {rows.map((r, i) => (
                <option value={i} key={r.month}>
                  {i === 0 ? 'Keiner' : i === 1 ? '1 Monat' : i + ' Monate'}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(Object.keys(amountFields) as (keyof typeof amountFields)[]).map((k) => (
          <label key={k}>
            {amountFields[k]} in EUR
            <input
              inputMode="decimal"
              value={input[k]}
              onChange={(e) => edit({ ...input, [k]: e.target.value })}
            />
          </label>
        ))}
        <label>
          Monat der Einmalausgabe
          <select value={input.offset} onChange={(e) => edit({ ...input, offset: +e.target.value })}>
            {rows.map((r, i) => (
              <option key={r.month} value={i}>
                {r.month}
              </option>
            ))}
          </select>
        </label>
        <small>
          Die Simulation verändert weder Journal noch Rechnungen. Gespeicherte Annahmen werden mit den
          aktuellen Zahlen neu berechnet.
        </small>
        {error && <p role="alert">{error}</p>}
        {approve && (
          <div className="tools">
            <Button
              className="primary"
              disabled={!v || !input.name.trim()}
              onClick={() => persist(false)}
            >
              {id ? 'Änderungen speichern' : 'Szenario speichern'}
            </Button>
            {id && (
              <>
                <Button disabled={!v || !input.name.trim()} onClick={() => persist(true)}>
                  Als Kopie speichern
                </Button>
                {removing ? (
                  <>
                    <Button
                      onClick={async () => {
                        try {
                          await save({ type: 'removeScenario', id })
                          load(baseline)
                        } catch (e) {
                          warn(errorText(e))
                        }
                      }}
                    >
                      Endgültig entfernen
                    </Button>
                    <Button onClick={() => remove(false)}>Abbrechen</Button>
                  </>
                ) : (
                  <Button onClick={() => remove(true)}>Entfernen</Button>
                )}
              </>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
