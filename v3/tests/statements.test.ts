import { it, expect } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { demo } from '../packages/core/demo.ts'
import { journalSource, statement, editions } from '../packages/accounting/statements.ts'
import { openV2, browserV2, saveV2, firmOf } from '../packages/database/v2.ts'
import legacy from '../packages/fachlogik/index.cjs'

const u = {
  name: 'Zwei & Drei GmbH',
  steuernummer: '5133081508159',
  strasse: 'Testweg',
  ort: 'Musterstadt',
  plz: '12345',
}
const direct = {
  art: 'EROEFFNUNGSBILANZ',
  stichtag: '2026-03-19',
  kapital: { gezeichnet: 25000, eingezahlt: 12500 },
  werte: { aktiva: { 'B.IV': '12.500,00' } },
}
const completeOpening = {
  basis: 'HAOE',
  openingEnd: '2026-12-31',
  accounts: '1800;12500\n2910;12500\n2900;-25000',
  assets: 'none',
}
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
it('erlaubt die Finanzamtsnummer ohne ST13 ausschließlich bei Eröffnung', () => {
  for (const edition of ['6.9', '6.10'] as const) {
    const run = (office: string, steuernummer = '') =>
      statement({ ...u, steuernummer }, { ...direct, ebilanz: { ...completeOpening, office } }, edition)
    const opening = run('5133')
    const xml = opening.xml(true)
    expect(xml).toContain('companyId.BF4 contextRef="D">5133<')
    expect(xml).toContain('companyId.ST13 contextRef="D" xsi:nil="true"/>')
    expect(xml).not.toContain('00000000000')
    expect(xml).not.toContain('/Steuernummer')
    expect(xml).toContain('identifier scheme="urn:openbilanz:firmensitz">Zwei &amp; Drei')
    expect(opening.allowsPlaceholder).toBe(false)
    for (const office of ['0000', '513', '51333', 'abcd', '1191', '5170']) {
      expect(() => run(office).xml()).toThrow('Bundesfinanzamtsnummer')
      expect(() => run(office).validationXml()).toThrow('Bundesfinanzamtsnummer')
    }
    expect(() => run('5133', '5133081508158').xml()).toThrow('Steuernummer')
    expect(() => run('1010', '5133081508159').xml()).toThrow('stimmt nicht')
    expect(() => run('', '1191015001232').xml()).toThrow('Bundesfinanzamtsnummer')
    const { closing } = journalSource(demo(2026))
    expect(() =>
      statement({ ...u, steuernummer: '' }, { ...closing, ebilanz: { office: '5133' } }, edition).xml()
    ).toThrow('Steuernummer')
  }
})
it('prüft die W-IdNr. mit Unterscheidungsmerkmal und behält die Steuernummer separat', () => {
  for (const edition of ['6.9', '6.10'] as const) {
    const report = (wirtschaftsidnr: string) =>
      statement({ ...u, wirtschaftsidnr }, { ...direct, ebilanz: completeOpening }, edition)
    for (const id of ['DE123456788-00001', 'DE123456788-00002', 'DE123456788-99999']) {
      const xml = report(id).xml()
      expect(xml).toContain('companyId.STWID contextRef="D">' + id + '<')
      expect(xml).toContain('companyId.ST13 contextRef="D">' + u.steuernummer + '<')
      expect(xml.match(/<de-gcd:genInfo\.company\.id\.idNo\.type\.companyId\.STWID /g)).toHaveLength(1)
    }
    for (const id of [
      'DE123456788',
      'DE123456789-00001',
      'DE123456788-00000',
      'DE123456788-1',
      'de123456788-00001',
    ]) {
      const invalid = report(id)
      expect(invalid.errors).toEqual([])
      expect(() => invalid.xml()).toThrow('Wirtschafts-Identifikationsnummer')
      expect(() => invalid.validationXml()).toThrow('Wirtschafts-Identifikationsnummer')
    }
    expect(report('').xml()).toContain('companyId.STWID contextRef="D" xsi:nil="true"/>')
  }
})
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
  expect(result.validationXml()).toContain('Zwei &amp; Drei')
  expect(result.validationXml()).toMatch(/transmissionNotYetPossible contextRef="D" xsi:nil="true"\/>/)
  expect(result.validationXml()).not.toContain('accountBalances')
  expect(() => result.xml(true)).toThrow('Kontennachweise')
  expect(statement(u, { ...direct, ebilanz: completeOpening }).xml(true)).toContain(
    '<stichtag>20260319</stichtag>'
  )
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
    expect(() => report.xml(true)).toThrow('Betriebsvermögensvergleich')
    const xml = report.validationXml()
    expect(xml).toContain(edition === '6.9' ? 'de-gaap-ci-2025-04-01' : 'de-gaap-ci-2026-04-01')
    expect(xml.match(/<de-gaap-ci:detailedInformation.accountBalances>/g)?.length).toBe(
      report.balances.length + Number(report.calculatedAccount)
    )
    expect(report.balances.find((b) => b.nr === '2900')?.amount).toBe(-25000)
    expect(xml.includes('accountbalances.notPossible')).toBe(edition === '6.10')
    if (edition === '6.9')
      expect(xml).toMatch(/transmissionNotYetPossible contextRef="D" xsi:nil="true"\/>/)
    else expect(xml).not.toContain('transmissionNotYetPossible')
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
      {
        id: 'T-UEBERZUG',
        datum: closing.gjBis,
        soll: '6300',
        haben: '1800',
        betrag: bank + 1000,
        text: 'Überziehung',
      },
    ],
  }
  const row = statement(u, overdrawn, '6.9').balances.find((b) => b.nr === '1800')
  expect(row?.amount).toBe(-1000)
  expect(row?.tag).toBe(legacy.taxonomy.bilanzElement('P.C.2'))
  expect(row?.tag).not.toBe(legacy.taxonomy.bilanzElement(legacy.accounts.kontoFinden('1800')!.pos!))
})
it('verrechnet Umsatzsteuer und Vorsteuer zu einem Saldo und führt die Konten im Kontennachweis dort', () => {
  const { closing } = journalSource(demo(2026))
  const tax = (debit: string, credit: string, betrag: number, id: string) => ({
    id,
    datum: closing.gjBis,
    soll: debit,
    haben: credit,
    betrag,
    text: 'USt-Verrechnung',
  })
  for (const [extra, pos] of [
    [
      [
        tax('1406', '1800', 500, 'T-V1'),
        tax('1800', '3806', 800, 'T-V2'),
        tax('3820', '1800', 100, 'T-V3'),
      ],
      'P.C.8',
    ],
    [
      [
        tax('1406', '1800', 5000, 'T-V1'),
        tax('1800', '3806', 800, 'T-V2'),
        tax('3820', '1800', 100, 'T-V3'),
      ],
      'B.II',
    ],
  ] as const) {
    // without stored positions the statement derives them from the journal
    const { werte: _w, kapital: _k, ...rest } = closing
    const report = statement(u, { ...rest, buchungen: [...closing.buchungen, ...extra] }, '6.9')
    expect(report.errors).toEqual([])
    const net = report.balances.filter((b) =>
      legacy.transfer.ustVerrechnung(legacy.accounts.kontoFinden(b.nr))
    )
    expect(net.length).toBeGreaterThanOrEqual(3)
    expect(new Set(net.map((b) => b.tag))).toEqual(new Set([legacy.taxonomy.bilanzElement(pos)]))
    const { aktiva, passiva } = report.computed
    const sum = (p: string) =>
      Math.round(
        report.balances
          .filter((b) => b.tag === legacy.taxonomy.bilanzElement(p))
          .reduce((s, b) => s + b.amount * 100, 0)
      ) / 100
    expect(sum('B.II') + 0).toBe((aktiva['B.II'] ?? 0) + 0)
    expect(sum('P.C.8') + 0).toBe(-(passiva['P.C.8'] ?? 0) + 0)
  }
})

