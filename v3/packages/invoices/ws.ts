import { check, sum } from '../core/schema.ts'
import { pack } from './cart.ts'

export type Cell = { str: string; x: number; y: number }
function rows(page: Cell[]) {
  const lines: Cell[][] = []
  for (const item of page.filter((c) => c.str.trim()).sort((a, b) => b.y - a.y)) {
    const last = lines.at(-1)
    if (last && Math.abs(last[0].y - item.y) <= 2.4) last.push(item)
    else lines.push([item])
  }
  return lines.map((row) => row.sort((a, b) => a.x - b.x))
}
function value(raw: string) {
  const text = raw.replace(/\s*EUR$/, '').trim()
  check(/^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(text), 'Eurobetrag im PDF prüfen.')
  return Number(text.replace(/[.,]/g, ''))
}
const unsupported =
  'Keine eingebettete XML-Rechnung oder unterstützte Weinmann & Schanz-Tabelle gefunden. Bitte CSV oder XML verwenden.'
type Item = {
  pos: string
  sku: string
  name: string[]
  qty: number
  unit: string
  price: number
  total: number
  discounted?: boolean
  net?: boolean
}
export function wsCart(pages: Cell[][]) {
  const heading = pages[0]?.map((c) => c.str).join(' ') ?? ''
  const invoice = /\bRechnung Nr\./i.test(heading)
  check(
    /Weinmann\s*&\s*Schanz/i.test(heading) && (invoice || /Bestelleingangsbestätigung/i.test(heading)),
    unsupported
  )
  const items: Item[] = []
  let current: Item | undefined
  let total: number | undefined,
    vat: number | undefined,
    gross: number | undefined,
    rate: number | undefined
  for (const page of pages) {
    const table = rows(page)
    const start = table.findIndex(
      (row) =>
        row.some((c) => c.str === 'Pos.') &&
        row.some((c) => c.str === 'Einzelpreis') &&
        row.some((c) => c.str === 'Betrag')
    )
    check(start >= 0, 'Tabellenkopf auf einer PDF-Seite fehlt.')
    const x = table[start].find((c) => c.str === 'Artikel')?.x
    check(x !== undefined, 'Artikelspalte fehlt.')
    for (const row of table.slice(start + 1)) {
      const col = (lo: number, hi: number) =>
        row
          .filter((c) => c.x - x >= lo && c.x - x < hi)
          .map((c) => c.str)
          .join(' ')
          .trim()
      const left = col(-100, -20),
        label = col(-20, 155),
        text = col(-100, 600)
      if (/^Gesamt\s/.test(text)) {
        check(total === undefined, 'Mehrere Summen im PDF.')
        total = value(col(340, 500))
        current = undefined
        continue
      }
      if (/^USt\b/.test(text) && total !== undefined) {
        const tax = text.match(/(\d+),00\s*%\s*von:\s*([\d.,]+)\s*EUR\s*([\d.,]+)\s*EUR/)
        check(tax && vat === undefined && value(tax[2]) === total, 'Umsatzsteuer im PDF prüfen.')
        rate = Number(tax[1])
        vat = value(tax[3])
        continue
      }
      if (/^Endbetrag\s/.test(text)) {
        gross = value(col(340, 500))
        break
      }
      if (total !== undefined || /^Übertrag\b/.test(label)) {
        current = undefined
        continue
      }
      if (/^\d+$/.test(left)) {
        const quantity = col(170, 255).match(/^([\d.,]+)\s*([a-zäöü.²³]+)$/i)
        check(
          quantity && label && !items.some((r) => r.pos === left),
          'Artikel oder Menge bei Position ' + left + ' prüfen.'
        )
        const qty = Number(quantity[1].replace(',', '.'))
        check(qty > 0 && qty <= 100000, 'PDF-Menge prüfen.')
        current = {
          pos: left,
          sku: label,
          name: [],
          qty,
          unit: quantity[2],
          price: value(col(255, 340)),
          total: value(col(340, 500)),
        }
        items.push(current)
        continue
      }
      if (!current || !label) continue
      if (label === 'Nettopreis') {
        current.price = value(col(255, 340))
        current.total = value(col(340, 500))
        current.net = true
      } else if (/rabatt/i.test(label) && text.includes('%')) current.discounted = true
      else if (/^(Unser Auftrag|Ihr Auftrag|Lieferschein|Kommission)\b/i.test(label))
        current = undefined
      else if (!current.net && !current.discounted && row[0].x >= x - 3 && row[0].x < x + 12)
        current.name.push(label)
    }
  }
  check(items.length > 0 && items.length <= 100, 'PDF muss 1 bis 100 Positionen enthalten.')
  check(
    total !== undefined &&
      rate !== undefined &&
      rate <= 100 &&
      vat === Math.round((total * rate) / 100) &&
      gross === total + vat &&
      sum(items.map((i) => i.total)) === total,
    'PDF-Summen stimmen nicht mit den erkannten Positionen überein. Bitte Export prüfen.'
  )
  const lines = items.map((i) => {
    check(
      i.name.length &&
        (!i.discounted || i.net) &&
        Math.abs(i.price * i.qty - i.total) <= i.qty / 2 + 0.5,
      'Nettopreis und Bezeichnung bei Position ' + i.pos + ' prüfen.'
    )
    // The invoice rounds discounts on the whole line. Recover a unit price that reproduces that line.
    const precise = Math.round((i.total * 100) / i.qty)
    check(
      Math.round((precise * i.qty) / 100) === i.total,
      'Positionssumme nicht auf vier Preisnachkommastellen darstellbar.'
    )
    return {
      name: i.name.join(' '),
      sku: i.sku,
      qty: String(i.qty),
      unit: i.unit,
      price: String(precise / 10000),
      total: String(i.total / 100),
      currency: 'EUR',
    }
  })
  return {
    ...pack('Weinmann & Schanz · ' + (invoice ? 'Rechnung' : 'Bestelleingangsbestätigung'), lines),
    vatRate: rate,
  }
}
