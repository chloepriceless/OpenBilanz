import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import { workload } from '../packages/reporting/tasks.ts'
import {
  defaultRules,
  deliveryRows,
  nextNumber,
  quoteInfo,
  type Dispatch,
} from '../packages/invoices/sales.ts'
import { draftMail } from '../packages/invoices/mail.ts'
import { readContacts, reviewContacts } from '../packages/invoices/contact-import.ts'
import { accountNumber, giroText } from '../packages/invoices/giro.ts'
const owner = { name: 'Lena', tenant: 'betrieb', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const date = '2026-03-19'
const address = { street: 'Hauptstraße 23', city: 'Kiel', zip: '24103' }
const line = { text: 'Ventil', quantity: 1.75, unitCents: 1200, rate: 19 }
const stationery = {
  address,
  email: 'test@example.org',
  phone: '',
  tax: 'Muster',
  iban: 'DE89370400440532013000',
  footer: 'Test',
  accent: '#108779',
}
const quote = {
  date,
  validUntil: '2026-04-15',
  number: 'AN-2026-012',
  customer: 'Kunde',
  description: 'Ventile',
  address,
  lines: [line],
}
const offer = () =>
  run(run(empty('Muster', 2026), { type: 'stationery', payload: stationery }), {
    type: 'quote',
    payload: quote,
  })
function setup() {
  let s = offer()
  s = run(s, {
    type: 'job',
    payload: {
      number: 'A1',
      customer: 'Kunde',
      title: 'Montage',
      start: date,
      notes: 'intern',
      rate: 19,
      status: 'Geplant',
      quoteId: s.quotes[0].id,
    },
  })
  return run(s, {
    type: 'recordJob',
    id: s.jobs[0].id,
    payload: [
      { line, billable: true, date },
      { line: { ...line, text: 'intern' }, date, billable: false },
    ],
  })
}
function issue(
  s: State,
  kind: Dispatch['kind'],
  num: string,
  quantity = 1,
  item = s.jobs[0].items[0].id
) {
  return run(s, {
    type: 'dispatch',
    id: s.jobs[0].id,
    payload: {
      kind,
      number: num,
      date,
      address,
      note: 'Danke',
      picks: kind === 'delivery' ? [{ item, quantity }] : [],
    },
  })
}
it('reserves consecutive annual references, includes drafts and limits independent ranges', () => {
  let s = offer()
  expect(nextNumber(s, 'quote')).toBe('AN-2026-013')
  const payload = { ...defaultRules, invoice: { prefix: 'RG', start: 25, digits: 5 } }
  s = run(s, { type: 'numbering', payload })
  expect(nextNumber(s, 'invoice')).toBe('RG-2026-00025')
  expect(() => run(s, { type: 'numbering', payload: { ...payload, quote: payload.invoice } })).toThrow()
  s = run(s, {
    type: 'invoice',
    payload: {
      direction: 'out',
      customer: 'Kunde',
      number: 'rg-2026-00025',
      cents: 100,
      due: date,
      description: 'Test',
    },
  })
  expect(nextNumber(s, 'invoice')).toBe('RG-2026-00026')
  expect(nextNumber(nextYear(s, 'Lena'), 'invoice')).toBe('RG-2027-00025')
})
it('tracks follow-ups and requires reopening before converting declined quotes', () => {
  let s = offer()
  const id = s.quotes[0].id
  const update = {
    type: 'quoteStatus',
    id,
    payload: { date, status: 'Versendet', note: 'Notiz', followUp: '2026-03-28' },
  } as const
  s = run(s, update)
  expect(quoteInfo(s, s.quotes[0], '2026-03-27').due).toBe(false)
  expect(workload(s, '2026-03-28').work.find((w) => w.page === 'Angebote')?.count).toBe(1)
  expect(() => run(s, { ...update, payload: { ...update.payload, followUp: '2026-01-02' } })).toThrow()
  s = run(s, { type: 'quoteStatus', id, payload: { status: 'Abgelehnt', date, note: '' } })
  expect(() => run(s, { type: 'convertQuote', id, due: date, lines: quote.lines })).toThrow()
  expect(nextYear(s, 'Lena').quotes).toHaveLength(0)
  s = run(s, { type: 'quoteStatus', id, payload: { status: 'Angenommen', date, note: '' } })
  expect(nextYear(s, 'Lena').quotes[0].history).toHaveLength(3)
  expect(run(s, { type: 'convertQuote', id, due: date, lines: quote.lines }).drafts).toHaveLength(1)
})
it('prevents overdelivery, duplicate numbers, internal lines, tampering and editing delivered quantities', () => {
  const s = issue(setup(), 'delivery', 'LS-2026-001', 0.625)
  const j = s.jobs[0]
  expect(deliveryRows(j)[0].left).toBe(1.125)
  expect(() => issue(s, 'delivery', 'ls-2026-001')).toThrow()
  expect(() => issue(s, 'delivery', 'LS2', 1.126)).toThrow()
  expect(() => issue(s, 'delivery', 'LS2', 1, j.items[1].id)).toThrow()
  expect(() => run(s, { type: 'removeJobItem', id: j.id, item: j.items[0].id })).toThrow(/Lieferschein/)
  const n = nextYear(s, 'Lena')
  expect(deliveryRows(n.jobs[0])[0].left).toBe(1.125)
  expect(deliveryRows(issue(s, 'delivery', 'LS2', 1.125).jobs[0])[0].left).toBe(0)
  j.papers![0].lines[0].quantity = 1
  expect(schema.safeParse(s).success).toBe(false)
})
it('freezes confirmation data without creating a receivable', () => {
  let s = issue(setup(), 'confirmation', 'AB1')
  expect(() => issue(s, 'confirmation', 'AB2')).toThrow()
  s = run(s, { type: 'stationery', payload: { ...stationery, footer: 'Neu' } })
  expect(s.jobs[0].papers![0].paper.footer).toBe('Test')
  expect(s.jobs[0].papers![0].lines).toEqual([line])
  expect(s.invoices).toHaveLength(0)
  expect(() =>
    change(
      s,
      { type: 'quoteStatus', id: s.quotes[0].id, payload: { status: 'Abgelehnt', date, note: '' } },
      owner
    )
  ).toThrow()
})
it('parses CSV with leading zeros, quoted separators, duplicates, incomplete addresses and discounts', () => {
  const raw = readContacts(
    'Vorname;Nachname;Art;PLZ;Ort;Straße;Hausnummer;Rabatt;Notiz\r\nEva;Müller;Kunde;01234;Ort;Weg;8;2,5;"A;B"\r\nEva;Müller;Kunde;;;;;;\r\nTim;Meier;Kunde;23456;;;;;'
  )
  const s = offer()
  const rows = reviewContacts(s, raw)
  expect(rows[0].item).toMatchObject({
    name: 'Eva Müller',
    address: { street: 'Weg 8', zip: '01234' },
    discount: { bps: 250 },
    notes: 'A;B',
  })
  expect(rows[1].error).toMatch(/vorhanden/)
  expect(rows[2].error).toMatch(/unvollständig/)
  const a = { type: 'importContacts', payload: [rows[0].item!] } as const
  expect(() => run(s, { type: a.type, payload: [...a.payload, ...a.payload] })).toThrow()
  expect(s.contacts).toEqual([])
  expect(() =>
    change(s, { type: a.type, payload: [...a.payload] }, { ...owner, role: 'draft' })
  ).toThrow()
})
it('only adds new article numbers and rejects a whole conflicting batch', () => {
  const article = { ...line, kind: 'Artikel' as const, name: 'Ventil', sku: 'A1', purchaseCents: 1120 }
  const s = run(offer(), { type: 'importArticles', payload: [article] })
  expect(() =>
    run(s, {
      type: 'importArticles',
      payload: [
        { ...article, sku: 'B1' },
        { ...article, sku: 'a1' },
      ],
    })
  ).toThrow()
  expect(s.articles).toHaveLength(1)
  expect(s.articles[0].purchaseCents).toBe(1120)
})
it('prüft auch bei korrekter IBAN-Prüfziffer das Land und den nationalen Aufbau', () => {
  for (const iban of [
    'DE68370400440000000000',
    'AT5012345678901234567',
    'FR83123456789012345678',
    'ZZ73123456789012345678',
  ]) {
    expect(accountNumber(iban)).toBeUndefined()
    expect(() =>
      run(empty('Test GmbH', 2026), { type: 'stationery', payload: { ...stationery, iban } })
    ).toThrow('IBAN')
  }
  expect(accountNumber('at11 1234 5678 9012 3456')).toBe('AT111234567890123456')
  expect(accountNumber('GB29 NWBK 6016 1331 9268 19')).toBe('GB29NWBK60161331926819')
})
it('builds a checked German transfer payload and refuses invalid account details or multiple lines', () => {
  expect(giroText('Müller', 'DE89 3704 0044 0532 0130 00', 'RE-12', 105)).toBe(
    'BCD\n002\n1\nSCT\n\nMüller\nDE89370400440532013000\nEUR1.05\n\n\nRE-12'
  )
  expect(giroText('Müller', stationery.iban, 'abc\n123', 105)).toBeUndefined()
  expect(giroText('Müller', 'DE00370400440532013000', 'Test', 105)).toBeUndefined()
  expect(giroText('Müller', stationery.iban, 'RE-13', 0)).toBeUndefined()
})
it('builds unsent messages and refuses header injection', () => {
  const args = ['Test', 'Überprüfung', 'Beleg.pdf', new TextEncoder().encode('%PDF-1.7')] as const
  expect(draftMail('test@example.org', ...args)).toContain('X-Unsent: 1\r\nTo: test@example.org')
  expect(() => draftMail('test@example.org\r\nCc: test@example.org', ...args)).toThrow()
  expect(() =>
    draftMail('test@example.org', 'Test\r\nBcc: other@example.org', 'Text', 'x.pdf', args[3])
  ).toThrow()
})
