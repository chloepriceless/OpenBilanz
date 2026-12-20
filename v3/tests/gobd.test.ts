import { it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { parse } from 'csv-parse/sync'
import { unzipSync, strFromU8 } from 'fflate'
import { change } from '../packages/core/index.ts'
import { schema, empty, type Action, type State } from '../packages/core/schema.ts'
import { digest, evidence, matchesProof } from '../packages/accounting/seal.ts'
import { fileView } from '../packages/accounting/year-files.ts'
import { closingHistory } from '../packages/accounting/history.ts'
import { inspect } from '../packages/database/migration.ts'
import { cashflow } from '../packages/reporting/index.ts'
import { incomeReport } from '../packages/reporting/business.ts'
import { auditZip } from '../packages/reporting/audit.ts'
import { auditSelection } from '../packages/reporting/audit-selection.ts'
import { dataSet } from '../packages/reporting/gdpdu.ts'
import legacy from '../packages/fachlogik/index.cjs'
import { olderSnapshot, post } from './postings.ts'
import { receiptBytes } from './receipt.ts'

const owner = { name: 'Lena', tenant: 't', role: 'owner' } as const
const run = (s: State, action: Action) => schema.parse(change(s, action, owner))
const approve = (s: State) => run(s, { type: 'approve', id: s.drafts.at(-1)!.id })
const date = '2024-01-03'
const bank = { date, cents: 11900, text: 'Lieferant', incoming: false }
const payment = {
  date,
  cents: bank.cents,
  text: 'Material',
  debit: '6815',
  credit: '1800',
  taxRate: 19,
} as const
const doc = {
  ...receiptBytes('Rechnung'),
  name: 'Beleg.pdf',
  mime: 'application/pdf' as const,
  text: 'PRIVAT-OCR',
}
const seal = { type: 'finalizeMonth', month: 1, confirm: true } as const
const csv = (files: Record<string, Uint8Array>, name: string): Record<string, string>[] =>
  parse(strFromU8(files[name + '.csv']), { columns: true, delimiter: ';' })
function statement() {
  let s = empty('Prüfung GmbH', 2024)
  s = approve(
    run(s, { type: 'bank', payload: [bank, { ...bank, date: '2024-02-01', text: 'PRIVAT-BANK' }] })
  )
  return run(s, {
    type: 'documents',
    payload: [doc, { ...doc, ...receiptBytes('privat'), name: 'PRIVAT-DATEI.pdf' }],
  })
}
function pay(s: State) {
  const payload = { ...payment, bank: s.bank[0].id, document: s.documents[0].id }
  const draft = change(s, { type: 'booking', payload }, { ...owner, name: 'Eva', role: 'draft' })
  return approve(draft)
}
function sample() {
  let s = pay(statement())
  s = approve(
    run(s, {
      type: 'invoice',
      payload: {
        direction: 'in',
        customer: 'Laden',
        description: 'Rechnung',
        number: 'L-1',
        cents: 11900,
        due: '2024-01-05',
      },
    })
  )
  s = run(s, { type: 'payment', id: s.invoices[0].id, entry: s.entries[0].id })
  return run(s, seal)
}
it('hält Bankbetrag, Zuordnung, OP, Belegname und Verlauf auch beim erneuten Einlesen zusammen', async () => {
  const s = sample()
  const proof = evidence(s, s.seals[0])
  expect(matchesProof(s, proof)).toBe(true)
  expect(proof.format).toBe('OpenBilanz-Journal-5')
  expect(proof.sourceFields).toEqual(expect.arrayContaining(['belegdatum', 'afaQuelle', 'importFp']))
  const mutations: ((x: State) => unknown)[] = [
    (x) => x.bank[0].cents++,
    (x) => (x.bank[0].text = 'Geändert'),
    (x) => (x.bank[0].entry = 'unbekannt'),
    (x) => x.bank.shift(),
    (x) => x.invoices.push({ ...x.invoices[0], number: 'L-2', paidBy: undefined }),
    (x) => (x.documents[0].name = 'Anderer Name.pdf'),
    (x) => delete x.invoices[0].paidBy,
    (x) => delete x.historyHash,
    (x) => (x.log[1].changes![0].after!.text = 'Anders'),
    (x) => (x.log.at(-1)!.changes = []),
  ]
  for (const mutate of mutations) {
    const t = structuredClone(s)
    mutate(t)
    expect(schema.safeParse(t).success).toBe(false)
    expect(matchesProof(t, proof)).toBe(false)
    await expect(inspect(new TextEncoder().encode(JSON.stringify(t)))).rejects.toThrow()
    await expect(auditZip(t)).rejects.toThrow()
    expect(() => run(t, { type: 'task', payload: { due: date, title: 'Erinnerung' } })).toThrow()
  }
})
it('verknüpft Steuer und Netto mit derselben Originaldatei, dem Bruttobetrag und der tatsächlichen Freigabe', async () => {
  const s = sample()
  expect(auditSelection(s).missing).toHaveLength(0)
  const files = unzipSync(await auditZip(s))
  expect(strFromU8(files['Hinweise.txt'])).toContain(
    'Unzugeordnete Bankumsätze 1 · Entwürfe 0 · Weitere Belegdateien 1'
  )
  const [base, tax] = csv(files, 'Journal')
  expect(base).toMatchObject({
    Betrag: '100,00',
    UmsatzID: s.bank[0].id,
    BelegID: s.documents[0].id,
    ErfasstVon: 'Eva',
    GebuchtVon: 'Lena',
    Buchungsperiode: '2024-01',
    FestgeschriebenUTC: s.seals[0].at,
  })
  expect(base.ErfasstUTC).toBe(s.log.find((l) => l.action === 'booking')!.at)
  expect(base.GebuchtUTC).toBe(s.log[Number(base.Buchungsrevision) - 1].at)
  expect(tax).toMatchObject({
    Betrag: '19,00',
    Steuerbetrag: '19,00',
    Steuerkonto: '1406',
    BelegID: base.BelegID,
    SteuerVon: base.BuchungID,
    VorgangID: base.VorgangID,
    Steuersatz: '19',
    ErfasstVon: 'Eva',
    GebuchtVon: 'Lena',
  })
  expect(csv(files, 'Bank')).toMatchObject([
    { Betrag: '119,00', BuchungID: base.BuchungID, ImportUTC: s.log[1].at },
  ])
  expect(csv(files, 'Zahlungen')).toMatchObject([{ Betrag: '119,00', BuchungID: base.BuchungID }])
  expect(csv(files, 'Belege')).toHaveLength(1)
  expect(
    csv(files, 'Aenderungen')
      .filter((x) => x.Bereich === 'Rechnung')
      .map((x) => JSON.parse(x.Nachher).paidBy)
  ).toEqual([undefined, base.BuchungID])
  expect(
    Object.values(files)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toContain('PRIVAT-')
})
it('unterscheidet Belegnummer und Belegdatum von Buchungstag, Belegdatei und Zuordnung im Vorjahr', async () => {
  const start = empty('A GmbH', 2024)
  const payload = {
    ...payment,
    receiptDate: '2023-12-29',
    receiptReference: 'AX-0005/23',
    taxRate: 19 as const,
  }
  const current = approve(run(start, { type: 'booking', payload }))
  expect(current.entries).toHaveLength(2)
  expect(auditSelection(current).missing).toHaveLength(1)
  const saved = run(current, seal)
  const rows = fileView(saved).abschluesse[0].buchungen as Record<string, unknown>[]
  expect(rows).toHaveLength(2)
  for (const row of rows)
    expect(row).toMatchObject({
      belegdatum: payload.receiptDate,
      belegreferenz: payload.receiptReference,
      datum: payload.date,
    })
  const proof = evidence(saved, saved.seals[0])
  const modified = structuredClone(saved)
  for (const e of modified.entries) e.receiptDate = '2024-01-03'
  expect(digest(modified, modified.seals[0])).not.toEqual(saved.seals[0].hash)
  expect(matchesProof(saved, proof)).toBe(true)
  const files = unzipSync(await auditZip(saved))
  for (const r of csv(files, 'Journal'))
    expect(r).toMatchObject({
      Belegdatum: payload.receiptDate,
      Belegreferenz: payload.receiptReference,
      Datum: payload.date,
      Buchungsperiode: '2024-01',
      BelegID: '',
      Erfassungsrevision: '1',
      Buchungsrevision: '2',
    })
  expect(() =>
    run(start, { type: 'booking', payload: { ...payload, receiptDate: '2024-02-31' } })
  ).toThrow()
})
it('prüft Bankbezüge auch in historischen Ständen und erlaubt Neuzuordnung erst nach Storno', async () => {
  const s = pay(statement())
  for (const mutate of [
    (x: State) => x.bank.push({ ...x.bank[0] }),
    (x: State) => (x.bank[0].entry = x.entries[1].id),
    (x: State) => (x.bank[1].entry = x.entries[0].id),
    (x: State) => x.bank[0].cents++,
    (x: State) => delete x.bank[0].entry,
    (x: State) => x.bank.shift(),
  ]) {
    const copy = olderSnapshot(s)
    mutate(copy)
    expect(schema.safeParse(copy).success).toBe(false)
  }
  const corrected = run(s, {
    type: 'reverseEntry',
    id: s.entries[0].id,
    date,
    reason: 'Falsche Zuordnung',
  })
  expect(corrected.bank[0].entry).toBeUndefined()
  const reposted = run(pay(corrected), seal)
  expect(reposted.bank[0].entry).toBe(reposted.entries[4].id)
  const journal = csv(unzipSync(await auditZip(reposted)), 'Journal')
  expect(journal[3]).toMatchObject({
    StornoVon: journal[1].BuchungID,
    SteuerVon: journal[2].BuchungID,
    VorgangID: journal[2].VorgangID,
  })
  expect(journal.filter((x) => x.UmsatzID)).toHaveLength(1)
})
it('erhält ältere Nachweisformate beim Fortschreiben und prüft nachträgliche Belege separat', () => {
  let s = post(empty('A GmbH', 2024), payment)
  s = run(s, seal)
  const before = fileView(s).abschluesse[0].buchungen as Record<string, unknown>[]
  const proof = evidence(s, s.seals[0])
  const n = run(s, { type: 'document', payload: doc })
  const linked = run(n, { type: 'link', id: n.entries[0].id, document: n.documents[0].id })
  const after = fileView(linked).abschluesse[0].buchungen as Record<string, unknown>[]
  expect(after[0].hash).toBe(before[0].hash)
  expect(after[0].beleg).toMatchObject({ sha256: doc.hash })
  expect(legacy.audit.pruefe(after)).toMatchObject({ ok: true })
  expect(matchesProof(linked, proof)).toBe(true)
  const old = structuredClone(s)
  old.seals[0].format = 4
  const historical = olderSnapshot(old)
  historical.sealHead = historical.seals[0].hash = digest(historical, historical.seals[0])
  const previous = evidence(historical, historical.seals[0])
  expect(previous).not.toHaveProperty('bankSHA256')
  const feb = post(schema.parse(historical), { ...payment, date: '2024-02-01' })
  const saved = run(feb, { ...seal, month: 2 })
  expect(saved.seals[1].previous).toBe(historical.sealHead)
  expect(matchesProof(saved, previous)).toBe(true)
})
const row = {
  id: 'B-ER-123-0',
  datum: date,
  text: 'Betrieb',
  betrag: 100,
  soll: '6815',
  haben: '3300',
  eRechnungHash: doc.hash,
  belegnummer: '0010',
  belegposition: '007',
}
function save(s: State, rows: Record<string, unknown>[], props: Record<string, unknown> = {}) {
  return run(s, {
    type: 'yearFile',
    op: 'save',
    mandant: 'standard',
    closing: { ...fileView(s).abschluesse[0], ...props, buchungen: rows },
  })
}
it('erkennt falsche Originale und mehrfach wiederverwendete Zuordnungen auch bei späterer Ablage', async () => {
  let s = save(empty('A GmbH', 2024), [row, { ...row, id: 'B-ER-123-1', soll: '1406', betrag: 19 }])
  s = run(s, { type: 'document', payload: { ...doc, ...receiptBytes('falsch') } })
  expect(() => run(s, { type: 'link', id: s.entries[0].id, document: s.documents[0].id })).toThrow(
    /Prüfwert/
  )
  expect(auditSelection(s).missing).toHaveLength(2)
  const conflict = olderSnapshot(s)
  conflict.entries[0].document = conflict.documents[0].id
  await expect(auditZip(conflict)).rejects.toThrow(/Prüfwert/)
  const added = run(s, { type: 'document', payload: doc })
  const files = unzipSync(await auditZip(added))
  const [base, tax] = csv(files, 'Journal')
  expect(tax.VorgangID).toBe(base.VorgangID)
  expect(tax.BelegID).toBe(added.documents[1].id)
  expect(csv(files, 'Belege')).toHaveLength(1)
})
it('erhält Importnachweise über 200 Vorgänge hinweg und gibt nur den verbundenen Abschluss aus', async () => {
  const imports = Array.from({ length: 201 }, (_, i) => ({
    format: 'E-Rechnung',
    zeit: new Date(1000 + i).toISOString(),
    dateiname: i + '.xml',
    dateiHash: doc.hash,
  }))
  const s = save(empty('A GmbH', 2024), [row], { importLog: imports })
  expect(() => save(s, [row], { importLog: imports.slice(0, 200) })).toThrow(/Importprotokoll/)
  const second = run(s, { type: 'yearFile', op: 'create', mandant: 'b', name: 'PRIVAT-GmbH' })
  const separate = run(second, {
    type: 'yearFile',
    op: 'company',
    mandant: 'b',
    firm: { name: 'PRIVAT-GmbH', steuernummer: 'PRIVAT-STEUER' },
  })
  const zip = unzipSync(await auditZip(separate))
  expect(csv(zip, 'Importe')).toHaveLength(201)
  expect(
    Object.values(zip)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toContain('PRIVAT-')
})
it('erhält Änderungen vor der Festschreibung, sperrt Rückdatierung und schützt die Steuerbasis', async () => {
  const s = save(empty('A GmbH', 2024), [row])
  const edited = save(s, [{ ...row, text: 'Ergänzt', betrag: 123 }])
  const removed = save(edited, [])
  const zip = unzipSync(await auditZip(removed))
  const rows = csv(zip, 'Aenderungen').filter((x) => x.Bereich === 'Buchung')
  expect(rows).toHaveLength(3)
  expect(JSON.parse(rows[1].Vorher).cents).toBe(10000)
  expect(JSON.parse(rows[1].Nachher).cents).toBe(12300)
  expect(rows[2].Nachher).toBe('')
  const reversal = {
    ...row,
    id: 'Storno',
    soll: row.haben,
    haben: row.soll,
    stornoVon: row.id,
    datum: '2024-01-01',
  }
  expect(() => save(s, [{ ...row, storniert: true }, reversal])).toThrow(/Storno/)
  const b = {
    ...row,
    fest: true,
    festAm: date,
    euNetto: 100,
    leistungsdatum: date,
    afaQuelle: 'afa:2024',
    beleg: { sha256: doc.hash, name: 'Beleg.pdf' },
  }
  legacy.audit.fortschreiben([b])
  expect(legacy.audit.pruefe([b])).toMatchObject({ ok: true, anzahl: 1 })
  for (const change of [
    { euNetto: 101 },
    { leistungsdatum: '2024-01-02' },
    { belegdatum: '2024-01-03' },
    { afaQuelle: 'x' },
    { eRechnungHash: '' },
    { fest: false },
    { beleg: { ...b.beleg, name: 'Anders' } },
  ])
    expect(legacy.audit.pruefe([{ ...b, ...change }]).ok).toBe(false)
})
it('lässt einen späteren Anlagenabgang zu und schützt die bereits gebuchte AfA-Grundlage', () => {
  const action = { type: 'yearFile', op: 'company', mandant: 'standard' } as const
  const asset = { id: 'anlage', name: 'Gerät', anschaffungsdatum: date, kosten: 1200 }
  const company = (s: State, a: Record<string, unknown>) =>
    run(s, { ...action, firm: { ...fileView(s).unternehmen[0], anlagen: [a] } })
  const s = save(company(empty('A GmbH', 2024), asset), [{ ...row, afaQuelle: 'anlage:2024' }])
  expect(() => company(s, { ...asset, kosten: 1300 })).toThrow(/Anlage/)
  expect(() => company(s, { ...asset, abgangDatum: '2024-06-01', abgangErloes: 100 })).toThrow(/Anlage/)
  const later = company(s, { ...asset, abgangDatum: '2025-01-01', abgangErloes: 100 })
  expect(later.log.at(-1)?.changes).toContainEqual(
    expect.objectContaining({ area: 'Anlagenverzeichnis' })
  )
})
it('verwirft verwaiste Schlüssel und unterscheidet geschützten Formeltext von echten Apostrophen', () => {
  const files = {}
  const broken = dataSet(empty('A GmbH', 2024), files)
  broken.table('Quelle', 'Verweis', 'BuchungID Text', [['fehlt', 'Bezug']])
  expect(() => broken.finish()).toThrow(/Tabellenbezug/)
  const data = dataSet(empty('A GmbH', 2024), files)
  data.table('Text', 'Text', 'Typ Wert', [
    ['A', '=1'],
    ['B', "'=1"],
  ])
  data.finish()
  expect(csv(files, 'Text').map((x) => x.Wert)).toEqual(["'=1", "''=1"])
})
it('bildet gespeicherte Belegpositionen, Stornos und Hashes im Jahresaktenexport ab', () => {
  const gdpdu = createRequire(import.meta.url)('../packages/fachlogik/gdpdu.js')
  const { csv: body, indexXml } = gdpdu.erzeuge(
    { gjVon: '2024-01-01', gjBis: '2024-12-31', buchungen: [row] },
    {},
    { receiptNumber: true, receiptPosition: true, extended: true }
  )
  const columns = [...indexXml.matchAll(/<VariableColumn>\s*<Name>([^<]+)/g)].map((x) => x[1])
  const parsed = parse(body, { columns, delimiter: ';' }) as Record<string, string>[]
  expect(parsed[0]).toMatchObject({
    BuchungID: row.id,
    Belegnummer: '0010',
    Belegposition: '007',
    ERechnungSHA256: doc.hash,
    StornoVon: '',
  })
  expect(createHash('sha256').update(Buffer.from(doc.base64, 'base64')).digest('hex')).toBe(
    parsed[0].ERechnungSHA256
  )
})
it('gleicht Bestellungen mit dem Lieferanten, Lager und ersetzten Zählungen ab', async () => {
  const start = empty('A GmbH', 2024)
  const article = 'rohr'
  start.contacts.push(
    { id: 'shop', kind: 'Lieferant', name: 'Rohr AG', email: '', phone: '', notes: 'PRIVAT-NOTIZ' },
    { id: 'other', kind: 'Kunde', name: 'PRIVAT-KUNDE', email: '', phone: '', notes: '' }
  )
  start.articles.push({
    id: article,
    kind: 'Artikel',
    name: 'Rohr',
    sku: 'A-1',
    text: 'Stahlrohr',
    measure: 'MTR',
    unitCents: 1500,
    quantity: 1,
    rate: 19,
  })
  const ordered = run(start, {
    type: 'purchase',
    payload: { number: 'B1', supplier: 'shop', date, items: [{ article, units: 10000, price: 825 }] },
  })
  const delivered = run(ordered, {
    type: 'receivePurchase',
    id: ordered.business!.orders![0].id,
    items: [{ article, units: 2250 }],
    reference: 'S1',
    date,
  })
  const counted = run(delivered, {
    type: 'countStock',
    date,
    items: [{ article, units: 2000, expected: 2250 }],
    reason: 'Inventur',
  })
  const final = run(counted, {
    type: 'countStock',
    date,
    items: [{ article, units: 2100, expected: 2000 }],
    reason: 'Zahlendreher',
    correction: counted.business!.moves.at(-1)!.id,
  })
  const files = unzipSync(await auditZip(final))
  expect(csv(files, 'Bestellpositionen')).toMatchObject([
    { Geliefert: '2,25', Offen: '7,75', Einzelpreis: '8,25' },
  ])
  expect(csv(files, 'Inventurverlauf')).toMatchObject([
    { Gezaehlt: '2', BewegungID: csv(files, 'Lagerbewegungen')[1].BewegungID },
  ])
  expect(csv(files, 'Geschaeftspartner')).toMatchObject([{ KontaktID: 'shop' }])
  expect(
    Object.values(files)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toContain('PRIVAT-')
})
it('hält gemeldete Voranmeldungen und die Werte vor einer Berichtigung lesbar', async () => {
  const booking = { date: '2026-03-04', debit: '1800', credit: '4400', cents: 10000, text: 'Lieferung' }
  const tax = { ...booking, credit: '3806', cents: 1900 }
  const action = { type: 'fileVat', period: '2026-03', date: '2026-04-04', confirm: true } as const
  const filed = run(post(empty('U GmbH', 2026), booking, tax), action)
  const amended = run(
    post(filed, { ...booking, text: 'Zweite Lieferung' }, { ...tax, text: 'Weitere Umsatzsteuer' }),
    action
  )
  const files = unzipSync(await auditZip(amended))
  expect(csv(files, 'Meldungen')).toMatchObject([
    { Zeitraum: '2026-03', Berichtigung: 'nein' },
    { Zeitraum: '2026-03', Berichtigung: 'ja' },
  ])
  expect(csv(files, 'Voranmeldungen').filter((x) => x.Kennzahl === '83')).toMatchObject([
    { Betrag: '19,00', Berichtigung: 'nein' },
    { Betrag: '38,00', Berichtigung: 'ja' },
  ])
  expect(csv(files, 'Aenderungen').filter((x) => x.Bereich === 'UStVA')).toHaveLength(2)
})
it('trennt den Buchungswert der Kz 83 vom später erfassten Übermittlungsbetrag im Prüfexport', async () => {
  const net = { date: '2026-03-02', debit: '1800', credit: '4400', cents: 10099, text: 'Lieferung' }
  const tax = { ...net, credit: '3806', cents: 1919 }
  const first = {
    type: 'fileVat',
    period: '2026-03',
    date: '2026-04-04',
    confirm: true,
    reported83: 1900,
  } as const
  const initial = run(post(empty('U GmbH', 2026), net, tax), first)
  const corrected = run(initial, { ...first, date: '2026-04-05', reported83: 0 })
  const files = unzipSync(await auditZip(schema.parse(JSON.parse(JSON.stringify(corrected)))))
  expect(csv(files, 'Meldungen')).toMatchObject([
    { ErfassteKz83: '19,00', Berichtigung: 'nein' },
    { ErfassteKz83: '0,00', Berichtigung: 'ja' },
  ])
  expect(csv(files, 'Voranmeldungen').filter((x) => x.Kennzahl === '83')).toMatchObject([
    { Betrag: '19,19' },
    { Betrag: '19,19' },
  ])
})
it('trennt eine fremde Firma auch bei der allerersten Jahresaktenaktion vor und nach Festschreibung', async () => {
  const base = post(empty('A GmbH', 2024), payment)
  const other = run(base, {
    type: 'yearFile',
    op: 'create',
    mandant: 'PRIVAT_GmbH',
    name: 'PRIVAT GmbH',
  })
  for (const s of [other, run(other, seal)]) {
    const files = unzipSync(await auditZip(s))
    expect(
      Object.values(files)
        .map((b) => strFromU8(b))
        .join('')
    ).not.toContain('PRIVAT')
    expect(csv(files, 'Protokoll').map((x) => Number(x.Revision))).not.toContain(other.revision)
  }
})
it('erhält manuelle Zwischenstände und gelöschte Entwürfe im getrennten Abschlussverlauf', async () => {
  const firm = 'standard'
  let state = empty('A GmbH', 2024)
  const revise = (n: number) => {
    const c = fileView(state).abschluesse[0]
    return run(state, {
      type: 'yearFile',
      op: 'save',
      mandant: firm,
      closing: {
        ...c,
        erfassungsmodus: 'DIREKT',
        werte: { aktiva: { bank: n }, passiva: { gezeichnet: n }, guv: {} },
        kapital: { gezeichnet: n },
        steuer: { hebesatz: n / 10 },
        anhang: { methoden: 'SENSIBEL ' + n },
      },
    })
  }
  for (const n of [2000, 2500, 3000]) state = revise(n)
  const changed = closingHistory(schema.parse(JSON.parse(JSON.stringify(state))), firm).filter(
    (x) => x.area === 'Abschlussdaten'
  )
  expect(changed).toHaveLength(3)
  expect(changed[2]).toMatchObject({
    by: owner.name,
    role: owner.role,
    revision: 3,
    before: {
      kapital: { gezeichnet: 2500 },
      werte: { aktiva: { bank: 2500 } },
      steuer: { hebesatz: 250 },
      anhang: { methoden: 'SENSIBEL 2500' },
    },
    after: { kapital: { gezeichnet: 3000 } },
  })
  expect(closingHistory(state, 'zweite')).toHaveLength(0)
  const other = {
    ...fileView(state).abschluesse[0],
    id: 'Entwurf',
    anhang: { methoden: 'SENSIBEL entfernt' },
  }
  state = run(state, { type: 'yearFile', op: 'save', mandant: firm, closing: other })
  state = run(state, { type: 'yearFile', op: 'remove', mandant: firm, closing: other })
  const removed = closingHistory(state, firm)
    .filter((x) => x.area === 'Abschlussdaten' && x.closing === 'Entwurf')
    .at(-1)
  expect(removed?.before?.anhang).toEqual({ methoden: 'SENSIBEL entfernt' })
  expect(removed?.after).toBeUndefined()
  const files = unzipSync(await auditZip(state))
  expect(
    Object.values(files)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toContain('SENSIBEL')
})
it('erhält Steuerüberleitungen und DATEV-Exportstände im getrennten Abschlussverlauf', async () => {
  const firm = 'standard'
  let state = post(empty('A GmbH', 2024), payment)
  const revise = (amount: string, version: string) => {
    const closing = fileView(state).abschluesse[0]
    return run(state, {
      type: 'yearFile',
      op: 'save',
      mandant: firm,
      closing: {
        ...closing,
        ebilanz: {
          basis: 'HGBM',
          business: 'Nur im Abschluss',
          changes: 'P.B.3;gkv.8;' + amount + ';6310',
        },
        letzterDatevExport: { hash: version, anzahl: 1 },
      },
    })
  }
  state = revise('-150,00', 'Stapel A')
  state = run(state, seal)
  const proof = evidence(state, state.seals[0])
  state = revise('-180,00', 'Stapel A')
  state = revise('-180,00', 'Stapel B')
  state = schema.parse(JSON.parse(JSON.stringify(revise('-90,00', 'Stapel B'))))
  const updates = closingHistory(state, firm).filter((x) => x.area === 'Abschlussdaten')
  expect(updates).toHaveLength(4)
  expect(updates[1]).toMatchObject({
    before: { ebilanz: { changes: 'P.B.3;gkv.8;-150,00;6310' } },
    after: { ebilanz: { changes: 'P.B.3;gkv.8;-180,00;6310' } },
  })
  expect(updates[2]).toMatchObject({
    before: { letzterDatevExport: { hash: 'Stapel A' } },
    after: { letzterDatevExport: { hash: 'Stapel B' } },
  })
  expect(updates[3].after?.ebilanz).toMatchObject({ changes: 'P.B.3;gkv.8;-90,00;6310' })
  expect(closingHistory(state, 'fremd')).toHaveLength(0)
  expect(matchesProof(state, proof)).toBe(true)
  const files = unzipSync(await auditZip(state))
  expect(
    Object.values(files)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toContain('Nur im Abschluss')
})
it('dokumentiert veränderte Absender- und Steuerdaten getrennt von Zahlungs- und Kontaktangaben', async () => {
  const paper = {
    address: { street: 'Nur alter Absender 12', zip: '12345', city: 'Berlin' },
    tax: '123',
    register: 'HRB 1',
    email: 'privat@example.org',
    phone: '040 11111',
    iban: 'DE89370400440532013000',
    footer: 'Vertraulicher Footer',
    accent: '#00695c',
  }
  let s = run(post(empty('A GmbH', 2024), payment), { type: 'stationery', payload: paper })
  s = run(s, {
    type: 'stationery',
    payload: { ...paper, tax: '456', address: { ...paper.address, street: 'Neuer Absender 7' } },
  })
  const stamp = s.log.at(-1)?.changes
  expect(stamp).toMatchObject([
    {
      area: 'Einstellungen',
      id: 'Briefpapier',
      before: { tax: '123', address: paper.address },
      after: { tax: '456', address: { street: 'Neuer Absender 7' } },
    },
  ])
  for (const field of [paper.email, paper.phone, paper.iban, paper.footer])
    expect(JSON.stringify(stamp)).not.toContain(field)
  for (const suffix of ['00001', '00002'])
    s = run(s, {
      type: 'yearFile',
      op: 'company',
      mandant: 'standard',
      firm: { ...fileView(s).unternehmen[0], wirtschaftsidnr: 'DE123456789-' + suffix },
    })
  expect(s.log.at(-1)?.changes).toMatchObject([
    {
      area: 'Stammdaten',
      before: { wirtschaftsidnr: 'DE123456789-00001' },
      after: { wirtschaftsidnr: 'DE123456789-00002' },
    },
  ])
  const files = unzipSync(await auditZip(s))
  expect(strFromU8(files['Aenderungen.csv'])).not.toContain('Nur alter Absender')
})
it('sperrt erst ab dem Monat der Gründung und erhält frühere Sperren bis zur Wiederöffnung', async () => {
  const { monthStatus } = await import('../packages/accounting/closing.ts')
  const s = empty('Gründung', 2024)
  s.original = { firm: {}, closing: { gjVon: '2024-07-12' } }
  const booked = post(s, { ...payment, date: '2024-07-12' })
  expect(monthStatus(booked, 6)).toMatchObject({ inYear: false, canClose: false })
  expect(() => run(booked, { type: 'closeMonth', month: 6 })).toThrow()
  expect(monthStatus(booked, 7)).toMatchObject({ inYear: true, canClose: true })
  const old = olderSnapshot(booked)
  old.closed.push(1)
  const months = async (s: State) => csv(unzipSync(await auditZip(s)), 'Monatsstatus')
  expect((await months(old))[0]).toMatchObject({ Monat: '2024-01', VorlaeufigGesperrt: 'ja' })
  const open = run(old, { type: 'reopenMonth', month: 1 })
  expect(await months(open)).toHaveLength(6)
  const closed = run(open, { type: 'closeMonth', month: 7 })
  expect((await months(closed))[0]).toMatchObject({ Monat: '2024-07', VorlaeufigGesperrt: 'ja' })
})
it('beachtet den Beginn des Rumpfjahres für Lager, Fahrten und gemeldete Steuerzeiträume', async () => {
  const { periods } = await import('../packages/tax/ustva.ts')
  const s = empty('Gründung', 2026)
  s.original = { firm: {}, closing: { gjVon: '2026-07-01' } }
  const article = 'rohr'
  s.articles.push({
    id: article,
    kind: 'Artikel',
    name: 'Rohr',
    sku: 'A-1',
    text: 'Stahlrohr',
    measure: 'MTR',
    unitCents: 1500,
    quantity: 1,
    rate: 19,
  })
  const drive = {
    vehicle: 'A',
    date: '2026-06-30',
    driver: 'Eva',
    from: 'Ort',
    to: 'Ziel',
    reason: 'Lieferung',
    kind: 'Geschäftlich',
    start: 30,
    end: 40,
    rate: 30,
    hotel: 0,
    parking: 0,
    other: 0,
  } as const
  const movement = { article, date: drive.date, units: 1000, reason: 'Zugang' }
  expect(() => run(s, { type: 'drive', payload: drive })).toThrow(/Geschäftsjahr/)
  expect(() => run(s, { type: 'movement', payload: movement })).toThrow(/Geschäftsjahr/)
  expect(() =>
    run(s, { type: 'fileVat', period: '2026-06', date: '2026-07-03', confirm: true })
  ).toThrow(/Geschäftsjahres/)
  expect(periods(s)[0].from).toBe('2026-07-01')
  const next = run(s, { type: 'drive', payload: { ...drive, date: '2026-07-01' } })
  const files = unzipSync(
    await auditZip(run(next, { type: 'movement', payload: { ...movement, date: '2026-07-01' } }))
  )
  expect(strFromU8(files['index.xml'])).toContain('<From>2026-07-01</From>')
})
it.each(['clear', 'remove'] as const)(
  'erhält den Importnachweis gelöschter Entwürfe der Jahresakte · %s',
  async (op) => {
    const { archiveWorkspace } = await import('../packages/accounting/year-files.ts')
    const book = fileView(empty('A GmbH', 2024))
    const c = {
      ...book.abschluesse[0],
      loeschenAktiv: true,
      buchungen: [row],
      importLog: [{ format: 'DATEV', dateiname: 'Original.csv', dateiHash: doc.hash }],
    }
    book.abschluesse[0] = c
    const s = run(archiveWorkspace(book), { type: 'yearFile', mandant: 'standard', op, closing: c })
    const [copy] = await inspect(new TextEncoder().encode(JSON.stringify(s)))
    expect(copy.log.at(-1)?.changes).toContainEqual(
      expect.objectContaining({
        area: 'Import',
        before: expect.objectContaining({ dateiname: 'Original.csv', dateiHash: doc.hash }),
      })
    )
  }
)
it('behält bei Löschung den Prüfwert im Buchungsverlauf, ohne eingebettete Dateien freizugeben', async () => {
  const first = save(empty('A GmbH', 2024), [
    {
      ...row,
      eRechnungHash: undefined,
      beleg: { name: 'Beleg.pdf', sha256: doc.hash, daten: 'PRIVAT-BELEG' },
    },
  ])
  const files = unzipSync(await auditZip(save(first, [])))
  const log = csv(files, 'Buchungsverlauf')
  expect(JSON.parse(log[1].Vorher)).toMatchObject({ belegSHA256: doc.hash, belegname: 'Beleg.pdf' })
  expect(
    Object.values(files)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toContain('PRIVAT-BELEG')
})

it('weist bei übernommenen Rückbuchungen beide Monate und die unveränderten Quellbezüge aus', async () => {
  const base = {
    id: 'a',
    text: 'Fracht',
    datum: '2024-01-03',
    soll: '6310',
    haben: '1800',
    betrag: 110,
    storniert: true,
  }
  const reversal = {
    id: 's',
    text: 'Rückbuchung',
    datum: '2024-02-03',
    soll: base.haben,
    haben: base.soll,
    stornoVon: 'a',
    betrag: 110,
  }
  const [s] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: { name: 'Beispiel GmbH' },
        abschluesse: [{ stichtag: '2024-12-31', buchungen: [base, reversal] }],
      })
    )
  )
  expect(s.entries[1].reversalOf).toBe(s.entries[0].id)
  const historic = olderSnapshot(s)
  delete historic.entries[1].reversalOf
  for (const sample of [s, historic]) {
    expect(
      cashflow(sample)
        .slice(0, 2)
        .map((m) => m.outgoing)
    ).toEqual([11000, -11000])
    expect([1, 2].map((m) => incomeReport(sample, m).expenses)).toEqual([11000, -11000])
    expect(incomeReport(sample).expenses).toBe(0)
    const files = unzipSync(await auditZip(sample))
    const [row, credit] = csv(files, 'Journal')
    expect(credit.StornoVon).toBe(row.BuchungID)
    for (const field of ['StornoVon', 'Soll', 'Haben'])
      expect(strFromU8(files['index.xml'])).toContain('<ForeignKey><Name>' + field + '</Name>')
  }
  historic.entries[1].cents++
  expect(schema.safeParse(historic).success).toBe(false)
})

it('löst den Bezug einer EU-Gegenbuchung in Kanzlei, Journal und Voranmeldung über Monatsgrenzen auf', async () => {
  const { vatReturn, elster } = await import('../packages/tax/ustva.ts')
  const { selection, advisorZip } = await import('../packages/reporting/advisor.ts')
  const { monthStatus } = await import('../packages/accounting/closing.ts')
  const { report } = await import('../packages/reporting/index.ts')
  const base = {
    id: 'B1',
    text: 'Fremdleistung',
    datum: '2026-03-05',
    soll: '1407',
    haben: '3837',
    betrag: 19,
    euNetto: 99.99,
  }
  const reversal = {
    id: 'B2',
    text: 'Korrektur',
    datum: '2026-04-04',
    soll: '3837',
    haben: '1407',
    betrag: 19,
    stornoVon: 'B1',
  }
  const [s] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: { name: 'Beispiel GmbH' },
        abschluesse: [{ stichtag: '2026-12-31', buchungen: [base, reversal] }],
      })
    )
  )
  const historic = olderSnapshot(s)
  delete historic.entries[1].reversalOf
  for (const sample of [s, historic]) {
    const before = structuredClone(sample)
    const result = vatReturn(sample, '2026-04')
    expect(result.blocked).toEqual([])
    expect(elster(result)).toContainEqual({ kz: '46', text: '-99' })
    expect(monthStatus(sample, 4).missing).toBe(0)
    expect(selection(sample, 4).missingCount).toBe(0)
    expect(report(sample, { month: 4 })[0].reversalOf).toBe(s.entries[0].id)
    const files = unzipSync(await advisorZip(sample, 4, { datev: { advisor: '12345', client: '121' } }))
    for (const name of ['Journal', 'DATEV-Zuordnung'])
      expect(strFromU8(files[name + '.csv'])).toContain(s.entries[0].id)
    expect(sample).toEqual(before)
  }
})

