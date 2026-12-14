import { check, sum } from '../core/schema.ts'
import { pack, cartItems } from './cart.ts'
import { rows, euroCents, type Cell } from './pdf-table.ts'

const columns = [
  'Pos.',
  'Referenz',
  'Artikelnummer',
  'Beschreibung',
  'Menge',
  'Listenpreis',
  'Nettopreis',
  'Nettowert',
  'L/B',
] as const
type Column = (typeof columns)[number]
type Item = {
  sku: string
  name: string
  qty: string
  unit: string
  price: string
  total: string
  currency: string
}

function amount(text: string) {
  check(/EUR$/.test(text), 'GC Online Plus · Eurobetrag fehlt oder Währung nicht unterstützt.')
  return euroCents(text)
}

export function gcCart(pages: Cell[][]) {
  if (!pages[0]?.some((c) => /^Warenkorb-Nummer\b/i.test(c.str))) return
  const items: Item[] = []
  const positions = new Set<string>()
  let total: number | undefined
  let current: Item | undefined
  for (const page of pages) {
    const table = rows(page)
    const start = table.findIndex((row) => columns.every((name, i) => row[i]?.str === name))
    check(start >= 0, 'GC Online Plus · Tabellenkopf mit Listenpreis, Nettopreis und Nettowert fehlt.')
    const header = table[start]
    for (const row of table.slice(start + 1)) {
      // GC aligns cell content with the column label, including wrapped units and descriptions.
      const col = (name: Column) => {
        const i = columns.indexOf(name)
        return row
          .filter((c) => c.x >= header[i].x - 2 && c.x < (header[i + 1]?.x ?? Infinity) - 2)
          .map((c) => c.str)
          .join(' ')
          .trim()
      }
      const pos = col('Pos.')
      const sku = col('Artikelnummer')
      const name = col('Beschreibung')
      const quantity = col('Menge')
      const price = col('Nettopreis')
      const net = col('Nettowert')
      if (!pos && name === 'Gesamtwert') {
        check(total === undefined, 'Mehrere Gesamtwerte im Warenkorb.')
        total = amount(net)
        current = undefined
        continue
      }
      if (/^\d+$/.test(pos)) {
        check(
          total === undefined && !positions.has(pos) && positions.size < 100,
          'GC Online Plus · Reihenfolge, doppelte Position oder mehr als 100 Positionen prüfen.'
        )
        positions.add(pos)
        const match = quantity.match(/^((?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,3})?)(?:\s+([^\d\s].*))?$/)
        check(match && sku && name, 'Artikel oder Menge bei Position ' + pos + ' prüfen.')
        current = {
          sku,
          name,
          qty: match[1].replace(/\./g, ''),
          unit: match[2] ?? '',
          price: String(amount(price) / 100),
          total: String(amount(net) / 100),
          currency: 'EUR',
        }
        items.push(current)
        continue
      }
      if (!current || pos || price || net || col('Listenpreis')) continue
      if (sku) current.sku += sku
      if (name) current.name += ' ' + name
      if (quantity) {
        check(!current.unit, 'Mehrere Einheiten bei Artikel ' + current.sku + '.')
        current.unit = quantity
      }
    }
  }
  check(
    items.length && items.every((i) => i.unit),
    'GC Online Plus · Positionen und Mengeneinheiten prüfen.'
  )
  const sheet = pack('GC Online Plus · Warenkorb', items)
  const lines = cartItems(sheet)
  check(
    total !== undefined && sum(lines.map((i) => i.totalCents!)) === total,
    'GC Online Plus · Nettowerte stimmen nicht mit dem Gesamtwert überein.'
  )
  return { ...sheet, vatRate: null }
}
