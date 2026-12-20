import { useState } from 'react'
import {
  defaults,
  features,
  dateFormats,
  encodings,
  preferences,
  type Preferences,
} from '../../../packages/accounting/preferences.ts'

const key = 'openbilanz-year-file-options'
export function localOptions() {
  try {
    return preferences.parse(JSON.parse(localStorage.getItem(key) || 'null'))
  } catch {
    return defaults
  }
}
export function FileOptions() {
  const [options, set] = useState(localOptions)
  const [error, warn] = useState(false)
  function update(change: Partial<Preferences>) {
    const next = preferences.parse({ ...options, ...change })
    try {
      localStorage.setItem(key, JSON.stringify(next))
      set(next)
      warn(false)
    } catch {
      warn(true)
    }
  }
  return (
    <details>
      <summary>Optionen für Jahresakten in diesem Browser</summary>
      <div className="stack">
        {Object.entries(features).map(([name, label]) => {
          const f = name as keyof typeof features
          if (f === 'persistent-context') return null
          return (
            <label key={f}>
              <input
                type="checkbox"
                checked={options.features[f]}
                disabled={f === 'receipt-position' && !options.features['receipt-number']}
                onChange={(e) => update({ features: { ...options.features, [f]: e.target.checked } })}
              />{' '}
              {label}
            </label>
          )
        })}
        <p>
          Bei aktiver Belegnummer erwartet DATEV im Belegfeld 1 nur Ziffern. Mit Belegposition wird ein
          Präfix wie „12. “ im Buchungstext als Position gelesen. Ausgeblendete Felder bleiben
          gespeichert. Sie fehlen im Buchungsexport, sind aber in Sicherungen und Prüfungsexporten
          einschließlich GDPdU enthalten.
        </p>
        <label>
          Datumsformat{' '}
          <select
            value={options.customDates ? options.dateFormat : ''}
            onChange={(e) =>
              update({
                customDates: !!e.target.value,
                dateFormat: (e.target.value || defaults.dateFormat) as Preferences['dateFormat'],
              })
            }
          >
            <option value="">Browserkalender</option>
            {dateFormats.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          DATEV-Zeichensatz{' '}
          <select
            value={options.datevEncoding}
            onChange={(e) => update({ datevEncoding: e.target.value as Preferences['datevEncoding'] })}
          >
            {encodings.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {error && <p role="alert">Diese Einstellung konnte nicht gespeichert werden.</p>}
      </div>
    </details>
  )
}
