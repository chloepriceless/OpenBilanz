import { intactFiles } from '../accounting/year-files.ts'
import { intactInvoices } from '../invoices/postings.ts'
import { accountsIntact } from '../invoices/time-account.ts'
import { businessIntact } from '../reporting/business.ts'
import { salesIntact } from '../invoices/sales.ts'
import { jobsIntact } from '../invoices/jobs.ts'
import { pricing, travel } from '../invoices/pricing.ts'
import { intactAssets } from '../accounting/assets.ts'
import { consistent } from '../invoices/ledger.ts'
import { intact } from '../accounting/seal.ts'
import { z } from 'zod'
export const label = z.string().trim().min(1).max(400)
export const date = z.iso.date()
export const amount = z.int().min(1).max(100_000_000_000)
export const account = z.string().regex(/^\d{4}$/)
export const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/)
const taxRate = z.union([z.literal(7), z.literal(19)])
const posting = z.strictObject({
  date,
  text: label,
  cents: amount,
  debit: account,
  credit: account,
  document: key.optional(),
  bank: key.optional(),
})
const receiptDetails = {
  receiptDate: date.optional(),
  receiptReference: label
    .max(120)
    .regex(/^[^\u0000-\u001f]+$/u)
    .optional(),
}
// Entwürfe enthalten den Bruttobetrag. Im Journal stehen zwei verknüpfte Einzelbeträge.
export const booking = posting.extend({
  ...receiptDetails,
  taxRate: z.union([z.literal(0), taxRate]).optional(),
})
export const measure = z.enum([
  'C62',
  'HUR',
  'DAY',
  'MTR',
  'KGM',
  'LTR',
  'MTK',
  'MTQ',
  'PK',
  'SET',
  'MON',
  'MIN',
  'KMT',
  'TNE',
  'GRM',
  'MMT',
  'CMT',
  'MLT',
])
const quantity = z
  .number()
  .min(0.001)
  .max(100000)
  .refine((n) => Number(n.toFixed(3)) === n, 'Maximal drei Nachkommastellen')
const discountBps = z.int().min(1).max(9999)
export const invoiceLine = z.strictObject({
  unitTenThousandths: z.int().min(1).max(10_000_000_000_000).optional(),
  discount: z
    .strictObject({
      listCents: amount,
      bps: discountBps,
      // List price with four decimals when it is not a whole cent.
      listTenThousandths: z.int().min(1).max(10_000_000_000_000).optional(),
      // The discount applies to the line total: one rounding after quantity times exact net price.
      exact: z.literal(true).optional(),
    })
    .optional(),
  travel: travel.optional(),
  labor: z.boolean().optional(),
  // Exact working time for hours that do not fit three decimals, e.g. 20 minutes.
  minutes: z.int().min(1).max(6_000_000).optional(),
  workedOn: date.optional(),
  sku: label.max(80).optional(),
  measure: measure.optional(),
  text: label,
  quantity,
  unitCents: amount,
  rate: z.int().min(0).max(100),
  // EN 16931 VAT category for lines without VAT and the legal reason printed on the invoice.
  category: z.enum(['S', 'Z', 'E', 'AE', 'K', 'G', 'O']).optional(),
  exemption: z.string().trim().min(1).max(200).optional(),
})
export const vatId = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s.-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{2}[0-9A-Z+*]{2,12}$/, 'USt-IdNr. prüfen'))
export const article = invoiceLine
  .omit({
    unitTenThousandths: true,
    labor: true,
    minutes: true,
    category: true,
    exemption: true,
    workedOn: true,
    travel: true,
    discount: true,
  })
  .partial({ unitCents: true, rate: true })
  .extend({
    purchaseCents: amount.optional(),
    groupId: key.optional(),
    kind: z.enum(['Artikel', 'Vorlage']),
    name: label.max(100),
  })
  .refine(
    (v) =>
      v.kind === 'Vorlage' ||
      (!!v.sku && !!v.unitCents && v.rate !== undefined && !v.text.includes('{{')),
    'Artikelnummer, Preis, Steuersatz und fertigen Text angeben'
  )