const access = {
  id: 'Zugang',
  datum: date,
  text: 'Büromöbel',
  soll: '0650',
  haben: '1800',
  betrag: 3600,
}
const depr = {
  id: 'AfA',
  datum: '2024-12-31',
  text: 'AfA',
  soll: '6220',
  haben: '0650',
  betrag: 1200,
  afaQuelle: 'A:2024',
}
async function equipment(booked = false, writtenOff = false) {
  const capital = {
    id: 'KAP',
    datum: date,
    text: 'Stammkapital',
    soll: '1800',
    haben: '2900',
    betrag: 25000,
  }
  const a = {
    id: 'A',
    konto: '0650',
    bezeichnung: 'Büromöbel',
    anschaffungsdatum: writtenOff ? '2022-01-03' : date,
    anschaffungskosten: 3600,
    nutzungsdauer: writtenOff ? 1 : 3,
    methode: 'linear',
  }
  const buchungen = writtenOff ? [capital] : booked ? [capital, access, depr] : [capital, access]
  const [s] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: { name: 'Beispiel GmbH', anlagen: [a] },
        abschluesse: [{ stichtag: '2024-12-31', buchungen }],
      })
    )
  )
  return s
}
it('verhindert die zweite automatische Abschreibung aus Jahresakte oder Journal in beiden Reihenfolgen', async () => {
  const { assetRegister } = await import('../packages/accounting/assets.ts')
  const { openingPlan } = await import('../packages/accounting/rollover.ts')
  const start = await equipment()
  const asset = { type: 'depreciate', id: start.assets[0].id } as const
  const files = (s: State) =>
    save(s, [...(fileView(s).abschluesse[0].buchungen as Record<string, unknown>[]), depr])
  const annual = files(start)
  expect(assetRegister(annual)[0]).toMatchObject({ canPropose: false, posted: annual.entries[2].id })
  expect(() => run(annual, asset)).toThrow(/Abschreibung/)
  expect(openingPlan(annual).issues).toEqual([])
  const pending = run(start, asset)
  expect(() => files(pending)).toThrow(/Abschreibung/)
  const posted = approve(pending)
  expect(() => files(posted)).toThrow(/Abschreibung/)
  const old = olderSnapshot(posted)
  delete old.assets[0].registerSource
  expect(() => files(old)).toThrow(/Abschreibung/)
  const zip = unzipSync(await auditZip(annual))
  expect(csv(zip, 'Anlagen')).toMatchObject([{ QuellID: 'A', AfABuchungID: annual.entries[2].id }])
  expect(csv(zip, 'Konten').find((k) => k.Konto === '6220')?.Soll).toBe('1200,00')
})
it('bewahrt den gebundenen Zugang und öffnet die Abschreibung nach dem Storno einer importierten AfA erneut', async () => {
  const { assetRegister } = await import('../packages/accounting/assets.ts')
  const { journalSource } = await import('../packages/accounting/statements.ts')
  const { openingPlan, nextYear } = await import('../packages/accounting/rollover.ts')
  const s = await equipment(true)
  const reverse = (index: number) =>
    run(s, { type: 'reverseEntry', id: s.entries[index].id, date: '2024-12-31', reason: 'Korrektur' })
  expect(() => reverse(1)).toThrow(/Anschaffung/)
  expect(incomeReport(s, 12).expenses).toBe(120000)
  const corrected = reverse(2)
  expect(incomeReport(corrected, 12).expenses).toBe(0)
  expect(journalSource(corrected).firm.nativeRegister).toMatchObject([{ regular: 0 }])
  expect(openingPlan(corrected).issues.join(' ')).toContain('offene Abschreibungen')
  expect(assetRegister(corrected)).toMatchObject([{ canPropose: true, registerSource: 'A' }])
  const fixed = approve(run(corrected, { type: 'depreciate', id: corrected.assets[0].id }))
  expect(journalSource(fixed).firm.nativeRegister).toMatchObject([{ regular: 120000 }])
  const next = nextYear(fixed, 'Eva')
  expect(next.assets).toHaveLength(1)
  expect(next.entries.find((x) => x.debit === '0650')?.cents).toBe(240000)
  expect(journalSource(next).firm.nativeRegister).toMatchObject([{ prior: 120000 }])
})
it('nimmt einen erfassten Abgang auch in der Jahresakte und beim Vortrag aus dem Bestand', async () => {
  const { nextYear } = await import('../packages/accounting/rollover.ts')
  const s = await equipment(false, true)
  const end = run(s, { type: 'disposeWrittenOff', id: s.assets[0].id, date, reason: 'Verschrottet' })
  const company = (s: State) => fileView(s).unternehmen[0].anlagen
  expect(company(end)).toMatchObject([{ abgangDatum: date }])
  expect(company(s)).toMatchObject([{ id: 'A' }])
  expect(JSON.stringify(company(s))).not.toContain('abgangDatum')
  const next = nextYear(end, 'Eva')
  expect(next.assets).toEqual([])
  expect(company(next)).toMatchObject([{ abgangDatum: date }])
  expect(unzipSync(await auditZip(next))['Anlagen.csv']).toBeUndefined()
})

