import { olderSnapshot } from './postings.ts'
import { auditSelection } from '../packages/reporting/audit-selection.ts'
import { receiptBytes } from './receipt.ts'
import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, type Action, type State } from '../packages/core/schema.ts'
import { review } from '../packages/automation/review.ts'
import { extract } from '../packages/documents/suggestions.ts'
import { monthReview, closingQuestion } from '../packages/reporting/month-review.ts'
import { answer } from '../packages/reporting/assistant.ts'
import { closingReport } from '../packages/reporting/closing.ts'
const owner = { tenant: 't', name: 'Test', role: 'owner' } as const
const author = { ...owner, role: 'draft' } as const
const apply = (s: State, action: Action) => schema.parse(change(s, action, owner))
const doc = {
  id: 'd',
  ...receiptBytes('a'),
  name: 'Hosting.pdf',
  mime: 'application/pdf' as const,
  text: 'Rechnungs-Nr. DE-2026/42\nRechnungsdatum 28.02.2026\nGesamtbetrag 49,90 EUR',
}
const row = {
  id: 'b',
  text: 'Speicher AG DE-2026/42',
  date: '2026-03-03',
  cents: 4990,
  incoming: false,
}
const entry = {
  id: 'j',
  date: '2026-02-28',
  cents: 4990,
  debit: '6805',
  credit: '1800',
  text: 'Speicher',
  locked: false,
}
function start() {
  const s = empty('Test', 2026)
  s.documents.push({ ...doc })
  s.bank.push({ ...row })
  s.rules.push({ id: 'r', contains: 'Speicher', account: '6805', maxCents: 5000 })
  return s
}
const selection = { bank: 'b', document: 'd', account: '6805' }
const prepare = { type: 'prepareBank' as const, rows: [selection] }
it('akzeptiert beschriftete Rechnungsnummern und verwirft widersprüchliche Nummern', () => {
  expect(extract(doc.text)).toMatchObject({ reference: 'DE-2026/42', date: '2026-02-28', amount: 4990 })
  expect(extract('Rechnungsnummer: 01.02.2026').reference).toBeUndefined()
  expect(extract('IBAN DE0123456789').reference).toBeUndefined()
  expect(extract('Invoice No. h2459').reference).toBe('H2459')
  expect(extract(doc.text + '\nRG-Nr. 4767').ambiguous).toBe(true)
})
it('verknüpft Bank und Beleg erst nach Freigabe und gibt sie bei Ablehnung wieder frei', () => {
  const s = start()
  expect(review(s).bank[0].receipt).toEqual({
    document: 'd',
    date: entry.date,
    days: 3,
    reference: 'DE-2026/42',
  })
  const staged = schema.parse(change(s, prepare, author))
  expect(staged.entries).toHaveLength(0)
  expect(staged.bank[0].entry).toBeUndefined()
  expect(review(staged).bank[0].receipt).toBeUndefined()
  const id = staged.drafts[0].id
  expect(() => change(staged, { type: 'approve', id }, author)).toThrow(/Berechtigung/)
  expect(review(apply(staged, { type: 'reject', id })).bank[0].receipt).toBeDefined()
  const done = apply(staged, { type: 'approve', id })
  expect(done.entries[0]).toMatchObject({
    date: row.date,
    id,
    document: 'd',
    bank: 'b',
    debit: '6805',
    credit: '1800',
  })
  expect(done.log.at(-1)?.links).toEqual([{ entry: id, document: doc.id, hash: doc.hash }])
  const damaged = structuredClone(done)
  damaged.log.at(-1)!.links![0].hash = '0'.repeat(64)
  expect(schema.safeParse(damaged).success).toBe(false)
  delete damaged.log.at(-1)!.links
  expect(schema.safeParse(damaged).success).toBe(false)
  expect(schema.safeParse(olderSnapshot(damaged)).success).toBe(true)
  expect(done.bank[0].entry).toBe(id)
  expect(review(done).bank).toEqual([])
  const reversed = apply(done, { type: 'reverseEntry', id, date: row.date, reason: 'Fehlkontierung' })
  expect(reversed.bank[0].entry).toBeUndefined()
  expect(reversed.entries[0].bank).toBe('b')
  const newDraft = apply(reversed, {
    type: 'booking',
    payload: {
      date: row.date,
      text: 'Korrektur',
      debit: '6815',
      credit: '1800',
      bank: 'b',
      cents: row.cents,
    },
  })
  const repaired = apply(newDraft, { type: 'approve', id: newDraft.drafts[0].id })
  expect(repaired.bank[0].entry).toBe(repaired.entries.at(-1)?.id)
  expect(monthReview(done, 3).tasks).toEqual([])
  done.documents.push({ ...doc, id: 'copy', ...receiptBytes('c') })
  done.bank.push({ ...row, id: 'another', date: '2026-03-04' })
  expect(review(done).bank[0].receipt).toBeUndefined()
  expect(monthReview(done, 3).tasks[0]).toMatchObject({ page: 'Bank', count: 1 })
})
it('prüft Auswahl, Benutzerrolle und Konto erneut und übernimmt keine Teilmenge', () => {
  const s = start()
  expect(() => change(s, prepare, { ...owner, role: 'read' })).toThrow()
  for (const item of [
    { ...selection, account: '6310' },
    { ...selection, document: 'other' },
    selection,
  ]) {
    expect(() => apply(s, { type: 'prepareBank', rows: [selection, item] })).toThrow()
    expect(s.drafts).toEqual([])
  }
  s.rules[0].paused = true
  expect(() => apply(s, prepare)).toThrow()
  const pending = apply(s, {
    type: 'booking',
    payload: { ...entryWithoutId(), date: row.date, bank: row.id },
  })
  expect(() =>
    apply(pending, {
      type: 'booking',
      payload: { ...entryWithoutId(), date: row.date, bank: row.id, text: 'Anderer Text' },
    })
  ).toThrow(/Entwurf/)
})
function entryWithoutId() {
  const { date, cents, debit, credit, text } = entry
  return { date, cents, debit, credit, text }
}
it('blockiert schwache, mehrdeutige und veraltete Treffer auch über Monatsgrenzen', () => {
  for (const mutate of [
    (s: State) => s.bank.push({ ...row, id: 'second', date: '2026-02-28' }),
    (s: State) => s.documents.push({ ...doc, id: 'three', ...receiptBytes('b') }),
    (s: State) => s.closed.push(3),
    (s: State) => s.entries.push({ ...entry }),
    (s: State) => s.entries.push({ ...entry, date: row.date }),
    (s: State) => (s.bank[0].date = '2026-03-31'),
    (s: State) => (s.bank[0].date = '2026-02-27'),
    (s: State) => (s.bank[0].text += '0'),
    (s: State) => (s.bank[0].incoming = true),
    (s: State) => (s.documents[0].text += '\nUSD'),
    (s: State) => (s.documents[0].text += '\nGutschrift'),
    (s: State) => (s.documents[0].cents = 200),
    (s: State) => (s.documents[0].text += '\nBrutto 33,33 EUR'),
  ]) {
    const s = start()
    mutate(s)
    expect(review(s).bank[0].receipt).toBeUndefined()
    expect(() => apply(s, prepare)).toThrow()
  }
  const s = start()
  s.bank[0].date = entry.date
  s.bank[0].text = 'Speicher AG'
  expect(review(s).bank[0].receipt?.days).toBe(0)
  expect(() => apply(s, prepare)).toThrow()
})
it('ergänzt ausschließlich eindeutige Nachweise mit Freigabe und lässt Buchungswerte unverändert', () => {
  const s = start()
  s.bank = []
  s.entries.push({ ...entry })
  const link = { type: 'linkProofs' as const, rows: [{ entry: 'j', document: 'd' }] }
  expect(monthReview(s, 2).receipts).toBe(1)
  expect(() => change(s, link, author)).toThrow()
  const sealed = apply(s, { type: 'finalizeMonth', month: 2, confirm: true })
  const next = apply(sealed, link)
  expect(next.seals).toEqual(sealed.seals)
  expect(next.entries).toEqual([{ ...sealed.entries[0], document: 'd' }])
  expect(() => apply(next, link)).toThrow()
  s.documents.push({ ...doc, id: 'copy', ...receiptBytes('b') })
  expect(review(s).proofs).toEqual([])
  expect(() => apply(s, link)).toThrow()
})
it('Monatsanalyse priorisiert Blockaden, erkennt Dubletten und stimmt mit Assistent und MCP überein', () => {
  const s = start()
  s.entries.push(
    { ...entry, cents: 10000, date: '2026-02-01' },
    { ...entry, id: 'a', cents: 200, date: '2026-03-10' },
    { ...entry, id: 'c', cents: 200, date: '2026-03-10', text: ' SPEICHER ' }
  )
  const report = monthReview(s, 3)
  expect(report).toMatchObject({ prior: -10000, change: -400, duplicates: [['a', 'c']], ready: 1 })
  expect(report.tasks[0]).toMatchObject({ blocking: true, page: 'Bank' })
  expect(monthReview(s, 1).prior).toBeUndefined()
  expect(answer(s, closingQuestion, 3)).toMatchObject({ facts: report.facts, note: report.note })
  expect(JSON.stringify(report.facts)).not.toContain('Speicher')
  expect(closingReport(s, 3).review).toEqual(report)
  expect(monthReview(apply(schema.parse(s), prepare), 3).tasks[0].page).toBe('Posteingang')
})

it('prüft Dateityp und Prüfsumme getrennt und stellt eine Sperre nicht als Siegel dar', () => {
  const s = start()
  s.documents[0].hash = '0'.repeat(64)
  expect(schema.safeParse(s).success).toBe(false)
  Object.assign(s.documents[0], receiptBytes(Buffer.from('falscher Inhalt')))
  expect(schema.safeParse(s).success).toBe(false)
  s.documents = []
  s.entries = [{ ...entry, locked: true, legacy: true }]
  expect(auditSelection(s)).toMatchObject({
    lockedOnly: 1,
    unlocked: 1,
    rows: [{ origin: 'V2', sealed: false }],
  })
})
