import { expect, it } from 'vitest'
import legacy from '../packages/fachlogik/index.cjs'
import { empty } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { deadlines, estimate } from '../packages/tax/index.ts'
import { fileStore } from '../apps/web/year-files/store.ts'
import { fileView } from '../packages/accounting/year-files.ts'
const owner = { tenant: 'werk', role: 'owner', name: 'Ada' } as const
const bill = { nummer: 'ER-1', datum: '2026-02-05', netto: 1000, ust: 190, brutto: 1190 }
const opts = { konto: '6300', leistung: '2026-01-30', zugang: '2026-02-17' }
const incoming = legacy.files.eingangsZeilen
function month(rows: NonNullable<ReturnType<typeof incoming>['buchungen']>, m: string) {
  return legacy.ustva.berechne(
    rows,
    '2026-' + m + '-01',
    '2026-' + m + '-' + (m === '01' ? '31' : '28')
  )
}
it('§ 15 UStG trennt Leistungsmonat, Rechnungsdatum und erstmaligen Zugang ohne doppelten Abzug', () => {
  const rows = incoming({ ...bill, datum: '2026-01-31' }, opts).buchungen!
  expect(rows.map((r) => [r.datum, r.soll, r.haben, r.betrag])).toEqual([
    ['2026-01-30', '6300', '3300', 1000],
    ['2026-01-30', '1434', '3300', 190],
    ['2026-02-17', '1406', '1434', 190],
  ])
  expect(month(rows, '01').kz66).toBe(0)
  expect(month(rows, '02').kz66).toBe(190)
  expect(month(rows, '02').hinweise.join(' ')).not.toContain('manuell ergänzen')
  expect(incoming(bill, { ...opts, zugang: '2026-01-31' }).fehler).toMatch(/Eingang/)
  expect(incoming({ ...bill, vorauszahlung: 100 }, opts).fehler).toMatch(/Anzahlungen/)
})
it('§ 15 UStG begrenzt den Abzug auch bei früherem Zugang auf den Leistungsmonat', () => {
  const rows = incoming(
    { ...bill, datum: '2026-01-04' },
    { ...opts, zugang: '2026-01-05', leistung: '2026-02-06' }
  ).buchungen!
  expect(month(rows, '01').kz66).toBe(0)
  expect(month(rows, '02').kz66).toBe(190)
  expect(rows).toHaveLength(2)
})
it('§ 13b Abs. 1 gehört bei bestätigter EU-Leistung in den Leistungsmonat', () => {
  const rc = { ...bill, ust: 0, brutto: 1000, reverseCharge: true }
  expect(incoming(rc, opts).fehler).toMatch(/manuell/)
  const rows = incoming(rc, { ...opts, euDienst: true }).buchungen!
  expect(month(rows, '01')).toMatchObject({ kz46: 1000, kz47: 190, kz67: 190 })
  expect(month(rows, '02')).toMatchObject({ kz46: 0, kz47: 0, kz67: 0 })
  const small = incoming(rc, { ...opts, euDienst: true, kleinunternehmer: true }).buchungen!
  expect(month(small, '01')).toMatchObject({ kz47: 190, kz67: 0 })
})
it('Ausgangsumsätze berücksichtigen Leistungszeitraum, § 18b und Storno', () => {
  const date = legacy.invoices.buchungsdatum
  const r = {
    datum: '2026-03-16',
    leistungszeitraumVon: '2026-01-05',
    leistungszeitraumBis: '2026-01-31',
  }
  expect(date(r)).toBe('2026-01-31')
  expect(date({ ...r, besonderheit: 'INNERGEM_LIEFERUNG' })).toBe('2026-02-28')
  expect(date({ ...r, art: 'STORNO' })).toBe(r.datum)
  expect(() => date({ ...r, leistungsdatum: '2026-01-16' })).toThrow(/Leistungszeitraum/)
  expect(() => date({ ...r, datum: '2026-01-17' })).toThrow(/Voraus/)
})
it('prüft EU-Länderformate und unterscheidet Nordirland bei Waren und Dienstleistungen', () => {
  const check = (id: string, ware = true, land = 'AT') =>
    legacy.ubl.euFehler(ware, id, 'DE123456789', land)
  for (const id of ['AT00', 'FRZZ', 'EL00', 'DE123456789', 'US123456789'])
    expect(check(id)).toMatch(/Kunden/)
  expect(check('ATU13585627', true, 'DE')).toMatch(/Lieferanschrift/)
  expect(check('EL123456789', true, 'GR')).toBe('')
  expect(check('XI123456789', true, 'XI')).toBe('')
  expect(check('XI123456789', false, 'XI')).toMatch(/Kunden/)
})
it('UG berücksichtigt den Verlustvortrag und reserviert mindestens ein Viertel bis auf den Cent', () => {
  const ug = (ruecklage: number, aussch: number, verlust?: number) =>
    legacy.tax.verwendungsFehler(
      { rechtsform: 'UG' },
      { kapital: { gezeichnet: 1000 }, werte: { passiva: { 'P.A.IV': -20 } } },
      100.01,
      {
        aussch,
        ruecklage,
        verlust,
      }
    )
  expect(ug(25, 75)).toMatch(/Verlustvortrag/)
  expect(ug(20, 60, 20)).toMatch(/20,01/)
  expect(ug(20.01, 60, 20)).toBe('')
  expect(ug(20.01, 60.01, 20)).toMatch(/Verlustvortrag/)
  expect(
    legacy.tax.verwendungsFehler({ rechtsform: 'gGmbH' }, {}, 200, { aussch: 1, ruecklage: 0 })
  ).toMatch(/55 AO/)
})
it('gGmbH erhält auch über die verbundene Jahresakte keine pauschale KSt-Schätzung', () => {
  const s = empty('Verein gGmbH', 2026)
  const firm = { ...fileView(s).unternehmen[0], rechtsform: 'gGmbH' }
  const next = change(s, { type: 'yearFile', mandant: 'standard', op: 'company', firm }, owner)
  expect(estimate(next)).toBeNull()
})
it('Mindesthebesatz und einfache Grundstückskürzung hängen vom Erhebungszeitraum ab', () => {
  const check = (jahr: number, steuer: object) =>
    legacy.tax.sperrgrund({ gjBis: jahr + '-12-31', steuer })
  expect(check(2026, { hebesatz: 200 })).toBe('')
  expect(check(2026, { hebesatz: 0 })).toMatch(/200/)
  expect(check(2027, { hebesatz: 279 })).toMatch(/280/)
  expect(check(2027, { hebesatz: 280 })).toBe('')
  expect(check(2024, { grundsteuerAufwand: 10 })).toMatch(/vor 2025/)
  expect(check(2025, { gezahlteGrundsteuer: 500 })).toMatch(/neu eingeben/)
  expect(check(2025, { gezahlteGrundsteuer: 500, grundsteuerAufwand: 0 })).toBe('')
  const tax = (grundsteuerAufwand: number) =>
    legacy.tax.berechne(
      { gjBis: '2025-12-31', steuer: { grundsteuerAufwand, gezahlteGrundsteuer: 500 } },
      { jahresergebnis: 10000, werte: {} }
    ).gewst.betrag
  expect(tax(0) - tax(1000)).toBe(140)
})
it('§ 4 SolzG lässt Bruchteile eines Cents entfallen', () => {
  expect(legacy.tax.soli(251)).toBe(13.8)
  expect(
    legacy.tax.berechne({ gjBis: '2026-12-31' }, { jahresergebnis: 1680, werte: {} }).kst
  ).toMatchObject({ betrag: 252, soli: 13.86 })
})
it('Quartal mit Dauerfristverlängerung behält überfällige Abgaben und die nächste Frist', async () => {
  const s = change(
    empty('Werk', 2026),
    { type: 'vatSettings', payload: { period: 'quarter', extension: true, cash: false } },
    owner
  )
  const dates = async (data: typeof s) => {
    const store = fileStore(data, 'Test', async () => data)
    const { unternehmen, abschluesse } = await store.ladeState()
    return store
      .deadlines(unternehmen, abschluesse, '2026-05-12')
      .filter((x) => x.art.startsWith('ustva'))
  }
  expect(await dates(s)).toEqual(deadlines(s, '2026-05-12').filter((x) => x.art.startsWith('ustva')))
  const filed = change(
    s,
    { type: 'fileVat', period: '2026-Q1', date: '2026-05-07', confirm: true },
    owner
  )
  expect((await dates(filed)).map((x) => x.frist)).toEqual(['2026-08-10'])
  expect(
    deadlines(s, '2026-05-12')
      .filter((x) => x.art.startsWith('ustva'))
      .map((x) => [x.art, x.frist])
  ).toEqual([
    ['ustva-pruefen', '2026-05-11'],
    ['ustva', '2026-08-10'],
  ])
})

