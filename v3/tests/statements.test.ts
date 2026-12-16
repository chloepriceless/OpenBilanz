import { it, expect } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { demo } from '../packages/core/demo.ts'
import { journalSource, statement, editions } from '../packages/accounting/statements.ts'
import { openV2, browserV2, saveV2, firmOf } from '../packages/database/v2.ts'
import legacy from '../packages/accounting/legacy.cjs'

const u = { name: 'Zwei & Drei GmbH', steuernummer: '1234567890123' }
const direct = {
  art: 'EROEFFNUNGSBILANZ',
  stichtag: '2026-03-19',
  kapital: { gezeichnet: 25000, eingezahlt: 12500 },
  werte: { aktiva: { 'B.IV': '12.500,00' } },
}
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
it('öffnet V2-Einzelabschlüsse ohne Journal und verschlüsselt die vollständige Kopie', async () => {
  const one = await openV2(bytes(direct))
  expect(one.abschluesse[0].id).toBeTruthy()
  const original = {
    unternehmen: [
      { mandantId: 'b', ...u },
      { mandantId: 'c', name: 'Zweite UG' },
    ],
    abschluesse: [
      { ...direct, id: '1', mandantId: 'b' },
      { ...direct, id: '2', mandantId: 'c', rechnungen: [{ id: 'alt', nested: [1] }] },
    ],
  }
  const book = await openV2(await legacy.backup.packen(original, ''))
  expect(firmOf(book, book.abschluesse[0]).name).toBe(u.name)
  book.abschluesse[0].notizen = 'Nachtrag'
  const enc = await saveV2(book, 'lokaler-test-2026')
  expect(new TextDecoder().decode(enc)).not.toContain('Nachtrag')
  await expect(openV2(enc, 'falsch')).rejects.toThrow()
  const again = await openV2(enc, 'lokaler-test-2026')
  expect(again).toEqual(book)
  expect(again.abschluesse[1]).toEqual(original.abschluesse[1])
  await expect(
    openV2(bytes({ ...original, abschluesse: [original.abschluesse[0], original.abschluesse[0]] }))
  ).rejects.toThrow()
  await expect(openV2(bytes({ ...original, schemaVersion: 9 }))).rejects.toThrow()
  await expect(
    openV2(bytes({ ...JSON.parse(new TextDecoder().decode(enc)), kdf: { iterations: 999999999 } }))
  ).rejects.toThrow(/Verschlüsselungsparameter/)
})
it('liest den alten Browserstand ohne Neuanlage, Upgrade oder Änderungen', async () => {
  const db = new IDBFactory()
  await expect(browserV2(db)).rejects.toThrow(/Keine V2/)
  expect(await db.databases()).toEqual([])
  const connection = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = db.open('openbilanz', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('unternehmen', { keyPath: '_id' }).add({ _id: 'singleton', ...u })
      req.result.createObjectStore('abschluesse', { keyPath: 'id' }).add({ id: 'vorher', ...direct })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const read = await browserV2(db)
  expect(firmOf(read, read.abschluesse[0]).name).toBe(u.name)
  read.abschluesse[0].stichtag = ''
  expect((await browserV2(db)).abschluesse[0].stichtag).toBe(direct.stichtag)
  expect(await db.databases()).toEqual([{ name: 'openbilanz', version: 1 }])
  connection.close()
})
it('prüft Jahre, erzeugt Eröffnungsbilanz und unterstellt keinen Härtefall', async () => {
  expect(editions('2026-09-01')).toEqual(['6.9', '6.10'])
  expect(editions('2025-11-01')).toEqual(['6.9'])
  expect(editions('2027-01-01')).toEqual(['6.10'])
  const result = statement(u, direct)
  expect(result.bilanz.summeAktiva).toBe(12500)
  expect(result.xml()).toContain('Zwei &amp; Drei')
  expect(result.xml()).not.toContain('transmissionNotYetPossible')
  expect(result.xml()).not.toContain('accountBalances')
  expect(result.xml(true)).toContain('<stichtag>20260319</stichtag>')
  expect(new TextDecoder().decode((await result.pdf()).slice(0, 4))).toBe('%PDF')
  expect(() => statement(u, { ...direct, stichtag: '2027-01-01' }, '6.9').xml()).toThrow()
  expect(() => statement(u, { ...direct, stichtag: '2024-01-01' }).xml()).toThrow()
  expect(() => statement(u, { ...direct, stichtag: '2026-02-31' }).xml()).toThrow()
  expect(() => statement(u, { ...direct, werte: {} }).xml()).toThrow()
  expect(() => statement({ ...u, steuernummer: '' }, direct).xml()).toThrow()
  expect(() => statement({ ...u, name: 'A\u0001GmbH' }, direct).xml()).toThrow()
})
it('unterscheidet Kontennachweise beider Taxonomien und sperrt abweichende Journale', () => {
  const { closing } = journalSource(demo(2026))
  for (const edition of ['6.9', '6.10'] as const) {
    const report = statement(u, closing, edition)
    const xml = report.xml()
    expect(xml).toContain(edition === '6.9' ? 'de-gaap-ci-2025-04-01' : 'de-gaap-ci-2026-04-01')
    expect(xml.match(/<de-gaap-ci:detailedInformation.accountBalances>/g)?.length).toBe(
      report.balances.length
    )
    expect(report.balances.find((b) => b.nr === '2900')?.amount).toBe(-25000)
    expect(xml.includes('accountbalances.notPossible')).toBe(edition === '6.10')
    expect(xml).not.toContain('transmissionNotYetPossible')
    // Kleinst-GmbH mit Gesamtkostenverfahren: reguläres Schema, GuV-Format GKV
    expect(closing.groessenklasse).toBe('KLEINST')
    expect(xml).toContain('-shell-fiscal.xsd')
    expect(xml).not.toContain('microbilg')
    expect(xml).toContain('incomeStatementFormat.incomeStatementFormat.GKV')
  }
  const changed = structuredClone(closing)
  changed.buchungen[0].betrag++
  expect(() => statement(u, changed).xml()).toThrow(/Journal/)
  changed.buchungen[0].soll = '999999'
  expect(() => statement(u, changed).xml()).toThrow(/Unbekannt/)
})
it('weist ein überzogenes Bankkonto im Kontennachweis unter Verbindlichkeiten gegenüber Kreditinstituten aus', () => {
  const { closing } = journalSource(demo(2026))
  const before = statement(u, closing, '6.9').balances.find((b) => b.nr === '1800')
  const bank = before?.amount ?? 0
  const overdrawn = {
    ...closing,
    buchungen: [
      ...closing.buchungen,
      { id: 'T-UEBERZUG', datum: closing.gjBis, soll: '6300', haben: '1800', betrag: bank + 1000, text: 'Überziehung' },
    ],
  }
  const row = statement(u, overdrawn, '6.9').balances.find((b) => b.nr === '1800')
  expect(row?.amount).toBe(-1000)
  expect(row?.tag).toBe(legacy.taxonomy.bilanzElement('P.C.2'))
  expect(row?.tag).not.toBe(legacy.taxonomy.bilanzElement(legacy.accounts.kontoFinden('1800')!.pos!))
})