const short = label.max(120)
const email = z.union([z.email().max(120), z.literal('')])
// ISO 3166-1 alpha-2. Older addresses without a country are domestic.
export const country = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{2}$/, 'Land als ISO-Code angeben, z. B. DE, AT oder CH'))
export const address = z.strictObject({
  street: short,
  zip: label.max(16),
  city: short,
  country: country.optional(),
})
// Käuferreferenz (BT-10), for public customers the Leitweg-ID.
const buyerReference = label.max(200)
export const contact = z.strictObject({
  discount: z.strictObject({ bps: discountBps, labor: z.boolean() }).optional(),
  name: short,
  kind: z.enum(['Kunde', 'Lieferant', 'Beides']),
  address: address.optional(),
  vatId: vatId.optional(),
  buyerReference: buyerReference.optional(),
  email,
  phone: z.string().max(60),
  notes: z.string().max(600),
})
export const stationery = z.strictObject({
  address,
  email,
  phone: z.string().max(60),
  tax: short,
  vatId: vatId.optional(),
  // Handelsregisternummer, the legal registration identifier on electronic invoices (BT-30).
  register: short.optional(),
  iban: label.max(46),
  footer: z.string().max(260),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  logo: z
    .string()
    .max(160000)
    .regex(/^iVBOR[A-Za-z0-9+/]+=*$/)
    .optional(),
})
// Kontenwahl für Steuerkategorien, bei denen der Rechnungstext allein nicht genügt.
const revenueAccounts = z.strictObject({
  E: z.enum(['4100', '4150']).optional(),
  O: z.enum(['4338', '4339']).optional(),
  AE: z.enum(['4336', '4337']).optional(),
})
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const letter = z.strictObject({
  euService: z.boolean().optional(),
  small: z.boolean().optional(),
  giro: z.boolean().optional(),
  invoice: key,
  company: label,
  recipient: label,
  number: label.max(60),
  date,
  service: date,
  address,
  stationery,
  rate: invoiceLine.shape.rate.optional(),
  category: invoiceLine.shape.category,
  exemption: invoiceLine.shape.exemption,
  buyerVat: vatId.optional(),
  buyerEmail: z.email().max(120).optional(),
  // Routing reference of the electronic invoice, frozen at issue.
  buyerReference: buyerReference.optional(),
  // XRechnung (UBL) generated at issue and kept unchanged with the letter.
  issuedHash: hash.optional(),
  einvoice: z.string().max(2_000_000).startsWith('<?xml').optional(),
})
const planAmount = z.int().min(0).max(100_000_000_000)
export const scenario = z.strictObject({
  name: label.max(60),
  income: planAmount,
  expense: planAmount,
  delay: z.int().min(0).max(5),
  percent: z.int().min(0).max(100),
  once: planAmount,
  offset: z.int().min(0).max(5),
  reserve: planAmount,
})
export const invoice = z.strictObject({
  receipt: key.optional(),
  contactId: key.optional(),
  number: label.max(60).optional(),
  lines: z.array(invoiceLine).min(1).max(100).optional(),
  customer: label,
  description: label,
  cents: amount,
  due: date,
  direction: z.enum(['in', 'out']),
})
export const profile = z.enum(['capital', 'solo'])
export const quote = z.strictObject({
  costs: z.array(planAmount.nullable()).max(100).optional(),
  number: label.max(60),
  date,
  validUntil: date,
  address,
  customer: label,
  contactId: key.optional(),
  description: label,
  lines: z.array(invoiceLine).min(1).max(100),
})
const sequence = z.strictObject({
  prefix: z.string().regex(/^[A-Za-z0-9_-]{1,14}$/),
  start: z.int().min(1).max(999999999),
  digits: z.int().min(1).max(9),
})
export const numbering = z.strictObject({
  quote: sequence,
  job: sequence,
  confirmation: sequence,
  delivery: sequence,
  invoice: sequence,
})
const touch = z.strictObject({
  status: z.enum(['Offen', 'Versendet', 'Angenommen', 'Abgelehnt']),
  date,
  followUp: date.optional(),
  note: z.string().trim().max(300),
})
export const dispatch = z.strictObject({
  kind: z.enum(['confirmation', 'delivery']),
  number: label.max(60),
  date,
  address,
  note: z.string().trim().max(400),
  picks: z.array(z.strictObject({ item: key, quantity })).max(100),
})
const dispatched = dispatch.extend({
  small: z.boolean().optional(),
  id: key,
  company: label,
  customer: label,
  paper: stationery,
  subject: label,
  lines: quote.shape.lines,
})
export const job = z.strictObject({
  number: short.max(40),
  title: short,
  customer: short,
  contactId: key.optional(),
  quoteId: key.optional(),
  site: address.optional(),
  start: date,
  target: date.optional(),
  notes: z.string().max(800),
  budget: planAmount.optional(),
  plannedCost: planAmount.optional(),
  hourly: amount.optional(),
  wage: planAmount.optional(),
  rate: invoiceLine.shape.rate,
  status: z.enum(['Geplant', 'In Arbeit', 'Fertig']),
})
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const dayEnd = z.union([clock, z.literal('24:00')])
export const timeKinds = [
  'Arbeit',
  'Fahrt',
  'Wartezeit',
  'Rüstzeit',
  'Bereitschaft',
  'Besprechung',
  'Schulung',
  'Sonstiges',
] as const
const timeKind = z.enum(timeKinds)
const breaks = z.array(z.strictObject({ from: clock, to: dayEnd })).max(100)
const timer = z.strictObject({
  breaks: breaks.optional(),
  kind: timeKind.optional(),
  id: key,
  worker: short,
  task: label,
  date,
  from: clock,
  last: dayEnd,
  pause: z.int().min(0).max(1440),
  status: z.enum(['running', 'paused', 'stopped']),
})
const shift = z.strictObject({
  kind: timeKind.optional(),
  breaks: breaks.optional(),
  billedMinutes: z.int().min(1).max(1500).optional(),
  clockChange: z.union([z.literal(-60), z.literal(60)]).optional(),
  worker: short,
  from: clock,
  to: dayEnd,
  pause: z.int().min(0).max(1439),
})
export const jobItem = z.strictObject({
  source: z.int().min(0).max(99).optional(),
  date,
  line: invoiceLine.extend({ unitCents: planAmount }),
  cost: planAmount.optional(),
  billable: z.boolean(),
  shift: shift.optional(),
  report: z.string().trim().min(1).max(2000).optional(),
})
const jobBill = z.strictObject({
  invoice: key,
  items: z.array(key).min(1).max(100),
  final: z.boolean(),
  milestone: short,
  carried: z
    .strictObject({ year: z.int().min(1900).max(2199), number: label.max(60).optional() })
    .optional(),
})
const slot = z.strictObject({ plan: key, date })
const notice = z.strictObject({
  date,
  stage: z.int().min(1).max(3),
  cents: amount,
  by: label,
  followUp: date,
})
export const condition = z.strictObject({
  op: z.enum(['contains', 'starts', 'ends', 'exclude']),
  text: label.max(120),
})
export const rule = z
  .strictObject({
    contains: label,
    conditions: z.array(condition).max(8).optional(),
    mode: z.enum(['all', 'any']).optional(),
    account,
    maxCents: amount,
    minCents: amount.optional(),
    incoming: z.boolean().optional(),
    bankOnly: z.literal(true).optional(),
  })
  .refine((r) => !r.minCents || r.minCents <= r.maxCents, 'Betragsgrenzen prüfen')
