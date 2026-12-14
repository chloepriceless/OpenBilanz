import { useState } from 'react'
import { version } from '../../packages/core/version.ts'
import { Button, download } from '../../packages/ui/index.tsx'

// Only the labels below may enter the export. Never pass in workspace data,
// exception messages, the URL, browser storage or logs.
const fields = [
  [
    'Bereich',
    'Angebot',
    'Rechnung',
    'Warenkorb',
    'Buchungen',
    'Bank',
    'Belege',
    'Abschluss',
    'Arbeitsbereich',
    'Integrationen',
    'Sonstiges',
  ],
  ['Aktion', 'Öffnen', 'Eingeben', 'Importieren', 'Speichern', 'Berechnen', 'Exportieren', 'Verbinden'],
  [
    'Problem',
    'Fehlermeldung',
    'Keine Reaktion',
    'Falsches Ergebnis',
    'Darstellungsfehler',
    'Abbruch',
    'Sehr langsam',
  ],
  ['Wiederholbar', 'Immer', 'Manchmal', 'Einmalig'],
  ['Im Beispielmodus reproduzierbar', 'Ja', 'Nein'],
  ['Umgebung', 'Browser am Computer', 'Browser am Mobilgerät', 'Desktop-App', 'Eigener Server'],
]

export function SupportReport({ prepare }: { prepare?: (text: string) => void } = {}) {
  const [values, setValues] = useState<number[]>([])
  const report = [
    'OpenBilanz ' + version,
    ...fields.map(([name, ...options], i) => name + ' · ' + (options[values[i] - 1] ?? 'Keine Angabe')),
  ].join('\n')
  return (
    <details>
      <summary>Fehlerbericht erstellen</summary>
      <p>
        Wähle aus, was passiert ist. Der Bericht enthält nur die Version und deine Auswahl. Es wird
        nichts versendet.
      </p>
      {fields.map(([name, ...options], i) => (
        <label key={name}>
          {name}
          <select
            aria-label={name}
            value={values[i] ?? 0}
            onChange={(event) => {
              const next = values.slice()
              next[i] = event.currentTarget.selectedIndex
              setValues(next)
            }}
          >
            <option value={0}>Keine Angabe</option>
            {options.map((option, j) => (
              <option key={option} value={j + 1}>
                {option}
              </option>
            ))}
          </select>
        </label>
      ))}
      <h3>Vollständiger Bericht</h3>
      <pre aria-label="Vorschau des Fehlerberichts">{report}</pre>
      <p>
        Prüfe die Vorschau. Gib bei Bedarf die Textdatei und Schritte mit erfundenen Beispieldaten
        weiter. Teile keine Zugangsschlüssel, Sicherungen oder Originalbelege.
      </p>
      <Button
        disabled={!values.some(Boolean)}
        onClick={() => download(report, 'OpenBilanz-Fehlerbericht.txt', 'text/plain;charset=utf-8')}
      >
        Fehlerbericht herunterladen
      </Button>
      {prepare && (
        <Button disabled={!values.some(Boolean)} onClick={() => prepare(report)}>
          Versand vorbereiten
        </Button>
      )}
    </details>
  )
}
