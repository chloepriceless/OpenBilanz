import { olderSnapshot } from './postings.ts'
import { unzipSync, strFromU8 } from 'fflate'
import { auditZip } from '../packages/reporting/audit.ts'
import { it, expect, vi } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, type State } from '../packages/core/schema.ts'
import { archiveWorkspace, fileView, type FileAction } from '../packages/accounting/year-files.ts'
import { digest } from '../packages/accounting/seal.ts'
import { balance, lookup } from '../packages/accounting/index.ts'
import { journalSource, statement } from '../packages/accounting/statements.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import { settings, vatReturn } from '../packages/tax/ustva.ts'
import { inspect } from '../packages/database/migration.ts'
import { encryptBackup } from '../packages/database/encrypted-backup.ts'
import { openV2, v2Book, saveV2, type V2Record } from '../packages/database/v2.ts'
import { checkVies } from '../apps/server/server.ts'
import legacy from '../packages/fachlogik/index.cjs'

const owner = { name: 'Nina', role: 'owner', tenant: 'file' } as const
const start = () => empty('Test GmbH', 2026)
const run = (s: State, input: Omit<FileAction, 'type' | 'mandant'>, mandant = 'standard') =>
  change(s, { type: 'yearFile', mandant, ...input }, owner)
const closing = (s: State) => fileView(s).abschluesse[0]
const company = (s: State) => fileView(s).unternehmen[0]
const row = {
  id: 'B-0',
  datum: '2026-01-02',
  soll: '6310',
  haben: '1810',
  betrag: 12.34,
  text: 'Miete',
}
const save = (s: State, ...buchungen: V2Record[]) =>
  run(s, { op: 'save', closing: { ...closing(s), buchungen } })
const password = 'Bestand-im-Test-2026'

it('prüft neue Journalzeilen in verbundenen und eigenständigen Jahresakten gleich', () => {
  for (const s of [start(), archiveWorkspace(fileView(start()))]) {
    for (const change of [
      { id: undefined },
      { id: ' ' },
      { betrag: 0 },
      { betrag: -12.34 },
      { betrag: 12.345 },
      { haben: row.soll },
      { soll: 'NNNN' },
      { haben: '9119' },
      { belegdatum: '2026-02-29' },
      { rechnungsdatum: '2025-02-31' },
      { rechnungseingang: '2025-13-01' },
      { leistungsdatum: '2026-01-00' },
    ])
      expect(() => save(s, { ...row, ...change })).toThrow()
    const stored = { ...row, betrag: '1.234,56', belegdatum: '2025-12-31' }
    const saved = save(s, stored)
    expect(closing(saved).buchungen).toMatchObject([stored])
    expect(() => save(saved, { ...stored, haben: row.soll })).toThrow(/identisch/)
    expect(() => save(saved, { ...stored, belegdatum: '2024-02-30' })).toThrow(/Datum/)
    expect(closing(save(saved, { ...stored, belegdatum: '2024-02-29' })).buchungen).toMatchObject([
      { belegdatum: '2024-02-29' },
    ])
  }
})

it('erhält ältere Akten ohne Buchungskennung und berücksichtigt den individuellen Kontenrahmen', () => {
  const book = fileView(start())
  const { id: _, ...original } = row
  book.abschluesse[0].buchungen = [original]
  book.unternehmen[0].eigeneKonten = [
    { ...lookup('6310'), vorlage: '6310', name: 'Mietkonto', nr: '99001' },
  ]
  const s = archiveWorkspace(book)
  const existing = (closing(s).buchungen as V2Record[])[0]
  expect(() => save(s, existing, { ...existing, text: 'Neue Zeile' })).toThrow(/Kennung|kennung/)
  const custom = { ...row, soll: '99001' }
  const saved = save(s, existing, custom)
  expect(closing(saved).buchungen).toMatchObject([existing, custom])
  expect(() => save(saved, existing, { ...custom, soll: '99002' })).toThrow(/Konten|konten/)
})