export const bankRow = z.strictObject({
  date,
  text: label,
  cents: amount,
  incoming: z.boolean(),
  sourceId: label.optional(),
})
export const other = z
  .strictObject({
    kind: z.enum([
      'Vertrag',
      'Darlehen',
      'Beteiligung',
      'Depot',
      'Immobilie',
      'Reisekosten',
      'Dividende',
      'Ausschüttung',
      'Fremdwährung',
    ]),
    name: label,
    cents: amount,
    date,
    notes: z.string().max(800).default(''),
    current: amount.optional(),
    bps: z.int().min(0).max(10000).optional(),
    monthly: z.boolean().optional(),
    end: date.optional(),
  })
  .refine((p) => !p.end || p.end >= p.date, 'Ende liegt vor Beginn')
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'

export function invoiceXML(bytes: Uint8Array) {
  if (bytes.length > 1000000) return false
  try {
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    let start = xml.trimStart().replace(/^<\?xml\s+[^?]*\?>\s*/, '')
    while (start.startsWith('<!--')) {
      const end = start.indexOf('-->')
      if (end < 0) return false
      start = start.slice(end + 3).trimStart()
    }
    return (
      /^<(?:[\w.-]+:)?(?:Invoice|CrossIndustryInvoice|CreditNote)(?:\s|>)/.test(start) &&
      !/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|<(?:[\w.-]+:)?(?:script|iframe|html|svg)\b/i.test(xml)
    )
  } catch {
    return false
  }
}

export function validOriginal(doc: { base64: string; mime: string; hash: string }) {
  try {
    const binary = atob(doc.base64)
    if (binary.length > 5_000_000 || btoa(binary) !== doc.base64) return false
    const prefix =
      doc.mime === 'application/pdf'
        ? '%PDF-'
        : doc.mime === 'image/png'
          ? '\x89PNG\r\n\x1a\n'
          : '\xff\xd8\xff'
    if (doc.mime !== 'application/xml' && !binary.startsWith(prefix)) return false
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
    if (doc.mime === 'application/xml' && !invoiceXML(bytes)) return false
    return bytesToHex(sha256(bytes)) === doc.hash
  } catch {
    return false
  }
}
const fullText = z
  .string()
  .min(1)
  .max(1_000_000)
  .refine(
    (t) => !!t.trim() && !t.includes('\0') && !/[\uD800-\uDFFF]/u.test(t),
    'Vollständigen gültigen Text angeben.'
  )
export const textHash = (text: string) => bytesToHex(sha256(new TextEncoder().encode(text)))
const verifiedText = z
  .strictObject({ revision: z.int().positive(), text: fullText, hash })
  .refine((t) => textHash(t.text) === t.hash, 'Prüfsumme des Belegtexts stimmt nicht')
export const attachment = z
  .strictObject({
    name: label,
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    mime: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'application/xml']),
    source: z
      .strictObject({
        via: z.enum(['IMAP', 'EML', 'Paperless-ngx', 'Datei']),
        filename: z
          .string()
          .min(1)
          .max(1024)
          .regex(/^[^\/\\\u0000-\u001f]+$/u)
          .optional(),
        sender: z.string().max(254).optional(),
        subject: z.string().max(250).optional(),
        paperlessId: z.int().positive().optional(),
      })
      .optional(),
    base64: z
      .string()
      .max(7000000)
      .regex(/^[A-Za-z0-9+/]+=*$/),
    text: z.string().max(20000),
    cents: amount.optional(),
  })
  .refine(validOriginal, 'Originalbeleg prüfen · Dateityp oder SHA-256 stimmt nicht')
export const proposal = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('booking'), payload: booking }),
  z.strictObject({ type: z.literal('invoice'), payload: invoice }),
  z.strictObject({ type: z.literal('rule'), payload: rule, replace: key.optional() }),
  z.strictObject({ type: z.literal('bank'), payload: z.array(bankRow).min(1).max(2000) }),
])
const asset = z.strictObject({ entry: key, name: label.max(120), life: z.int().min(1).max(1200) })
const task = z.strictObject({ title: label, due: date })
const cadence = z.strictObject({
  date,
  end: date.optional(),
  interval: z.union([z.literal(1), z.literal(3), z.literal(12)]),
})
const plan = cadence.extend({ terms: z.int().min(0).max(120), name: label.max(100) })
export const series = posting
  .omit({ document: true, bank: true })
  .extend(cadence.shape)
  .refine((r) => !r.end || r.end >= r.date, 'Ende liegt vor Beginn')