it('übernimmt passgenau nachgereichte Originale und Steuerbezüge ebenso in das Kanzleipaket', async () => {
  const { selection, advisorZip } = await import('../packages/reporting/advisor.ts')
  const book = {
    id: 'a',
    text: 'Fracht',
    datum: date,
    soll: '6310',
    haben: '1800',
    betrag: 110,
    beleg: { name: 'Beleg.pdf', sha256: doc.hash },
  }
  const [s] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: { name: 'Beispiel GmbH' },
        abschluesse: [{ stichtag: '2024-12-31', buchungen: [book] }],
      })
    )
  )
  const wrong = run(s, { type: 'document', payload: { ...doc, ...receiptBytes('falsch') } })
  expect(selection(wrong, 1).missingCount).toBe(1)
  expect(selection(wrong, 1).documents.size).toBe(0)
  const correct = run(wrong, { type: 'document', payload: doc })
  for (const sample of [correct, pay(statement())]) {
    const result = selection(sample, 1)
    expect(result.missingCount).toBe(0)
    expect(result.documents.size).toBe(1)
    const files = unzipSync(
      await advisorZip(sample, 1, { attachments: true, datev: { advisor: '1234', client: '3' } })
    )
    const docID = sample.documents.find((d) => d.hash === doc.hash)!.id
    expect(createHash('sha256').update(files['Belege/1.pdf']).digest('hex')).toBe(doc.hash)
    expect(unzipSync(await advisorZip(sample, 1))['Belege/1.pdf']).toBeUndefined()
    for (const table of ['Journal', 'DATEV-Zuordnung']) {
      const rows = csv(files, table)
      expect(rows.every((r) => r['Beleg-ID'] === docID)).toBe(true)
      if (rows.length === 2) expect(rows[1]['Steuer von']).toBe(sample.entries[0].id)
    }
  }
})