it('§ 31 KStG rundet vor dem Soli auf volle Euro ohne doppelte Rundung', () => {
  const tax = (jahresergebnis: number, auslQuellensteuer = 0) =>
    legacy.tax.berechne(
      { gjBis: '2026-12-31', steuer: { auslQuellensteuer } },
      { jahresergebnis, werte: {} }
    ).kst
  expect(tax(1679)).toMatchObject({ betrag: 251, soli: 13.8 })
  expect(tax(1679.99)).toMatchObject({ betrag: 251, soli: 13.8 })
  expect(tax(1680, 0.25)).toMatchObject({ betrag: 252, auslQuellensteuer: 1, soli: 13.8 })
})

it('§§ 29 und 30 GmbHG berücksichtigen Vortrag und Kapitalerhalt', () => {
  const ab = { kapital: { gezeichnet: 25000 }, werte: { passiva: { 'P.A.IV': -600 } } }
  const check = (aussch: number, eigenkapital = 25400) =>
    legacy.tax.verwendungsFehler(
      { rechtsform: 'GmbH' },
      ab,
      1000,
      { aussch, ruecklage: 0 },
      { eigenkapital }
    )
  expect(check(1000)).toMatch(/Verlustvortrag/)
  expect(check(400)).toBe('')
  expect(check(400, 25399.99)).toMatch(/Kapitalerhalt/)
  expect(
    legacy.tax.verwendungsFehler({ rechtsform: 'UG' }, { ...ab, kapital: { gezeichnet: 1000 } }, 1000, {
      aussch: 200,
      ruecklage: 250,
      verlust: 0,
    })
  ).toMatch(/P.A.IV/)
})
it('Sonderbelege werden vor der Kontierung abgefangen, Entgeltminderungen im Berichtigungsmonat erfasst', () => {
  for (const typCode of ['386', '389', '261', '384']) {
    for (const flags of [{}, { kleinunternehmer: true }, { euDienst: true }]) {
      expect(
        incoming({ ...bill, typCode, reverseCharge: !!flags.euDienst }, { ...opts, ...flags }).fehler
      ).toMatch(/manuell/)
    }
  }
  const credit = { ...bill, typCode: '381', gutschrift: true }
  expect(incoming(credit, opts).fehler).toMatch(/Entgeltänderung/)
  const rows = incoming(credit, { ...opts, berichtigung: '2026-03-20' }).buchungen!
  expect(rows.map((r) => [r.datum, r.soll, r.haben])).toEqual([
    ['2026-03-20', '3300', '6300'],
    ['2026-03-20', '3300', '1406'],
  ])
})
it('§ 19 zeigt die abweichende Grenze bei Aufnahme der Tätigkeit', () => {
  expect(
    legacy.ustva.berechne([], '2026-01-01', '2026-01-31', { kleinunternehmer: true }).hinweise.join(' ')
  ).toContain('Gründungsjahr 25.000')
})

