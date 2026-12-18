import { expect, it } from 'vitest'
import { statement } from '../packages/accounting/statements.ts'
import { grossAssets } from '../packages/accounting/fiscal.ts'
const firm = {
  name: 'Test GmbH',
  steuernummer: '5133081508159',
  strasse: 'Weg',
  plz: '12345',
  ort: 'Hamburg',
}
const base = {
  art: 'JAHRESABSCHLUSS',
  gjVon: '2026-01-01',
  gjBis: '2026-12-31',
  stichtag: '2026-12-31',
  kapital: { gezeichnet: 25000, eingezahlt: 25000 },
  werte: { aktiva: { 'B.IV': 25150 }, guv: { 'gkv.1': 150 } },
}
const inputs = {
  previous: '25000',
  correction: '0',
  distribution: '0',
  contribution: '0',
  country: 'Deutschland',
  business: 'Handel',
  house: '1',
}
const accounts = '1800;25150,00\n2900;-25000\n4400;-150'
for (const edition of ['6.9', '6.10'] as const) {
  it('meldet GCD, Kontennachweise mit Zielvorzeichen und Betriebsvermögen ' + edition, () => {
    const report = statement(
      firm,
      { ...base, ebilanz: { ...inputs, basis: 'HAOE', revision: 'BG', accounts } },
      edition
    )
    const xml = report.xml()
    for (const fact of [
      'reportStatus.reportStatus.V',
      'revisionStatus.revisionStatus.BG',
      'consolidationRange.consolidationRange.EA',
      'incomeStatementendswithBalProfit contextRef="D">false',
      'idNo.type.companyId.ST13 contextRef="D">5133081508159',
      'incomeClassification.trade',
      'reportElements.BVV',
      'accountingStandard.HAOE',
      'bs.ass.currAss.cashEquiv.bank',
      'netSales.grossSales.generalRateVAT',
    ])
      expect(xml).toContain(fact)
    expect(xml).not.toMatch(/\.defTax |\.selfmade |\.SurplusFromOffsetting |hbst.transfer/)
    expect(xml).toContain('BVV.profitLoss contextRef="D" unitRef="EUR" decimals="2">150.00')
    expect(xml.match(/accountbalances.amount [^>]+>150.00</g)).toHaveLength(edition === '6.10' ? 2 : 1)
    expect(xml.includes('accountbalances.notPossible contextRef="D">true')).toBe(edition === '6.10')
    expect(report.xml(true)).toContain('cashEquiv.bank')
  })
  it('überleitet alle betroffenen Summen genau einmal ' + edition, () => {
    const source = {
      ...base,
      werte: { aktiva: { 'B.II.1': 150, 'B.IV': 25000 }, guv: { 'gkv.1': 150 } },
    }
    const run = (changes: string) =>
      statement(firm, { ...source, ebilanz: { ...inputs, changes } }, edition)
    const r = run('B.II.1;gkv.8;-120')
    expect(r.tax.profit).toBe(30)
    expect(r.tax.bvv['BVV.profitLoss.assetsCurrentYear']).toBe(25030)
    const xml = r.xml()
    for (const tag of [
      'bs.ass',
      'bs.ass.currAss',
      'bs.ass.currAss.receiv',
      'bs.ass.currAss.receiv.trade',
      'bs.eqLiab',
      'bs.eqLiab.equity',
      'bs.eqLiab.equity.netIncome',
      'is.netIncome',
      'is.netIncome.eat',
    ]) {
      expect(
        r.tax.transfers.filter((row) => row.tag === tag).map((row) => row.value),
        tag
      ).toEqual([-120])
      expect(xml).toContain('>de-gaap-ci:' + tag + '</de-gaap-ci:hbst')
    }
    expect(() => run('B.II;gkv.8;-120\nB.II.1;gkv.8;-120').xml()).toThrow('Überleitung')
  })
  it('liefert BAL mit Anlagenart und sieben weiteren Pflichtangaben ' + edition, () => {
    const anlagen = [
      { konto: '0650', anschaffungsdatum: '2026-01-01', anschaffungskosten: 1200, nutzungsdauer: 6 },
    ]
    const r = statement(
      { ...firm, anlagen },
      {
        ...base,
        werte: { aktiva: { 'B.IV': 24150, 'A.II': 1000 }, guv: { 'gkv.1': 150 } },
        ebilanz: { ...inputs, basis: 'AO' },
      },
      edition
    )
    const xml = r.xml()
    expect(xml).toContain('reportElements.BAL')
    expect(xml).toContain('dim_taxBal')
    expect(xml).toContain('otherEquipm.office</xbrldi:explicitMember>')
    for (const column of r.assets) {
      expect(column.values.all).toBe(1000)
      expect(column.values['accDepr.DeprPeriod.regular']).toBe(200)
      expect(Object.keys(column.values)).toHaveLength(18)
    }
  })
}
it('schützt Direkteingaben vor falschen oder nicht belegten Steuerangaben', () => {
  for (const ebilanz of [
    { accounts: '1800;1234' },
    { accounts: accounts + '\n1800;0' },
    { accounts: accounts.replace('25150', '25200').replace('-150', '-200') },
    { previous: '1' },
    { ...inputs, previous: '20000' },
    { basis: 'HAOE', changes: 'P.B.3;gkv.8;50' },
    { status: 'E' },
    { revision: 'X' },
  ]) {
    expect(() => statement(firm, { ...base, ebilanz }).xml()).toThrow()
  }
  for (const basis of ['AO', 'HAOE']) {
    const bad = {
      ...base,
      werte: { ...base.werte, aktiva: { 'B.IV': 25050, D: 100 } },
      ebilanz: { basis },
    }
    expect(() => statement(firm, bad).xml()).toThrow('unzulässige')
  }
})
it('weist die Teilwertabschreibung als außerplanmäßig aus', () => {
  const anlagen = [
    {
      konto: '0650',
      anschaffungskosten: 1000,
      nutzungsdauer: 5,
      anschaffungsdatum: '2026-01-01',
      teilwertDatum: '2026-06-01',
      teilwertBetrag: 100,
    },
  ]
  const rows = grossAssets({ anlagen }, base.gjVon, base.gjBis, { 'A.II': 700, A: 700 }, [])
  expect(rows[0].values['accDepr.DeprPeriod.extraordinary']).toBe(100)
  expect(rows[0].values['accDepr.DeprPeriod.impairment']).toBeNull()
  expect(grossAssets({ anlagen }, base.gjVon, base.gjBis, { 'A.II': 701, A: 701 }, [])).toEqual([])
})
for (const ed of ['6.9', '6.10'] as const) {
  it('schützt den endgültigen Bericht vor fehlenden Angaben und unbelegten Nullen ' + ed, () => {
    const full = { ...inputs, status: 'E', basis: 'HAOE', accounts, assets: 'none' }
    const run = (ebilanz: Record<string, string>) => statement(firm, { ...base, ebilanz }, ed)
    const xml = run(full).xml()
    expect(xml).toContain('reportStatus.reportStatus.E')
    expect(xml).toMatch(/<de-gaap-ci:bs.ass.fixAss.intan.goodwill [^>]+xsi:nil="true"/)
    expect(xml).toMatch(/<de-gaap-ci:is.netIncome.regular.fin [^>]+xsi:nil="true"/)
    expect(xml).toContain('grossSales.generalRateVAT')
    expect(xml).not.toContain('bs.ass.defTax')
    expect(() => run({ ...full, assets: 'register' }).xml()).toThrow('Anlagenspiegel')
    expect(() => run({ ...full, basis: 'HGBM' }).xml()).toThrow('Überleitung')
    expect(() => run({ ...full, previous: '' }).xml()).toThrow('Betriebsvermögensvergleich')
  })
}
it('verteilt Überleitungswerte nur auf ausdrücklich angegebene Konten', () => {
  const run = (changes: string) =>
    statement(
      firm,
      {
        ...base,
        werte: { aktiva: { 'B.IV': 25100 }, guv: { 'gkv.1': 150, 'gkv.8': 50 } },
        ebilanz: {
          ...inputs,
          changes,
          accounts: '1800;25100\n2900;-25000\n4400;-150\n6310;30\n6815;20',
        },
      },
      '6.10'
    )
  expect(() => run('P.B.3;gkv.8;10').xml()).toThrow('GuV-Konto')
  expect(() => run('P.B.3;gkv.8;10;4400').xml()).toThrow('GuV-Konto')
  const report = run('P.B.3;gkv.8;10;6815')
  expect(report.xml()).toContain('hbst.transfer.isChangeNetIncome')
  const costs = report.tax.transfers.filter((d) => d.tag.includes('otherCost'))
  expect(costs.map((d) => d.tag.split('.').at(-1)).sort()).toEqual(['administration', 'otherCost'])
  expect(costs.map((d) => d.value)).toEqual([10, 10])
})