it('hält selbst im frischen Arbeitsbereich die Anlage der Jahresakte aus der zweiten AfA-Automatik heraus', async () => {
  const { acquisitions } = await import('../packages/accounting/assets.ts')
  const { journalSource } = await import('../packages/accounting/statements.ts')
  const { openingPlan, nextYear } = await import('../packages/accounting/rollover.ts')
  const asset = {
    id: 'A',
    konto: '0650',
    bezeichnung: 'Büromöbel',
    anschaffungsdatum: date,
    anschaffungskosten: 3600,
    nutzungsdauer: 3,
    methode: 'linear',
  }
  const start = empty('A GmbH', 2024)
  const a = run(start, {
    type: 'yearFile',
    op: 'company',
    mandant: 'standard',
    firm: { ...fileView(start).unternehmen[0], anlagen: [asset] },
  })
  const capital = {
    id: 'KAP',
    datum: date,
    text: 'Stammkapital',
    soll: '1800',
    haben: '2900',
    betrag: 25000,
  }
  const pending = save(a, [capital, access])
  const s = save(pending, [capital, access, depr])
  for (const sample of [pending, s]) {
    expect(acquisitions(sample)).toEqual([])
    expect(() =>
      run(sample, {
        type: 'asset',
        payload: { entry: sample.entries[1].id, name: asset.bezeichnung, life: 36 },
      })
    ).toThrow(/zugeordnet/)
  }
  expect(() => save(s, [capital, access, depr, { ...depr, id: 'Doppel' }])).toThrow(/Abschreibung/)
  expect(() =>
    run(s, { type: 'reverseEntry', id: s.entries[1].id, date: '2024-12-31', reason: 'Korrektur' })
  ).toThrow(/Anschaffung/)
  expect(openingPlan(s).assets).toBe(1)
  expect(incomeReport(s, 12).expenses).toBe(120000)
  expect(journalSource(s).firm.nativeRegister).toMatchObject([{ regular: 120000 }])
  expect(csv(unzipSync(await auditZip(s)), 'Anlagen')).toMatchObject([
    { ZugangID: s.entries[1].id, AfABuchungID: s.entries[2].id },
  ])
  expect(openingPlan(nextYear(s, 'Eva')).assets).toBe(1)
})

