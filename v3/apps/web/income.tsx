import { isSmallBusiness } from '../../packages/accounting/company.ts'
import { useState } from 'react'
import { Button, day, money } from '../../packages/ui/index.tsx'

import { incomeReport } from '../../packages/reporting/business.ts'
import type { Action } from '../../packages/core/schema.ts'
import { months } from './months.ts'
import { finder } from '../../packages/accounting/index.ts'
import { amount, csv, euro, Form, Stats, type View } from './business-ui.tsx'
export function Income({ s, save, edit, actor }: View) {
  const [m, period] = useState(0),
    [only, filter] = useState(false)
  const r = incomeReport(s, m),
    b = s.business
  const rows = r.rows.filter((x) => !only || x.kind === 'Prüfen')
  return (
    <>
      <section className="stack">
        <h2>Kleinunternehmer · § 19 UStG</h2>
        <p>
          Aktuell {isSmallBusiness(s) ? 'aktiv' : 'inaktiv'}. Bei Aktivierung werden neue
          Ausgangspositionen ohne Umsatzsteuer erstellt. PDFs erhalten den Befreiungshinweis. Alte
          Vorgänge und Serien vor der Weiterverarbeitung prüfen.
        </p>
        {actor.role === 'owner' && (
          <Form
            submit={(v) =>
              save({
                type: 'smallBusiness',
                enabled: !!v.small,
                prior: v.prior ? amount(v.prior) : undefined,
                current: v.current ? amount(v.current) : undefined,
              })
            }
          >
            <label className="check">
              <input name="small" type="checkbox" defaultChecked={isSmallBusiness(s)} />
              Befreiung für neue Ausgangsdokumente verwenden
            </label>
            <div className="tools">
              <label>
                Gesamtumsatz Vorjahr in € (optional)
                <input
                  name="prior"
                  inputMode="decimal"
                  defaultValue={b?.prior === undefined ? '' : euro(b.prior)}
                />
              </label>
              <label>
                Gesamtumsatz laufendes Jahr in € (optional)
                <input
                  name="current"
                  inputMode="decimal"
                  defaultValue={b?.current === undefined ? '' : euro(b.current)}
                />
              </label>
              <Button type="submit">Steuerstatus speichern</Button>
            </div>
          </Form>
        )}
        {s.year < 2025 ? (
          <small>
            Für Altjahre die damaligen Umsatzgrenzen, die Umsatzprognose und die Berechtigung nach der
            damaligen Fassung des § 19 UStG prüfen.
          </small>
        ) : (
          <>
            <small>
              Grenzwerte für den Regelfall nach § 19 Abs. 1 UStG · 25.000 € im Vorjahr und 100.000 € im
              laufenden Jahr. Im Jahr der Tätigkeitsaufnahme gilt die Grenze von 25.000 €. Maßgeblichen
              Umsatz und Berechtigung selbst prüfen. Keine automatische Umstellung.
            </small>
            {b?.current !== undefined &&
              (b.current > 10000000 ? (
                <p role="alert">
                  Der eingetragene Jahresumsatz überschreitet 100.000 €. Steuerstatus prüfen.
                </p>
              ) : (
                <small>
                  Abstand zur Regelgrenze ab dem zweiten Jahr · {money(10000000 - b.current)}
                </small>
              ))}
            {(b?.current ?? 0) > 2500000 && (b?.current ?? 0) <= 10000000 && (
              <p>
                Bei Tätigkeitsaufnahme in diesem Jahr ist die Grenze von 25.000 € überschritten. Den
                Umsatz ab der Überschreitung prüfen.
              </p>
            )}
            {(b?.prior ?? 0) > 2500000 && (
              <p role="alert">
                Der eingetragene Vorjahresumsatz überschreitet 25.000 €. Steuerstatus prüfen.
              </p>
            )}
          </>
        )}
      </section>
      <section className="stack">
        <div className="row">
          <h2>Einnahmenüberschussrechnung · Arbeitsübersicht</h2>
          <Button
            onClick={() =>
              csv('EUER-' + s.year + '-' + m, [
                ['Datum', 'Text', 'Gegenkonto', 'Zuordnung', 'Betrag EUR', 'Journal-ID'],
                ...r.rows.map((x) => [x.e.date, x.e.text, x.other, x.kind, x.value / 100, x.e.id]),
              ])
            }
          >
            Zeitraum als CSV
          </Button>
        </div>
        <div className="tools">
          <select aria-label="EÜR-Zeitraum" value={m} onChange={(e) => period(+e.target.value)}>
            {['Ganzes Jahr', ...months].map((v, n) => (
              <option key={v} value={n}>
                {v}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
            Nur ungeklärte Zahlungen
          </label>
        </div>
        <Stats
          data={{
            Einnahmen: money(r.income),
            Ausgaben: money(r.expenses),
            'Vorläufiger Überschuss': money(r.net),
            'Zu prüfen': r.open,
          }}
        />
        <p className="note">
          Bank, Kasse und gebuchte AfA. Ungeklärte Beträge bleiben aus der Summe. Zuordnungen ändern nur
          diese Übersicht. Sonderfälle, Umsatzsteuer und zeitliche Zuordnung gesondert prüfen.{' '}
          {s.profile === 'capital'
            ? 'Im Kapitalgesellschaftsprofil dient die Ansicht der internen Auswertung. '
            : ''}
          Keine amtliche Anlage EÜR.
        </p>
        {rows.length === 0 && <small>Keine passenden Zahlungen im Zeitraum.</small>}
        {rows.map((x) => (
          <div className="block row" key={x.e.id}>
            <div>
              <b>{x.e.text}</b>
              <small>
                {day(x.e.date)} · {x.other} {finder(s)(x.other)?.name}
              </small>
            </div>
            <b>{money(x.value)}</b>
            {edit ? (
              <Form
                key={x.selected}
                submit={(v) =>
                  save({
                    type: 'allocate',
                    payload: {
                      entry: x.e.id,
                      kind: v.kind as Extract<Action, { type: 'allocate' }>['payload']['kind'],
                    },
                  })
                }
              >
                <div className="tools">
                  <select
                    aria-label={'Zuordnung ' + x.e.text}
                    name="kind"
                    defaultValue={x.selected ?? 'Automatisch'}
                  >
                    <option value="Automatisch">Automatisch · {x.auto}</option>
                    <option>Einnahme</option>
                    <option>Ausgabe</option>
                    <option>Neutral</option>
                  </select>
                  <Button type="submit">Zuordnen</Button>
                </div>
              </Form>
            ) : (
              x.kind
            )}
          </div>
        ))}
      </section>
    </>
  )
}
