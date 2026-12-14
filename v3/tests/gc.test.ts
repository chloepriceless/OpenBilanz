import { expect, it } from 'vitest'
import { gcCart } from '../packages/invoices/gc.ts'
import { cartItems } from '../packages/invoices/cart.ts'
import { basket } from './gc-example.ts'

it('liest in GC Online Plus Nettowerte über Seiten hinweg und belässt den Steuersatz offen', () => {
  const result = gcCart(basket())!
  expect(result.vatRate).toBeNull()
  expect(cartItems(result)).toEqual([
    {
      sku: 'A100',
      text: 'Adapter klein',
      quantity: '2',
      measure: 'C62',
      purchase: 7.5,
      totalCents: 1500,
    },
    { sku: 'B500', text: 'Kabel rot', quantity: '1,5', measure: 'MTR', purchase: 2.2, totalCents: 330 },
  ])
})
it('ignoriert Tabellen ohne Warenkorbkennung', () => expect(gcCart([basket()[1]])).toBeUndefined())
it.each([
  ['Nettopreis', ''],
  ['Stück', ''],
  ['2,000', '20,000'],
  ['18,30 EUR', '118,00 EUR'],
  ['500', '100'],
  ['2,20 EUR', '2,20 USD'],
  ['Gesamtwert', 'Zwischensumme'],
])('weist fehlerhaften GC-Warenkorb bei %s ab', (field, value) => {
  const pages = basket()
  pages.flat().find((c) => c.str === field)!.str = value
  expect(() => gcCart(pages)).toThrow()
})
