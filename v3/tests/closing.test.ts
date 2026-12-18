import { olderSnapshot } from './postings.ts'
import { it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { change } from '../packages/core/index.ts'
import { empty, schema, type State, type Action } from '../packages/core/schema.ts'
import { monthStatus } from '../packages/accounting/closing.ts'
import { datevBatch } from '../packages/accounting/datev.ts'
import legacy from '../packages/fachlogik/index.cjs'
import { evidence, matchesProof, digest } from '../packages/accounting/seal.ts'
import { candidates } from '../packages/banking/index.ts'
import { open } from '../packages/invoices/index.ts'
import { cashflow, dashboard } from '../packages/reporting/index.ts'
import { inspect } from '../packages/database/migration.ts'
const owner = { tenant: 'alpha', name: 'Jörg', role: 'owner' } as const
const approver = { ...owner, role: 'approve' } as const
const booking = {
  id: 'a',
  text: 'Büro · Möbel',
  date: '2024-02-29',
  cents: 10003,
  credit: '1800',
  debit: '6815',
  locked: false,
}
const bank = { id: 'r', text: 'Möbel', date: booking.date, cents: booking.cents, incoming: false }
const seal = { type: 'finalizeMonth', month: 2, confirm: true } as const
const undo = {
  type: 'reverseEntry',
  date: '2024-03-01',
  id: booking.id,
  reason: 'Falscher Betrag',
} as const
function start() {
  const s = empty('Nord GmbH', 2024)
  s.entries.push({ ...booking })
  return s
}
const apply = (s: State, action: Action) => change(s, action, owner)

it('liest ältere V3-Stände und trennt vorläufige Sperre von Festschreibung', () => {
  const s = start()
  expect(schema.parse({ ...s, seals: undefined }).seals).toEqual([])
  expect(() => apply(empty('Leer', 2024), seal)).toThrow()
  const locked = change(s, { type: 'closeMonth', month: 2 }, approver)
  expect(() => change(locked, seal, approver)).toThrow('Berechtigung')
  expect(() => apply(locked, { ...seal, confirm: false } as unknown as Action)).toThrow()
  expect(apply(locked, { type: 'reopenMonth', month: 2 }).closed).toEqual([])
  const final = apply(locked, seal)
  expect(final.closed).toEqual([2])
  expect(final.entries[0].locked).toBe(true)
  expect(() => apply(final, seal)).toThrow()
  expect(() => apply(final, { type: 'reopenMonth', month: 2 })).toThrow()
  expect(() => apply(final, { ...undo, date: booking.date })).toThrow()
})

it('blockiert Bankvorgänge und Entwürfe im betroffenen Monat in beiden Richtungen', () => {
  const s = start()
  const { text, cents, date, incoming } = bank
  const row = { text, cents, date, incoming }
  const action: Action = { type: 'bank', payload: [row] }
  const draft = apply(s, action)
  expect(monthStatus(draft, 2)).toMatchObject({ drafts: 1, canFinalize: false })
  expect(() => apply(draft, seal)).toThrow()
  expect(() =>
    apply({ ...olderSnapshot(draft), closed: [2] }, { type: 'approve', id: draft.drafts[0].id })
  ).toThrow('gesperrt')
  const imported = apply(draft, { type: 'approve', id: draft.drafts[0].id })
  expect(monthStatus(imported, 2).unmatched).toBe(1)
  expect(() => apply(imported, seal)).toThrow()
  const pending = apply(imported, {
    type: 'booking',
    payload: {
      date,
      text,
      cents,
      debit: booking.debit,
      credit: booking.credit,
      bank: imported.bank[0].id,
    },
  })
  expect(() => apply(pending, { type: 'match', id: imported.bank[0].id, entry: booking.id })).toThrow(
    /Entwurf/
  )
  const matched = apply(imported, { type: 'match', id: imported.bank[0].id, entry: booking.id })
  expect(() => apply(matched, undo)).toThrow('gesperrt')
  expect(() => apply(apply(matched, seal), { type: 'bank', payload: [row] })).toThrow('gesperrt')
  expect(() => apply(s, { type: 'bank', payload: [{ ...row, date: '2025-01-01' }] })).toThrow(
    'Geschäftsjahres'
  )
})

it('prüft die Kette auch nach Sicherung, Wiederherstellung und Storno im Folgemonat', async () => {
  const feb = apply(start(), seal)
  const mar = apply(apply(feb, undo), { ...seal, month: 3 })
  const [first, second] = mar.seals
  expect(first.hash).toEqual(
    createHash('sha256')
      .update(JSON.stringify(evidence(mar, first)))
      .digest('hex')
  )
  expect(second.previous).toBe(first.hash)
  const proof = { hash: first.hash, journal: evidence(feb, first) }
  expect(matchesProof(mar, proof)).toBe(true)
  expect(matchesProof(mar, proof.journal)).toBe(true)
  const stripped = structuredClone(mar)
  delete stripped.sealHead
  stripped.seals = []
  stripped.log = stripped.log.filter((l) => !l.action.startsWith('Festschreibung '))
  expect(schema.safeParse(stripped).success).toBe(false)
  expect(matchesProof(stripped, proof)).toBe(false)
  expect(matchesProof(feb, { hash: second.hash, journal: evidence(mar, second) })).toBe(false)
  expect(matchesProof(mar, { ...proof, journal: { ...proof.journal, rows: [] } })).toBe(false)
  let old = structuredClone(feb)
  delete old.sealHead
  old.seals[0].format = 3
  old = olderSnapshot(old)
  old.seals[0].hash = digest(old, old.seals[0])
  expect(schema.safeParse(old).success).toBe(true)
  expect(matchesProof(old, proof)).toBe(false)
  const restore = (s: State) => inspect(new TextEncoder().encode(JSON.stringify(s)))
  expect((await restore(mar))[0]).toEqual(mar)
  const attacks: ((s: State) => void)[] = [
    (s) => s.entries[0].cents++,
    (s) => (s.entries[0].text = 'Geändert'),
    (s) => (s.entries[0].locked = false),
    (s) => s.entries.push({ ...booking, id: 'x' }),
    (s) => s.entries.shift(),
    (s) => (s.company = 'Andere GmbH'),
    (s) => {
      delete s.sealHead
    },
    (s) => {
      s.seals = []
      s.log = s.log.filter((l) => !l.action.startsWith('Festschreibung '))
    },
    (s) => s.seals.reverse(),
    (s) => s.seals.pop(),
    (s) => (s.seals[1].previous = ''),
    (s) => s.closed.pop(),
    (s) => s.log.pop(),
  ]
  for (const attack of attacks) {
    const copy = structuredClone(mar)
    attack(copy)
    await expect(restore(copy)).rejects.toThrow('Prüfkette')
  }
})

it('storniert einmal, ohne fiktive Zahlungen, Banktreffer und Beleglücken zu erzeugen', () => {
  const s = start()
  expect(() => change(s, undo, { ...owner, role: 'draft' })).toThrow('Berechtigung')
  expect(() => apply(s, { ...undo, date: '2024-01-01' })).toThrow()
  expect(() => apply(s, { ...undo, reason: ' ' })).toThrow()
  const next = change(s, undo, approver)
  const reversed = next.entries[1]
  expect(next.entries[0]).toEqual(booking)
  expect(reversed).toMatchObject({ reversalOf: 'a', credit: '6815', debit: '1800', cents: 10003 })
  expect(() => apply(next, undo)).toThrow()
  expect(() => apply(next, { ...undo, id: reversed.id })).toThrow()
  expect(dashboard(next)).toMatchObject({ cash: 0, profit: 0, missing: 1 })
  // Storno im März lässt den Februar unverändert und mindert die Ausgänge im März.
  const flows = cashflow(next)
  expect(flows[1]).toMatchObject({ incoming: 0, outgoing: 10003 })
  expect(flows[2]).toMatchObject({ incoming: 0, outgoing: -10003 })
  expect(flows.reduce((t, m) => t + m.incoming - m.outgoing, 0)).toBe(0)
  next.bank.push(bank)
  next.invoices.push({
    id: 'i',
    direction: 'in',
    description: 'Rechnung',
    customer: 'Laden',
    cents: bank.cents,
    due: bank.date,
  })
  expect(open(next)[0].candidates).toEqual([])
  expect(candidates(next, bank)).toEqual([])
  expect(() => apply(next, { type: 'match', id: 'r', entry: 'a' })).toThrow()
  expect(() => apply(next, { type: 'payment', id: 'i', entry: 'a' })).toThrow()
  reversed.cents++
  expect(schema.safeParse(next).success).toBe(false)
})

it('exportiert nur den gewählten Kalendermonat und erhält Beträge, Konten und Belegdatum', () => {
  const s = apply(start(), undo)
  const csv = datevBatch(s, 2, '001234', '0005')
  expect(csv).toContain(';001234;0005;20240101;4;20240201;20240229;')
  expect(legacy.datev.parse(csv).buchungen).toEqual([
    {
      datum: booking.date,
      soll: booking.debit,
      haben: booking.credit,
      betrag: 100.03,
      text: booking.text,
    },
  ])
  expect(legacy.datev.parse(datevBatch(s, 3, '1', '2')).buchungen?.[0].soll).toBe('1800')
  expect(() => datevBatch(s, 1, '1', '2')).toThrow()
  expect(() => datevBatch(s, 2, '1', 'x;')).toThrow()
  s.entries[0].text = '=SUM(A1)\nZweite Zeile'
  expect(datevBatch(s, 2, '1', '2')).toContain("'=SUM(A1) Zweite Zeile")
})

it('liest den DATEV-Umsatz unabhängig von der Spaltenfolge und erkennt abgeschnittene Zeilen', () => {
  const s = start()
  s.original = { firm: {}, closing: { gjVon: '2024-02-20' } }
  const batch = datevBatch(s, 2, '1', '2')
  expect(batch).toContain(';20240220;4;20240220;20240229;')
  const lines = batch.trimEnd().split('\r\n')
  for (const i of [1, 2]) {
    const cols = lines[i].split(';')
    ;[cols[0], cols[2]] = [cols[2], cols[0]]
    lines[i] = cols.join(';')
  }
  expect(legacy.datev.parse(lines.join('\r\n')).buchungen).toEqual(legacy.datev.parse(batch).buchungen)
  expect(legacy.datev.parse(batch.trimEnd().slice(0, -1))).toHaveProperty('fehler')
})