it('speichert Fälligkeit und neue Buchung in einer Revision und akzeptiert keine Scheinbuchung', () => {
  const firm = {
    ...company(start()),
    eigeneVorlagen: [
      {
        name: 'Miete',
        soll: row.soll,
        haben: row.haben,
        wiederkehrend: { takt: 'monatlich', letzteAusfuehrung: '2026-01-31' },
      },
    ],
  }
  const original = run(start(), { op: 'company', firm })
  const last = (s: State) =>
    (company(s).eigeneVorlagen as typeof firm.eigeneVorlagen)[0].wiederkehrend.letzteAusfuehrung
  const use = { entry: row.id, index: 0, name: 'Miete' }
  const updated = { ...closing(original), buchungen: [{ ...row, datum: '2026-02-28' }] }
  const action = { op: 'save' as const, closing: updated, templateUses: [use] }
  expect(() => run(original, { ...action, closing: closing(original) })).toThrow(/Vorlage/i)
  expect(() => run(original, { ...action, templateUses: [{ ...use, name: 'Anders' }] })).toThrow(
    /Vorlage/i
  )
  expect(() => run(original, { ...action, templateUses: [use, use] })).toThrow(/Vorlage/i)
  expect(() => run(original, { ...action, op: 'company', firm })).toThrow(/Vorlage/i)
  const next = run(original, action)
  expect(last(original)).toBe('2026-01-31')
  expect(last(next)).toBe('2026-02-28')
  expect(next.revision).toBe(original.revision + 1)
  expect(next.entries).toHaveLength(1)
  expect(() => run(next, action)).toThrow(/Vorlage/i)
  const past = run(next, {
    op: 'save',
    closing: { ...closing(next), buchungen: [...updated.buchungen, { ...row, id: 'frueher' }] },
    templateUses: [{ ...use, entry: 'frueher' }],
  })
  expect(last(past)).toBe('2026-02-28')
})

it('erhält mehrere Mandanten, abweichende Jahre, Anlagen, Belege und Entwürfe über OBZ und OB3', async () => {
  const alt = {
    ...closing(start()),
    gjVon: '2025-02-01',
    gjBis: '2026-01-31',
    stichtag: '2026-01-31',
    anlagen: [{ sonderAfa: 30, abgang: '2025-11-02' }],
    buchungen: [{ ...row, beleg: { name: 'Miete.pdf', daten: 'YWJj' } }],
    ausgangsrechnungen: [{ status: 'ENTWURF', positionen: [{ menge: 2 }] }],
  }
  const book = v2Book({
    version: 2,
    unternehmen: [company(start()), { mandantId: 'b', name: 'B GmbH' }],
    abschluesse: [alt, { ...alt, id: 'B', mandantId: 'b', erfassungsmodus: 'DIREKT' }],
  })
  const s = archiveWorkspace(await openV2(await saveV2(book, password), password))
  expect(fileView(s).abschluesse).toEqual(book.abschluesse)
  expect(() => run(s, { op: 'save', closing: book.abschluesse[1] })).toThrow(/Mandanten/)
  expect(() => change(s, { type: 'smallBusiness', enabled: true }, owner)).toThrow(/Jahresakten/)
  const edited = run(
    s,
    { op: 'save', closing: { ...book.abschluesse[1], anhang: { text: 'ergänzt' } } },
    'b'
  )
  const [copy] = await inspect(await encryptBackup(edited, password), password)
  expect(fileView(copy)).toEqual(fileView(edited))
  expect(closing(copy)).toEqual(alt)
  expect(copy.entries).toEqual([])
})

