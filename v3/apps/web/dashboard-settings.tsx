import { useState } from 'react'
import { Button } from '../../packages/ui/index.tsx'
const metrics = [
  'Bankguthaben',
  'Umsatzerlöse',
  'Jahresergebnis',
  'Forderungen',
  'Verbindlichkeiten',
  'Nach Zahlungsausgleich',
]
const blocks = ['Verlauf', 'Liquidität', 'Journal', 'Aufgaben', 'Termine']
export type Layout = { metrics: string[]; widgets: string[] }
const presets: Record<string, Layout> = {
  Standard: { metrics: metrics.slice(0, 3), widgets: ['Verlauf', 'Journal', 'Aufgaben', 'Termine'] },
  Geschäftsführung: {
    metrics: [metrics[0], metrics[2], metrics[5]],
    widgets: ['Verlauf', 'Liquidität', 'Aufgaben', 'Termine'],
  },
  Buchhaltung: {
    metrics: [metrics[0], metrics[3], metrics[4]],
    widgets: ['Journal', 'Aufgaben', 'Termine'],
  },
}
function read(key: string, local: boolean): Layout {
  try {
    const layout = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (
      Array.isArray(layout?.metrics) &&
      layout.metrics.length === 3 &&
      new Set(layout.metrics).size === 3 &&
      layout.metrics.every((m: string) => metrics.includes(m)) &&
      Array.isArray(layout.widgets) &&
      layout.widgets.every((w: string) => blocks.includes(w))
    )
      return layout
    const old = local && JSON.parse(localStorage.getItem('ob3.widgets') ?? 'null')
    if (Array.isArray(old))
      return { ...presets.Standard, widgets: ['Aufgaben', ...old.filter((v) => blocks.includes(v))] }
  } catch {
    /* Ignore invalid preferences from earlier builds. */
  }
  return presets.Standard
}
export function useLayout(scope: string, local: boolean) {
  const key = 'ob3.dashboard.' + scope
  const [saved, set] = useState<{ key: string; layout: Layout }>()
  const layout = saved?.key === key ? saved.layout : read(key, local)
  function update(value: Layout) {
    localStorage.setItem(key, JSON.stringify(value))
    set({ key, layout: value })
  }
  return { layout, update }
}
export function Settings({ layout, update }: ReturnType<typeof useLayout>) {
  const { widgets } = layout
  return (
    <>
      <h3>Dashboard</h3>
      <small>Gilt für diese Firma und diesen Zugang in deinem Browser.</small>
      <div className="tools">
        {Object.entries(presets).map(([name, value]) => (
          <Button
            key={name}
            aria-pressed={JSON.stringify(value) === JSON.stringify(layout)}
            onClick={() => update(value)}
          >
            {name}
          </Button>
        ))}
      </div>
      {layout.metrics.map((m, i) => (
        <label key={i}>
          Kennzahl {i + 1}
          <select
            value={m}
            onChange={(e) => {
              const next = layout.metrics.slice(),
                other = next.indexOf(e.target.value)
              if (other >= 0) next[other] = m
              next[i] = e.target.value
              update({ ...layout, metrics: next })
            }}
          >
            {metrics.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      ))}
      <h3>Bereiche anzeigen</h3>
      {blocks.map((w) => (
        <label key={w} className="check">
          <input
            type="checkbox"
            checked={widgets.includes(w)}
            onChange={() =>
              update({
                ...layout,
                widgets: blocks.filter((b) => (b === w ? !widgets.includes(w) : widgets.includes(b))),
              })
            }
          />
          {w}
        </label>
      ))}
    </>
  )
}
