import { check } from '../core/schema.ts'

export type Cell = { str: string; x: number; y: number }
export function rows(page: Cell[]) {
  const lines: Cell[][] = []
  for (const item of page.filter((c) => c.str.trim()).sort((a, b) => b.y - a.y)) {
    const last = lines.at(-1)
    if (last && Math.abs(last[0].y - item.y) <= 2.4) last.push(item)
    else lines.push([item])
  }
  return lines.map((row) => row.sort((a, b) => a.x - b.x))
}
export function euroCents(raw: string) {
  const text = raw.replace(/\s*EUR$/, '').trim()
  check(/^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(text), 'Eurobetrag im PDF prüfen.')
  return Number(text.replace(/[.,]/g, ''))
}