it('erhält leere Firmen und trennt ihre Daten und Benutzerrechte', async () => {
  const s = archiveWorkspace(
    await openV2(
      new TextEncoder().encode(JSON.stringify({ unternehmen: { name: 'Erste GmbH' }, abschluesse: [] }))
    )
  )
  const n = run(s, { op: 'create', name: 'Zweite GmbH' }, 'b')
  const a = { type: 'yearFile', op: 'company', firm: { name: 'Zwei' }, mandant: 'b' } as const
  expect(() => change(n, a, { ...owner, role: 'approve' })).toThrow(/Berechtigung/)
  const next = change(n, a, owner)
  expect(company(next).name).toBe('Erste GmbH')
  expect(() => change(next, a, owner)).toThrow(/Stand|stand/)
  expect(fileView(run(next, { op: 'clear' }, 'b')).unternehmen).toHaveLength(1)
})
it('nutzt ein gemeinsames Journal und schützt festgeschriebene Buchungen und Stornos', () => {
  const first = start()
  const b = { ...row, fest: true }
  legacy.audit.fortschreiben([b])
  const s = save(first, b)
  expect(s.entries[0]).toMatchObject({ locked: true, cents: 1234 })
  expect(s.yearFiles?.abschluesse[0].buchungen).toEqual([])
  expect(() => save(s)).toThrow(/Festgeschriebene/)
  expect(() => save(s, { ...b, betrag: 2 })).toThrow(/Prüfkette/)
  expect(() => run(s, { op: 'save', closing: closing(first) })).toThrow(/Stand/)
  expect(() => run(s, { op: 'remove', closing: closing(s) })).toThrow()
  const reverse = {
    ...row,
    id: 'R',
    datum: '2026-02-01',
    stornoVon: b.id,
    soll: b.haben,
    haben: b.soll,
    fest: true,
  }
  legacy.audit.fortschreiben([b, reverse])
  const n = save(s, b, reverse)
  expect(n.entries[1].reversalOf).toBe(n.entries[0].id)
  expect(balance(n).guv.jahresergebnis).toBe(0)
  expect(() => save(n, b, reverse, { ...reverse, id: 'fake', fest: false })).toThrow()
  const forged = structuredClone(n)
  forged.entries[0].cents++
  expect(schema.safeParse(forged).success).toBe(false)
})
it('prüft den ganzen Stapel, verknüpfte Zeilen und geschlossene Monate vor der Freigabe', () => {
  const s = start()
  s.entries.push({
    id: 'm',
    date: row.datum,
    debit: row.soll,
    credit: '1800',
    cents: 1234,
    text: row.text,
    locked: false,
  })
  const booked = (closing(s).buchungen as V2Record[])[0]
  expect(() => save(s, booked, row, { ...row, id: 'falsch', betrag: 0 })).toThrow()
  expect(s.entries).toHaveLength(1)
  const closed = change(s, { type: 'closeMonth', month: 1 }, owner)
  expect(() => save(closed, { ...booked, betrag: 100 })).toThrow()
  expect(() => save(closed, booked, row)).toThrow()
  expect(() => save(closed)).toThrow()
  const month = save(closed, booked, { ...row, datum: '2026-02-01' })
  expect(month.entries[0]).toEqual(closed.entries[0])
  expect(month.entries[1].cents).toBe(1234)
})
it('ordnet eigene Konten in Journal, Abschluss, UStVA, Jahreswechsel und Einzelimport gleich zu', async () => {
  const own = (nr: string, vorlage: string) => ({
    ...lookup(vorlage),
    nr,
    vorlage,
    name: 'Firma ' + nr,
  })
  const erste = start()
  const firm = {
    ...company(erste),
    eigeneKonten: [own('9991', '4400'), own('9992', '3806'), own('9993', '1800')],
  }
  const s = run(erste, { op: 'company', firm })
  const n = save(
    s,
    { ...row, soll: '9993', haben: '9991', betrag: 100 },
    { ...row, id: 'tax', soll: '9993', haben: '9992', betrag: 19 }
  )
  expect(balance(n).unknown).toEqual([])
  expect(balance(n).guv.jahresergebnis).toBe(100)
  const vat = vatReturn(n, '2026-01')
  expect(vat.blocked).toEqual([])
  expect(vat.values).toMatchObject({ '81': 10000, '83': 1900 })
  const j = journalSource(n)
  expect(statement(j.firm, j.closing).balances.map((b) => b.nr)).toEqual(['9991', '9992', '9993'])
  expect(balance(nextYear(n, owner.name)).unknown).toEqual([])
  expect(() => run(n, { op: 'company', firm: { ...company(n), eigeneKonten: [] } })).toThrow(/Konto/)
  const [single] = await inspect(
    new TextEncoder().encode(JSON.stringify({ unternehmen: firm, abschluesse: [closing(n)] }))
  )
  expect(balance(single).totals).toEqual(balance(n).totals)
  expect(lookup('9991')).toBeFalsy()
})
it('gleicht Steueroptionen in beiden Bearbeitungsrichtungen ab', () => {
  const s = change(start(), { type: 'smallBusiness', enabled: true }, owner)
  expect(company(s).kleinunternehmer).toBe('ja')
  const n = run(s, {
    op: 'company',
    firm: { ...company(s), versteuerungsart: 'ist', kleinunternehmer: 'nein' },
  })
  expect(settings(n)).toMatchObject({ cash: true, small: false })
  const next = change(
    n,
    { type: 'vatSettings', payload: { period: 'month', extension: false, cash: false } },
    owner
  )
  expect(company(next).versteuerungsart).toBe('soll')
})
it('fragt VIES nur nach Bestätigung mit der angegebenen Nummer ab', async () => {
  const send = vi.fn(async () => Response.json({ isValid: true, name: 'Muster' }))
  await expect(checkVies({ ustid: 'DE123456789' }, send)).rejects.toThrow()
  expect(send).not.toHaveBeenCalled()
  expect(await checkVies({ ustid: 'de 123456789', confirm: true }, send)).toMatchObject({
    gueltig: true,
    land: 'DE',
    name: 'Muster',
  })
  expect(send).toHaveBeenCalledWith(
    'https://ec.europa.eu/taxation_customs/vies/rest-api/ms/DE/vat/123456789',
    expect.anything()
  )
})