it('exportiert die tatsächlichen Jahresgrenzen und Gruppenbeträge, bricht bei unlesbaren Werten ab', () => {
  const gdpdu = createRequire(import.meta.url)('../packages/fachlogik/gdpdu.js')
  const fixture = (betrag: unknown, datum = date, gjVon?: string) =>
    gdpdu.erzeuge(
      {
        gjVon,
        stichtag: '2024-12-31',
        buchungen: [{ ...row, datum, betrag, steuerbetrag: '1.234,56' }],
      },
      {},
      { extended: true }
    )
  const result = fixture('1.234,56')
  expect(result.indexXml).toContain('<From>2024-01-01</From><To>2024-12-31</To>')
  expect(result.csv.split(';')[3]).toBe('1234,56')
  expect(result.csv).toBe(fixture(1234.56).csv)
  expect(fixture('1.234').csv.split(';')[3]).toBe('1234,00')
  expect(fixture('1234.56').csv).toBe(result.csv)
  for (const amount of [
    undefined,
    null,
    '',
    'nicht lesbar',
    '250E3',
    '4 EUR',
    '2,377',
    NaN,
    Infinity,
    1.005,
  ])
    expect(() => fixture(amount)).toThrow(/Betrag/)
  for (const day of ['2024-02-31', '2023-12-31', '2025-01-01'])
    expect(() => fixture(25, day)).toThrow(/Datum|Zeitraum/)
  expect(() => fixture(25, date, '2024-06-01')).toThrow(/Zeitraum/)
})
it('bietet ein bereits über Originalbytes gebundenes Dokument keinem anderen Vorgang zum Abgleich an', async () => {
  const { documentMatches, catalog } = await import('../packages/documents/suggestions.ts')
  const invoice = { ...doc, text: 'Rechnungsnummer LI-2468\n03.01.2024\nGesamtbetrag: 119,00 EUR' }
  const s = save(empty('A GmbH', 2024), [
    { ...row, text: 'Eingangsrechnung LI-2468' },
    { ...row, id: 'B-ER-123-1', soll: '1406', betrag: 19, text: 'Eingangsrechnung LI-2468' },
    {
      id: 'andere',
      text: 'Fremder Vorgang ZZ-4812',
      datum: date,
      soll: '6815',
      haben: '1800',
      betrag: 119,
    },
  ])
  const withFile = run(s, { type: 'document', payload: invoice })
  const id = withFile.documents[0].id
  expect(documentMatches(withFile).proofs).toEqual([])
  const { report, dashboard } = await import('../packages/reporting/index.ts')
  const { monthStatus } = await import('../packages/accounting/closing.ts')
  expect(report(withFile).map((e) => e.document)).toEqual([id, id, undefined])
  expect(dashboard(withFile).missing).toBe(1)
  expect(monthStatus(withFile, 1).missing).toBe(1)
  expect(documentMatches(s, withFile.documents[0]).taken.has(id)).toBe(true)
  expect(catalog(withFile)[0]).toMatchObject({
    state: 'Zugeordnet',
    entries: [{ id: s.entries[0].id }, { id: s.entries[1].id }],
  })
  expect(() =>
    run(withFile, { type: 'linkProofs', rows: [{ entry: s.entries[2].id, document: id }] })
  ).toThrow(/eindeutig/)
})