for (const edition of ['6.9', '6.10'] as const) {
  const full = { ...inputs, status: 'E', basis: 'HAOE', accounts, assets: 'none' }
  it('erhält Hierarchie, Zielposition und belegte Nullsalden ' + edition, () => {
    const report = statement(
      firm,
      { ...base, ebilanz: { ...full, accounts: accounts + '\n1200;0\n2910;0\n1950;0\n3065;0' } },
      edition
    )
    const xml = report.xml()
    expect(
      xml.match(
        /<de-gaap-ci:bs\.ass\.currAss\.receiv\.shareholders contextRef="I" unitRef="EUR" xsi:nil="true"\/>/g
      )
    ).toHaveLength(1)
    for (const [nr, key] of [
      ['1200', 'bs.ass.currAss.receiv'],
      ['2910', 'bs.eqLiab.equity.subscribed.unpaidCap'],
    ]) {
      expect(report.balances.find((r) => r.nr === nr)).toMatchObject({ amount: 0, target: key })
      expect(xml).toContain(key + ' contextRef="I" unitRef="EUR" decimals="2">0.00')
    }
    expect(report.balances.some((r) => ['1950', '3065'].includes(r.nr))).toBe(false)
    expect(report.balances.find((r) => r.nr === '1800')?.target).toBe('bs.ass.currAss.cashEquiv.bank')
    expect(report.balances.find((r) => r.nr === '4400')?.target).toMatch(/\.generalRateVAT$/)
    for (const r of report.balances)
      expect(xml).toContain(
        '>de-gaap-ci:' + r.target + '</de-gaap-ci:detailedInformation.accountbalances.positionName>'
      )
  })
  it('erfindet keine Endwerte oder Konten bei leerer GuV ' + edition, () => {
    const empty = statement(
      firm,
      {
        ...base,
        werte: { aktiva: { 'B.IV': 25000 }, guv: {} },
        ebilanz: { ...full, accounts: '1800;25000\n2900;-25000' },
      },
      edition
    )
    const opening = statement(
      firm,
      {
        ...base,
        art: 'EROEFFNUNGSBILANZ',
        stichtag: base.gjVon,
        werte: { aktiva: { 'B.IV': 25000 }, guv: {} },
        ebilanz: {
          ...full,
          previous: '',
          correction: '',
          distribution: '',
          contribution: '',
          accounts: '1800;25000\n2900;-25000\n4400;0',
        },
      },
      edition
    )
    expect(() => opening.xml()).toThrow('GuV')
    expect(() => empty.xml()).toThrow('GuV')
    expect(() => empty.validationXml()).toThrow('GuV')
    const xml = statement(
      firm,
      {
        ...base,
        werte: { aktiva: { 'B.IV': 25150, 'B.II.1': 0 }, guv: { 'gkv.1': 150, 'gkv.8': 0 } },
        ebilanz: full,
      },
      edition
    ).xml()
    expect(xml).toContain('receiv.trade contextRef="I" unitRef="EUR" xsi:nil="true"')
    expect(xml).toContain('otherCost contextRef="D" unitRef="EUR" xsi:nil="true"')
  })
  it('sperrt unplausible Steuerkennungen in beiden Ausgaben ' + edition, () => {
    for (const steuernummer of ['0000000000001', '5133081508158', '9198081508152', '']) {
      const r = statement({ ...firm, steuernummer }, { ...base, ebilanz: full }, edition)
      expect(() => r.xml()).toThrow(/Steuernummer/)
      expect(() => r.validationXml()).toThrow(/Steuernummer/)
      expect(r.validTaxNumber || r.allowsPlaceholder).toBe(false)
    }
  })
}

