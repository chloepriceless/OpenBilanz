import { check, cents, date } from '../core/schema.ts'
import type { Receipt } from '../vault/intake.ts'
import { scan } from './index.ts'
import { invoiceXML } from '../core/schema.ts'
import { extract } from './suggestions.ts'

export function electronic(bytes: Uint8Array) {
  check(invoiceXML(bytes), 'Rechnungs-XML prüfen.')
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  check(!document.querySelector('parsererror'), 'XML nicht lesbar.')
  const root = document.documentElement
  function node(el: Element | undefined, ...path: string[]) {
    return path.reduce<Element | undefined>((next, k) => {
      const matches = next && Array.from(next.children).filter((e) => e.localName === k)
      return matches?.length === 1 ? matches[0] : undefined
    }, el)
  }
  const value = (el: Element | undefined, ...path: string[]) =>
    node(el, ...path)
      ?.textContent?.trim()
      .replace(/\s+/g, ' ')
  const iso = (v?: string) => date.safeParse(v?.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')).data
  const cii =
    root.localName === 'CrossIndustryInvoice' &&
    root.namespaceURI === 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100'
  const credit = root.localName === 'CreditNote'
  check(
    cii ||
      (['Invoice', 'CreditNote'].includes(root.localName) &&
        root.namespaceURI === 'urn:oasis:names:specification:ubl:schema:xsd:' + root.localName + '-2'),
    'Unbekanntes Rechnungsformat.'
  )
  const header = cii ? node(root, 'ExchangedDocument') : root
  const tx = node(root, 'SupplyChainTradeTransaction')
  const settlement = node(tx, 'ApplicableHeaderTradeSettlement')
  const number = value(header, 'ID')
  const code = cii
    ? value(header, 'TypeCode')
    : value(root, credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode')
  const currency = cii ? value(settlement, 'InvoiceCurrencyCode') : value(root, 'DocumentCurrencyCode')
  const supplier = cii
    ? node(tx, 'ApplicableHeaderTradeAgreement', 'SellerTradeParty')
    : node(root, 'AccountingSupplierParty', 'Party')
  const name = cii
    ? value(supplier, 'Name')
    : value(supplier, 'PartyLegalEntity', 'RegistrationName') || value(supplier, 'PartyName', 'Name')
  const issued = iso(cii ? value(header, 'IssueDateTime', 'DateTimeString') : value(root, 'IssueDate'))
  const due = iso(
    cii
      ? value(settlement, 'SpecifiedTradePaymentTerms', 'DueDateDateTime', 'DateTimeString')
      : value(root, 'DueDate') || value(root, 'PaymentTerms', 'PaymentDueDate')
  )
  const sums = cii
    ? node(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation')
    : node(root, 'LegalMonetaryTotal')
  const total = (key: string, label: string) => {
    const el = node(sums, key)
    const amount = el?.textContent?.trim()
    const unit = el?.getAttribute('currencyID') || currency
    return amount && unit === currency && /^-?\d+(?:\.\d{1,2})?$/.test(amount)
      ? label + ': ' + amount + ' ' + unit
      : ''
  }
  const gross = total(cii ? 'GrandTotalAmount' : 'TaxInclusiveAmount', 'Gesamtbetrag')
  const net = total(cii ? 'TaxBasisTotalAmount' : 'TaxExclusiveAmount', 'Netto')
  const payable = total(cii ? 'DuePayableAmount' : 'PayableAmount', 'Offener Betrag')
  return [
    credit || code === '381' ? 'Gutschrift' : code === '380' ? 'E-Rechnung' : 'Dokumenttyp prüfen',
    name && 'Lieferant: ' + name,
    number && 'Rechnungsnummer: ' + number,
    issued && 'Rechnungsdatum: ' + issued,
    due && 'Fällig: ' + due,
    net,
    gross,
    payable,
    currency !== 'EUR' ? 'Währung prüfen' : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 20000)
}
export async function recognize(doc: Receipt) {
  const bytes = Uint8Array.from(atob(doc.base64), (c) => c.charCodeAt(0))
  if (doc.mime === 'application/xml') return { ...doc, text: electronic(bytes) }
  if (doc.mime === 'application/pdf') {
    const { invoiceData } = await import('./pdf.ts')
    const result = await invoiceData(bytes.slice()).catch(() => null)
    if (typeof result === 'string')
      return { ...doc, text: electronic(new TextEncoder().encode(result)) }
  }
  if (doc.text.trim()) return doc
  const file = new File([bytes], doc.name, { type: doc.mime })
  const { text } = await scan(file, true)
  return { ...doc, text }
}
export function billFields(text: string) {
  const fields = extract(text)
  const due = text.match(
    /(?:fällig(?: am)?|zahlbar bis|Fälligkeitsdatum)\s*:?\s*(\d{4}-\d\d-\d\d|\d\d\.\d\d\.\d{4})/i
  )?.[1]
  const payable = text.match(/^Offener Betrag: (\d+(?:\.\d{1,2})?) EUR$/m)?.[1]
  const blocked =
    fields.foreign || /gutschrift|stornorechnung|Währung prüfen|Dokumenttyp prüfen/i.test(text)
  let amount = blocked ? undefined : fields.amount
  if (!blocked && payable) {
    try {
      amount = cents(payable)
    } catch {
      amount = undefined
    }
  }
  return {
    ...fields,
    amount,
    blocked,
    due: date.safeParse(due?.split('.').reverse().join('-')).data,
    supplier: text.match(/^(?:Lieferant|Rechnungssteller):\s*([^\n]+)/im)?.[1]?.trim(),
    number: text.startsWith('E-Rechnung\n')
      ? text.match(/^Rechnungsnummer: (.+)$/m)?.[1]
      : fields.reference,
  }
}