it('liest gespeicherte deutsche Journalbeträge in allen Auswertungen ohne Änderung des Originals', async () => {
  const { openV2 } = await import('../packages/database/v2.ts')
  const { archiveWorkspace } = await import('../packages/accounting/year-files.ts')
  const module = createRequire(import.meta.url)
  const exported = module('../packages/fachlogik/journalexport.js')
  const tax = module('../packages/fachlogik/ustva.js')
  const raw = (betrag: unknown) => {
    const book = fileView(empty('U GmbH', 2024))
    book.abschluesse[0].buchungen = [
      { id: 'D1', datum: date, text: 'Umsatz', soll: '1800', haben: '4400', betrag },
    ]
    return new TextEncoder().encode(JSON.stringify(book))
  }
  for (const amount of [1234.56, '1234.56', '1.234,56']) {
    const book = await openV2(raw(amount))
    const state = archiveWorkspace(book)
    const closing = fileView(state).abschluesse[0]
    expect(exported.csv(closing)).toContain('1234,56')
    expect(JSON.parse(exported.json(closing)).buchungen[0].betrag).toBe(1234.56)
    expect(tax.berechne(closing.buchungen, '2024-01-01', '2024-12-31').kz81).toBe(1234.56)
    expect(closing.buchungen).toMatchObject([{ betrag: amount }])
    const [journal] = await inspect(raw(amount))
    expect(journal.entries[0].cents).toBe(123456)
    expect(journal.original?.closing.buchungen).toMatchObject([{ betrag: amount }])
  }
  await expect(openV2(raw('1.234,5x'))).rejects.toThrow(/Betrag/)
})

