import { olderSnapshot } from './postings.ts'
import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import {
  totals,
  lineNet,
  linePrice,
  paymentView,
  showsIn,
  type Line,
} from '../packages/invoices/ledger.ts'
import { balance } from '../packages/accounting/index.ts'
import { reasonOf, categories } from '../packages/invoices/tax.ts'
import { timeInput } from '../apps/web/job-forms.tsx'
import { parseLines, inputLine } from '../apps/web/invoice-lines.tsx'
import { writeFileSync, readFileSync } from 'node:fs'
import { makePDF } from '../packages/invoices/pdf.ts'
import {
  itemCost,
  jobReport,
  completed,
  settled,
  lockedItems,
  billState,
} from '../packages/invoices/jobs.ts'

async function pdfText(data: Uint8Array) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdf = await getDocument({ data, disableFontFace: true }).promise
  let text = ''
  for (let n = 1; n <= pdf.numPages; n++)
    for (const item of (await (await pdf.getPage(n)).getTextContent()).items)
      if ('str' in item) text += item.str + ' '
  return text.replace(/\s+/g, ' ')
}
const fonts = ['Regular', 'Bold'].map(
  (n) => new Uint8Array(readFileSync('apps/web/fonts/LiberationSans-' + n + '.ttf'))
)
const owner = { name: 'Lena', tenant: 'betrieb', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const address = { street: 'Kai 2', zip: '12345', city: 'Hamburg' }
const paper = {
  address,
  email: 'team@example.org',
  phone: '040 123',
  tax: '22/123/45678',
  register: 'HRB 1',
  iban: 'DE89370400440532013000',
  accent: '#00695c',
  footer: 'Muster GmbH · Amtsgericht Hamburg HRB 1',
}
const buyer = {
  name: 'Nordlicht',
  address,
  email: 'office@example.org',
  phone: '',
  kind: 'Kunde',
  notes: '',
} as const
function ready(lines: Line[], extra: Partial<State['contacts'][number]> = {}) {
  let s = run(empty('Test GmbH', 2026), { type: 'contact', payload: { ...buyer, ...extra } })
  s = run(s, { type: 'stationery', payload: paper })
  const payload = {
    customer: buyer.name,
    contactId: s.contacts[0].id,
    direction: 'out',
    description: 'Beratung',
    lines,
    cents: totals(lines)!.gross,
    due: '2026-01-30',
  } as const
  s = run(s, { type: 'invoice', payload })
  return run(s, { type: 'approve', id: s.drafts[0].id })
}
const consulting: Line = { text: 'Beratung', quantity: 1, unitCents: 10000, rate: 19 }
const issueOf = (s: State, extra: Record<string, unknown> = {}) =>
  ({
    type: 'issue',
    id: s.invoices[0].id,
    number: 'RE-1',
    date: '2026-01-03',
    service: '2026-01-01',
    address,
    ...extra,
  }) as Action
function booked(s: State, entry: Partial<State['entries'][number]>) {
  const e = {
    id: 'e' + s.entries.length,
    date: '2026-01-20',
    locked: false,
    debit: '1800',
    credit: '4400',
    text: 'Zahlung',
    cents: 100,
    ...entry,
  }
  return olderSnapshot({ ...s, entries: [...s.entries, e] })
}

it('P3: Stornierte Rechnungen erscheinen weder als bezahlt noch als überfällig', () => {
  const base = ready([consulting])
  const s = run(base, issueOf(base))
  const done = run(s, {
    type: 'cancelInvoice',
    id: s.invoices[0].id,
    number: 'RE-2',
    date: '2026-01-10',
    reason: 'Auftrag entfallen',
  })
  const view = paymentView(done, done.invoices[0], '2026-06-30')
  expect(['Offen', 'Teilbezahlt', 'Überfällig', 'Bezahlt'].filter((f) => showsIn(view, f))).toEqual([])
  expect(showsIn(view, 'Storniert')).toBe(true)
  expect(showsIn(view, 'Alle')).toBe(true)
  const before = paymentView(s, s.invoices[0], '2026-06-30')
  expect(showsIn(before, 'Überfällig')).toBe(true)
  expect(showsIn(before, 'Storniert')).toBe(false)
})

it('P1: Stornierte Auftragsrechnung zählt nicht als bezahlt und gibt die Leistungen frei', () => {
  let s = run(empty('Test GmbH', 2026), { type: 'stationery', payload: paper })
  s = run(s, {
    type: 'job',
    payload: {
      number: 'AU-1',
      title: 'Montage',
      customer: 'Kunde',
      start: '2026-03-19',
      status: 'Geplant',
      rate: 19,
      notes: '',
    },
  })
  const line = { text: 'Ventil', quantity: 2, unitCents: 5000, rate: 19 }
  s = run(s, {
    type: 'recordJob',
    id: s.jobs[0].id,
    payload: [{ date: '2026-03-19', billable: true, line }],
  })
  const bill = (st: State) =>
    run(st, {
      type: 'billJob',
      id: st.jobs[0].id,
      items: [st.jobs[0].items[0].id],
      due: '2026-04-15',
      milestone: 'Einbau',
      final: true,
    })
  s = bill(s)
  s = run(s, { type: 'approve', id: s.drafts[0].id })
  s = run(s, { ...issueOf(s), date: '2026-03-20', service: '2026-03-19' } as Action)
  const done = run(s, {
    type: 'cancelInvoice',
    id: s.invoices[0].id,
    number: 'RE-2',
    date: '2026-03-21',
    reason: 'Falscher Kunde',
  })
  const j = done.jobs[0]
  expect(billState(done, j.bills[0]).status).toBe('Storniert')
  // Kein Zahlungseingang: weder bezahlt noch offen, keine Schlussabrechnung.
  expect(jobReport(done, j)).toMatchObject({ billed: 0, paid: 0, outstanding: 0, unbilled: 10000 })
  expect(settled(j, done)).toBe(false)
  expect(completed(done, j)).toBe(false)
  expect(lockedItems(j, done).size).toBe(0)
  // Die Leistung lässt sich neu abrechnen, der Storno-Bezug bleibt am Auftrag.
  let again = bill(done)
  again = run(again, { type: 'approve', id: again.drafts[0].id })
  expect(again.jobs[0].bills).toHaveLength(2)
  expect(again.invoices[1].description).toBe(again.invoices[0].description)
  expect(jobReport(again, again.jobs[0])).toMatchObject({ billed: 10000, outstanding: 11900 })
  expect(settled(again.jobs[0], again)).toBe(true)
})

const saldo = (s: State, k: string) => {
  const t = balance(s).totals[k]
  return t ? t.soll - t.haben : 0
}
it('P1: Skonto auf eine gebuchte Forderung bucht die Erlösschmälerung mit anteiliger USt', () => {
  const base = ready([consulting])
  let s = run(base, issueOf(base))
  expect(saldo(s, '1200')).toBe(11900)
  s = booked(s, { id: 'pay', debit: '1800', credit: '1200', cents: 11662 })
  const id = s.invoices[0].id
  const settled = run(s, { type: 'settlePayment', id, entry: 'pay', reason: 'Skonto' })
  const i = settled.invoices[0]
  expect(i.allowance?.split).toEqual([{ rate: 19, net: 200, tax: 38 }])
  expect(i.allowance?.entries).toHaveLength(2)
  const post = settled.entries.find((e) => e.id === i.allowance!.entries![0])!
  expect(post).toMatchObject({ debit: '4736', credit: '1200', cents: 200, date: '2026-01-20' })
  expect(saldo(settled, '3806')).toBe(-1862)
  expect(saldo(settled, '1200')).toBe(0)
  // Die Ausgleichsbuchung lässt sich nicht einzeln stornieren.
  expect(() =>
    run(settled, { type: 'reverseEntry', id: post.id, date: '2026-01-21', reason: 'Test' })
  ).toThrow(/Zahlungen/)
  // Manipulierte Bezüge fallen in der Konsistenzprüfung auf.
  expect(() =>
    schema.parse({
      ...settled,
      invoices: [{ ...i, allowance: { ...i.allowance!, entries: [s.entries[0].id] } }],
    })
  ).toThrow()
  // Zahlung lösen storniert die Ausgleichsbuchung, die Forderung ist wieder offen.
  const undone = run(settled, { type: 'undoPayment', id, entry: 'pay' })
  expect(undone.invoices[0].allowance).toBeUndefined()
  expect(undone.entries.filter((e) => e.reversalOf === post.id)).toHaveLength(1)
  expect(saldo(undone, '1200')).toBe(238)
  // Erneut ausgleichen ist danach möglich.
  const again = run(undone, { type: 'settlePayment', id, entry: 'pay', reason: 'Skonto' })
  expect(saldo(again, '1200')).toBe(0)
})

it('P1: Zahlung direkt auf Erlöse braucht keine Ausgleichsbuchung, andere Konten werden abgelehnt', () => {
  const base = ready([consulting])
  const s = run(base, issueOf(base, { manual: true }))
  const id = s.invoices[0].id
  const direct = run(booked(s, { id: 'pay', credit: '4400', cents: 11662 }), {
    type: 'settlePayment',
    id,
    entry: 'pay',
    reason: 'Skonto',
  })
  expect(direct.entries).toHaveLength(1)
  expect(direct.invoices[0].allowance?.entries).toBeUndefined()
  expect(() =>
    run(booked(s, { id: 'pay', credit: '3500', cents: 11662 }), {
      type: 'settlePayment',
      id,
      entry: 'pay',
      reason: 'Skonto',
    })
  ).toThrow(/Korrekturbuchung/)
})

it('P2: Ohne Positionen und Rechnungsbrief verlangt der Ausgleich den Steuersatz', () => {
  let s = run(empty('Test GmbH', 2026), {
    type: 'invoice',
    payload: {
      customer: 'Altkunde',
      direction: 'out',
      description: 'V2-Rechnung',
      cents: 11900,
      due: '2026-01-30',
    },
  })
  s = run(s, { type: 'approve', id: s.drafts[0].id })
  s = booked(s, { id: 'pay', credit: '1200', cents: 11662 })
  const id = s.invoices[0].id
  const settle = { type: 'settlePayment', id, entry: 'pay', reason: 'Skonto' } as const
  expect(() => run(s, settle)).toThrow(/Steuersatz/)
  const done = run(s, { ...settle, rate: 19 })
  expect(done.invoices[0].allowance?.split).toEqual([{ rate: 19, net: 200, tax: 38 }])
  expect(done.entries.slice(-2)).toMatchObject([
    { debit: '4736', credit: '1200', cents: 200 },
    { debit: '3806', credit: '1200', cents: 38 },
  ])
  // Mit Positionen ergibt sich der Satz aus der Rechnung.
  const lined = ready([consulting])
  expect(() =>
    run(booked(lined, { id: 'pay', cents: 11662 }), {
      ...settle,
      id: lined.invoices[0].id,
      rate: 7,
    })
  ).toThrow(/ergibt sich/)
})

it('P2: Reverse Charge behält den Pflichttext auch mit eigenem Hinweis', () => {
  const rc: Line = {
    text: 'Montage',
    quantity: 1,
    unitCents: 10000,
    rate: 0,
    category: 'AE',
    exemption: 'Bauleistung nach § 13b Abs. 2 Nr. 4 UStG',
  }
  expect(reasonOf(rc)).toBe(
    'Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG). Bauleistung nach § 13b Abs. 2 Nr. 4 UStG'
  )
  // Ein bereits vollständiger Text wird nicht verdoppelt, die Befreiung E bleibt frei formuliert.
  expect(reasonOf({ ...rc, exemption: categories.AE.text })).toBe(categories.AE.text)
  expect(reasonOf({ ...rc, category: 'E', exemption: 'Steuerfrei nach § 4 Nr. 14 UStG' })).toBe(
    'Steuerfrei nach § 4 Nr. 14 UStG'
  )
  const base = ready([rc], { vatId: 'DE123456789' })
  const xml = run(base, issueOf(base, { einvoice: true, revenue: { AE: '4337' } })).letters[0].einvoice!
  expect(xml).toContain(
    '<cbc:TaxExemptionReason>Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG). Bauleistung'
  )
})

it('P2: Arbeitszeit mit 0 % übernimmt Steuerkategorie und Grund bis zur Rechnung', () => {
  const f = { task: 'Montage Wien', hourly: '60', rate: '0', rebate: '' }
  const input = timeInput(f, '2026-03-19', 2, { category: 'AE', exemption: 'Bauleistung' })
  const parsed = parseLines([input])!
  expect(parsed.items[0]).toMatchObject({
    rate: 0,
    category: 'AE',
    exemption: 'Bauleistung',
    labor: true,
  })
  let s = run(empty('Test GmbH', 2026), {
    type: 'job',
    payload: {
      number: 'AU-1',
      title: 'Montage',
      customer: 'Kunde',
      start: '2026-03-19',
      status: 'Geplant',
      rate: 0,
      notes: '',
    },
  })
  const item = (line: Line) => ({
    date: '2026-03-19',
    billable: true,
    shift: { worker: 'Max', from: '08:00', to: '10:00', pause: 0 },
    line: { ...line, workedOn: '2026-03-19' },
  })
  // Ohne Kategorie scheitert schon die Erfassung, nicht erst die Rechnung.
  const { category, exemption, ...bare } = parsed.items[0]
  expect(category && exemption).toBeTruthy()
  expect(() => run(s, { type: 'recordJob', id: s.jobs[0].id, payload: [item(bare)] })).toThrow(
    /Steuerkategorie/
  )
  s = run(s, { type: 'recordJob', id: s.jobs[0].id, payload: [item(parsed.items[0])] })
  s = run(s, {
    type: 'billJob',
    id: s.jobs[0].id,
    items: [s.jobs[0].items[0].id],
    due: '2026-04-15',
    milestone: 'Montage',
    final: true,
  })
  expect(s.drafts[0].value.type === 'invoice' && s.drafts[0].value.payload.lines?.[0].category).toBe(
    'AE'
  )
})

it('P2: Rabatt rundet erst die Zeilensumme und behält Bruchteil-Cent-Listenpreise', () => {
  const row = (unit: string, quantity: string, rebate: string) => ({
    text: 'Schraube',
    quantity,
    unit,
    rate: '19',
    sku: '',
    measure: 'C62' as const,
    rebate,
  })
  // 10.000 × 0,05 € − 12,5 % = 437,50 € (nicht 438,00 € aus 0,0438 €).
  const bulk = parseLines([row('0,05', '10000', '12,5')])!
  expect(bulk.net).toBe(43750)
  // 1.000 × 0,1234 € − 10 % = 111,06 € (nicht 108,00 € aus 0,12 €).
  const fine = parseLines([row('0,1234', '1000', '10')])!
  expect(fine.net).toBe(11106)
  expect(fine.items[0].discount).toEqual({
    listCents: 12,
    bps: 1000,
    listTenThousandths: 1234,
    exact: true,
  })
  expect(inputLine(fine.items[0]).unit).toBe('0,1234')
  expect(linePrice(bulk.items[0])).toBe('0,04375 €')
  // Interne Kosten rechnen mit dem Einkaufspreis, nicht mit dem Rabatt.
  expect(itemCost({ id: 'x', date: '2026-01-01', billable: true, line: bulk.items[0], cost: 3 })).toBe(
    30000
  )
  // Manipulierte Preisfelder werden nicht akzeptiert.
  expect(lineNet({ ...fine.items[0], unitTenThousandths: 1112 })).toBeNaN()
  // XRechnung: Nettopreis je Basismenge, Menge × Preis ergibt den Zeilenbetrag.
  const base = ready([...bulk.items, ...fine.items])
  const xml = run(base, issueOf(base, { einvoice: true })).letters[0].einvoice!
  expect(xml).toContain(
    '<cac:Price><cbc:PriceAmount currencyID="EUR">0.4375</cbc:PriceAmount><cbc:BaseQuantity unitCode="C62">10</cbc:BaseQuantity><cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:Amount currencyID="EUR">0.0625</cbc:Amount><cbc:BaseAmount currencyID="EUR">0.5000</cbc:BaseAmount></cac:AllowanceCharge></cac:Price>'
  )
  expect(xml).toContain('<cbc:LineExtensionAmount currencyID="EUR">437.50</cbc:LineExtensionAmount>')
  expect(xml).toContain('<cbc:PriceAmount currencyID="EUR">1.1106</cbc:PriceAmount>')
  expect(xml).toContain('<cbc:LineExtensionAmount currencyID="EUR">111.06</cbc:LineExtensionAmount>')
  if (process.env.XR_OUT) writeFileSync(process.env.XR_OUT + '/discount.xml', xml)
})

it('P2: XRechnung nutzt das echte Kunden- und Lieferland', async () => {
  const swiss = { street: 'Bahnhofstrasse 1', zip: '8001', city: 'Zürich', country: 'CH' }
  const goods: Line = { text: 'Maschine', quantity: 1, unitCents: 100000, rate: 0, category: 'G' }
  const base = ready([goods], { address: swiss })
  const s = run(base, { type: 'stationery', payload: { ...paper, vatId: 'DE999999999' } })
  // Ohne Land in der Anschrift keine Ausfuhr-XRechnung, ein EU-Land ebenfalls nicht.
  expect(() => run(s, issueOf(s, { einvoice: true }))).toThrow(/BT-55/)
  expect(() => run(s, issueOf(s, { einvoice: true, address: { ...swiss, country: 'AT' } }))).toThrow(
    /außerhalb der EU/
  )
  const issued = run(s, issueOf(s, { einvoice: true, address: swiss }))
  const xml = issued.letters[0].einvoice!
  expect(xml).toContain(
    '<cac:AccountingCustomerParty><cac:Party><cbc:EndpointID schemeID="EM">office@example.org</cbc:EndpointID><cac:PartyName><cbc:Name>Nordlicht</cbc:Name></cac:PartyName><cac:PostalAddress><cbc:StreetName>Bahnhofstrasse 1</cbc:StreetName><cbc:CityName>Zürich</cbc:CityName><cbc:PostalZone>8001</cbc:PostalZone><cac:Country><cbc:IdentificationCode>CH</cbc:IdentificationCode>'
  )
  expect(xml).toMatch(/<cac:DeliveryLocation>.*<cbc:IdentificationCode>CH<\/cbc:IdentificationCode>/)
  const text = await pdfText(await makePDF(issued.invoices[0], issued.letters[0], fonts))
  expect(text).toContain('SCHWEIZ')
  if (process.env.XR_OUT) writeFileSync(process.env.XR_OUT + '/export.xml', xml)
  // Innergemeinschaftliche Lieferung: Kunde in einem anderen EU-Staat, nicht im Inland.
  const igl = ready([{ ...goods, category: 'K' }], { vatId: 'ATU12345678' })
  const own = run(igl, { type: 'stationery', payload: { ...paper, vatId: 'DE999999999' } })
  expect(() =>
    run(own, issueOf(own, { einvoice: true, address: { ...address, country: 'DE' } }))
  ).toThrow(/anderen EU-Staat/)
  const eu = run(own, issueOf(own, { einvoice: true, address: { ...address, country: 'at' } }))
  expect(eu.letters[0].address.country).toBe('AT')
  const later = run(
    own,
    issueOf(own, { date: '2026-03-15', terms: 14, address: { ...address, country: 'AT' } })
  )
  expect(later.entries).toMatchObject([{ credit: '4125', date: '2026-02-28', cents: 100000 }])
  expect(eu.letters[0].einvoice).toMatch(
    /<cac:DeliveryLocation>.*<cbc:IdentificationCode>AT<\/cbc:IdentificationCode>/
  )
  if (process.env.XR_OUT) writeFileSync(process.env.XR_OUT + '/igl.xml', eu.letters[0].einvoice!)
})

it('P2: Käuferreferenz (Leitweg-ID) wird erfasst und im Storno wiederverwendet', () => {
  const leitweg = '04011000-1234512345-06'
  const base = ready([consulting], { buyerReference: leitweg })
  expect(base.contacts[0].buyerReference).toBe(leitweg)
  const issued = run(base, issueOf(base, { einvoice: true }))
  expect(issued.letters[0].buyerReference).toBe(leitweg)
  expect(issued.letters[0].einvoice).toContain(
    '<cbc:BuyerReference>' + leitweg + '</cbc:BuyerReference>'
  )
  const done = run(issued, {
    type: 'cancelInvoice',
    id: issued.invoices[0].id,
    number: 'RE-2',
    date: '2026-01-05',
    reason: 'Doppelt',
  })
  expect(done.invoices[0].cancelled!.einvoice).toContain(
    '<cbc:BuyerReference>' + leitweg + '</cbc:BuyerReference>'
  )
  if (process.env.XR_OUT)
    writeFileSync(process.env.XR_OUT + '/credit.xml', done.invoices[0].cancelled!.einvoice!)
  // Eine ausdrückliche Angabe beim Ausstellen hat Vorrang, ohne Angabe bleibt der Kundenname.
  const explicit = run(base, issueOf(base, { einvoice: true, buyerReference: 'Bestellung 4711' }))
  expect(explicit.letters[0].einvoice).toContain(
    '<cbc:BuyerReference>Bestellung 4711</cbc:BuyerReference>'
  )
  const plain = ready([consulting])
  const named = run(plain, issueOf(plain, { einvoice: true }))
  expect(named.letters[0].buyerReference).toBe('Nordlicht')
})