const meter = z.int().nonnegative().max(9999999)
export const drive = z.strictObject({
  date,
  vehicle: short,
  driver: short,
  from: short,
  to: short,
  reason: label,
  kind: z.enum(['Geschäftlich', 'Privat', 'Arbeitsweg']),
  start: meter,
  end: meter,
  rate: z.int().min(0).max(100000),
  hotel: planAmount,
  parking: planAmount,
  other: planAmount,
  job: key.optional(),
  document: key.optional(),
})
const movement = z.strictObject({
  article: key,
  date,
  units: z
    .int()
    .min(-100000000)
    .max(100000000)
    .refine((n) => n !== 0),
  reason: short,
  jobItem: key.optional(),
})
const minimum = z.strictObject({ article: key, units: z.int().min(0).max(100000000) })
const allocation = z.strictObject({
  entry: key,
  kind: z.enum(['Einnahme', 'Ausgabe', 'Neutral', 'Automatisch']),
})
const template = z.strictObject({
  subject: short.regex(/^[^\r\n]+$/),
  body: z.string().trim().min(1).max(4000),
})
const deliveryLine = z.strictObject({ article: key, units: z.int().min(1).max(100000000) })
const purchaseLine = deliveryLine.extend({ price: amount.optional() })
const order = z.strictObject({
  number: short.max(50),
  date,
  expected: date.optional(),
  supplier: key,
  items: z.array(purchaseLine).min(1).max(100),
})
const savedOrder = order.extend({
  priorReferences: z.array(short).optional(),
  id: key,
  vendor: short,
  cancel: short.optional(),
  items: z
    .array(
      purchaseLine.extend({
        sku: short,
        name: short,
        measure,
        prior: z.int().nonnegative().max(100000000).optional(),
      })
    )
    .min(1)
    .max(100),
})
// Umsatzsteuer-Voranmeldung: Zeitraum (§ 18 Abs. 2 UStG), Dauerfristverlängerung
// (§ 46 UStDV), festgesetzte Sondervorauszahlung (§ 47 UStDV, Kz 39) und
// Ist-Versteuerung (§ 20 UStG).
export const vatSettings = z.strictObject({
  period: z.enum(['month', 'quarter']),
  extension: z.boolean(),
  special: planAmount.optional(),
  cash: z.boolean(),
})
// UStVA 2025/2026. Totals can exceed the limit for an individual booking.
// Bases have 13 whole-euro digits, amounts with cents have 11 plus two.
const vatBases = new Set(['81', '86', '87', '41', '43', '48', '89', '93', '46', '84', '60', '21', '45'])
export const isVatBase = (kz: string) => vatBases.has(kz)
const maxBase = 999_999_999_999_999
const maxTax = 9_999_999_999_999
export const fitsVatField = (kz: string, value: number) =>
  Number.isSafeInteger(value) && Math.abs(value) <= (isVatBase(kz) ? maxBase : maxTax)
