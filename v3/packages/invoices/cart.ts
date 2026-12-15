import { parse } from 'csv-parse/browser/esm/sync'
import { check, decimalInput } from '../core/schema.ts'
import { unitEUR, units, type Line, type Invoice } from './ledger.ts'

export const columns = {
  name: 'Bezeichnung',
  sku: 'Artikelnummer',
  qty: 'Menge',
  unit: 'Einheit',
  price: 'Einkaufspreis netto',
  total: 'Positionssumme zur Kontrolle',
  base: 'Preiseinheit',
  currency: 'Währung',
}
type Field = keyof typeof columns
export type Mapping = Record<Field, number>
type Raw = Partial<Record<Field, string>>
// PDF tables without an explicit tax rate return null.
type Sheet = {
  vatRate?: number | null
  format: string
  headers: string[]
  mapping: Mapping
  rows: string[][]
}
const fields = Object.keys(columns) as Field[]
const unitAlias: Record<string, keyof typeof units> = {
  EA: 'C62',
  PCE: 'C62',
  ST: 'C62',
  STK: 'C62',
  STÜCK: 'C62',
  STUECK: 'C62',
  PC: 'C62',
  PCS: 'C62',
  H: 'HUR',
  STD: 'HUR',
  HR: 'HUR',
  M: 'MTR',
  QM: 'MTK',
  'M²': 'MTK',
  'M³': 'MTQ',
  LFM: 'MTR',
  HRS: 'HUR',
  STCK: 'C62',
  M2: 'MTK',
  M3: 'MTQ',
  KG: 'KGM',
  G: 'GRM',
  L: 'LTR',
  KM: 'KMT',
  PCK: 'PK',
  PAK: 'PK',
  CM: 'CMT',
  MM: 'MMT',
  ML: 'MLT',
}
const aliases: Record<Field, RegExp> = {
  name: /^(bezeichnung|artikelbezeichnung|artikelname|description|produkt|produktname|artikel|name|text|kurztext|itemname|beschreibung|productname|producttitle|lineitemname|title|itemdescription)$/,
  sku: /^(artikelnummer|artikelnr|artnr|sku|itemnumber|supplierpartid|bestellnummer|materialnummer|materialnr|ean|lineitemsku|productsku|partnumber|productcode|artikelnrhersteller)$/,
  qty: /^(anzahl|menge|qty|quantity|bestellmenge|stückzahl|lineitemquantity|orderedquantity|quantityordered)$/,
  unit: /^(einheit|mengeneinheit|me|unit|uom|unitcode)$/,
  price:
    /^(preis|netto|preisnetto|einzelpreis|nettopreis|nettoeinzelpreis|einzelpreisnetto|ek|eknetto|unitprice|singleprice|price|ep|netunitprice|unitpricenet|netprice|lineitemprice)$/,
  total: /^totalprice$/,
  base: /^(preiseinheit|priceunit|basequantity)$/,
  currency: /^(währung|waehrung|currency|iso4217)$/,
}
export function pack(format: string, items: Raw[]): Sheet {
  return {
    format,
    headers: fields.map((k) => columns[k]),
    mapping: Object.fromEntries(fields.map((f, i) => [f, i])) as Mapping,
    rows: items.map((x) => fields.map((k) => x[k] ?? '')),
  }
}
export function paidCart(invoice: Invoice) {
  check(
    invoice.direction === 'in' && invoice.paidBy && invoice.lines?.length,
    'Bezahlte Eingangsrechnung mit Positionen auswählen.'
  )
  return pack(
    'Bezahlte Eingangsrechnung',
    invoice.lines.map((l) => ({
      name: l.text,
      sku: l.sku,
      qty: String(l.quantity),
      unit: l.measure ?? 'C62',
      price: String(unitEUR(l)),
      currency: 'EUR',
    }))
  )
}
function csv(text: string): Sheet {
  const first = text.split(/\r?\n/, 1)[0]
  const delimiter = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0]
  let rows: string[][]
  try {
    rows = parse(text, { delimiter, skip_empty_lines: true, trim: true, max_record_size: 20000 })
  } catch {
    throw Error('CSV prüfen. Alle Zeilen müssen gleich viele Spalten enthalten.')
  }
  return mappedSheet('CSV', rows)
}
function headerKey(h: string) {
  return h
    .toLowerCase()
    .replace(/\(eur\)|[^a-zäöüß0-9]/g, '')
    .replace(/eur$/, '')
}
export function singlePrice(sheet: Sheet) {
  return headerKey(sheet.headers[sheet.mapping.price] ?? '') === 'singleprice'
}
export function mappedSheet(format: string, rows: string[][]): Sheet {
  check(rows.length >= 2 && rows.length <= 101, 'Eine Kopfzeile und 1 bis 100 Positionen auswählen.')
  const headers = rows.shift() ?? []
  check(
    headers.length >= 2 && headers.length <= 100,
    'Tabelle mit Kopfzeile und 2 bis 100 Spalten auswählen.'
  )
  const keys = headers.map(headerKey)
  const mapping = Object.fromEntries(
    fields.map((k) => [k, keys.findIndex((h) => aliases[k].test(h))])
  ) as Mapping
  // Some shops also export a basket total. Only pair TOTAL_PRICE with SINGLE_PRICE.
  if (keys[mapping.price] !== 'singleprice') mapping.total = -1
  return { format, headers, mapping, rows }
}
function oci(text: string) {
  const grouped = new Map<number, Record<string, string>>()
  for (const [key, value] of new URLSearchParams(text.replace(/\r?\n/g, '&'))) {
    const m = /^NEW_ITEM-([A-Z0-9_]+)\[(\d+)\]$/i.exec(key)
    if (!m) continue
    const n = +m[2],
      field = m[1].toUpperCase()
    const row = grouped.get(n) ?? Object.create(null)
    check(n >= 1 && !(field in row), 'Doppeltes oder ungültiges OCI-Feld.')
    row[field] = value
    grouped.set(n, row)
  }
  return pack(
    'SAP OCI',
    [...grouped.values()].map((r) => ({
      name: r.DESCRIPTION,
      sku: r.VENDORMAT || r.MATNR,
      qty: r.QUANTITY,
      unit: r.UNIT,
      price: r.PRICE,
      base: r.PRICEUNIT,
      currency: r.CURRENCY,
    }))
  )
}
function xml(text: string) {
  // No external resources, DTD processing, scripts or HTML rendering.
  const clean = text.replace(/<!DOCTYPE\s+cXML\s+SYSTEM\s+["']https?:\/\/[^"'<>\[\]]+["']\s*>/i, '')
  check(!/<!DOCTYPE|<!ENTITY/i.test(clean), 'XML mit DTD oder Entitäten wird nicht eingelesen.')
  const doc = new DOMParser().parseFromString(clean, 'application/xml')
  check(!doc.querySelector('parsererror'), 'XML nicht lesbar.')
  const root = doc.documentElement
  const get = (e: Element | undefined, ...path: string[]) =>
    path.reduce<Element | undefined>(
      (node, k) => node && Array.from(node.children).find((c) => c.localName === k),
      e
    )
  const val = (e: Element | undefined, ...path: string[]) => get(e, ...path)?.textContent?.trim()
  const many = (node: Element | undefined, k: string) =>
    node ? Array.from(node.children).filter((e) => e.localName === k) : []
  if (root.localName === 'cXML') {
    const message = get(root, 'Message', 'PunchOutOrderMessage')
    return pack(
      'cXML PunchOut',
      many(message, 'ItemIn').map((x) => {
        const detail = get(x, 'ItemDetail')
        const price = get(detail, 'UnitPrice', 'Money')
        return {
          name: val(detail, 'Description'),
          sku: val(x, 'ItemID', 'SupplierPartID'),
          qty: x.getAttribute('quantity') ?? '',
          unit: val(detail, 'UnitOfMeasure'),
          price: val(price),
          currency: price?.getAttribute('currency') ?? '',
        }
      })
    )
  }
  function invoicePrice(
    qty: Element | undefined,
    price: Element | undefined,
    base: Element | undefined,
    amount: Element | undefined,
    adjusted: boolean,
    currency: string | undefined
  ) {
    const unit = qty?.getAttribute('unitCode') ?? ''
    check(
      !base?.getAttribute('unitCode') || base.getAttribute('unitCode') === unit,
      'Preis- und Mengeneinheit stimmen nicht überein.'
    )
    check(
      currency === 'EUR' &&
        [price, amount].every(
          (x) => !x?.getAttribute('currencyID') || x.getAttribute('currencyID') === currency
        ),
      'Rechnungswährung prüfen. Nur EUR möglich.'
    )
    // For line-level discounts and charges use the actual net amount across the billed quantity.
    const useTotal = adjusted || !price
    check(!useTotal || val(amount), 'Nettosumme der Position fehlt.')
    return {
      qty: val(qty),
      unit,
      currency,
      price: val(useTotal ? amount : price),
      base: val(useTotal ? qty : base),
    }
  }
  if (
    root.localName === 'CrossIndustryInvoice' &&
    root.namespaceURI === 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100'
  ) {
    check(val(root, 'ExchangedDocument', 'TypeCode') === '380', 'Nur Rechnungen mit Typ 380 möglich.')
    const transaction = get(root, 'SupplyChainTradeTransaction')
    const currency = val(transaction, 'ApplicableHeaderTradeSettlement', 'InvoiceCurrencyCode')
    return pack(
      'CII-Rechnung',
      many(transaction, 'IncludedSupplyChainTradeLineItem').map((row) => {
        const product = get(row, 'SpecifiedTradeProduct')
        const price = get(row, 'SpecifiedLineTradeAgreement', 'NetPriceProductTradePrice')
        const settlement = get(row, 'SpecifiedLineTradeSettlement')
        return {
          name: val(product, 'Name') || val(product, 'Description'),
          sku: val(product, 'SellerAssignedID'),
          ...invoicePrice(
            get(row, 'SpecifiedLineTradeDelivery', 'BilledQuantity'),
            get(price, 'ChargeAmount'),
            get(price, 'BasisQuantity'),
            get(settlement, 'SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount'),
            !!get(settlement, 'SpecifiedTradeAllowanceCharge'),
            currency
          ),
        }
      })
    )
  }
  if (
    root.localName === 'Invoice' &&
    root.namespaceURI === 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2'
  ) {
    check(val(root, 'InvoiceTypeCode') === '380', 'Nur Rechnungen mit Typ 380 möglich.')
    return pack(
      'UBL-Rechnung',
      many(root, 'InvoiceLine').map((row) => ({
        name: val(row, 'Item', 'Name') || val(row, 'Item', 'Description'),
        sku: val(row, 'Item', 'SellersItemIdentification', 'ID'),
        ...invoicePrice(
          get(row, 'InvoicedQuantity'),
          get(row, 'Price', 'PriceAmount'),
          get(row, 'Price', 'BaseQuantity'),
          get(row, 'LineExtensionAmount'),
          !!get(row, 'AllowanceCharge'),
          val(root, 'DocumentCurrencyCode')
        ),
      }))
    )
  }
  const cart = root.localName === 'Catalogue' && val(root, 'CustomizationID')?.includes('punch_out')
  check(
    (cart || root.localName === 'Order') &&
      root.namespaceURI === 'urn:oasis:names:specification:ubl:schema:xsd:' + root.localName + '-2',
    'Erwartet werden UBL- oder CII-Rechnung, UBL Order, Peppol Punch Out oder cXML PunchOut.'
  )
  return pack(
    cart ? 'Peppol Punch Out' : 'UBL Order',
    many(root, cart ? 'CatalogueLine' : 'OrderLine').map((row) => {
      const item = cart ? row : get(row, 'LineItem')
      const location = cart ? get(row, 'RequiredItemLocationQuantity') : item
      const qty = cart ? get(location, 'DeliveryUnit', 'BatchQuantity') : get(item, 'Quantity')
      const price = get(location, 'Price', 'PriceAmount')
      const base = get(location, 'Price', 'BaseQuantity')
      const unit = qty?.getAttribute('unitCode') ?? ''
      check(
        !base?.getAttribute('unitCode') || base.getAttribute('unitCode') === unit,
        'Preis- und Mengeneinheit stimmen nicht überein.'
      )
      return {
        name: val(item, 'Item', 'Name') || val(item, 'Item', 'Description'),
        sku: val(item, 'Item', 'SellersItemIdentification', 'ID'),
        qty: val(qty),
        unit,
        price: val(price),
        base: val(base),
        currency: price?.getAttribute('currencyID') ?? val(root, 'DocumentCurrencyCode'),
      }
    })
  )
}
export function readCart(input: string) {
  const text = input.trim()
  check(
    text.length > 0 && text.length <= 1000000 && !text.includes('\u0000'),
    'Leere oder zu große Datei. Maximal 1 MB.'
  )
  const sheet = text.startsWith('<')
    ? xml(text)
    : /NEW_ITEM-[\w]+(?:\[|%5B)\d+/i.test(text)
      ? oci(text)
      : csv(text)
  check(
    sheet.rows.length > 0 && sheet.rows.length <= 100,
    'Der Warenkorb muss 1 bis 100 Positionen enthalten.'
  )
  return sheet
}
function decimal(s: string, places: number) {
  const value = s.trim().replace(',', '.')
  check(
    /^\d+(?:\.\d+)?$/.test(value) &&
      Number(value) > 0 &&
      Number(value) <= 1e9 &&
      Number(Number(value).toFixed(places)) === Number(value),
    'Zahlen ohne Tausendertrennzeichen prüfen.'
  )
  return Number(value)
}
export type CartItem = {
  sku: string
  text: string
  quantity: string
  measure: NonNullable<Line['measure']>
  purchase?: number
  totalCents?: number
}
export function measureCode(value: string) {
  const unit = value.trim().toUpperCase().replace(/\.$/, '')
  const measure = unitAlias[unit] ?? unit
  check(Object.hasOwn(units, measure), 'Unbekannte Einheit „' + unit + '“.')
  return measure as CartItem['measure']
}
export function cartItems(sheet: Sheet): CartItem[] {
  const map = sheet.mapping
  check(
    headerKey(sheet.headers[map.price] ?? '') !== 'totalprice',
    'TOTAL_PRICE ist der Positionswert. SINGLE_PRICE als Einzelpreis wählen.'
  )
  const assigned = Object.values(map).filter((n) => n >= 0)
  check(new Set(assigned).size === assigned.length, 'Jede Spalte nur einmal zuordnen.')
  if (map.price >= 0)
    check(
      !/brutto|gross|inkl\.?\s*(mwst|ust)|incl\.?\s*(vat|tax)/i.test(sheet.headers[map.price]),
      'Bruttopreis erkannt. Bitte Nettopreis auswählen oder Preis nicht übernehmen.'
    )
  check(map.name >= 0 && map.qty >= 0, 'Bezeichnung und Menge zuordnen.')
  return sheet.rows.map((row, index) => {
    try {
      const field = (k: Field) => {
        const value = row[map[k]]?.trim() ?? ''
        return sheet.format === 'CSV' && ['qty', 'price', 'total', 'base'].includes(k)
          ? decimalInput(value.replace(/\s*(EUR|€)$/i, ''))
          : value
      }
      const sku = field('sku'),
        text = field('name'),
        quantity = decimal(field('qty'), 3)
      check(
        text && text.length <= 400 && sku.length <= 80 && quantity <= 100000,
        'Bezeichnung, Artikelnummer oder Menge prüfen.'
      )
      const measure = measureCode(field('unit') || 'C62')
      const currency = field('currency').toUpperCase()
      check(!currency || currency === 'EUR' || currency === '€', 'Nur EUR möglich.')
      const raw = field('price').replace(/\s*(EUR|€)$/i, '')
      const purchase = raw ? decimal(raw, 6) / decimal(field('base') || '1', 3) : undefined
      const item = { sku, text, quantity: String(quantity).replace('.', ','), measure, purchase }
      if (map.total < 0 || map.price < 0 || !field('total')) return item
      check(purchase !== undefined, 'Einzelpreis fehlt. Preiszuordnung prüfen.')
      const totalCents = Math.round(decimal(field('total').replace(/\s*(EUR|€)$/i, ''), 2) * 100)
      const calculated = quantity * purchase * 100
      check(
        Math.round(calculated + Number.EPSILON * calculated * 3) === totalCents,
        'Menge × Einzelpreis weicht von der Positionssumme ab. Preise und Spaltenzuordnung prüfen.'
      )
      return { ...item, totalCents }
    } catch (e) {
      throw Error('Position ' + (index + 1) + ' · ' + (e as Error).message)
    }
  })
}
