import { encryptBackup } from '../packages/database/encrypted-backup.ts'
import { describe, it, expect } from 'vitest'
import 'fake-indexeddb/auto'
import { sqlite, database } from '../packages/database/server.ts'
import { browserStore } from '../packages/database/browser.ts'
import { change, execute, type Store } from '../packages/core/index.ts'
import { demo } from '../packages/core/demo.ts'
import { balance } from '../packages/accounting/index.ts'
import legacy from '../packages/fachlogik/index.cjs'
import { cents, type Action } from '../packages/core/schema.ts'
import { comparison, inspect, originalBackup } from '../packages/database/migration.ts'
import { dashboard } from '../packages/reporting/index.ts'
import { estimate } from '../packages/tax/index.ts'
import { parseBank } from '../packages/banking/index.ts'
import type { Actor } from '../packages/permissions/index.ts'
import { randomUUID } from 'node:crypto'
const owner: Actor = { tenant: randomUUID(), role: 'owner', name: 'Eigentümer' }
const draft: Actor = { ...owner, name: 'Assistent', role: 'draft' }
const reader: Actor = { ...owner, role: 'read' }
const booking: Action = {
  type: 'booking',
  payload: { date: '2026-01-01', text: 'Miete', cents: 10000, debit: '6310', credit: '1800' },
}
async function contract(store: Store) {
  await store.save(owner.tenant, null, demo(2026))
  expect(await store.read('other')).toBeNull()
  await expect(store.save(owner.tenant, null, demo())).rejects.toThrow()
  const a = await Promise.allSettled([
    execute(store, draft, 0, booking),
    execute(store, draft, 0, booking),
  ])
  expect(a.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  const s = await store.read(owner.tenant)
  expect(s?.revision).toBe(1)
  expect(s?.drafts.at(-1)?.by).toBe('Assistent')
  await expect(execute(store, reader, 1, booking)).rejects.toThrow('Berechtigung')
}
describe('Speicher', () => {
  it('SQLite', async () => {
    const store = sqlite(':memory:')
    try {
      await contract(store)
    } finally {
      await store.close()
    }
  })
  it('IndexedDB', async () => contract(browserStore(randomUUID())))
  it.skipIf(!process.env.DATABASE_URL)('PostgreSQL startet mehrere Instanzen parallel', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, async () => {
        const store = await database()
        try {
          return await store.read(randomUUID())
        } finally {
          await store.close()
        }
      })
    )
    for (const result of results) expect(result).toEqual({ status: 'fulfilled', value: null })
  })
  it.skipIf(!process.env.DATABASE_URL)('PostgreSQL', async () => {
    const db = await database()
    try {
      await contract(db)
    } finally {
      await db.close()
    }
  })
})
it('liest Centbeträge ohne binäre Rundungsfehler', () => {
  expect(cents('1.234,56')).toBe(123456)
  expect(cents('0.01')).toBe(1)
  for (const x of ['0', '5,666', '-2', 'NaN']) expect(() => cents(x)).toThrow()
})
it('Trennung von Entwurf und Buchung, einmalige Freigabe und Sperre', () => {
  const s = demo(2026),
    proposed = change(s, booking, draft)
  expect(dashboard(s)).toEqual(dashboard(proposed))
  const approval: Action = { type: 'approve', id: proposed.drafts.at(-1)!.id }
  expect(() => change(proposed, approval, draft)).toThrow('Berechtigung')
  const saved = change(proposed, approval, owner)
  expect(saved.entries.length).toBe(s.entries.length + 1)
  expect(dashboard(saved).cash).toBe(dashboard(s).cash - 10000)
  expect(() => change(saved, approval, owner)).toThrow()
  const closed = change(saved, { type: 'closeMonth', month: 1 }, owner)
  expect(() => change(closed, booking, draft)).toThrow()
  expect(balance(saved).bilanz.ausgeglichen).toBe(true)
  expect(estimate(saved)?.gesamtsteuer).toBeGreaterThan(0)
})
it('Bankimport, Zuordnung und Schutz vor erneuter Zuordnung', () => {
  const rows = parseBank('Datum;Text;Betrag;Referenz\n2026-01-01;Miete;-100,00;ref', 'csv')
  const payloads = [
    rows[0],
    { ...rows[0], cents: 500 },
    { ...rows[0], sourceId: undefined },
    { ...rows[0], sourceId: undefined },
  ]
  const proposed = change(empty('Bank', 2026), { type: 'bank', payload: payloads }, draft)
  const imported = change(proposed, { type: 'approve', id: proposed.drafts[0].id }, owner)
  expect(imported.bank).toHaveLength(4)
  const again = change(imported, { type: 'bank', payload: payloads }, draft)
  expect(() => change(again, { type: 'approve', id: again.drafts[0].id }, owner)).toThrow(
    'bereits vorhanden'
  )
  const s = change(demo(2026), { type: 'bank', payload: [...rows, ...rows] }, draft)
  const bank = change(s, { type: 'approve', id: s.drafts.at(-1)!.id }, owner)
  expect(bank.bank).toHaveLength(3)
  const payload = { ...booking.payload, bank: bank.bank.at(-1)!.id }
  const pending = change(bank, { type: 'booking', payload }, draft)
  const next = change(pending, { type: 'approve', id: pending.drafts.at(-1)!.id }, owner)
  expect(() => change(next, { type: 'booking', payload }, draft)).toThrow()
})
it('verschlüsselter OBZ-Import trennt Mandanten und erhält ursprüngliche Abschlüsse', async () => {
  const b = balance(demo(2026))
  const closing = {
    ...b.closing,
    id: 'alt',
    mandantId: 'b',
    buchungen: demo(2026).entries.map((e) => ({
      datum: e.date,
      soll: e.debit,
      haben: e.credit,
      betrag: e.cents / 100,
      text: e.text,
    })),
  }
  const data = {
    unternehmen: [
      { mandantId: 'a', name: 'A' },
      { mandantId: 'b', name: 'B' },
    ],
    abschluesse: [closing],
  }
  const bytes = await legacy.backup.packen(data, 'passwort')
  await expect(inspect(bytes, 'wrong')).rejects.toThrow()
  const [s] = await inspect(bytes, 'passwort')
  expect(s.company).toBe('B')
  expect(comparison(s)?.equal).toBe(true)
  await expect(originalBackup(s, '')).rejects.toThrow('14')
  const [copy] = await inspect(await originalBackup(s, 'eigene Passphrase'), 'eigene Passphrase')
  expect(copy.original?.closing).toEqual(closing)
  expect(await inspect(new TextEncoder().encode(JSON.stringify(s)))).toEqual([s])
})
import { planning, valuations } from '../packages/reporting/plan.ts'
import { evaluate, widget } from '../packages/plugins/index.ts'
import { empty } from '../packages/core/schema.ts'
it('Planung über Jahresgrenze rechnet offene Posten und Vertragszeitraum genau einmal', () => {
  const s = empty('Pläne', 2026)
  s.items.push({
    id: 'c',
    kind: 'Vertrag',
    monthly: true,
    name: 'Cloud',
    date: '2026-12-01',
    end: '2027-01-15',
    cents: 2400,
    notes: '',
  })
  s.invoices.push({
    id: 'pending',
    direction: 'out',
    due: '2026-10-10',
    cents: 20000,
    customer: 'Test',
    description: 'Verkauf',
  })
  expect(planning(s, '2026-12-24').map((m) => m.balance)).toEqual([
    17600, 15200, 15200, 15200, 15200, 15200,
  ])
  s.items.push({
    id: 'a',
    kind: 'Depot',
    name: 'A',
    date: '2026-01-02',
    cents: 1200,
    current: 1000,
    notes: '',
  })
  expect(valuations(s).delta).toBe(-200)
})
it('Berichts-Plugins laufen ohne Codeausführung', () => {
  const s = demo(2026)
  const spec = { title: 'Büro', version: 1 as const, account: '6310', month: 1 }
  expect(evaluate(s, spec).balance).toBe(182000)
  expect(widget.safeParse({ ...spec, code: 'nicht zulässig' }).success).toBe(false)
})
it('Schließt unterschiedliche Belegverknüpfungen und doppelte Zahlungen aus', () => {
  const s = demo(2026)
  s.invoices[0].cents = s.entries[0].cents
  const a: Action = { type: 'payment', id: s.invoices[0].id, entry: s.entries[0].id }
  const done = change(s, a, owner)
  expect(() => change(done, a, owner)).toThrow()
  expect(() =>
    change(done, { type: 'link', id: s.entries[0].id, document: 'fehlend' }, owner)
  ).toThrow()
})
import { preview } from '../packages/database/migration.ts'
it('Isoliert ungültige Daten und protokolliert nur explizite Korrekturen offener Sätze', async () => {
  const row = { datum: '2024-02-30', text: 'Bank', soll: '6855', haben: '1800', betrag: 14 }
  const a = { stichtag: '2024-12-31', buchungen: [row] }
  const data = {
    unternehmen: { name: 'Prüfung' },
    abschluesse: [a, { ...a, buchungen: [] }, { ...a, buchungen: [{ ...row, fest: true }] }],
  }
  const [problem, valid, locked] = await preview(new TextEncoder().encode(JSON.stringify(data)))
  expect(valid.prepare().entries).toHaveLength(0)
  expect(() => problem.prepare()).toThrow()
  expect(() => problem.prepare({ 0: '2023-02-28' })).toThrow()
  const result = problem.prepare({ 0: '2024-02-29' })
  expect(result.entries[0].date).toBe('2024-02-29')
  expect(result.log.map((event) => event.action)).toEqual([
    expect.stringContaining('2024-02-30 → 2024-02-29'),
    'Journal übernommen',
  ])
  expect(result.log[1].changes).toContainEqual(
    expect.objectContaining({ area: 'Buchung', id: result.entries[0].id })
  )
  expect(result.original?.closing.buchungen).toEqual([row])
  expect(() => locked.prepare({ 0: '2024-02-29' })).toThrow()
})

it('verschlüsselt die ganze V3-Sicherung und weist falsche Passwörter und Änderungen ab', async () => {
  const state = demo(2026)
  const password = 'Test für Sicherungen 2026!'
  const bytes = await encryptBackup(state, password)
  const second = await encryptBackup(state, password)
  expect(bytes).not.toEqual(second)
  expect(new TextDecoder().decode(bytes)).not.toContain(state.company)
  expect(await inspect(bytes, password)).toEqual([state])
  await expect(encryptBackup(state, '')).rejects.toThrow()
  await expect(inspect(bytes, 'falsches Passwort')).rejects.toThrow()
  await expect(inspect(bytes)).rejects.toThrow()
  for (const index of [0, 10, 26, 40, bytes.length - 1]) {
    const changed = bytes.slice()
    changed[index] ^= 1
    await expect(inspect(changed, password)).rejects.toThrow()
  }
}, 15000)