const thirdShare = z.int().min(-maxBase).max(maxBase)
const reported83 = z.int().min(-maxTax).max(maxTax).optional()
const vatFiling = z.strictObject({
  id: key,
  period: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2]|Q[1-4])$/),
  at: z.iso.datetime(),
  by: label,
  date,
  // Preserve the original journal values. Only an explicit user entry records
  // the amount from a separate ELSTER transmission. Old records have none.
  values: z
    .record(z.string().regex(/^\d{2}$/), z.int())
    .refine((values) => Object.entries(values).every(([kz, value]) => fitsVatField(kz, value))),
  reported83,
  revision: z.int().nonnegative(),
  drittland: thirdShare.optional(),
  corrected: z.boolean().optional(),
})
const business = z.strictObject({
  orders: z.array(savedOrder).optional(),
  small: z.boolean(),
  vat: vatSettings.optional(),
  // Aus OpenBilanz 2 übernommene Ist-Versteuerung, solange in V3 nichts eingestellt ist.
  cash: z.boolean().optional(),
  filings: z.array(vatFiling).max(200).optional(),
  prior: planAmount.optional(),
  current: planAmount.optional(),
  allocations: z.array(allocation),
  moves: z.array(
    movement.extend({
      id: key,
      order: key.optional(),
      counted: minimum.shape.units.optional(),
      previousCounts: z
        .array(
          z.strictObject({ id: key, date, units: z.int(), counted: minimum.shape.units, reason: short })
        )
        .optional(),
      units: z.int().min(-100000000).max(100000000),
    })
  ),
  minimum: z.array(minimum),
  drives: z.array(drive.extend({ id: key, cancel: short.optional() })),
  templates: z.strictObject({ quote: template.optional(), invoice: template.optional() }).optional(),
  ignored: z.array(key),
})
const workPlan = z.strictObject({
  from: date,
  until: date.optional(),
  week: z.array(z.int().min(0).max(1440)).length(7),
})
const timeAccount = z.strictObject({
  worker: short,
  opening: z.int().min(-1000000).max(1000000),
  leaveHalves: z.int().min(0).max(732).optional(),
  plans: z.array(workPlan).min(1).max(366),
})
export const absenceKinds = [
  'Urlaub',
  'Krank',
  'Bezahlt frei',
  'Freizeitausgleich',
  'Unbezahlt frei',
] as const
const timeEvent = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('Feiertag'), date }),
  z.strictObject({
    kind: z.enum(absenceKinds),
    worker: short,
    from: date,
    until: date,
    half: z.boolean(),
  }),
])
const timeBook = z.strictObject({
  accounts: z.array(timeAccount.extend({ id: key })).max(500),
  events: z.array(z.strictObject({ id: key, value: timeEvent })).max(20000),
})
const source = z.record(z.string(), z.unknown())
const yearFiles = z.strictObject({
  mandanten: z.array(source),
  unternehmen: z.array(source),
  abschluesse: z.array(source),
  connected: z.string().optional(),
  exported: z.strictObject({ at: z.iso.datetime(), revision: z.int().nonnegative() }).optional(),
})
export const action = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('yearFile'),
    mandant: label,
    op: z.enum(['company', 'invoice', 'save', 'create', 'remove', 'clear', 'export']),
    firm: source.optional(),
    closing: source.optional(),
    name: label.optional(),
  }),
  z.strictObject({ type: z.literal('timeAccount'), id: key.optional(), payload: timeAccount }),
  z.strictObject({ type: z.literal('timeEvent'), payload: timeEvent }),
  z.strictObject({ type: z.literal('removeTimeEvent'), id: key }),
  z.strictObject({ type: z.literal('removeTimeAccount'), id: key }),
  z.strictObject({
    type: z.literal('autoReconcile'),
    month: z.int().min(0).max(12),
    revision: z.int().nonnegative(),
  }),
  ...proposal.options,
  z.strictObject({ type: z.literal('purchase'), payload: order }),
  z.strictObject({
    type: z.literal('receivePurchase'),
    id: key,
    date,
    reference: short.max(60),
    items: z.array(deliveryLine).min(1).max(100),
  }),
  z.strictObject({ type: z.literal('cancelPurchase'), id: key, reason: short }),
  z.strictObject({
    type: z.literal('countStock'),
    correction: key.optional(),
    date,
    reason: short,
    items: z
      .array(minimum.extend({ expected: minimum.shape.units }))
      .min(1)
      .max(100),
  }),
  z.strictObject({
    type: z.literal('smallBusiness'),
    enabled: z.boolean(),
    prior: planAmount.optional(),
    current: planAmount.optional(),
  }),
  z.strictObject({ type: z.literal('vatSettings'), payload: vatSettings }),
  z.strictObject({
    type: z.literal('fileVat'),
    period: vatFiling.shape.period,
    reported83,
    date,
    // Anteil der auf 3837 gebuchten § 13b-Leistungen für Kz 84/85 (Bau, Drittland), netto in Cent.
    drittland: thirdShare.optional(),
    confirm: z.literal(true),
  }),
  z.strictObject({ type: z.literal('allocate'), payload: allocation }),
  z.strictObject({ type: z.literal('movement'), payload: movement }),
  z.strictObject({ type: z.literal('minimum'), payload: minimum }),
  z.strictObject({ type: z.literal('drive'), payload: drive }),
  z.strictObject({ type: z.literal('cancelDrive'), id: key, reason: short }),
  z.strictObject({
    type: z.literal('mailTemplate'),
    kind: z.enum(['quote', 'invoice']),
    payload: template,
  }),
  z.strictObject({ type: z.literal('ignoreHint'), id: key, ignore: z.boolean() }),
  z.strictObject({
    type: z.literal('learnedBatch'),
    rows: z
      .array(z.strictObject({ bank: key, account }))
      .min(1)
      .max(100),
  }),
  z.strictObject({ type: z.literal('importArticles'), payload: z.array(article).min(1).max(100) }),
  z.strictObject({ type: z.literal('importContacts'), payload: z.array(contact).min(1).max(500) }),
  z.strictObject({ type: z.literal('numbering'), payload: numbering }),
  z.strictObject({ type: z.literal('quoteStatus'), id: key, payload: touch }),
  z.strictObject({ type: z.literal('dispatch'), id: key, payload: dispatch }),
  z.strictObject({
    type: z.literal('startTimer'),
    kind: timeKind.optional(),
    id: key,
    worker: short,
    task: label,
    date,
    from: clock,
  }),
  z.strictObject({
    type: z.literal('tickTimer'),
    next: z.strictObject({ job: key, task: label, kind: timeKind }).optional(),
    id: key,
    timer: key,
    command: z.enum(['pause', 'resume', 'stop']),
    date,
    at: clock,
  }),
  z.strictObject({ type: z.literal('discardTimer'), id: key, timer: key }),
  z.strictObject({ type: z.literal('job'), id: key.optional(), payload: job }),
  z.strictObject({
    type: z.literal('recordJob'),
    timer: key.optional(),
    id: key,
    replace: key.optional(),
    payload: z.array(jobItem).min(1).max(100),
  }),
  z.strictObject({ type: z.literal('costJob'), id: key, item: key, cost: planAmount }),
  z.strictObject({ type: z.literal('removeJobItem'), id: key, item: key }),
  z.strictObject({
    type: z.literal('billJob'),
    id: key,
    items: jobBill.shape.items,
    final: z.boolean(),
    milestone: short,
    due: date,
  }),
  z.strictObject({ type: z.literal('pricing'), payload: pricing }),
  z.strictObject({ type: z.literal('profile'), profile }),
  z.strictObject({ type: z.literal('quote'), payload: quote }),
  z.strictObject({
    type: z.literal('convertQuote'),
    id: key,
    number: invoice.shape.number,
    due: date,
    lines: quote.shape.lines,
  }),
  z.strictObject({ type: z.literal('article'), id: key.optional(), payload: article }),
  z.strictObject({ type: z.literal('archiveArticle'), id: key, archived: z.boolean() }),
  z.strictObject({ type: z.literal('invoicePlan'), invoice: key, payload: plan }),
  z.strictObject({ type: z.literal('pauseInvoicePlan'), id: key, paused: z.boolean() }),
  z.strictObject({ type: z.literal('prepareInvoices'), id: key, dates: z.array(date).min(1).max(12) }),
  z.strictObject({ type: z.literal('contact'), id: key.optional(), payload: contact }),
  z.strictObject({ type: z.literal('archiveContact'), id: key, archived: z.boolean() }),
  z.strictObject({ type: z.literal('stationery'), payload: stationery }),
  letter
    .pick({
      number: true,
      date: true,
      service: true,
      address: true,
      rate: true,
      category: true,
      exemption: true,
      giro: true,
      buyerReference: true,
    })
    .extend({
      type: z.literal('issue'),
      revenue: revenueAccounts.optional(),
      manual: z.literal(true).optional(),
      id: key,
      terms: z.int().min(0).max(120).optional(),
      einvoice: z.boolean().optional(),
    }),
  z.strictObject({ type: z.literal('scenario'), id: key.optional(), payload: scenario }),
  z.strictObject({ type: z.literal('removeScenario'), id: key }),
  z.strictObject({ type: z.literal('pauseRule'), id: key, paused: z.boolean() }),
  z.strictObject({ type: z.literal('moveRule'), id: key, up: z.boolean() }),
  z.strictObject({ type: z.literal('task'), payload: task }),
  z.strictObject({ type: z.literal('setDone'), id: key, done: z.boolean() }),
  z.strictObject({ type: z.literal('series'), payload: series }),
  z.strictObject({ type: z.literal('pauseSeries'), id: key, paused: z.boolean() }),
  z.strictObject({ type: z.literal('schedule'), id: key, dates: z.array(date).min(1).max(12) }),
  z.strictObject({ type: z.literal('asset'), payload: asset }),
  z.strictObject({ type: z.literal('depreciate'), id: key }),
  z.strictObject({ type: z.literal('disposeWrittenOff'), id: key, date, reason: label.max(180) }),
  z.strictObject({ type: z.literal('unregisterAsset'), id: key }),
  z.strictObject({ type: z.literal('undoPayment'), id: key, entry: key }),
  z.strictObject({
    type: z.literal('linkProofs'),
    rows: z
      .array(z.strictObject({ entry: key, document: key }))
      .min(1)
      .max(100),
  }),
  z.strictObject({
    type: z.literal('prepareBank'),
    rows: z
      .array(z.strictObject({ bank: key, document: key, account }))
      .min(1)
      .max(100),
  }),
  z.strictObject({ type: z.literal('undoMatch'), id: key, entry: key }),
  z.strictObject({ type: z.literal('partialPayment'), id: key, entry: key }),
  z.strictObject({
    type: z.literal('settlePayment'),
    id: key,
    entry: key,
    reason: z.enum(['Skonto', 'Zahlungsdifferenz']),
    // Only for items without lines or issued letter, e.g. receivables taken over from V2.
    rate: invoiceLine.shape.rate.optional(),
  }),
  z.strictObject({
    type: z.literal('cancelInvoice'),
    id: key,
    number: label.max(60),
    date,
    reason: label.max(180),
  }),
  z.strictObject({
    type: z.literal('reconcile'),
    rows: z
      .array(z.strictObject({ id: key, entry: key }))
      .min(1)
      .max(2000),
  }),
  z.strictObject({ type: z.literal('reverseEntry'), id: key, date, reason: label.max(180) }),
  z.strictObject({
    type: z.literal('finalizeMonth'),
    month: z.int().min(1).max(12),
    confirm: z.literal(true),
  }),
  z.strictObject({ type: z.literal('approve'), id: key, taxRate: taxRate.optional() }),
  z.strictObject({ type: z.literal('reject'), id: key }),
  z.strictObject({ type: z.literal('documents'), payload: z.array(attachment).min(1).max(10) }),
  z.strictObject({ type: z.literal('document'), payload: attachment }),
  z.strictObject({
    type: z.literal('verifyReceiptText'),
    id: key,
    text: fullText,
    confirm: z.literal(true),
  }),
  z.strictObject({ type: z.literal('item'), payload: other }),
  z.strictObject({ type: z.literal('link'), id: key, document: key }),
  z.strictObject({ type: z.literal('payment'), id: key, entry: key }),
  z.strictObject({ type: z.literal('match'), id: key, entry: key }),
  z.strictObject({ type: z.literal('remind'), id: key, followUp: date.optional() }),
  z.strictObject({ type: z.literal('closeMonth'), month: z.int().min(1).max(12) }),
  z.strictObject({ type: z.literal('reopenMonth'), month: z.int().min(1).max(12) }),
])