it('behält beim Serverimport den Index des Einzeljahres und bietet daneben die vollständige Übernahme an', async () => {
  const { preview } = await import('../packages/database/migration.ts')
  const data = (book: V2Record) =>
    new TextEncoder().encode(
      JSON.stringify({
        version: 2,
        mandanten: [{ id: 'standard', name: 'Test GmbH', angelegtAm: '2026-01-01T10:00:00.000Z' }],
        unternehmen: [company(start())],
        abschluesse: [book],
      })
    )
  const s = closing(start())
  const cli = await preview(data(s), '', 'last')
  const web = await preview(data(s), '', true)
  expect(cli).toHaveLength(2)
  expect(cli[0].prepare().original?.closing.id).toBe(s.id)
  expect(cli[1].prepare().yearFiles).toEqual(web[0].prepare().yearFiles)
  expect(web[0].archive).toBe(true)
  const invalid = await preview(data({ ...s, buchungen: [{ ...row, datum: '2026-02-30' }] }), '', true)
  expect(invalid[0].blocked).toBe(true)
  expect(invalid[1].issues).toHaveLength(1)
  expect(invalid[1].prepare({ 0: '2026-02-28' }).entries[0].date).toBe('2026-02-28')
})
it('führt einen versiegelten Monat bei neuen Buchungen und einer OBZ-Sicherung unverändert fort', () => {
  const s = start()
  s.entries.push({
    id: 'm',
    date: row.datum,
    debit: row.soll,
    credit: '1800',
    cents: 1234,
    text: row.text,
    locked: false,
  })
  const sealed = change(s, { type: 'finalizeMonth', month: 1, confirm: true }, owner)
  const rows = closing(sealed).buchungen as V2Record[]
  expect(rows[0].fest).toBe(true)
  rows.push({ ...row, datum: '2026-03-01', fest: true })
  legacy.audit.fortschreiben(rows)
  const n = save(sealed, ...rows)
  expect(n.seals).toEqual(sealed.seals)
  const copy = run(n, { op: 'export' })
  expect(copy.yearFiles?.exported?.revision).toBe(copy.revision)
  expect(schema.parse(copy).seals).toEqual(sealed.seals)
})

it('erkennt neue Bankpaare im verbundenen Journal und storniert beide Zeilen gemeinsam', async () => {
  const { reconciliation } = await import('../packages/banking/index.ts')
  const base = { ...row, soll: '1800', id: 'B-CAMT-42-0', importFp: 'bank|2026-01-02|11900|C|test' }
  const s = save(
    start(),
    { ...base, betrag: 100, haben: '4400' },
    { ...base, betrag: 19, haben: '3806', id: base.id + '-1' }
  )
  const [net, tax] = s.entries
  expect(net.split).toEqual({ rate: 19, tax: 1900 })
  expect(tax.taxOf).toBe(net.id)
  const withBank = structuredClone(s)
  withBank.bank.push({ id: 'b', date: row.datum, incoming: true, cents: 11900, text: 'Test' })
  expect(reconciliation(withBank)[0].entry).toBe(net.id)
  const entries = closing(s).buchungen as V2Record[]
  expect(() => save(s, entries[0])).toThrow()
  expect(() => save(s, { ...entries[0], belegnummer: '21' }, entries[1])).toThrow(/verknüpfte/)
  const posted = entries.map((e) => ({ ...e, fest: true, festAm: '2026-02-01T10:00:00Z' }))
  legacy.audit.fortschreiben(posted)
  const locked = save(s, ...posted)
  expect(locked.entries.every((e) => e.locked)).toBe(true)
  const reversal = { type: 'reverseEntry', date: '2026-02-02', reason: 'Doppelimport' } as const
  expect(() => change(locked, { ...reversal, id: tax.id }, owner)).toThrow(/gemeinsam/)
  const n = schema.parse(change(locked, { ...reversal, id: net.id }, owner))
  const result = closing(n).buchungen as V2Record[]
  expect(result.slice(0, 2).every((e) => e.storniert)).toBe(true)
  expect(result.slice(2).map((e) => e.stornoVon)).toEqual([base.id, base.id + '-1'])
  expect(balance(n).guv.jahresergebnis).toBe(0)
  expect(() => change(n, { ...reversal, id: net.id }, owner)).toThrow()
})

