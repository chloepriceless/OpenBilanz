import { post } from './postings.ts'
import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import { lineNet, totals, type Line } from '../packages/invoices/ledger.ts'
import { discountedPrice } from '../packages/invoices/pricing.ts'
import { exactMinutes } from '../packages/invoices/worktime.ts'
import { makePDF, cancelPDF } from '../packages/invoices/pdf.ts'
import { remaining } from '../packages/invoices/ledger.ts'
import { open } from '../packages/invoices/index.ts'
import { nextNumber } from '../packages/invoices/sales.ts'
import { nextYear, openingPlan } from '../packages/accounting/rollover.ts'
import { readFileSync } from 'node:fs'
import { workload } from '../packages/reporting/tasks.ts'

const owner = { name: 'Lena', tenant: 'betrieb', role: 'owner' } as const
const run = (s: State, a: Action, actor: typeof owner = owner) => schema.parse(change(s, a, actor))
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

it('F6: Rabatt rundet erst die Zeilensumme, nicht den Stückpreis', () => {
  const line: Line = {
    text: 'Schraube',
    quantity: 1000,
    rate: 19,
    discount: { listCents: 5, bps: 1500 },
    ...discountedPrice(5, 1500),
  }
  expect(line.unitTenThousandths).toBe(425)
  expect(lineNet(line)).toBe(4250)
  expect(totals([line])).toEqual({ net: 4250, tax: 808, gross: 5058 })
  // Exakte Centpreise bleiben wie bisher ohne Nachkommastellen gespeichert.
  expect(discountedPrice(2400, 1000)).toEqual({ unitCents: 2160, unitTenThousandths: undefined })
  // Ein präziser Preis muss genau zum Rabatt passen.
  expect(lineNet({ ...line, unitTenThousandths: 424 })).toBeNaN()
  // Gespeicherte Altdaten mit gerundetem Stückpreis bleiben gültig.
  const legacy: Line = { ...line, unitCents: 4, unitTenThousandths: undefined }
  expect(totals([legacy])?.net).toBe(4000)
})

