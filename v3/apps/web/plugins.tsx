import { useState } from 'react'
import { widget, evaluate, type Widget } from '../../packages/plugins/index.ts'
import { Button, download, money } from '../../packages/ui/index.tsx'
import { csv } from '../../packages/reporting/index.ts'
import type { State } from '../../packages/core/schema.ts'
import { months } from './months.ts'
function read(key: string) {
  try {
    const raw = localStorage.getItem(key)
    return { widgets: raw === null ? [] : widget.array().parse(JSON.parse(raw)), error: '' }
  } catch {
    return { widgets: [], error: 'Gespeicherte Berichtsvorlagen konnten nicht gelesen werden.' }
  }
}
export function Plugins({ s, space }: { s: State; space: string }) {
  const key = 'ob3.widgets.' + space
  const [initial] = useState(() => read(key))
  const [widgets, set] = useState<Widget[]>(initial.widgets)
  const [error, warn] = useState(initial.error)
  function update(items: Widget[]) {
    try {
      localStorage.setItem(key, JSON.stringify(items))
      set(items)
      warn('')
    } catch {
      warn('Berichtsvorlagen konnten in diesem Browser nicht gespeichert werden.')
    }
  }
  function add(value: unknown) {
    const result = widget.safeParse(value)
    if (result.success) {
      update([...widgets, result.data])
    } else
      warn(
        'Titel und vierstellige Kontonummer prüfen. Nur JSON-Berichte der Version 1 werden unterstützt.'
      )
  }
  return (
    <section>
      <h2>Eigene Berichte</h2>
      <p>
        Berichte werden in diesem Browser je Zugang und Arbeitsbereich gespeichert. Eine JSON-Vorlage
        enthält Filter und keine Buchungen.
      </p>
      {widgets.map((w, i) => {
        const r = evaluate(s, w)
        return (
          <div key={i} className="block">
            <b>
              {w.title} · {w.account}
            </b>
            <p>
              {r.rows.length} Treffer · Soll {money(r.debit)} · Haben {money(r.credit)} · Saldo{' '}
              {money(r.balance)}
            </p>
            <div className="tools">
              <Button onClick={() => download(csv(r.rows), 'Bericht.csv', 'text/csv')}>CSV</Button>
              <Button onClick={() => download(JSON.stringify(w), 'Bericht.json')}>
                Vorlage exportieren
              </Button>
              <Button onClick={() => update(widgets.filter((_, j) => i !== j))}>Entfernen</Button>
            </div>
          </div>
        )
      })}
      <form
        className="block"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          add({
            title: f.get('title'),
            version: 1,
            account: f.get('account'),
            search: f.get('search'),
            month: Number(f.get('month')) || undefined,
          })
        }}
      >
        <div className="tools">
          <input required name="title" placeholder="Berichtsname" aria-label="Berichtsname" />
          <input required name="account" placeholder="Konto, z. B. 6310" aria-label="Kontonummer" />
          <input name="search" placeholder="Enthält …" aria-label="Textfilter" />
          <select name="month" aria-label="Zeitraum">
            <option value="">Ganzes Jahr</option>
            {months.map((m, i) => (
              <option value={i + 1} key={m}>
                {m}
              </option>
            ))}
          </select>
          <Button type="submit">Hinzufügen</Button>
        </div>
      </form>
      <label>
        Vorlage laden
        <input
          type="file"
          accept=".json"
          onChange={async (e) => {
            try {
              const f = e.target.files?.[0]
              if (f && f.size < 4096) add(JSON.parse(await f.text()))
              else warn('Nur Vorlagen bis 4 KB.')
            } catch {
              warn('Vorlage nicht lesbar.')
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