it('erhält die Prüfkette bei Storno nach Monatsabschluss und weiterer Festschreibung', () => {
  const s = save(start(), row)
  const locked = change(s, { type: 'finalizeMonth', month: 1, confirm: true }, owner)
  const n = change(
    locked,
    { type: 'reverseEntry', id: s.entries[0].id, date: '2026-02-03', reason: 'Korrektur' },
    owner
  )
  const rows = closing(n).buchungen as V2Record[]
  expect(rows[0]).toMatchObject({ storniert: true, fest: true, ketteNr: 1 })
  expect(rows[1].stornoVon).toBe(row.id)
  const more = [...rows, { ...row, datum: '2026-03-01', fest: true, id: 'M' }]
  legacy.audit.fortschreiben(more)
  const next = save(n, ...more)
  const both = change(next, { type: 'finalizeMonth', month: 2, confirm: true }, owner)
  const result = closing(schema.parse(both)).buchungen as V2Record[]
  expect(legacy.audit.pruefe(result).ok).toBe(true)
  expect(result.map((b) => b.ketteNr)).toEqual([1, 3, 2])
  expect(result[0].hash).toBe(rows[0].hash)
  expect(result[2].hash).toBe(more[2].hash)
})

it('schützt einzelne Rechnungszeilen in beiden Journalansichten gegen Einzelstorno', () => {
  const s = save(start(), { ...row, id: 'B-AR-2-0', fest: true })
  const reversal = {
    type: 'reverseEntry',
    id: s.entries[0].id,
    date: row.datum,
    reason: 'Fehler',
  } as const
  expect(() => change(s, reversal, owner)).toThrow(/Stornorechnung/)
  const imported = start()
  imported.entries.push({ ...s.entries[0], fileRow: undefined, legacyId: 'B-AR-2-0' })
  expect(() => change(imported, reversal, owner)).toThrow(/Stornorechnung/)
})

it('aktualisiert die Fristen im V3-Journal sofort bei Änderung der Unternehmensdaten', async () => {
  const { deadlines } = await import('../packages/tax/index.ts')
  const s = start()
  const upcoming = (v: State) => deadlines(v, '2026-03-01').some((d) => d.titel.startsWith('UStVA'))
  expect(upcoming(s)).toBe(true)
  const n = run(s, { op: 'company', firm: { ...company(s), kleinunternehmer: 'ja' } })
  expect(upcoming(n)).toBe(false)
})

it('bewahrt Belegfelder aus dem Einzelimport über Monatsabschluss und spätere Buchungen', async () => {
  const b = { ...row, belegnummer: '001', belegposition: '02' }
  const [s] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: company(start()),
        abschluesse: [{ ...closing(start()), buchungen: [b] }],
      })
    )
  )
  const sealed = change(s, { type: 'finalizeMonth', month: 1, confirm: true }, owner)
  let old = structuredClone(sealed)
  delete old.sealHead
  delete old.seals[0].format
  old = olderSnapshot(old)
  expect(schema.safeParse(old).success).toBe(false)
  old.seals[0].hash = digest(old, old.seals[0])
  expect(schema.safeParse(old).success).toBe(true)
  const rows = closing(sealed).buchungen as V2Record[]
  expect(rows[0]).toMatchObject(b)
  const next = schema.parse(save(sealed, ...rows, { ...row, id: 'second', datum: '2026-03-01' }))
  expect(next.seals).toEqual(sealed.seals)
  for (const state of [sealed, next]) {
    const tampered = structuredClone(state)
    const source =
      tampered.entries[0].fileRow ?? (tampered.original!.closing.buchungen as V2Record[])[0]
    source.belegnummer = '002'
    expect(schema.safeParse(tampered).success).toBe(false)
  }
})