it('weist bei negativem Eigenkapital beide errechneten Fehlbeträge ohne erfundene Konten nach', () => {
  const loss = {
    ...base,
    werte: { aktiva: {}, passiva: { 'P.C.2': 1000 }, guv: { 'gkv.8': 26000 } },
    ebilanz: {
      ...inputs,
      basis: 'HAOE',
      status: 'E',
      assets: 'none',
      accounts: '1800;-1000\n2900;-25000\n6310;26000',
    },
  }
  const xml = statement(firm, loss, '6.10').xml()
  for (const tag of [
    'bs.ass.deficitNotCoveredByCapital',
    'bs.eqLiab.equity.deficitNotCoveredByCapital',
  ]) {
    const tuple = xml
      .split('<de-gaap-ci:detailedInformation.accountBalances>')
      .slice(1)
      .map((s) => s.split('</de-gaap-ci:detailedInformation.accountBalances>')[0])
      .filter((s) => s.includes('>de-gaap-ci:' + tag + '<'))
    expect(tuple).toHaveLength(1)
    expect(tuple[0]).toContain('accountbalances.notPossible contextRef="D">true')
    expect(tuple[0]).toContain('>1000.00<')
  }
  expect(statement(firm, loss, '6.9').xml()).not.toContain('accountbalances.notPossible')
})
