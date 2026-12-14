import { expect, it } from 'vitest'
import { wsCart } from '../packages/invoices/ws.ts'
import { cartItems } from '../packages/invoices/cart.ts'
import { lineNet, linePrice } from '../packages/invoices/ledger.ts'
import { parseLines, inputLine } from '../apps/web/invoice-lines.tsx'

import { example } from './ws-example.ts'
it.each(['Rechnung', 'Bestelleingangsbestätigung'])(
  'prüft WS-%s und erhält den Positionsrabatt beim Bearbeiten',
  (type) => {
    const sheet = wsCart(example(type))
    expect(sheet.format).toContain(type)
    expect(sheet.vatRate).toBe(19)
    const [item] = cartItems(sheet)
    expect(item).toMatchObject({
      sku: 'A-12',
      text: 'Testartikel blau',
      quantity: '3',
      purchase: 0.8333,
      totalCents: 250,
    })
    const result = parseLines([{ ...item, unit: String(item.purchase), rate: String(sheet.vatRate) }])
    expect(result).toMatchObject({ net: 250, tax: 48, gross: 298 })
    const line = result!.items[0]
    expect(linePrice(line)).toBe('0,8333 €')
    expect(lineNet(line)).toBe(250)
    expect(parseLines([inputLine(line)])).toEqual(result)
    expect(lineNet({ ...line, unitCents: 84 })).toBeNaN()
  }
)

it('lehnt unpassende Lieferanten, fehlende Nettopreise und abweichende Summen ab', () => {
  for (const [label, invalid] of [
    ['WS Weinmann & Schanz GmbH', 'Anderer Shop'],
    ['Nettopreis', ''],
    ['2,98 EUR', '3,00 EUR'],
    ['0,48 EUR', '0,47 EUR'],
    ['3 Stk.', '2 Stk.'],
  ]) {
    const pages = example('Rechnung')
    pages.flat().find((cell) => cell.str === label)!.str = invalid
    expect(() => wsCart(pages)).toThrow()
  }
})