it('akzeptiert für neue Konten im verbundenen Journal nur vierstellige Nummern', () => {
  const konto = { ...lookup('6310'), vorlage: '6310', name: 'X', nr: '12345' }
  expect(() =>
    run(start(), { op: 'company', firm: { ...company(start()), eigeneKonten: [konto] } })
  ).toThrow(/vierstellig/)
})

it('behält beim Jahreswechsel Mandantenkennung, Rechtsform und Stammdaten der verbundenen Firma', async () => {
  const firm = {
    ...company(start()),
    mandantId: 'werft',
    name: 'Werft UG',
    rechtsform: 'UG',
    ort: 'Kiel',
    kontenNamen: { '6310': 'Büromiete' },
  }
  const [s] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: [firm],
        abschluesse: [{ ...closing(start()), mandantId: 'werft', groessenklasse: 'MITTEL' }],
      })
    )
  )
  const n = nextYear(s, owner.name)
  expect(company(n)).toMatchObject(firm)
  expect(closing(n)).toMatchObject({
    mandantId: 'werft',
    groessenklasse: 'MITTEL',
    stichtag: '2027-12-31',
  })
  expect(fileView(n).mandanten[0].id).toBe('werft')
  expect(run(n, { op: 'company', firm: { ...company(n), ort: 'Bonn' } }, 'werft')).toBeDefined()
})

it('erhält bei alten Zeilen ohne ID Belegangaben und Nachweise nach Bearbeiten und Löschen', async () => {
  const { auditSelection } = await import('../packages/reporting/audit-selection.ts')
  const original = [1, 2].map((n) => ({
    ...row,
    id: undefined,
    belegnummer: '00' + n,
    beleg: { name: n + '.pdf', sha256: String(n).repeat(64) },
  }))
  const [s] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: company(start()),
        abschluesse: [{ ...closing(start()), buchungen: original }],
      })
    )
  )
  const rows = closing(s).buchungen as V2Record[]
  expect(rows.map((b) => b.belegnummer)).toEqual(['001', '002'])
  expect(auditSelection(s).rows.map((r) => r.hash)).toEqual(original.map((b) => b.beleg.sha256))
  const remaining = save(s, rows[1])
  const result = save(remaining, { ...rows[1], text: 'Büro' })
  expect((closing(result).buchungen as V2Record[])[0]).toMatchObject({
    belegnummer: '002',
    beleg: original[1].beleg,
  })
  expect(result.original?.closing.buchungen).toEqual(JSON.parse(JSON.stringify(original)))
})

it('erkennt unternehmenseigene Konten auch bei der normalen Buchungsprüfung', async () => {
  const { valid } = await import('../packages/accounting/index.ts')
  const konto = { ...lookup('6310'), vorlage: '6310', name: 'Miete', nr: '9991' }
  const s = run(start(), { op: 'company', firm: { ...company(start()), eigeneKonten: [konto] } })
  expect(
    valid(s, { debit: '9991', credit: '1800', text: 'Miete', date: row.datum, cents: 10000 })
  ).toEqual([])
})

it('bewahrt festgestellte Abschlüsse in kompletten Archiven und verbundenen Journalen', async () => {
  const b = fileView(start())
  const a = b.abschluesse[0]
  a.status = 'FESTGESTELLT'
  a.buchungen = [row]
  const archive = archiveWorkspace(b)
  expect(() => run(archive, { op: 'save', closing: { ...a, buchungen: [] } })).toThrow(/festgestellt/i)
  expect(() => run(archive, { op: 'remove', closing: a })).toThrow(/festgestellt/i)
  expect(() => run(archive, { op: 'clear' })).toThrow(/festgestellt/i)
  expect(run(archive, { op: 'export' }).yearFiles?.exported).toBeDefined()
  const [connected] = await inspect(
    new TextEncoder().encode(JSON.stringify({ unternehmen: b.unternehmen, abschluesse: [a] }))
  )
  expect(() => save(connected)).toThrow(/festgestellt/i)
  expect(() =>
    change(
      connected,
      { type: 'reverseEntry', id: connected.entries[0].id, date: '2026-04-04', reason: 'Korrektur' },
      owner
    )
  ).toThrow(/festgestellt/i)
  expect(connected.entries).toHaveLength(1)
  expect(() =>
    change(
      connected,
      {
        type: 'booking',
        payload: { debit: '6310', credit: '1800', date: '2026-05-01', text: 'Miete', cents: 10000 },
      },
      owner
    )
  ).toThrow(/festgestellt/i)
})

