import { unzipSync } from 'fflate'
import { check } from '../core/schema.ts'
import { mappedSheet } from './cart.ts'

function documentFor(bytes: Uint8Array) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  check(!/<!DOCTYPE|<!ENTITY/i.test(text), 'Ungültige Excel-Datei.')
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  check(!xml.querySelector('parsererror'), 'Excel-Tabelle nicht lesbar.')
  return xml.documentElement
}
function all(node: Element, tag: string) {
  return Array.from(node.getElementsByTagNameNS('*', tag))
}
function value(e: Element) {
  return all(e, 't')
    .map((t) => t.textContent)
    .join('')
}
// Read a single tabular export. Never follow relationships or evaluate formulas.
export function workbook(bytes: Uint8Array) {
  check(bytes.length <= 1000000, 'Excel-Datei bis 1 MB auswählen.')
  let size = 0,
    sheets = 0
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (/^xl\/worksheets\/[^/]+\.xml$/.test(f.name)) sheets++
      else if (f.name !== 'xl/sharedStrings.xml') return false
      size += f.originalSize
      check(
        size <= 4000000 && sheets <= 1,
        'Bitte ein einzelnes Tabellenblatt mit bis zu 100 Positionen verwenden.'
      )
      return true
    },
  })
  const file = Object.keys(files).find((key) => key.startsWith('xl/worksheets/'))
  check(file, 'Kein Excel-Tabellenblatt gefunden.')
  const shared = files['xl/sharedStrings.xml']
  const strings = shared ? all(documentFor(shared), 'si').map(value) : []
  const sheet = documentFor(files[file])
  const rows: string[][] = []
  const table = all(sheet, 'sheetData')[0]
  check(table, 'Keine Excel-Daten gefunden.')
  for (const r of all(table, 'row')) {
    const row: string[] = []
    for (const cell of all(r, 'c')) {
      const ref = /^([A-Z]{1,2})\d+$/.exec(cell.getAttribute('r') ?? '')
      check(ref, 'Ungültige Spaltenadresse.')
      const index = Array.from(ref[1]).reduce((n, c) => 26 * n + c.charCodeAt(0) - 64, 0) - 1
      check(index < 100, 'Maximal 100 Spalten.')
      check(
        !all(cell, 'f').length,
        'Excel-Formeln bitte zuerst in Werte umwandeln oder als CSV exportieren.'
      )
      const t = cell.getAttribute('t') ?? 'n'
      check(t !== 'e', 'Excel-Fehlerwert prüfen.')
      const v = all(cell, 'v')[0]?.textContent ?? ''
      const content = t === 's' ? strings[Number(v)] : t === 'inlineStr' ? value(cell) : v
      check(content !== undefined && content.length <= 20000, 'Ungültiger Zellinhalt.')
      row[index] = content.trim()
    }
    if (row.some(Boolean)) {
      check(rows.length <= 100, 'Bis zu 100 Positionen auswählen.')
      rows.push(row)
    }
  }
  const width = Math.max(...rows.map((r) => r.length))
  return mappedSheet(
    'XLSX',
    rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
  )
}
