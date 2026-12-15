import { check } from '../core/schema.ts'
import { measureCode, cartItems, readCart, pack, type CartItem } from './cart.ts'

export type Product = {
  sku: string
  text: string
  qty: number
  measure: CartItem['measure']
  net?: number
  list?: number
  gtin?: string
  group?: string
  oz?: string
  special?: boolean
  basis?: number
}
export type Catalog = { format: string; rows: Product[]; hints: string[]; boqName?: string }
function gtin(value: string) {
  if (!/^(?:\d{8}|\d{12,14})$/.test(value) || /^0+$/.test(value)) return
  const digits = value.padStart(14, '0')
  if ([...digits].reduce((n, c, i) => n + (i % 2 ? 1 : 3) * Number(c), 0) % 10 === 0) return digits
}
function numeric(value: string, places = 3, max = 100000) {
  const n = Number(value)
  check(
    /^\d+(?:\.\d+)?$/.test(value) && n > 0 && n <= max && Number(n.toFixed(places)) === n,
    'Zahl oder Nachkommastellen prüfen.'
  )
  return n
}
export function amount(value: string) {
  return numeric(value.trim().replace(',', '.'))
}
function rowError(index: number, e: unknown) {
  return Error('Zeile ' + (index + 1) + ' · ' + (e instanceof Error ? e.message : 'Format prüfen.'))
}
export function datanorm(text: string, previous?: Catalog): Catalog {
  const products = new Map<string, Product>()
  if (previous) {
    check(previous.format === 'DATANORM 4', 'Preisdatei benötigt DATANORM 4.')
    for (const r of previous.rows) products.set(r.sku, { ...r })
  }
  const codes = new Map<string, string>()
  const rows = text.split(/\r\n?|\n/)
  let unknownUnits = 0,
    firstUnknown = ''
  let updates = 0,
    ignored = 0
  check(rows.length <= 300000, 'Maximal 300.000 Datensätze.')
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i].trim()
    if (!line) continue
    try {
      if (line.startsWith('V')) {
        check(
          !/DATANORM\s*(?:[135](?:\.0)?\b)|\b(?:DEM|CHF|USD|GBP|ATS)\b/i.test(line),
          'DATANORM 4 in EUR auswählen.'
        )
        continue
      }
      const f = line.split(';').map((v) => v.trim())
      const [type, action, sku] = f
      if (type === 'B') {
        if (f[9]) codes.set(sku, f[9])
        continue
      }
      if (type === 'P') {
        check(['A', 'N'].includes(action), 'Preisaktion prüfen.')
        for (let j = 2; j < f.length; j += 9) {
          if (!f[j]) continue
          const row = products.get(f[j])
          if (!row) {
            ignored++
            continue
          }
          const base = row.basis
          check(
            base && /^[12]$/.test(f[j + 1]) && /^\d+$/.test(f[j + 2]),
            'Preis oder Preisbasis fehlt.'
          )
          const price = Number(f[j + 2]) / 100 / base
          check(price > 0 && price <= 1e9, 'Ungültiger Preis.')
          if (f[j + 1] === '2') {
            check(
              !f.slice(j + 3, j + 9).some(Boolean),
              'Zusätzliche Nettopreiskonditionen im Shop prüfen.'
            )
            row.net = price
            delete row.list
          } else {
            row.list = price
            delete row.net
            if (f[j + 3] === '1' && /^\d{1,4}$/.test(f[j + 4]) && !f.slice(j + 5, j + 9).some(Boolean))
              row.net = price * (1 - Number(f[j + 4]) / 10000)
            else
              check(
                !f.slice(j + 3, j + 9).some(Boolean),
                'Mehrstufige Konditionen bitte im Shop prüfen.'
              )
          }
          updates++
        }
        continue
      }
      if (type !== 'A') continue
      check(sku && sku.length <= 80, 'Artikelnummer prüfen.')
      if (action === 'L') {
        products.delete(sku)
        continue
      }
      check(
        ['A', 'N'].includes(action) && f.length >= 10 && f[4] && f[8] && /^[0-3]$/.test(f[7]),
        'Vollständigen A-Satz Version 4 auswählen.'
      )
      check(
        !f[9] || (/^\d{1,10}$/.test(f[9]) && /^[129]$/.test(f[6])),
        'Preiskennzeichen oder Centbetrag prüfen.'
      )
      const base = 10 ** Number(f[7])
      const price = Number(f[9] || 0) / 100 / base || undefined
      let measure: Product['measure']
      try {
        measure = measureCode(f[8])
      } catch {
        unknownUnits++
        firstUnknown ||= f[8].slice(0, 30)
        products.delete(sku)
        continue
      }
      const row: Product = {
        sku,
        text: [f[4], f[5]].filter(Boolean).join(' '),
        measure,
        qty: 1,
        group: f[10],
        basis: base,
      }
      if (f[6] === '2') row.net = price
      if (f[6] === '1') row.list = price
      products.set(sku, row)
      updates++
    } catch (e) {
      throw rowError(i, e)
    }
  }
  check(
    !unknownUnits || products.size,
    'Keine verwendbaren Artikel. Einheit „' + firstUnknown + '“ prüfen.'
  )
  check(
    updates && products.size,
    'Keine passenden Artikel. DATPREIS nach dem zugehörigen Katalog laden.'
  )
  for (const [sku, code] of codes) {
    const row = products.get(sku)
    if (row) row.gtin = gtin(code)
  }
  const hints = [
    'Nur EUR. Listenpreise werden erst mit ausdrücklich bestätigtem Lieferantenrabatt als Einkaufspreis verwendet.',
  ]
  if (unknownUnits)
    hints.push(
      unknownUnits + ' Artikel mit unbekannter Einheit ausgelassen, z. B. „' + firstUnknown + '“.'
    )
  if (ignored) hints.push(ignored + ' Preisänderungen ohne passenden Artikel ausgelassen.')
  return { format: 'DATANORM 4', rows: [...products.values()], hints }
}