const record = { id: key }
const snapshot = z.strictObject({
  timeBook: timeBook.optional(),
  business: business.optional(),
  numbering: numbering.optional(),
  jobs: z
    .array(
      job.extend({
        id: key,
        timers: z.array(timer).max(100).optional(),
        items: z.array(jobItem.extend({ id: key })).max(5000),
        bills: z.array(jobBill),
        papers: z.array(dispatched).optional(),
      })
    )
    .default([]),
  pricing: pricing.optional(),
  profile: profile.default('capital'),
  quotes: z
    .array(
      quote.extend({
        small: z.boolean().optional(),
        history: z.array(touch).optional(),
        id: key,
        invoice: key.optional(),
        paper: stationery.optional(),
      })
    )
    .default([]),
  contacts: z.array(contact.extend({ ...record, archived: z.boolean().optional() })).default([]),
  stationery: stationery.optional(),
  letters: z.array(letter).default([]),
  scenarios: z.array(scenario.extend(record)).default([]),
  historyHash: hash.optional(),
  sealHead: hash.optional(),
  seals: z
    .array(
      z.strictObject({
        format: z.literal([2, 3, 4, 5]).optional(),
        id: key,
        month: z.int().min(1).max(12),
        at: z.iso.datetime(),
        by: label,
        revision: z.int().positive(),
        previous: z.union([hash, z.literal('')]),
        hash,
      })
    )
    .max(12)
    .default([]),
  tasks: z.array(task.extend({ ...record, done: z.boolean() })).default([]),
  articles: z.array(article.safeExtend({ ...record, archived: z.boolean().optional() })).default([]),
  invoicePlans: z
    .array(
      plan.extend({
        ...record,
        paused: z.boolean(),
        template: invoice.omit({ number: true, due: true, direction: true, receipt: true }),
      })
    )
    .default([]),
  series: z.array(series.safeExtend({ ...record, paused: z.boolean() })).default([]),
  previous: z.strictObject({ year: z.int(), revision: z.int(), hash: hash.optional() }).optional(),
  assets: z
    .array(
      asset.extend({
        ...record,
        registerSource: z.string().min(1).optional(),
        disposal: z.strictObject({ date, reason: label.max(180) }).optional(),
        carried: z.strictObject({ date, debit: account, cents: amount }).optional(),
      })
    )
    .default([]),
  version: z.literal(3),
  company: label,
  year: z.int().min(1900).max(2200),
  revision: z.int().nonnegative(),
  entries: z.array(
    posting.extend({
      ...receiptDetails,
      settlementHash: hash.optional(),
      split: z.strictObject({ rate: taxRate, tax: amount }).optional(),
      taxOf: key.optional(),
      fileRow: source.optional(),
      invoice: key.optional(),
      ...record,
      locked: z.boolean(),
      series: key.optional(),
      depreciation: key.optional(),
      reversalOf: key.optional(),
      legacy: z.boolean().optional(),
      legacyId: z.string().optional(),
      legacyIndex: z.int().nonnegative().optional(),
      proof: z.string().optional(),
    })
  ),
  bank: z.array(bankRow.extend({ ...record, entry: key.optional() })),
  documents: z.array(
    attachment.safeExtend({ ...record, verifiedTexts: z.array(verifiedText).min(1).optional() })
  ),
  items: z.array(other.extend(record)),
  invoices: z.array(
    invoice.extend({
      ...record,
      // Nur bei automatisch gebuchten Forderungen, auch im Folgejahr.
      journal: revenueAccounts.optional(),
      priorPaid: z.int().nonnegative().optional(),
      instalments: z.array(key).optional(),
      paidBy: key.optional(),
      reminded: date.optional(),
      notices: z.array(notice).max(3).optional(),
      slot: slot.optional(),
      // Issued and finalized in V2. V3 holds no faithful letter, so it never issues it again.
      legacy: z.literal(true).optional(),
      // Tax breakdown of a carried annual invoice. Null means the source needs clarification.
      annualVat: z
        .array(
          z.strictObject({
            rate: z.int().refine((n) => [0, 7, 19].includes(n)),
            gross: amount,
            revenue: account.optional(),
          })
        )
        .min(1)
        .max(3)
        .nullable()
        .optional(),
      // Stornorechnung with its own number. The original stays issued and unchanged.
      cancelled: z
        .strictObject({
          number: label.max(60),
          date,
          reason: label.max(180),
          issuedHash: hash.optional(),
          einvoice: z.string().max(2_000_000).startsWith('<?xml').optional(),
        })
        .optional(),
      // Accepted shortfall of the final payment, e.g. Skonto, with its tax share per rate.
      allowance: z
        .strictObject({
          cents: amount,
          reason: z.enum(['Skonto', 'Zahlungsdifferenz']),
          split: z
            .array(z.strictObject({ rate: z.int().min(0).max(100), net: planAmount, tax: planAmount }))
            .max(20),
          // Postings that write the shortfall off the receivable or payable account.
          entries: z.array(key).min(1).max(20).optional(),
        })
        .optional(),
    })
  ),
  rules: z.array(rule.safeExtend({ ...record, paused: z.boolean().optional() })),
  closed: z.array(z.int().min(1).max(12)),
  drafts: z.array(
    z.strictObject({
      ...record,
      series: key.optional(),
      depreciation: key.optional(),
      by: label,
      slot: slot.optional(),
      value: proposal,
    })
  ),
  log: z.array(
    z.strictObject({
      at: z.iso.datetime(),
      by: label,
      action: label,
      accessId: key.optional(),
      role: z.enum(['read', 'draft', 'approve', 'owner']).optional(),
      prepared: z.array(key).optional(),
      scope: z.strictObject({ mandant: z.string(), closing: z.string().optional() }).optional(),
      changes: z
        .array(
          z.strictObject({
            area: z.enum([
              'Buchung',
              'Bank',
              'Beleg',
              'Rechnung',
              'Anlage',
              'EÜR',
              'UStVA',
              'Bestellung',
              'Lager',
              'Fahrt',
              'Kontakt',
              'Artikel',
              'Regel',
              'Einstellungen',
              'Verfahrensdokumentation',
              'Import',
              'Abschluss',
              'Abschlussdaten',
              'Anlagenverzeichnis',
              'Stammdaten',
            ]),
            id: z.string(),
            before: source.optional(),
            after: source.optional(),
          })
        )
        .optional(),
      journal: z
        .array(
          z.strictObject({
            mandant: z.string(),
            closing: z.string(),
            connected: z.boolean(),
            before: source.optional(),
            after: source.optional(),
          })
        )
        .optional(),
      links: z
        .array(z.strictObject({ entry: key, document: key, hash }))
        .max(100)
        .optional(),
      ref: z.string(),
      revision: z.int(),
    })
  ),
  yearFiles: yearFiles.optional(),
  original: z.strictObject({ firm: source, closing: source }).optional(),
})
export type State = z.infer<typeof snapshot>
export const schema = snapshot
  .refine((s) => intactFiles(s), 'Jahresakten und Prüfkette prüfen')
  .refine(intact, 'Prüfkette oder Stornobezug im Journal ist ungültig')
  .refine((s) => intactInvoices(s), 'Journalbuchungen der Ausgangsrechnungen prüfen')
  .refine(consistent, 'Rechnungen und Zahlungszuordnungen prüfen')
  .refine(salesIntact, 'Nummern, Angebotsstatus und Auftragsdokumente prüfen')
  .refine(businessIntact, 'Bestand, Fahrten, Steuerstatus oder Zuordnungen prüfen')
  .refine(accountsIntact, 'Arbeitszeitmodelle und Abwesenheiten prüfen')
  .refine(jobsIntact, 'Aufträge, Zeiträume und Rechnungsbezüge prüfen')
  .refine(intactAssets, 'Anlagenverzeichnis und Abschreibungen prüfen')