it('Kz 46 verwendet die belegte Basis statt aus 190 Euro eine falsche Tausendergrenze abzuleiten', async () => {
  const { vatReturn, elster } = await import('../packages/tax/ustva.ts')
  const rows = incoming(
    { ...bill, netto: 999.99, ust: 0, brutto: 999.99, reverseCharge: true },
    { ...opts, euDienst: true }
  ).buchungen!
  expect(month(rows, '01')).toMatchObject({ kz46: 999.99, kz47: 190 })
  const manual = legacy.ustva.berechne(
    [{ datum: '2026-01-30', soll: '1407', haben: '3837', betrag: 190 }],
    '2026-01-01',
    '2026-01-31',
    { pruefeBemessungsgrundlagen: true }
  )
  expect(manual.hinweise.join(' ')).toContain('Schätzung')
  const s = empty('GmbH', 2026)
  const closing = {
    ...fileView(s).abschluesse[0],
    buchungen: rows.map((r, i) => ({ ...r, id: 'B-' + i })),
  }
  const book = change(s, { type: 'yearFile', mandant: 'standard', op: 'save', closing }, owner)
  const r = vatReturn(book, '2026-01')
  expect(r.values['46']).toBe(99999)
  expect(elster(r)).toContainEqual({ kz: '46', text: '999' })
  const reversed = book.entries.reduce(
    (s, e) =>
      change(
        s,
        { type: 'reverseEntry', id: e.id, date: '2026-02-28', reason: 'Fehlbuchung aufheben' },
        owner
      ),
    book
  )
  const feb = vatReturn(reversed, '2026-02')
  expect(feb.values['46']).toBe(-99999)
  expect(elster(feb)).toContainEqual({ kz: '46', text: '-999' })
  expect(feb.notes.join(' ')).not.toContain('Schätzung')
  const projected = fileView(reversed).abschluesse[0].buchungen as typeof rows
  expect(month(projected, '02').kz46).toBe(-999.99)
})