const dos =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\xad±‗¾¶§÷¸°¨·¹³²■\xa0'
export function decodeTrade(bytes: Uint8Array, encoding = 'auto') {
  if (encoding === 'auto') {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      encoding = 'dos'
    }
  }
  if (encoding === 'dos') {
    const parts: string[] = []
    for (let i = 0; i < bytes.length; i += 16384)
      parts.push(
        String.fromCharCode(...bytes.subarray(i, i + 16384)).replace(
          /[\x80-\xff]/g,
          (c) => dos[c.charCodeAt(0) - 128]
        )
      )
    return parts.join('')
  }
  return new TextDecoder(encoding, { fatal: true }).decode(bytes)
}
const children = (e: Element, k: string) => Array.from(e.children).filter((c) => c.localName === k)
function child(e: Element, k: string) {
  const list = children(e, k)
  check(list.length <= 1, 'Mehrdeutiges XML-Feld ' + k)
  return list[0]
}
const value = (e: Element, k: string) => child(e, k)?.textContent?.trim() || ''
function ids(root: Element): Catalog {
  const order = child(root, 'Order')
  check(
    order && /^2\.(?:[0-3]|5)$/.test(value(child(root, 'WarenkorbInfo'), 'Version')),
    'IDS-Version oder Warenkorb prüfen.'
  )
  const info = child(order, 'OrderInfo')
  check(!info || !value(info, 'Cur') || value(info, 'Cur') === 'EUR', 'Nur EUR möglich.')
  const rows = children(order, 'OrderItem').map((item, i): Product => {
    const sku = value(item, 'ArtNo'),
      qty = numeric(value(item, 'Qty'), 2)
    check(
      sku && !value(item, 'Fehlertext') && !value(item, 'Fehlercode'),
      'IDS-Artikel ' + (i + 1) + ' im Shop prüfen.'
    )
    const net = value(item, 'NetPrice')
    const kind = value(item, 'ItemChara')
    return {
      sku,
      text: value(item, 'Kurztext') || value(item, 'Langtext') || sku,
      qty,
      measure: measureCode(value(item, 'QU')),
      gtin: gtin(value(item, 'EAN')),
      special: !!kind && kind !== 'normal',
      // IDS 2.5 NetPrice already covers the requested quantity, including discounts.
      net: net && Number(net) !== 0 ? numeric(net, 4, 1e9) / qty : undefined,
    }
  })
  return {
    format: 'IDS Connect',
    rows,
    hints: ['NetPrice gilt für die gesamte Positionsmenge. Ohne Nettopreis bleibt der Preis offen.'],
  }
}
function gaeb(root: Element, reference?: Catalog): Catalog {
  const award = child(root, 'Award')
  check(award, 'GAEB-Vergabe fehlt.')
  const phase = value(award, 'DP')
  check(
    ['81', '82', '83', '84', '86'].includes(phase),
    'GAEB DA XML X81, X82, X83, X84 oder X86 auswählen.'
  )
  const info = child(award, 'AwardInfo')
  check(!info || !value(info, 'Cur') || value(info, 'Cur') === 'EUR', 'Nur EUR möglich.')
  const source = phase === '84' && reference?.format === 'GAEB X83' ? reference : undefined
  const base = new Map(source?.rows.map((r) => [r.oz, r]))
  const rows: Product[] = []
  const seen = new Set<string>()
  const boq = child(award, 'BoQ')
  check(boq && child(boq, 'BoQBody'), 'Leistungsverzeichnis fehlt.')
  const meta = child(boq, 'BoQInfo')
  const boqName = meta && value(meta, 'Name')
  check(
    !source?.boqName || !boqName || source.boqName === boqName,
    'Name des Leistungsverzeichnisses weicht vom X83 ab.'
  )
  function walk(body: Element, path: string[], optional: boolean) {
    check(path.length <= 12, 'Zu viele Gliederungsebenen.')
    for (const el of Array.from(body.children)) {
      if (el.localName === 'BoQCtgy') {
        const sub = child(el, 'BoQBody')
        if (sub)
          walk(
            sub,
            [...path, el.getAttribute('RNoPart')?.trim() || ''],
            optional || !!child(el, 'ALNBGroupNo')
          )
      } else if (el.localName === 'Itemlist') {
        check(!children(el, 'MarkupItem').length, 'Zuschlagspositionen separat kalkulieren.')
        for (const item of children(el, 'Item')) {
          const part =
            (item.getAttribute('RNoPart')?.trim() || '') + (item.getAttribute('RNoIndex')?.trim() || '')
          const oz = [...path, part].join('.')
          check(part && !seen.has(oz), 'Fehlende oder doppelte Ordnungszahl ' + oz)
          seen.add(oz)
          const ref = base.get(oz)
          check(!source || ref, 'OZ ' + oz + ' fehlt im gewählten X83.')
          const description = child(item, 'Description')
          const desc =
            description?.getElementsByTagNameNS('*', 'OutlineText')[0] ||
            description?.getElementsByTagNameNS('*', 'DetailTxt')[0] ||
            description
          const text = desc?.textContent?.replace(/\s+/gu, ' ').trim()
          const unit = value(item, 'QU')
          const qty = numeric(value(item, 'Qty'))
          const measure = unit ? measureCode(unit) : ref?.measure
          check(
            measure && (!ref || (ref.qty === qty && ref.measure === measure)),
            'OZ ' + oz + ' · Menge oder Einheit fehlt bzw. weicht ab. Passendes X83 zuerst laden.'
          )
          const up = value(item, 'UP')
          check(
            !value(item, 'DiscountPcnt') || Number(value(item, 'DiscountPcnt')) === 0,
            'Rabatt bei OZ ' + oz + ' separat prüfen.'
          )
          const net = up && Number(up) > 0 ? numeric(up, 3, 1e9) : undefined
          const total = value(item, 'IT')
          if (net && total)
            check(
              Math.abs(Number(total) - net * qty) <= 0.005001,
              'Positionssumme bei OZ ' + oz + ' prüfen.'
            )
          rows.push({
            oz,
            sku: '',
            qty,
            measure,
            text: ref?.text || 'OZ ' + oz + ' · ' + (text || 'Leistung ergänzen'),
            net,
            special:
              optional ||
              ref?.special ||
              ['Provis', 'ALNGroupNo', 'ALNSerNo', 'NotOffered', 'LumpSumItem', 'QtyTBD'].some(
                (k) => !!child(item, k)
              ),
          })
        }
      }
    }
  }
  walk(child(boq, 'BoQBody'), [], false)
  return {
    format: 'GAEB X' + phase,
    boqName,
    rows,
    hints: [
      'Leistungsverzeichnis mit Ordnungszahlen. Kurztexte und Mengen am Original prüfen. Nur Einheitspreise aus Lieferantenangeboten als Einkauf bestätigen.',
    ],
  }
}
export function parseTrade(input: string, ref?: Catalog): Catalog {
  let text = input.trim()
  check(
    text.length > 0 && text.length <= 25000000 && !text.includes('\0'),
    'Dateigröße oder Zeichensatz prüfen.'
  )
  if (!text.startsWith('<') && /^[AP];[ANL];/m.test(text)) return datanorm(text, ref)
  if (/^(?:warenkorb=|action=WKE&)/i.test(text)) {
    const params = new URLSearchParams(text)
    text = params.get('warenkorb') || params.get('Warenkorb') || ''
  }
  if (text.startsWith('<') && /<(?:[\w.-]+:)?(?:GAEB|Warenkorb)\b/.test(text)) {
    check(text.length <= 8000000 && !/<!DOCTYPE|<!ENTITY/i.test(text), 'XML zu groß oder enthält DTD.')
    const doc = new DOMParser().parseFromString(text, 'application/xml')
    check(!doc.querySelector('parsererror'), 'XML nicht lesbar.')
    const root = doc.documentElement
    check(root.localName === 'Warenkorb' || root.localName === 'GAEB', 'XML-Format prüfen.')
    const catalog = root.localName === 'GAEB' ? gaeb(root, ref) : ids(root)
    check(catalog.rows.length > 0 && catalog.rows.length <= 25000, 'Keine oder zu viele Positionen.')
    return catalog
  }
  const sheet = readCart(text)
  check(
    !['CSV', 'XLSX'].includes(sheet.format) ||
      (sheet.mapping.price >= 0 && /netto|net\s*price|^ek$/i.test(sheet.headers[sheet.mapping.price])),
    'CSV für den Vergleich braucht eine eindeutige Nettopreisspalte.'
  )
  return {
    format: sheet.format,
    rows: cartItems(sheet).map((r) => ({
      sku: r.sku,
      text: r.text,
      qty: amount(r.quantity),
      measure: r.measure,
      net: r.purchase,
    })),
    hints: [],
  }
}
export function selectedSheet(rows: Product[]) {
  check(rows.length && rows.length <= 100, '1 bis 100 Positionen auswählen.')
  check(
    rows.every((r) => r.text.length <= 400),
    'Für die Kalkulation sind maximal 400 Zeichen pro Position möglich. Langtexte separat übernehmen.'
  )
  const result = pack(
    'Lieferantenauswahl',
    rows.map((r) => ({
      sku: r.sku,
      name: r.text,
      qty: String(r.qty),
      unit: r.measure,
      price: r.net?.toFixed(6),
      currency: 'EUR',
    }))
  )
  cartItems(result)
  return result
}
export function shopXML(rows: Product[], date = new Date()) {
  check(rows.length > 0 && rows.length <= 100, '1 bis 100 Artikel auswählen.')
  const [day, time] = date.toISOString().split('T')
  const items = rows.map(({ sku, qty, measure }) => {
    check(
      sku &&
        sku.length <= 15 &&
        !/[<>\u0000-\u001f]/u.test(sku) &&
        Number(qty.toFixed(2)) === qty &&
        qty > 0,
      'IDS 2.5 braucht Artikelnummern bis 15 Zeichen und Mengen mit höchstens zwei Nachkommastellen.'
    )
    return (
      '<OrderItem><ArtNo>' +
      sku.replaceAll('&', '&amp;') +
      '</ArtNo><Qty>' +
      qty.toFixed(2) +
      '</Qty><QU>' +
      (measure === 'C62' ? 'PCE' : measure) +
      '</QU></OrderItem>'
    )
  })
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<Warenkorb xmlns="http://www.itek.de/Shop-Anbindung/Warenkorb/"><WarenkorbInfo><Date>' +
    day +
    '</Date><Time>' +
    time.slice(0, 8) +
    '</Time><Version>2.5</Version></WarenkorbInfo><Order>' +
    items.join('') +
    '</Order></Warenkorb>'
  )
}

export type Vendor = {
  name: string
  catalog: Catalog
  discount: string
  freight: string
  confirmed?: boolean
}
export function netPrice(v: Vendor, p: Product) {
  if (v.catalog.format.startsWith('GAEB') && !v.confirmed) return
  if (p.net !== undefined) return p.net
  const d = v.discount.trim().replace(',', '.')
  if (p.list === undefined || !/^\d{1,2}(?:\.\d{1,2})?$/.test(d)) return
  return (p.list * (10000 - Math.round(Number(d) * 100))) / 10000
}
export function compare(v: Vendor, p: Product, quantity: string) {
  const price = netPrice(v, p)
  const freight = v.freight.trim().replace(',', '.')
  if (!price || !/^\d{1,7}(?:\.\d{1,2})?$/.test(freight)) return
  const total = price * amount(quantity) * 100
  check(Number.isSafeInteger(Math.round(total)), 'Positionswert zu groß.')
  return Math.round(total + Number.EPSILON * total * 4) + Math.round(Number(freight) * 100)
}
