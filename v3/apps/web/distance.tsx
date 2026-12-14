import { createContext, useContext, useState } from 'react'
import {
  postalEstimate,
  type Location,
  type RequestRoute,
  type Route,
} from '../../packages/invoices/distance.ts'
import { Button } from '../../packages/ui/index.tsx'
import { errorText } from './letters.tsx'
import type { TravelInput } from './pricing.tsx'

export const Routing = createContext<RequestRoute | undefined>(undefined)
type Suggestion = Pick<Route, 'meters' | 'minutes'> & { detail: string }
const decimal = (n: number) => String(n).replace('.', ',')
const display = (a: Location) => [a.street, a.zip, a.city].join(' ')
export function Distance({
  from,
  to,
  apply,
}: {
  from?: Location
  to?: Location
  apply: (v: Pick<TravelInput, 'oneWayMeters' | 'oneWayMinutes'>) => void
}) {
  const route = useContext(Routing)
  const [origin, start] = useState(from?.zip ?? ''),
    [target, end] = useState(to?.zip ?? '')
  const [factor, detour] = useState('1,25'),
    [speed, pace] = useState('50')
  const [suggestion, suggest] = useState<Suggestion>(),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const [online, allow] = useState(false)
  const ready = !!route && from && to?.street.trim() && to?.zip.trim() && to?.city.trim()
  function reset() {
    suggest(undefined)
    warn('')
    allow(false)
  }
  async function calculate(street: boolean) {
    if (busy) return
    wait(true)
    warn('')
    suggest(undefined)
    try {
      if (street) {
        if (!route || !from || !to || !online) return
        const result = await route(from, to)
        suggest({ ...result, detail: 'Gefundene Route prüfen · ' + result.from + ' → ' + result.to })
      } else {
        const data = await import('../../packages/invoices/de-postcodes.tsv?raw')
        const result = postalEstimate(
          data.default,
          origin.trim(),
          target.trim(),
          Number(factor.replace(',', '.')),
          Number(speed.replace(',', '.'))
        )
        suggest({
          ...result,
          detail:
            'Schätzung · ' + decimal(result.direct) + ' km Luftlinie zwischen den PLZ-Mittelpunkten',
        })
      }
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
      allow(false)
    }
  }
  return (
    <details className="distance">
      <summary>Strecke und Fahrzeit ermitteln</summary>
      <div className="stack">
        <small>
          Lokale Schätzung für Deutschland. Bei einer Baustelle kannst du die Ziel-PLZ ändern. Die Werte
          gelten für eine Richtung.
        </small>
        <fieldset className="pair" disabled={busy}>
          <label>
            Start-PLZ
            <input
              maxLength={5}
              inputMode="numeric"
              value={origin}
              onChange={(e) => {
                reset()
                start(e.target.value)
              }}
            />
          </label>
          <label>
            Ziel-PLZ
            <input
              maxLength={5}
              inputMode="numeric"
              value={target}
              onChange={(e) => {
                reset()
                end(e.target.value)
              }}
            />
          </label>
          <label>
            Umwegfaktor
            <input
              inputMode="decimal"
              value={factor}
              onChange={(e) => {
                reset()
                detour(e.target.value)
              }}
            />
          </label>
          <label>
            Ø km/h
            <input
              inputMode="decimal"
              value={speed}
              onChange={(e) => {
                reset()
                pace(e.target.value)
              }}
            />
          </label>
        </fieldset>
        <Button disabled={busy} onClick={() => calculate(false)}>
          Aus PLZ schätzen
        </Button>
        <small>
          Keine Straßenroute. Datengrundlage ·{' '}
          <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
            GeoNames
          </a>{' '}
          ·{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>{' '}
          · je PLZ gemittelt und gerundet.
        </small>
        {ready && from && to && origin === from.zip && target === to.zip && (
          <div className="stack note">
            <b>Straßenroute · Pkw</b>
            <small>
              {display(from)} → {display(to)}
            </small>
            <label className="check">
              <input
                type="checkbox"
                checked={online}
                disabled={busy}
                onChange={(e) => allow(e.target.checked)}
              />
              Diese beiden Adressen für die Routenberechnung an GraphHopper übertragen.
            </label>
            <Button disabled={!online || busy} onClick={() => calculate(true)}>
              Straßenroute abrufen
            </Button>
            <small>
              Routing ·{' '}
              <a href="https://www.graphhopper.com/" target="_blank" rel="noreferrer">
                GraphHopper
              </a>{' '}
              · ©{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                OpenStreetMap-Mitwirkende
              </a>
            </small>
          </div>
        )}
        {error && <small role="alert">{error}</small>}
        {suggestion && (
          <div className="stack note">
            <small>{suggestion.detail}</small>
            <b>
              {decimal(suggestion.meters / 1000)} km · {suggestion.minutes} Min. einfach
            </b>
            <Button
              onClick={() => {
                apply({
                  oneWayMeters: decimal(suggestion.meters / 1000),
                  oneWayMinutes: String(suggestion.minutes),
                })
                reset()
              }}
            >
              Strecke und Zeit übernehmen
            </Button>
          </div>
        )}
      </div>
    </details>
  )
}