it('typisiert auch importierte EU-Nettowerte und Steuerbeträge numerisch und centgenau', async () => {
  for (const [net, vat] of [
    [1234.56, 234.57],
    ['1.234,56', '234,57'],
  ]) {
    const b = {
      id: 'EU',
      soll: '1407',
      haben: '3837',
      datum: date,
      text: 'ER',
      betrag: vat,
      euNetto: net,
      steuerbetrag: vat,
    }
    const [s] = await inspect(
      new TextEncoder().encode(
        JSON.stringify({
          unternehmen: { name: 'Beispiel GmbH' },
          abschluesse: [{ stichtag: '2024-12-31', buchungen: [b] }],
        })
      )
    )
    const files = unzipSync(await auditZip(s))
    expect(csv(files, 'Journal')).toMatchObject([
      { Betrag: '234,57', EUNetto: '1234,56', Steuerbetrag: '234,57' },
    ])
    expect(strFromU8(files['index.xml'])).toContain(
      '<Name>EUNetto</Name><Numeric><Accuracy>2</Accuracy></Numeric>'
    )
  }
})

it('übernimmt gruppierte Beträge mit Vorzeichen in Salden und Steuerbeträge gleich', () => {
  const module = createRequire(import.meta.url)
  const accounts = module('../packages/fachlogik/kontenabschluss.js')
  const tax = module('../packages/fachlogik/ustva.js')
  for (const amount of ['1.234', '+1.234', '+1.234,00', '1234.00', 1234]) {
    const b = { id: 'D1', datum: date, text: 'Umsatz', soll: '1800', haben: '4400', betrag: amount }
    expect(legacy.calc.num(amount)).toBe(1234)
    expect(legacy.calc.buchungsbetrag(amount)).toBe(1234)
    expect(tax.berechne([b], '2024-01-01', '2024-12-31').kz81).toBe(1234)
    expect(accounts.uebernehmen({ buchungen: [b] }).guv['gkv.1']).toBe(1234)
  }
})

it('sortiert deutsch formatierte Journalbeträge numerisch mit unveränderten Zeilenindizes', () => {
  const journal = createRequire(import.meta.url)('../packages/fachlogik/journal.js')
  const rows = ['20,00', '1.234,56', 99].map((betrag) => ({ betrag }))
  expect(journal.filter(rows, { sortierung: 'betrag' })).toEqual([1, 2, 0])
})

it('zeigt den Zwischenstand eines erst im Folgemonat stornierten Aufwands', () => {
  const journal = createRequire(import.meta.url)('../packages/fachlogik/journal.js')
  const closing = {
    gjVon: date,
    gjBis: '2024-04-30',
    buchungen: [
      { datum: date, soll: '1800', haben: '9000', betrag: '1.000' },
      { datum: '2024-03-08', soll: '6310', haben: '1800', betrag: '300,00', id: 'A', storniert: true },
      { datum: '2024-04-04', soll: '1800', haben: '6310', betrag: 300, stornoVon: 'A' },
    ],
  }
  expect(journal.monatsTrend(closing)).toMatchObject({
    '1800': [1000, 1000, 700, 1000],
    '6310': [0, 0, 300, 0],
  })
})

it('verknüpft den stornierten Steueranteil im eigenen Monat auch im Kanzleipaket', async () => {
  const { advisorZip } = await import('../packages/reporting/advisor.ts')
  const first = approve(run(empty('Büro', 2024), { type: 'booking', payload: payment }))
  const reversed = run(run(first, seal), {
    type: 'reverseEntry',
    id: first.entries[0].id,
    date: '2024-04-04',
    reason: 'Berichtigung',
  })
  const files = unzipSync(await advisorZip(reversed, 4, { datev: { advisor: '1234', client: '3' } }))
  for (const name of ['Journal', 'DATEV-Zuordnung']) {
    const rows = csv(files, name)
    expect(rows[1]['Steuer von']).toBe(reversed.entries[2].id)
    expect(rows[1]['Storno von']).toBe(first.entries[1].id)
  }
})

it('überlässt für zeitabhängige Preise die exakten Minuten und den Arbeitstag', async () => {
  const line = {
    text: 'Montage',
    labor: true,
    measure: 'HUR' as const,
    quantity: 0.333,
    minutes: 20,
    workedOn: date,
    unitCents: 6000,
    rate: 19,
  }
  const s = approve(
    run(empty('Probe', 2024), {
      type: 'invoice',
      payload: {
        direction: 'out',
        customer: 'Laden',
        description: 'Montage',
        cents: 2380,
        due: '2024-01-25',
        lines: [line],
      },
    })
  )
  const [position] = csv(unzipSync(await auditZip(s)), 'Positionen')
  expect(position).toMatchObject({ Menge: '0,3333', Minuten: '20', Arbeitstag: date, Netto: '20,00' })
})

