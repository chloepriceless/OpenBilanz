import { it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { idsSession } from '../apps/intake/ids.ts'
import { cartItems } from '../packages/invoices/cart.ts'
import {
  compare,
  decodeTrade,
  netPrice,
  parseTrade,
  selectedSheet,
  shopXML,
} from '../packages/invoices/trade.ts'
const fixture = (n: string) => readFileSync('examples/carts/' + n, 'utf8')
it('reads DATANORM 4 prices per 100, EAN, list discounts and DATPREIS as a separate version', () => {
  const catalog = parseTrade(fixture('DATANORM.001'))
  const [pipe, sleeve] = catalog.rows
  expect(pipe).toMatchObject({ sku: 'R-100', net: 2.4, measure: 'MTR', gtin: '04006381333931' })
  const vendor = { name: 'Nord', catalog, discount: '', freight: '5,50' }
  expect(netPrice(vendor, sleeve)).toBeUndefined()
  expect(netPrice({ ...vendor, discount: '10' }, sleeve)).toBeCloseTo(1.791)
  expect(compare(vendor, pipe, '10')).toBe(2950)
  expect(compare({ ...vendor, freight: '-1' }, pipe, '10')).toBeUndefined()
  const changed = parseTrade(fixture('DATPREIS.001'), catalog)
  expect(changed.rows[0].net).toBe(2.3)
  expect(changed.rows[1].net).toBeCloseTo(1.791)
  expect(pipe.net).toBe(2.4)
  expect(cartItems(selectedSheet(changed.rows))[1].purchase).toBe(1.791)
  expect(() => parseTrade(fixture('DATPREIS.001'))).toThrow()
  expect(() => parseTrade(fixture('DATANORM.001').replace('2;M;', '7;M;'))).toThrow()
  expect(() => parseTrade(fixture('DATANORM.001').replace('EUR', 'DEM'))).toThrow()
  const partial = parseTrade(fixture('DATANORM.001').replace(';ST;', ';XYZ;'))
  expect(partial.rows).toHaveLength(1)
  expect(partial.hints.join(' ')).toContain('XYZ')
  expect(() => parseTrade(fixture('DATPREIS.001').replace('23000;;', '23000;1;'), catalog)).toThrow()
  expect(decodeTrade(Uint8Array.from([77, 129, 108, 108, 101, 114]))).toBe('Müller')
})
it('exports only article references, quantity and unit for IDS', () => {
  const rows = parseTrade(fixture('DATANORM.001')).rows
  const xml = shopXML(rows)
  expect(xml).toContain('<ArtNo>R-100</ArtNo>')
  expect(xml).not.toContain('Kupferrohr')
  expect(xml).not.toContain('NetPrice')
  expect(xml).toContain('<QU>PCE</QU>')
  expect(() => shopXML([{ ...rows[0], qty: 1.123 }])).toThrow()
  expect(() => shopXML([{ ...rows[0], sku: '<tag>' }])).toThrow()
})
it('restricts IDS callbacks to the chosen shop and accepts a multipart return once', async () => {
  await expect(idsSession('http://shop.example')).rejects.toThrow()
  await expect(idsSession('https://user:test@shop.example')).rejects.toThrow()
  const session = await idsSession('https://shop.example/connect')
  try {
    const html = await (await fetch(session.url)).text()
    const hook = html.match(/name="hookurl" value="([^"]+)"/)![1]
    expect(html).toContain('enctype="multipart/form-data"')
    expect(html).toContain('action="https://shop.example/connect"')
    const post = async (origin: string, xml: string) => {
      const data = new FormData()
      data.append('warenkorb', xml)
      return fetch(hook, { method: 'POST', headers: { Origin: origin }, body: data })
    }
    expect((await post('https://else.example', fixture('ids-demo.xml'))).status).toBe(400)
    expect((await post('https://shop.example', '<!DOCTYPE x><Warenkorb/>')).status).toBe(400)
    const res = await post('https://shop.example', fixture('ids-demo.xml'))
    expect(res.headers.get('content-disposition')).toContain('attachment')
    const normalize = (xml: string) => xml.replaceAll('\r\n', '\n')
    expect(normalize(await res.text())).toEqual(normalize(fixture('ids-demo.xml').trim()))
    expect(
      await post('https://shop.example', fixture('ids-demo.xml')).then(
        (r) => r.ok,
        () => false
      )
    ).toBe(false)
  } finally {
    session.close()
  }
})