it('prüft Länge, Beginn und GuV des Geschäftsjahrs auch für die lokale Vorschau', () => {
  const { closing } = journalSource(demo(2026))
  const long = { ...closing, gjVon: '2025-12-31' }
  expect(() => statement(u, long).validationXml()).toThrow(/240/)
  expect(() =>
    statement(u, { ...closing, groessenklasse: 'KLEIN', guvVerfahren: 'KLEINST' }).xml()
  ).toThrow(/275/)
  const preview = statement({ name: 'Bildung gGmbH' }, direct, '6.10')
  expect(preview.validationXml()).toContain('legalStatus.GMBH')
  expect(preview.validationXml()).toContain('>Bildung gGmbH<')
  expect(preview.warnings.join(' ')).toContain('wirtschaftlichen Geschäftsbetrieben')
  expect(() => preview.xml(true)).toThrow(/Steuernummer/)
  expect(() => statement(u, { ...direct, stichtag: '2025-07-01' }, '6.10').validationXml()).toThrow(
    /Taxonomie/
  )
})

it('weist den Kapitalnachweis dem Nennbetrag zu und sperrt negative Kassenbestände trotz Bankguthaben', () => {
  const { closing } = journalSource(demo(2026))
  const { werte, kapital, ...rest } = closing
  const extra = (soll: string, haben: string) => ({
    ...rest,
    buchungen: [
      ...rest.buchungen,
      { id: 'neu', datum: rest.gjBis, soll, haben, betrag: 500, text: 'Einlage' },
    ],
  })
  for (const edition of ['6.9', '6.10'] as const) {
    const report = statement(u, extra('2910', '2900'), edition)
    expect(report.balances.find((b) => b.nr === '2900')?.tag).toBe('bs.eqLiab.equity.subscribed.corp')
    expect(report.validationXml()).toContain('>25500.00</de-gaap-ci:bs.eqLiab.equity.subscribed.corp>')
    expect(() => statement(u, extra('1800', '1600'), edition).xml()).toThrow(/Kassenbestand/)
  }
})

it('unterscheidet bei der Gründung UG und GmbH und prüft das Viertel bei höherem Stammkapital', () => {
  const opening = {
    ...direct,
    kapital: { gezeichnet: 1000, eingezahlt: 500 },
    werte: { aktiva: { 'B.IV': 500 } },
  }
  const notices = statement({ ...u, rechtsform: 'UG' }, opening).warnings.join(' ')
  expect(notices).toContain('§ 5a Abs. 2')
  expect(notices).not.toContain('25.000')
  const large = { ...direct, kapital: { gezeichnet: 100000, eingezahlt: 12500 } }
  expect(statement(u, large).warnings.join(' ')).toContain('§ 7 Abs. 2')
})