export type Action = z.input<typeof action>
export type Booking = z.infer<typeof booking>
export type Entry = State['entries'][number]
export type Row = State['bank'][number]
export const id = () => crypto.randomUUID()
export function empty(company: string, year: number, profile: State['profile'] = 'capital'): State {
  return schema.parse({
    version: 3,
    profile,
    company,
    year,
    revision: 0,
    entries: [],
    bank: [],
    documents: [],
    items: [],
    invoices: [],
    rules: [],
    closed: [],
    drafts: [],
    log: [],
  })
}
// Fristen und Geschäftsjahre gelten in deutscher Zeit, unabhängig von der Uhr des Hosts.
const berlin = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export function today(d = new Date()) {
  const parts = berlin.formatToParts(d)
  const part = (type: string) => parts.find((p) => p.type === type)!.value
  return part('year') + '-' + part('month') + '-' + part('day')
}
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message)
}
export function decimalInput(value: string) {
  const text = value.trim()
  check(
    !/^\d+\.\d{3}$/.test(text),
    'Mehrdeutige Zahl. Dezimalkomma oder Ziffern ohne Tausenderpunkt verwenden.'
  )
  if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(text)) return text.replaceAll('.', '')
  return text
}
function decimalCents(value: string) {
  const s = decimalInput(value.trim().replace(/\s|€/g, ''))
  check(
    /^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(s) || /^\d+\.\d{1,2}$/.test(s),
    'Betrag mit höchstens zwei Nachkommastellen eingeben.'
  )
  const [whole, part = ''] = /\.\d{1,2}$/.test(s) ? s.split('.') : s.replaceAll('.', '').split(',')
  return Number(whole) * 100 + Number(part.padEnd(2, '0'))
}
export function cents(value: string) {
  return amount.parse(decimalCents(value))
}
export function vatCents(kz: '83' | '84', value: string) {
  const match = /^(-?)([^-]+)$/.exec(value.trim())
  check(match, 'Betrag gegebenenfalls mit vorangestelltem Minus eingeben.')
  const n = decimalCents(match[2]) * (match[1] ? -1 : 1)
  check(fitsVatField(kz, n), 'Kz ' + kz + ' liegt außerhalb des zulässigen ELSTER-Betragsbereichs.')
  return n || 0
}
export const sum = (xs: number[]) =>
  xs.reduce((a, b) => {
    check(Number.isSafeInteger(a + b), 'Summe zu groß')
    return a + b
  }, 0)