it('erhält bei numerischen V2-Konten die Bearbeitbarkeit und die Originalzeile', async () => {
  const b = { ...row, soll: 6310, haben: 1800 }
  const [s] = await inspect(
    new TextEncoder().encode(JSON.stringify({ ...closing(start()), buchungen: [b] }))
  )
  const changed = save(s, { ...b, text: 'Korrigiert' })
  expect(changed.entries[0]).toMatchObject({ debit: '6310', credit: '1800', text: 'Korrigiert' })
  expect(changed.original?.closing.buchungen).toEqual([b])
})

it('erhält Bearbeiter, Anlage, Änderung und Löschung offener Zeilen in OB3', async () => {
  const first = save(start(), row)
  const changed = save(first, { ...row, betrag: 23.45 })
  const last = save(changed)
  const [copy] = await inspect(await encryptBackup(last, password), password)
  expect(copy.log).toEqual(last.log)
  const changes = copy.log.flatMap((x) => x.journal ?? [])
  expect(changes).toHaveLength(3)
  expect(changes[0]).toMatchObject({ mandant: 'standard', connected: true, after: row })
  expect(changes[1]).toMatchObject({ before: row, after: { betrag: 23.45 } })
  expect(changes[2].before).toMatchObject({ betrag: 23.45 })
  expect(changes[2].after).toBeUndefined()
  expect(copy.log.at(-1)?.by).toBe('Nina')
  const history = copy.log.find((x) => x.journal)?.journal!
  history.push({ ...changes[0], connected: false, after: { text: 'ANDERER_MANDANT' } })
  history[0].after!.beleg = { daten: 'PRIVATBELEG' }
  await expect(auditZip(copy)).rejects.toThrow('Journal')
  const audit = unzipSync(await auditZip(olderSnapshot(copy)))
  const csv = strFromU8(audit['Buchungsverlauf.csv'])
  expect(csv).toContain('23.45')
  expect(csv).not.toMatch(/ANDERER_MANDANT|PRIVATBELEG/)
})

it('bindet Steuerbasis, Beleg und Protokoll im Monatsnachweis auch nach Einzelimport', async () => {
  const { elster } = await import('../packages/tax/ustva.ts')
  const { sourceRow } = await import('../packages/accounting/seal.ts')
  const incoming = legacy.files.eingangsZeilen(
    { nummer: 'ER-1', datum: '2026-02-05', netto: 999.99, ust: 0, brutto: 999.99, reverseCharge: true },
    { euDienst: true, konto: '6300', leistung: '2026-01-30' }
  )
  const rows = incoming.buchungen!.map((r, i) => ({
    ...r,
    id: 'row' + i,
    belegnummer: '00042',
    beleg: { name: 'one.xml', sha256: 'a'.repeat(64) },
  }))
  const [imported] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: company(start()),
        abschluesse: [{ ...closing(start()), buchungen: rows }],
      })
    )
  )
  for (const before of [save(start(), ...rows), imported]) {
    const s = schema.parse(change(before, { type: 'finalizeMonth', month: 1, confirm: true }, owner))
    expect(s.seals[0].format).toBe(5)
    expect(elster(vatReturn(s, '2026-01')).find((x) => x.kz === '46')?.text).toBe('999')
    const files = unzipSync(await auditZip(s))
    expect(strFromU8(files['Journal.csv'])).toContain('"00042"')
    let old = structuredClone(s)
    delete old.sealHead
    old.seals[0].format = 2
    old = olderSnapshot(old)
    old.seals[0].hash = digest(old, old.seals[0])
    expect(schema.safeParse(old).success).toBe(true)
    for (const kind of ['euNetto', 'hash', 'log', 'id', 'text']) {
      const copy = structuredClone(s)
      const row = sourceRow(copy)(copy.entries.find((e) => e.credit === '3837')!)!
      if (kind === 'id' || kind === 'text') row[kind] = 'Geändert'
      if (kind === 'euNetto') row.euNetto = 1000
      if (kind === 'hash') (row.beleg as V2Record).sha256 = 'b'.repeat(64)
      if (kind === 'log') {
        const event = copy.log.find((x) => x.journal)
        if (!event) continue
        event.journal![0].after!.betrag = 7
      }
      expect(schema.safeParse(copy).success, kind).toBe(false)
      await expect(auditZip(copy)).rejects.toThrow('Festschreibung')
    }
  }
})
