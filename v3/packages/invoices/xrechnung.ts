import legacy from '../fachlogik/index.cjs'
import { check } from '../core/schema.ts'
import { linesFor, type Letter } from './issue.ts'
import { exactPrice, lineLabel, lineNet, totals, type Invoice, type Line } from './ledger.ts'
import { listPrice } from './pricing.ts'
import { categoryOf, reasonOf, type Category } from './tax.ts'

// XRechnung 3.x in UBL syntax, built from the issued letter with the same integer
// cent arithmetic as the PDF. The specification identifier comes from the shared
// v2 generator so both stay on one version.
const customization = (legacy.ubl as unknown as { CUSTOMIZATION_ID: string }).CUSTOMIZATION_ID
const profile = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0'
const mail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function esc(v: string | number) {
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
function tag(name: string, body: string | number, attrs: Record<string, string> = {}) {
  const a = Object.entries(attrs)
    .map(([k, v]) => ' ' + k + '="' + esc(v) + '"')
    .join('')
  return '<' + name + a + '>' + body + '</' + name + '>'
}
const plain = (name: string, value: string | number) => tag(name, esc(value))
const cents = (n: number) =>
  (n < 0 ? '-' : '') + Math.floor(Math.abs(n) / 100) + '.' + String(Math.abs(n) % 100).padStart(2, '0')
const money = (name: string, n: number) => tag(name, cents(n), { currencyID: 'EUR' })
// Prices and quantities with up to four decimals, as integers of 1/10000.
const fixed4 = (n: number) => {
  const v = Math.round(n)
  return Math.floor(v / 10000) + '.' + String(v % 10000).padStart(4, '0')
}
const fixed4n = (v: bigint) => v / 10000n + '.' + String(v % 10000n).padStart(4, '0')
const price = (l: Line) => l.unitTenThousandths ?? l.unitCents * 100
// Price block of a line (BT-146 to BT-149). A discount on the line total has an exact net price
// with up to eight decimals. It is given per base quantity (BT-149), so that quantity times
// net price divided by the base quantity equals the line net amount before its single rounding.
function priceBlock(r: Line, unit: string) {
  const d = r.discount
  if (!d?.exact) {
    const net = price(r)
    return tag(
      'cac:Price',
      tag('cbc:PriceAmount', fixed4(net), { currencyID: 'EUR' }) +
        (d
          ? tag(
              'cac:AllowanceCharge',
              plain('cbc:ChargeIndicator', 'false') +
                tag('cbc:Amount', fixed4(d.listCents * 100 - net), { currencyID: 'EUR' }) +
                tag('cbc:BaseAmount', fixed4(d.listCents * 100), { currencyID: 'EUR' })
            )
          : '')
    )
  }
  const exact = exactPrice(d) // 1/10^8 EUR per unit
  let base = 1n
  while ((exact * base) % 10000n) base *= 10n
  const net = (exact * base) / 10000n,
    list = BigInt(listPrice(d)) * base
  return tag(
    'cac:Price',
    tag('cbc:PriceAmount', fixed4n(net), { currencyID: 'EUR' }) +
      (base > 1n ? tag('cbc:BaseQuantity', String(base), { unitCode: unit }) : '') +
      tag(
        'cac:AllowanceCharge',
        plain('cbc:ChargeIndicator', 'false') +
          tag('cbc:Amount', fixed4n(list - net), { currencyID: 'EUR' }) +
          tag('cbc:BaseAmount', fixed4n(list), { currencyID: 'EUR' })
      )
  )
}
const quantity = (l: Line) => (l.minutes !== undefined ? (l.minutes * 10000) / 60 : l.quantity * 10000)
// Letters before the country field: a foreign customer only showed in the VAT number prefix.
const country = (vat?: string) => {
  const code = vat?.slice(0, 2)
  return !code || code === 'DE' ? 'DE' : code === 'EL' ? 'GR' : code === 'XI' ? 'GB' : code
}
const iso = (code: string) => (code === 'EL' ? 'GR' : code)
export type Options = {
  email?: string
  cancel?: Invoice['cancelled']
}
export function xrechnung(i: Invoice, l: Letter, o: Options = {}) {
  const paper = l.stationery
  const lines = linesFor(i, l.rate, l)
  const sum = totals(lines)
  const small = !!l.small
  check(sum && sum.gross === i.cents && i.direction === 'out', 'Rechnungsdaten prüfen')
  const codes = new Set(lines.map((r) => categoryOf(r, small)))
  const errors: string[] = []
  if (!small && lines.some((r) => !r.rate && categoryOf(r) === 'S'))
    errors.push('Positionen mit 0 % brauchen eine Steuerkategorie.')
  if (codes.has('O') && codes.size > 1)
    errors.push('Nicht steuerbare Positionen in einer eigenen Rechnung abrechnen (BR-O-11).')
  const sellerVat = codes.has('O') ? undefined : paper.vatId
  const buyerVat = codes.has('O') ? undefined : l.buyerVat
  if (!sellerVat && !paper.register)
    errors.push('USt-IdNr. oder Handelsregisternummer im Briefpapier ergänzen (BR-CO-26).')
  if ((codes.has('K') || codes.has('G')) && !paper.vatId)
    errors.push('Eigene USt-IdNr. im Briefpapier ergänzen (BR-IC-02, BR-G-02).')
  if ((codes.has('K') || codes.has('AE')) && !buyerVat)
    errors.push('USt-IdNr. des Kunden ergänzen (BR-IC-02, BR-AE-02).')
  if (!paper.phone.trim()) errors.push('Telefonnummer im Briefpapier ergänzen (BR-DE-6).')
  if (!mail.test(paper.email)) errors.push('E-Mail-Adresse im Briefpapier ergänzen (BR-DE-7).')
  if (!o.email || !mail.test(o.email))
    errors.push('E-Mail-Adresse des Kunden ergänzen (elektronische Adresse BT-49).')
  const given = l.address.country && iso(l.address.country)
  const buyerCountry = given ?? (codes.has('K') || codes.has('AE') ? country(l.buyerVat) : 'DE')
  // New documents need the real countries. A Storno keeps the data of the original letter.
  if (!o.cancel) {
    if ((codes.has('K') || codes.has('G')) && !given)
      errors.push('Land des Kunden in der Anschrift angeben (BT-55).')
    if (codes.has('K') && !legacy.ubl.lieferlandEU(buyerCountry))
      errors.push(
        'Innergemeinschaftliche Lieferung braucht eine Kundenanschrift in einem anderen EU-Staat (BT-55, BT-80).'
      )
    if (codes.has('G') && given) {
      const problem = legacy.ubl.ausfuhrFehler(buyerCountry)
      if (problem) errors.push(problem)
    }
  }
  check(!errors.length, 'XRechnung nicht möglich: ' + errors.join(' '))

  const credit = !!o.cancel
  const doc = credit ? 'CreditNote' : 'Invoice'
  const address = (a: Letter['address'], land: string) =>
    tag(
      'cac:PostalAddress',
      plain('cbc:StreetName', a.street) +
        plain('cbc:CityName', a.city) +
        plain('cbc:PostalZone', a.zip) +
        tag('cac:Country', plain('cbc:IdentificationCode', land))
    )
  const taxScheme = (id: string, value: string) =>
    tag('cac:PartyTaxScheme', plain('cbc:CompanyID', value) + tag('cac:TaxScheme', plain('cbc:ID', id)))
  const seller = tag(
    'cac:AccountingSupplierParty',
    tag(
      'cac:Party',
      tag('cbc:EndpointID', esc(paper.email), { schemeID: 'EM' }) +
        tag('cac:PartyName', plain('cbc:Name', l.company)) +
        address(paper.address, paper.address.country ? iso(paper.address.country) : 'DE') +
        (sellerVat ? taxScheme('VAT', sellerVat) : '') +
        taxScheme('FC', paper.tax) +
        tag(
          'cac:PartyLegalEntity',
          plain('cbc:RegistrationName', l.company) +
            (paper.register ? plain('cbc:CompanyID', paper.register) : '') +
            (paper.footer.trim() ? plain('cbc:CompanyLegalForm', paper.footer) : '')
        ) +
        tag(
          'cac:Contact',
          plain('cbc:Name', l.company) +
            plain('cbc:Telephone', paper.phone) +
            plain('cbc:ElectronicMail', paper.email)
        )
    )
  )
  const buyer = tag(
    'cac:AccountingCustomerParty',
    tag(
      'cac:Party',
      tag('cbc:EndpointID', esc(o.email!), { schemeID: 'EM' }) +
        tag('cac:PartyName', plain('cbc:Name', l.recipient)) +
        address(l.address, buyerCountry) +
        (buyerVat ? taxScheme('VAT', buyerVat) : '') +
        tag('cac:PartyLegalEntity', plain('cbc:RegistrationName', l.recipient))
    )
  )
  // One VAT breakdown per category and rate (BR-CO-17), with the legal reason where required.
  const groups = new Map<string, { code: Category; rate: number; base: number; reason: string }>()
  for (const r of lines) {
    const code = categoryOf(r, small)
    const key = code + ' ' + r.rate
    const g = groups.get(key) ?? {
      code,
      rate: r.rate,
      base: 0,
      reason: reasonOf(r, small, l.euService),
    }
    g.base += lineNet(r)
    groups.set(key, g)
  }
  // BR-O-05 forbids a rate on lines that are not subject to VAT, BR-DE-14 requires one in the breakdown.
  const category = (code: Category, rate: number, reason?: string, line = false) =>
    plain('cbc:ID', code) +
    (code === 'O' && line ? '' : plain('cbc:Percent', rate)) +
    (reason && !['S', 'Z'].includes(code) ? plain('cbc:TaxExemptionReason', reason) : '') +
    tag('cac:TaxScheme', plain('cbc:ID', 'VAT'))
  const subtotals = [...groups.values()]
    .map((g) =>
      tag(
        'cac:TaxSubtotal',
        money('cbc:TaxableAmount', g.base) +
          money('cbc:TaxAmount', Math.round((g.base * g.rate) / 100)) +
          tag('cac:TaxCategory', category(g.code, g.rate, g.reason))
      )
    )
    .join('')
  const rows = lines
    .map((r, k) => {
      const unit = r.travel ? 'C62' : (r.measure ?? 'C62')
      return tag(
        credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine',
        plain('cbc:ID', k + 1) +
          tag(credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity', fixed4(quantity(r)), {
            unitCode: unit,
          }) +
          money('cbc:LineExtensionAmount', lineNet(r)) +
          tag(
            'cac:Item',
            plain('cbc:Name', lineLabel(r)) +
              (r.sku ? tag('cac:SellersItemIdentification', plain('cbc:ID', r.sku)) : '') +
              tag('cac:ClassifiedTaxCategory', category(categoryOf(r, small), r.rate, undefined, true))
          ) +
          priceBlock(r, unit)
      )
    })
    .join('')
  const notes = [
    ...(o.cancel ? ['Storno zur Rechnung ' + l.number + '. Grund: ' + o.cancel.reason] : []),
    ...new Set(
      lines.filter((r) => categoryOf(r, small) !== 'S').map((r) => reasonOf(r, small, l.euService))
    ),
  ].filter(Boolean)
  // Deliver-to address (BG-15) for intra-community supplies and exports: the buyer address.
  const delivery = tag(
    'cac:Delivery',
    plain('cbc:ActualDeliveryDate', l.service) +
      (codes.has('K') || codes.has('G')
        ? tag(
            'cac:DeliveryLocation',
            tag(
              'cac:Address',
              plain('cbc:StreetName', l.address.street) +
                plain('cbc:CityName', l.address.city) +
                plain('cbc:PostalZone', l.address.zip) +
                tag('cac:Country', plain('cbc:IdentificationCode', buyerCountry))
            )
          )
        : '')
  )
  const payment = credit
    ? tag('cac:PaymentMeans', plain('cbc:PaymentMeansCode', '1')) +
      tag('cac:PaymentTerms', plain('cbc:Note', 'Storno ohne Zahlung. Der Rechnungsbetrag entfällt.'))
    : tag(
        'cac:PaymentMeans',
        plain('cbc:PaymentMeansCode', '58') +
          plain('cbc:PaymentID', l.number) +
          tag('cac:PayeeFinancialAccount', plain('cbc:ID', paper.iban.replace(/\s+/g, '')))
      ) +
      tag(
        'cac:PaymentTerms',
        plain('cbc:Note', 'Zahlbar bis ' + i.due.split('-').reverse().join('.') + ' ohne Abzug.')
      )
  const number = o.cancel?.number ?? l.number
  const body =
    plain('cbc:CustomizationID', customization) +
    plain('cbc:ProfileID', profile) +
    plain('cbc:ID', number) +
    plain('cbc:IssueDate', o.cancel?.date ?? l.date) +
    (credit ? '' : plain('cbc:DueDate', i.due)) +
    plain(credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode', credit ? '381' : '380') +
    notes.map((n) => plain('cbc:Note', n)).join('') +
    plain('cbc:DocumentCurrencyCode', 'EUR') +
    plain('cbc:BuyerReference', l.buyerReference ?? l.recipient) +
    (o.cancel
      ? tag(
          'cac:BillingReference',
          tag(
            'cac:InvoiceDocumentReference',
            plain('cbc:ID', l.number) + plain('cbc:IssueDate', l.date)
          )
        )
      : '') +
    seller +
    buyer +
    delivery +
    payment +
    tag('cac:TaxTotal', money('cbc:TaxAmount', sum.tax) + subtotals) +
    tag(
      'cac:LegalMonetaryTotal',
      money('cbc:LineExtensionAmount', sum.net) +
        money('cbc:TaxExclusiveAmount', sum.net) +
        money('cbc:TaxInclusiveAmount', sum.gross) +
        money('cbc:PayableAmount', sum.gross)
    ) +
    rows
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<' +
    doc +
    ' xmlns="urn:oasis:names:specification:ubl:schema:xsd:' +
    doc +
    '-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"' +
    ' xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">' +
    body +
    '</' +
    doc +
    '>'
  )
}

// Older OpenBilanz letters have no issue digest. Compare the stable fields of
// our own stored UBL without regenerating historic XML with today's renderer.
export function matchesLetter(i: Invoice, l: Letter) {
  const xml = l.einvoice!
  const supplier = xml
    .split('<cac:AccountingSupplierParty>')[1]
    ?.split('</cac:AccountingSupplierParty>')[0]
  const parts = xml.split('<cac:InvoiceLine>').slice(1)
  try {
    const rows = linesFor(i, l.rate, l)
    return (
      xml.includes(plain('cbc:DueDate', i.due)) &&
      !!supplier?.includes(plain('cbc:StreetName', l.stationery.address.street)) &&
      supplier.includes(plain('cbc:CityName', l.stationery.address.city)) &&
      supplier.includes(plain('cbc:PostalZone', l.stationery.address.zip)) &&
      parts.length === rows.length &&
      rows.every((r, k) => parts[k].includes(plain('cbc:Name', lineLabel(r))))
    )
  } catch {
    return false
  }
}