it('grenzt auch die Änderungshistorie des mehrjährigen Anlagenverzeichnisses auf das Prüfjahr ein', async () => {
  const initial = empty('A GmbH', 2024)
  const asset = {
    konto: '0650',
    bezeichnung: 'Büromöbel',
    anschaffungsdatum: date,
    anschaffungskosten: 3600,
    nutzungsdauer: 3,
    methode: 'linear',
  }
  const firm = {
    ...fileView(initial).unternehmen[0],
    anlagen: [
      { ...asset, id: 'B', bezeichnung: 'EXTERN_ZUKUNFT', anschaffungsdatum: '2025-01-05' },
      {
        ...asset,
        abgangDatum: '2025-02-01',
        abgangErloes: 799,
        abgangGrund: 'EXTERN_ABGANG',
        teilwertDatum: '2025-01-01',
        teilwertBetrag: 32,
      },
      {
        ...asset,
        id: 'C',
        bezeichnung: 'EXTERN_ALT',
        anschaffungsdatum: '2021-01-05',
        abgangDatum: '2023-12-10',
      },
    ],
  }
  const s = run(initial, { type: 'yearFile', op: 'company', mandant: 'standard', firm })
  const saved = JSON.stringify(s)
  const files = unzipSync(await auditZip(s))
  expect(csv(files, 'Anlagen')).toMatchObject([
    { QuellID: 'idx1', Bezeichnung: 'Büromöbel', Abgang: '', Teilwertdatum: '' },
  ])
  const change = csv(files, 'Aenderungen').find((r) => r.Bereich === 'Anlagenverzeichnis')!
  expect(JSON.parse(change.Nachher)).toEqual({ anlagen: [{ ...asset, id: 'idx1' }] })
  expect(
    Object.values(files)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toContain('EXTERN_')
  expect(JSON.stringify(s)).toEqual(saved)
  expect(saved).toContain('EXTERN_ZUKUNFT')
})

it('aktualisiert Zuordnung und Buchungsvorschläge bei korrigierter OCR und erhält strukturierte Daten', async () => {
  const { catalog, documentMatches, proposalText, suggestion } =
    await import('../packages/documents/suggestions.ts')
  const { billFields } = await import('../packages/documents/bill.ts')
  const s = post(empty('A GmbH', 2024), payment)
  const text = 'Kabel\n03.01.2024\nGesamtbetrag 119,00 EUR'
  const unverified = run(s, { type: 'document', payload: { ...doc, text } })
  expect(documentMatches(unverified).proofs).toHaveLength(1)
  const action = {
    type: 'verifyReceiptText',
    id: unverified.documents[0].id,
    confirm: true,
    text: 'Papier\n04.01.2024\nGesamtbetrag 19,00 EUR',
  } as const
  const corrected = run(unverified, action)
  const receipt = corrected.documents[0]
  expect(documentMatches(corrected).proofs).toHaveLength(0)
  const fields = { date: '2024-01-04', amount: 1900 }
  expect(catalog(corrected)[0]).toMatchObject(fields)
  expect(suggestion(corrected, receipt)).toMatchObject(fields)
  expect(billFields(proposalText(receipt)!)).toMatchObject(fields)
  expect(proposalText({ ...receipt, mime: 'application/xml' })).toBe(text)
  const xml = 'E-Rechnung\n' + text
  expect(proposalText({ ...receipt, text: xml })).toBe(xml)
  const longer = run(corrected, { ...action, text: text + '\n' + 'x'.repeat(21000) })
  expect(documentMatches(longer).proofs).toHaveLength(0)
  expect(proposalText(longer.documents[0])).toBeUndefined()
  expect(suggestion(longer, longer.documents[0]).amount).toBeUndefined()
  expect(documentMatches(run(longer, { ...action, text })).proofs).toHaveLength(1)
})
it('erhält geprüfte Volltexte, Quellnamen und Vorversionen, ohne Original und Monatsnachweis zu verändern', async () => {
  const { receiptFile } = await import('../packages/documents/incoming.ts')
  const { findDocuments, catalog } = await import('../packages/documents/suggestions.ts')
  const name = '2026 (Korrektur) & Nachtrag.PDF'
  const source = receiptFile(
    Buffer.from(doc.base64, 'base64'),
    'Ordner/' + name,
    { via: 'EML', sender: 'intern@example.com' },
    'UNBESTÄTIGT'
  )!
  const start = run(empty('A GmbH', 2024), { type: 'document', payload: source })
  const id = start.documents[0].id
  const payload = { ...payment, document: id }
  const sealed = run(approve(run(start, { type: 'booking', payload })), seal)
  const proof = evidence(sealed, sealed.seals[0])
  const text = 'Rechnung\n' + 'X'.repeat(21252) + '\nDatensatz 1'
  const a = { type: 'verifyReceiptText', id, text, confirm: true } as const
  for (const role of ['read', 'draft'] as const)
    expect(() => change(sealed, a, { ...owner, role })).toThrow()
  const first = run(sealed, a)
  expect(() => run(first, a)).toThrow(/bereits/)
  const corrected = run(first, { ...a, text: text + ' GEPRÜFT' })
  expect(findDocuments(catalog(corrected), 'GEPRÜFT', '', '')).toHaveLength(1)
  expect(matchesProof(corrected, proof)).toBe(true)
  expect(corrected.documents[0].verifiedTexts).toHaveLength(2)
  const files = unzipSync(await auditZip(corrected))
  expect(csv(files, 'Belege')[0]).toMatchObject({
    Originalname: name,
    Ablagename: '2026 _Korrektur_ _ Nachtrag.pdf',
    Textfassungen: '2',
  })
  const rows = csv(files, 'Belegtexte')
  expect(rows).toHaveLength(2)
  for (const [i, row] of rows.entries()) {
    expect(row.BelegID).toBe(id)
    expect(row.Fassung).toBe(String(i + 1))
    expect(strFromU8(files[row.Datei])).toBe(i === 0 ? text : text + ' GEPRÜFT')
    expect(row.SHA256).toBe(createHash('sha256').update(files[row.Datei]).digest('hex'))
  }
  expect(Buffer.from(files['Belege/000001.pdf']).toString('base64')).toBe(doc.base64)
  const contents = Object.values(files)
    .map((b) => strFromU8(b))
    .join('')
  for (const excluded of ['UNBESTÄTIGT', 'intern@example.com', 'Ordner/'])
    expect(contents).not.toContain(excluded)
  const bad = structuredClone(corrected)
  bad.documents[0].verifiedTexts![0].text = 'Ausgetauscht'
  expect(schema.safeParse(bad).success).toBe(false)
  const unlinked = run(start, a)
  expect(unzipSync(await auditZip(unlinked))['Belegtexte.csv']).toBeUndefined()
  expect(unzipSync(await auditZip(unlinked, new Set([id])))['Belegtexte.csv']).toBeDefined()
})

it('protokolliert vor der ersten Änderung auch Verfahrensdaten und Stammdaten der Einzelübernahme', async () => {
  const initial = { versionen: 'Urstand-ALPHA', iks: 'V1' }
  const [s] = await inspect(
    new TextEncoder().encode(
      JSON.stringify({
        unternehmen: { name: 'Muster GmbH', verfahrensdoku: initial },
        abschluesse: [{ stichtag: '2024-12-31', buchungen: [row] }],
      })
    )
  )
  const updated = { versionen: 'Folge-BETA', iks: 'V2' }
  const firm = fileView(s).unternehmen[0]
  const t = run(s, {
    type: 'yearFile',
    op: 'company',
    mandant: String(firm.mandantId),
    firm: { ...firm, verfahrensdoku: updated },
  })
  const changes = t.log
    .flatMap((l) => l.changes ?? [])
    .filter((c) => c.area === 'Verfahrensdokumentation')
  expect(changes).toMatchObject([{ after: initial }, { before: initial, after: updated }])
  expect(s.log[0].changes?.some((c) => c.area === 'Stammdaten')).toBe(true)
  expect(JSON.stringify(t)).toContain('Urstand-ALPHA')
  const files = unzipSync(await auditZip(t))
  expect(strFromU8(files['Aenderungen.csv'])).not.toContain('ALPHA')
})

it('unterscheidet vorläufige Monatssperren, geöffnete Monate und dauerhaft gesperrte Sätze im Export', async () => {
  const base = post(empty('A GmbH', 2024), payment)
  const closed = run(base, { type: 'closeMonth', month: 1 })
  const opened = run(closed, { type: 'reopenMonth', month: 1 })
  const fixed = run(opened, seal)
  for (const s of [closed, opened, fixed]) {
    const files = unzipSync(await auditZip(s))
    expect(csv(files, 'Monatsstatus')[0]).toMatchObject({
      Monat: '2024-01',
      Buchungen: '1',
      VorlaeufigGesperrt: s === closed ? 'ja' : 'nein',
      Festgeschrieben: s === fixed ? 'ja' : 'nein',
    })
    expect(csv(files, 'Journal')[0].Gesperrt).toBe(s === fixed ? 'ja' : 'nein')
  }
})

it('weist bei allen Richtungen die effektive Beschränkung auf Bankumsätze aus', async () => {
  let state = empty('A GmbH', 2024)
  const options = [{}, { bankOnly: true }, { incoming: true }, { incoming: false }] as const
  for (const [n, option] of options.entries()) {
    const payload = { contains: 'Suchtext ' + n, account: '6815', maxCents: 10000, ...option }
    state = approve(run(state, { type: 'rule', payload }))
  }
  const files = unzipSync(await auditZip(state, new Set(), undefined, { rules: true }))
  expect(csv(files, 'Kontierungsregeln')).toMatchObject([
    { Richtung: 'beide', NurBank: 'nein' },
    { Richtung: 'beide', NurBank: 'ja' },
    { Richtung: 'Eingang', NurBank: 'ja' },
    { Richtung: 'Ausgang', NurBank: 'ja' },
  ])
})
it('erhält Regelvorrang und Aktivierung und überlässt die Voraussetzungen auf ausdrückliche Auswahl', async () => {
  const payload = { contains: 'BEGRENZTER SUCHTEXT', account: '6815', maxCents: 10000 }
  const first = approve(run(empty('A GmbH', 2024), { type: 'rule', payload }))
  const both = approve(run(first, { type: 'rule', payload: { ...payload, account: '6310' } }))
  const second = both.rules[1].id
  const moved = run(both, { type: 'moveRule', id: second, up: true })
  const state = run(moved, { type: 'pauseRule', id: second, paused: true })
  const limited = unzipSync(await auditZip(state))
  expect(
    Object.values(limited)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toContain(payload.contains)
  expect(limited['Kontierungsregeln.csv']).toBeUndefined()
  const full = unzipSync(await auditZip(state, new Set(), undefined, { rules: true }))
  expect(csv(full, 'Kontierungsregeln')).toMatchObject([
    { RegelID: second, Prioritaet: '1', Aktiv: 'nein', Maximum: '100,00' },
    { Prioritaet: '2', Aktiv: 'ja' },
  ])
  const record = csv(full, 'Aenderungen').find(
    (r) => r.Bereich === 'Regel' && r.ObjektID === second && Number(r.Revision) === moved.revision
  )!
  expect(JSON.parse(record.Vorher).priority).toBe(2)
  expect(JSON.parse(record.Nachher).priority).toBe(1)
})