it('F7: Arbeitszeit rechnet mit Minuten statt mit gerundeten Stunden', () => {
  const shift = { worker: 'Max', from: '08:00', to: '08:20', pause: 0 }
  expect(exactMinutes(shift)).toBe(20)
  expect(exactMinutes({ ...shift, to: '08:30' })).toBeUndefined()
  const line: Line = {
    text: 'Montage',
    labor: true,
    measure: 'HUR',
    quantity: 0.333,
    minutes: 20,
    unitCents: 6000,
    rate: 19,
  }
  expect(lineNet(line)).toBe(2000)
  expect(lineNet({ ...line, minutes: undefined })).toBe(1998)
  expect(lineNet({ ...line, quantity: 0.334 })).toBeNaN()
  expect(lineNet({ ...line, labor: undefined })).toBeNaN()
  const s = run(empty('Lena', 2026, 'solo'), {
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
  const item = {
    date: '2026-03-19',
    billable: true,
    shift,
    line: { ...line, workedOn: '2026-03-19' },
  }
  const recorded = run(s, { type: 'recordJob', id: s.jobs[0].id, payload: [item] })
  expect(lineNet(recorded.jobs[0].items[0].line)).toBe(2000)
  expect(() =>
    run(s, {
      type: 'recordJob',
      id: s.jobs[0].id,
      payload: [{ ...item, line: { ...item.line, minutes: 21, quantity: 0.35 } }],
    })
  ).toThrow(/Arbeitszeit/)
})

const address = { street: 'Kai 2', zip: '12345', city: 'Hamburg' }
const paper = {
  address,
  email: 'team@example.org',
  phone: '040 123',
  tax: '22/123/45678',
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
// Kontakt, Briefpapier und ein freigegebener Posten mit Positionen.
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

it('F2: Fälligkeit beginnt beim Ausstellen mit dem Rechnungsdatum', () => {
  const s = ready([consulting])
  expect(() => run(s, issueOf(s, { date: '2026-02-10' }))).toThrow(/Fälligkeitstag/)
  const issued = run(s, issueOf(s, { date: '2026-02-10', terms: 14 }))
  expect(issued.invoices[0].due).toBe('2026-02-24')
  expect(issued.letters[0].date).toBe('2026-02-10')
  // Ohne Zahlungsziel bleibt die erfasste Fälligkeit erhalten.
  expect(run(s, issueOf(s)).invoices[0].due).toBe('2026-01-30')
})

it('F1: 0 % braucht Steuerkategorie und Grund, Reverse Charge die USt-IdNr.', async () => {
  const zero: Line = { text: 'Montage', quantity: 1, unitCents: 10000, rate: 0 }
  expect(() => ready([zero])).toThrow(/Steuerkategorie/)
  expect(() => ready([{ ...zero, category: 'E' }])).toThrow(/Befreiungsvorschrift/)
  expect(() => ready([{ ...consulting, category: 'AE' }])).toThrow(/Befreiungsgrund/)
  const reverse = ready([consulting, { ...zero, category: 'AE' }])
  expect(() => run(reverse, issueOf(reverse))).toThrow(/USt-IdNr\. des Kunden/)
  // Inland § 13b: USt-IdNr. des Kunden genügt, die eigene Steuernummer bleibt.
  const domestic = ready([{ ...zero, category: 'AE' }], { vatId: 'de 123 456 789' })
  expect(domestic.contacts[0].vatId).toBe('DE123456789')
  const issued = run(domestic, issueOf(domestic, { revenue: { AE: '4337' } }))
  expect(issued.letters[0].buyerVat).toBe('DE123456789')
  // Innergemeinschaftliche Lieferung verlangt beide USt-IdNrn.
  const eu = ready([{ ...zero, category: 'K' }], { vatId: 'ATU12345678' })
  expect(() => run(eu, issueOf(eu))).toThrow(/Eigene USt-IdNr/)
  const own = run(eu, { type: 'stationery', payload: { ...paper, vatId: 'DE999999999' } })
  expect(
    run(own, issueOf(own, { address: { ...address, country: 'AT' } })).letters[0].stationery.vatId
  ).toBe('DE999999999')
  // Posten ohne Positionen: Kategorie kommt mit der Ausstellung.
  let plain = run(empty('Test GmbH', 2026), { type: 'stationery', payload: paper })
  plain = run(plain, {
    type: 'invoice',
    payload: {
      customer: 'Arzt',
      direction: 'out',
      description: 'Heilbehandlung',
      cents: 5000,
      due: '2026-01-30',
    },
  })
  plain = run(plain, { type: 'approve', id: plain.drafts[0].id })
  expect(() => run(plain, issueOf(plain, { rate: 0 }))).toThrow(/Steuerkategorie/)
  const healed = run(
    plain,
    issueOf(plain, {
      rate: 0,
      revenue: { E: '4100' },
      category: 'E',
      exemption: 'Steuerfrei nach § 4 Nr. 14 UStG',
    })
  )
  expect(healed.letters[0]).toMatchObject({
    category: 'E',
    exemption: 'Steuerfrei nach § 4 Nr. 14 UStG',
  })
  const text = await pdfText(await makePDF(healed.invoices[0], healed.letters[0], fonts))
  expect(text).toContain('Steuerfrei nach § 4 Nr. 14 UStG')
  expect(text).toContain('Steuerfrei auf 50,00 €')
  const rc = await pdfText(await makePDF(issued.invoices[0], issued.letters[0], fonts))
  expect(rc).toContain('Steuerschuldnerschaft des Leistungsempfängers')
  expect(rc).toContain('USt-IdNr. DE123456789')
})

it('F3: Stornorechnung mit eigener Nummer gleicht die ausgestellte Rechnung aus', async () => {
  const base = ready([consulting])
  const s = run(base, issueOf(base))
  const id = s.invoices[0].id
  const cancel = {
    type: 'cancelInvoice',
    id,
    number: 'RE-2',
    date: '2026-01-10',
    reason: 'Auftrag entfallen',
  } as const
  expect(() => run(s, { ...cancel, number: 're-1' })).toThrow(/vergeben/)
  expect(() => run(s, { ...cancel, date: '2026-01-02' })).toThrow(/Stornodatum/)
  expect(() => run(s, cancel, { ...owner, role: 'draft' } as never)).toThrow()
  const done = run(s, cancel)
  expect(done.invoices[0].cancelled).toEqual({
    issuedHash: expect.stringMatching(/^[0-9a-f]{64}$/),
    number: 'RE-2',
    date: '2026-01-10',
    reason: 'Auftrag entfallen',
  })
  expect(remaining(done, done.invoices[0])).toBe(0)
  expect(open(done)).toEqual([])
  // Eine stornierte Rechnung zählt nicht mehr als überfälliger Posten.
  const overdue = (st: State) =>
    workload(st, '2027-06-30').work.find((t) => t.label === 'Überfällige Posten')?.count
  expect(overdue(s)).toBe(1)
  expect(overdue(done)).toBe(0)
  expect(done.letters[0]).toEqual(s.letters[0])
  expect(nextNumber(done, 'invoice')).not.toBe('RE-2')
  expect(() => run(done, cancel)).toThrow(/bereits storniert/)
  // Die Stornonummer ist für neue Rechnungen gesperrt.
  expect(() =>
    run(done, {
      type: 'invoice',
      payload: {
        customer: 'X',
        direction: 'out',
        description: 'Neu',
        cents: 100,
        due: '2026-02-01',
        number: 'RE-2',
      },
    })
  ).toThrow(/vergeben/)
  const text = await pdfText(await cancelPDF(done.invoices[0], done.letters[0], fonts))
  expect(text).toContain('STORNORECHNUNG')
  expect(text).toContain('Storno zur Rechnung RE-1 vom 03.01.2026')
  expect(text).toContain('-119,00 €')
  // Bezahlte Rechnungen erst nach Lösen der Zahlung.
  const paid = pay(s, 11900)
  expect(() => run(paid, cancel)).toThrow(/Zahlungszuordnungen/)
})

function pay(s: State, cents: number, type: 'payment' | 'partialPayment' = 'payment') {
  const entry = {
    id: 'pay' + s.revision,
    date: '2026-01-20',
    locked: false,
    debit: '1800',
    credit: s.invoices[0].journal ? '1200' : '4000',
    text: 'Zahlung',
    cents,
  }
  const booked = post(s, entry)
  return run(booked, { type, id: s.invoices[0].id, entry: booked.entries.at(-1)!.id })
}
function bank(s: State, cents: number) {
  const entry = {
    id: 'pay' + s.revision,
    date: '2026-01-20',
    locked: false,
    debit: '1800',
    credit: s.invoices[0].journal ? '1200' : '4000',
    text: 'Zahlung',
    cents,
  }
  return post(s, entry)
}

it('F4: Skonto gleicht die Rechnung mit anteiliger Umsatzsteuer aus', () => {
  const food: Line = { text: 'Catering', quantity: 1, unitCents: 10000, rate: 7 }
  const base = ready([consulting, food])
  const s = run(base, issueOf(base))
  expect(s.invoices[0].cents).toBe(22600)
  const paid = bank(s, 21922) // 3 % Skonto auf 226,00 €
  const id = s.invoices[0].id
  const low = bank(s, 20000)
  expect(() =>
    run(low, { type: 'settlePayment', id, entry: low.entries.at(-1)!.id, reason: 'Skonto' })
  ).toThrow(/10 %/)
  const settled = run(paid, {
    type: 'settlePayment',
    id,
    entry: paid.entries.at(-1)!.id,
    reason: 'Skonto',
  })
  const i = settled.invoices[0]
  expect(i.paidBy).toBe(paid.entries.at(-1)!.id)
  expect(remaining(settled, i)).toBe(0)
  expect(i.allowance).toEqual({
    entries: settled.entries.slice(-4).map((e) => e.id),
    cents: 678,
    reason: 'Skonto',
    split: [
      { rate: 19, net: 300, tax: 57 },
      { rate: 7, net: 300, tax: 21 },
    ],
  })
  // Zahlung lösen hebt auch den Skontoausgleich auf.
  const undone = run(settled, { type: 'undoPayment', id, entry: i.paidBy! })
  expect(undone.invoices[0].allowance).toBeUndefined()
  expect(remaining(undone, undone.invoices[0])).toBe(22600)
  // Manipulierte Differenzen fallen in der Konsistenzprüfung auf.
  expect(() =>
    schema.parse({ ...settled, invoices: [{ ...i, allowance: { ...i.allowance!, cents: 600 } }] })
  ).toThrow()
})

it('F5: Ausstellen erzeugt und speichert die XRechnung, Storno als Gutschrift', () => {
  const precise: Line = {
    text: 'Schraube',
    quantity: 1000,
    rate: 19,
    discount: { listCents: 5, bps: 1500 },
    ...discountedPrice(5, 1500),
  }
  const base = ready([consulting, precise])
  // Ohne E-Mail des Kunden und Registerangaben keine XRechnung.
  const bare = run(base, { type: 'contact', id: base.contacts[0].id, payload: { ...buyer, email: '' } })
  expect(() => run(bare, issueOf(bare, { einvoice: true }))).toThrow(/BT-49/)
  expect(() => run(base, issueOf(base, { einvoice: true }))).toThrow(/BR-CO-26/)
  const s = run(base, { type: 'stationery', payload: { ...paper, register: 'HRB 1' } })
  const issued = run(s, issueOf(s, { einvoice: true, terms: 14 }))
  const xml = issued.letters[0].einvoice!
  expect(issued.letters[0].buyerEmail).toBe('office@example.org')
  expect(xml).toContain('<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>')
  expect(xml).toContain('<cbc:DueDate>2026-01-17</cbc:DueDate>')
  expect(xml).toContain('<cbc:PriceAmount currencyID="EUR">0.0425</cbc:PriceAmount>')
  expect(xml).toContain('<cbc:LineExtensionAmount currencyID="EUR">42.50</cbc:LineExtensionAmount>')
  expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">169.58</cbc:PayableAmount>')
  expect(xml).toContain('<cbc:CompanyID>HRB 1</cbc:CompanyID>')
  const done = run(issued, {
    type: 'cancelInvoice',
    id: issued.invoices[0].id,
    number: 'RE-2',
    date: '2026-01-05',
    reason: 'Doppelt',
  })
  const credit = done.invoices[0].cancelled!.einvoice!
  expect(credit).toContain(
    '<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"'
  )
  expect(credit).toContain('<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>')
  expect(credit).toContain(
    '<cac:InvoiceDocumentReference><cbc:ID>RE-1</cbc:ID><cbc:IssueDate>2026-01-03</cbc:IssueDate>'
  )
  // Reverse Charge und 0 %: Kategorie AE mit Pflichttext und beiden USt-IdNrn.
  const rc = ready([{ text: 'Montage', quantity: 1, unitCents: 10000, rate: 0, category: 'AE' }], {
    vatId: 'ATU12345678',
  })
  const eu = run(rc, { type: 'stationery', payload: { ...paper, vatId: 'DE999999999' } })
  const reverse = run(eu, issueOf(eu, { einvoice: true, revenue: { AE: '4336' } })).letters[0].einvoice!
  expect(reverse).toContain(
    '<cac:TaxCategory><cbc:ID>AE</cbc:ID><cbc:Percent>0</cbc:Percent><cbc:TaxExemptionReason>Steuerschuldnerschaft des Leistungsempfängers (§ 3a Abs. 2 UStG, Art. 196 MwStSystRL).</cbc:TaxExemptionReason>'
  )
  expect(reverse).toContain('<cbc:IdentificationCode>AT</cbc:IdentificationCode>')
})

it('F3/F4: Storno und Skonto überstehen den Jahreswechsel', () => {
  const base = ready([consulting])
  const s = run(base, issueOf(base))
  const done = run(s, {
    type: 'cancelInvoice',
    id: s.invoices[0].id,
    number: 'RE-2',
    date: '2026-01-10',
    reason: 'Auftrag entfallen',
  })
  expect(openingPlan(done).invoices).toBe(0)
  const next = schema.parse(nextYear(done, 'Lena'))
  expect(next.invoices[0].cancelled?.number).toBe('RE-2')
  expect(remaining(next, next.invoices[0])).toBe(0)
  const paid = bank(s, 11800)
  const settled = run(paid, {
    type: 'settlePayment',
    id: s.invoices[0].id,
    entry: paid.entries.at(-1)!.id,
    reason: 'Zahlungsdifferenz',
  })
  expect(schema.parse(nextYear(settled, 'Lena')).invoices).toEqual([])
})

it('Reverse Charge bleibt auch ohne Journalbuchung eindeutig und BT-33 enthält das Briefpapier', () => {
  const ae = ready([{ ...consulting, rate: 0, category: 'AE' }], { vatId: 'ATU13585627' })
  const eu = run(ae, { type: 'stationery', payload: { ...paper, vatId: 'DE999999999' } })
  expect(() => run(eu, issueOf(eu, { manual: true }))).toThrow(/einordnen/)
  const letter = run(eu, issueOf(eu, { manual: true, einvoice: true, revenue: { AE: '4336' } }))
    .letters[0]
  expect(letter.euService).toBe(true)
  expect(letter.einvoice).toContain('Art. 196')
  expect(letter.einvoice).toContain('<cbc:CompanyLegalForm>' + paper.footer + '</cbc:CompanyLegalForm>')
  const goods = ready([{ ...consulting, rate: 0, category: 'K' }], { vatId: 'DE123456789' })
  const domestic = run(goods, { type: 'stationery', payload: { ...paper, vatId: 'DE999999999' } })
  expect(() => run(domestic, issueOf(domestic, { address: { ...address, country: 'AT' } }))).toThrow(
    /Kunden/
  )
})

it('Nordirland zählt für Waren zum Gemeinschaftsgebiet auch ohne elektronische Rechnung', () => {
  const addr = { street: 'Port 1', zip: 'BT1 1AA', city: 'Belfast', country: 'XI' }
  const base = (category: 'K' | 'G') =>
    run(ready([{ ...consulting, rate: 0, category }], { vatId: 'XI123456789' }), {
      type: 'stationery',
      payload: { ...paper, vatId: 'DE999999999' },
    })
  const goods = base('K')
  const exported = base('G')
  const issued = run(goods, issueOf(goods, { address: addr, einvoice: true }))
  expect(issued.letters[0].einvoice).toContain('<cbc:IdentificationCode>XI</cbc:IdentificationCode>')
  expect(issued.entries[0].credit).toBe('4125')
  for (const einvoice of [true, false])
    expect(() => run(exported, issueOf(exported, { address: addr, einvoice }))).toThrow(
      /außerhalb der EU/
    )
})
