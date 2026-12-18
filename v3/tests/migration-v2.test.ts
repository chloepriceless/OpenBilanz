import legacy from '../packages/fachlogik/index.cjs'
import { balance, valid } from '../packages/accounting/index.ts'
import { change } from '../packages/core/index.ts'
import { empty, schema, type Action, type State } from '../packages/core/schema.ts'
import { reconciliation } from '../packages/banking/index.ts'
import { vatReturn } from '../packages/tax/ustva.ts'
import { applies } from '../packages/automation/rules.ts'
import { suggest } from '../packages/automation/index.ts'
import { it, expect } from 'vitest'
import { preview } from '../packages/database/migration.ts'
import { nextNumber } from '../packages/invoices/sales.ts'
import { open, validateInvoice } from '../packages/invoices/index.ts'
import { prepareLetter } from '../packages/invoices/issue.ts'
import { numberTaken } from '../packages/invoices/cancel.ts'
import { assetRegister } from '../packages/accounting/assets.ts'
import { nextYear, openingPlan } from '../packages/accounting/rollover.ts'

type Row = Record<string, unknown>
const row = (id: string, datum: string, soll: string, haben: string, betrag: number, text: string) => ({
  id,
  datum,
  soll,
  haben,
  betrag,
  text,
})
const journal = [
  row('EB-1', '2024-01-01', '0650', '9000', 3000, 'Eröffnung Büroeinrichtung'),
  row('EB-2', '2024-01-01', '9000', '2900', 3000, 'Eröffnung Stammkapital'),
  row('B-AR-1-0', '2024-03-01', '1200', '4400', 1190, 'Ausgangsrechnung RG-2024-0001 Kunde A'),
  row('B-1', '2024-03-20', '1800', '1200', 1190, 'Zahlung RG-2024-0001'),
  row('B-AR-2-0', '2024-05-01', '1200', '4400', 500, 'Ausgangsrechnung RG-2024-0002 Kunde A'),
]
const invoice = (nummer: string, datum: string, brutto: number) => ({
  id: 'AR-' + nummer,
  nummer,
  art: 'RECHNUNG',
  datum,
  faelligkeit: datum.slice(0, 8) + '28',
  kundeId: 'K-1',
  kundeSnapshot: { name: 'Kunde A' },
  positionen: [{ bezeichnung: 'Beratung', menge: 1, einzelpreis: brutto, ustSatz: 0 }],
  brutto,
  status: 'VERSENDET',
  fest: true,
})
const laptop = {
  id: 'AN1',
  bezeichnung: 'Büromöbel',
  konto: '0650',
  anschaffungsdatum: '2023-07-01',
  anschaffungskosten: 3600,
  nutzungsdauer: 3,
  methode: 'linear',
}
function file(firm: Row = {}, closing: Row = {}) {
  const data = {
    unternehmen: [
      {
        mandantId: 'm',
        name: 'Alt GmbH',
        kunden: [
          {
            id: 'K-1',
            name: 'Kunde A',
            strasse: 'Weg 1',
            plz: '12345',
            ort: 'Stadt',
            land: 'DE',
            ustId: 'DE123456789',
            email: 'kunde@example.org',
          },
        ],
        rechnungsnummern: { schema: 'RG-{JAHR}-{NR:04}', zaehler: { '2024': 3 } },
        anlagen: [laptop],
        ...firm,
      },
    ],
    abschluesse: [
      {
        id: 'A-2024',
        mandantId: 'm',
        art: 'JAHRESABSCHLUSS',
        guvVerfahren: 'GKV',
        gjVon: '2024-01-01',
        gjBis: '2024-12-31',
        stichtag: '2024-12-31',
        buchungen: journal,
        ausgangsrechnungen: [
          invoice('RG-2024-0001', '2024-03-01', 1190),
          invoice('RG-2024-0002', '2024-05-01', 500),
          { id: 'AR-x', nummer: '', status: 'ENTWURF', fest: false, brutto: 0 },
        ],
        ...closing,
      },
    ],
  }
  return new TextEncoder().encode(JSON.stringify(data))
}

it('übernimmt Kunden, Rechnungen mit eindeutiger Zahlung, Nummernkreis, § 19 und Anlagen aus V2', async () => {
  const [candidate] = await preview(file({ kleinunternehmer: 'ja' }))
  expect(candidate.blocked).toBeFalsy()
  const s = candidate.prepare()
  expect(s.contacts).toHaveLength(1)
  expect(s.contacts[0]).toMatchObject({
    name: 'Kunde A',
    kind: 'Kunde',
    email: 'kunde@example.org',
    address: { street: 'Weg 1', zip: '12345', city: 'Stadt' },
  })
  expect(s.contacts[0].vatId).toBe('DE123456789')
  expect(s.contacts[0].notes).not.toContain('USt-IdNr.')
  // Bezahlte Rechnung ist ausgeglichen, die zweite bleibt offener Posten.
  expect(s.invoices.map((i) => [i.number, i.cents, !!i.paidBy])).toEqual([
    ['RG-2024-0001', 119000, true],
    ['RG-2024-0002', 50000, false],
  ])
  expect(s.invoices[0].contactId).toBe(s.contacts[0].id)
  expect(s.entries.find((e) => e.id === s.invoices[0].paidBy)?.legacyId).toBe('B-1')
  expect(open(s).map((i) => i.number)).toEqual(['RG-2024-0002'])
  // V3 setzt den Kreis fort und vergibt keine V2-Nummer erneut.
  expect(nextNumber(s, 'invoice')).toBe('RG-2024-0003')
  expect(s.business?.small).toBe(true)
  // Anlage aus dem Vorjahr wird als Vortrag geführt und schreibt 2024 linear ab.
  const [asset] = assetRegister(s)
  expect(asset).toMatchObject({ name: 'Büromöbel', account: '0650', cost: 360000 })
  expect(asset.booking).toMatchObject({ cents: 120000, debit: '6220', credit: '0650' })
  expect(s.log.map((l) => l.action).join('\n')).toContain('Rechnungsentwürfe bleiben im V2-Original')
})

it('reserviert Nummern auch bei nicht abbildbarem Schema und ohne Zähler', async () => {
  const [candidate] = await preview(
    file(
      { rechnungsnummern: { schema: '{JAHR}/{NR}', zaehler: {} } },
      {
        ausgangsrechnungen: [invoice('RE-2024-007', '2024-03-01', 1190)],
      }
    )
  )
  const s = candidate.prepare()
  expect(nextNumber(s, 'invoice')).toBe('RE-2024-008')
  expect(s.log.some((l) => l.action.includes('nicht abbildbar'))).toBe(true)
})

it('übernimmt V2-Stornorechnung und storniertes Original nicht als offene Forderung', async () => {
  const [candidate] = await preview(
    file(
      {},
      {
        buchungen: [
          ...journal,
          row(
            'B-AR-3-0',
            '2024-06-01',
            '4400',
            '1200',
            500,
            'Stornorechnung RG-2024-0003 zu RG-2024-0002'
          ),
        ],
        ausgangsrechnungen: [
          invoice('RG-2024-0001', '2024-03-01', 1190),
          {
            ...invoice('RG-2024-0002', '2024-05-01', 500),
            status: 'STORNIERT',
            stornoDurch: 'RG-2024-0003',
          },
          { ...invoice('RG-2024-0003', '2024-06-01', 500), art: 'STORNO', stornoVon: 'RG-2024-0002' },
        ],
      }
    )
  )
  const s = candidate.prepare()
  expect(s.invoices.map((i) => i.number)).toEqual(['RG-2024-0001'])
  expect(open(s)).toHaveLength(0)
  expect(s.log.some((l) => l.action.includes('Konto 1200 zeigt'))).toBe(false)
  // Beide Nummern bleiben vergeben, auch für manuell erfasste Rechnungen.
  expect(numberTaken(s, 'RG-2024-0002')).toBe(true)
  expect(numberTaken(s, 'rg-2024-0003')).toBe(true)
  expect(numberTaken(s, 'RG-2024-0004')).toBe(false)
  expect(nextNumber(s, 'invoice')).toBe('RG-2024-0004')
  expect(() =>
    validateInvoice(s, {
      direction: 'out',
      number: 'RG-2024-0002',
      customer: 'Kunde B',
      description: 'Neue Leistung',
      cents: 10000,
      due: '2024-07-01',
    })
  ).toThrow('Rechnungsnummer bereits vergeben')
})

it('ordnet Zahlungen nur der vollständig genannten Rechnungsnummer zu', async () => {
  const [candidate] = await preview(
    file(
      {},
      {
        buchungen: [
          ...journal.slice(0, 2),
          row('B-AR-1-0', '2024-03-01', '1200', '4400', 119, 'Ausgangsrechnung R-1'),
          row('B-AR-10-0', '2024-03-01', '1200', '4400', 119, 'Ausgangsrechnung R-10'),
          row('B-1', '2024-03-20', '1800', '1200', 119, 'Zahlung R-10'),
          row('B-2', '2024-03-21', '1800', '1200', 119, 'Sammelzahlung R-1 und R-10'),
        ],
        ausgangsrechnungen: [invoice('R-1', '2024-03-01', 119), invoice('R-10', '2024-03-01', 119)],
      }
    )
  )
  const s = candidate.prepare()
  const paid = (n: string) =>
    s.entries.find((e) => e.id === s.invoices.find((i) => i.number === n)?.paidBy)?.legacyId
  // R-1 steckt nicht in R-10; die Sammelzahlung nennt beide und bleibt offen zur Zuordnung.
  expect(paid('R-10')).toBe('B-1')
  expect(paid('R-1')).toBeUndefined()
})

it('stellt in V2 festgeschriebene Rechnungen in V3 nicht erneut aus', async () => {
  const [candidate] = await preview(file({ anlagen: [] }))
  const s = candidate.prepare()
  const unpaid = s.invoices.find((i) => i.number === 'RG-2024-0002')!
  expect(unpaid.legacy).toBe(true)
  s.stationery = {
    address: { street: 'Weg 2', zip: '12345', city: 'Stadt' },
    iban: 'DE89370400440532013000',
    tax: '12/345/67890',
    email: 'info@example.org',
    phone: '',
    footer: '',
    accent: '#123456',
  }
  expect(() =>
    prepareLetter(s, {
      type: 'issue',
      id: unpaid.id,
      number: 'RG-2024-0002',
      date: '2024-05-02',
      service: '2024-05-01',
      address: { street: 'Weg 1', zip: '12345', city: 'Stadt' },
      rate: 19,
    } as Parameters<typeof prepareLetter>[1])
  ).toThrow('bereits in V2 ausgestellt')
  // Der Vermerk bleibt über den Jahreswechsel erhalten.
  const n = nextYear(s, 'Owner')
  expect(n.invoices.find((i) => i.number === 'RG-2024-0002')?.legacy).toBe(true)
})

it('trägt Anlagen mit bereits in V2 gebuchter AfA erst zum Jahreswechsel vor', async () => {
  const afa = {
    ...row('B-AfA-1-5', '2024-12-31', '6220', '0650', 1200, 'Abschreibung Büromöbel 2024'),
    afaQuelle: 'AN1:2024',
  }
  const [candidate] = await preview(file({}, { buchungen: [...journal, afa] }))
  const s = candidate.prepare()
  const { auditZip } = await import('../packages/reporting/audit.ts')
  const { unzipSync, strFromU8 } = await import('fflate')
  const { parse } = await import('csv-parse/sync')
  const files = unzipSync(await auditZip(s))
  const get = (name: string) =>
    parse(strFromU8(files[name + '.csv']), { columns: true, delimiter: ';' }) as Record<
      string,
      string
    >[]
  const [record] = get('Anlagen')
  expect(record).toMatchObject({
    QuellID: 'AN1',
    Bezeichnung: 'Büromöbel',
    Kosten: '3600,00',
    Monate: '36',
    AfABuchungID: s.entries.at(-1)!.id,
  })
  expect(get('Journal').at(-1)?.AnlageID).toBe(record.AnlageID)
  expect(strFromU8(unzipSync(await auditZip(s))['Anlagen.csv'])).toBe(strFromU8(files['Anlagen.csv']))
  // Keine zweite AfA im Importjahr.
  expect(s.assets).toHaveLength(0)
  expect(openingPlan(s).assets).toBe(1)
  const n = nextYear(s, 'Owner')
  expect(n.assets[0].registerSource).toBe('AN1')
  const rolled = unzipSync(await auditZip(n))
  expect(parse(strFromU8(rolled['Anlagen.csv']), { columns: true, delimiter: ';' })).toMatchObject([
    { QuellID: 'AN1', AnlageID: n.assets[0].id },
  ])
  const [asset] = assetRegister(n)
  expect(asset).toMatchObject({ name: 'Büromöbel', cost: 360000 })
  expect(asset.booking.cents).toBe(120000)
  expect(n.invoices.map((i) => i.number)).toEqual(['RG-2024-0002'])
})

it('übernimmt Anlagen mit in V2 stornierter AfA sofort ins Verzeichnis', async () => {
  const afa = {
    ...row('B-AfA-1-5', '2024-12-31', '6220', '0650', 1200, 'Abschreibung Büromöbel 2024'),
    afaQuelle: 'AN1:2024',
    storniert: true,
  }
  const storno = {
    ...row('B-AfA-1-5-S', '2024-12-31', '0650', '6220', 1200, 'Storno Abschreibung Büromöbel 2024'),
    afaQuelle: 'AN1:2024',
    stornoVon: 'B-AfA-1-5',
  }
  const [candidate] = await preview(file({}, { buchungen: [...journal, afa, storno] }))
  const s = candidate.prepare()
  // Ohne wirksame V2-AfA bleibt die AfA 2024 offen und wird in V3 gebucht.
  expect(s.assets).toHaveLength(1)
  expect(assetRegister(s)[0].booking.cents).toBe(120000)
  expect(openingPlan(s).issues.join(' ')).toContain('offene Abschreibungen')
})

it('sperrt eine unplausible V2-Nutzungsdauer, bevor ein AfA-Plan entsteht', async () => {
  const started = Date.now()
  const [candidate] = await preview(file({ anlagen: [{ ...laptop, nutzungsdauer: '50000000' }] }))
  expect(candidate.blocked).toBe(true)
  expect(candidate.title).toContain('Büromöbel (Nutzungsdauer über 100 Jahre)')
  expect(Date.now() - started).toBeLessThan(1000)
})

it('sperrt abweichendes Wirtschaftsjahr, eigene Konten und nicht abbildbare Anlagen mit Begründung', async () => {
  const [shifted] = await preview(
    file({}, { gjVon: '2024-07-01', gjBis: '2025-06-30', stichtag: '2025-06-30' })
  )
  expect(shifted.blocked).toBe(true)
  expect(shifted.title).toContain('Abweichendes Wirtschaftsjahr 2024-07-01 bis 2025-06-30')

  const [own] = await preview(
    file(
      { eigeneKonten: [{ nr: '4711', name: 'Sondererlöse', seite: 'ERTRAG' }] },
      { buchungen: [...journal, row('B-9', '2024-06-01', '1800', '4711', 50, 'Sonder')] }
    )
  )
  expect(own.blocked).toBe(true)
  expect(own.title).toContain('4711 (eigenes Konto Sondererlöse)')

  const [declining] = await preview(file({ anlagen: [{ ...laptop, methode: 'degressiv' }] }))
  expect(declining.blocked).toBe(true)
  expect(declining.title).toContain('Büromöbel (degressive AfA)')
})

it('sperrt den Jahreswechsel nach Abweichung zum V2-Abschluss nicht dauerhaft', async () => {
  const [candidate] = await preview(file({ anlagen: [] }))
  const s = candidate.prepare()
  const plan = openingPlan(s)
  expect(plan.issues.join(' ')).not.toContain('Abweichung')
  expect(plan.deviation).toContain('Abweichung zum importierten V2-Abschluss')
  expect(plan.warnings).toContain(plan.deviation)
  const n = nextYear(s, 'Owner')
  expect(n.log.some((l) => l.action.startsWith('Bestätigt · Abweichung'))).toBe(true)
})

it('übernimmt V2-Kontierungsregeln in Reihenfolge und beschränkt sie auf Bankumsätze', async () => {
  const kontierungsregeln = [
    { muster: ' Verlag ', konto: '6815' },
    { muster: 'Verlag West', konto: '6300' },
  ]
  const [candidate] = await preview(file({ kontierungsregeln }))
  const s = candidate.prepare()
  expect(s.rules.map((r) => r.account)).toEqual(['6815', '6300'])
  const row = {
    id: 'bank',
    date: '2024-06-07',
    cents: 100_000_000_000,
    text: 'VERLAG WEST',
    incoming: false,
  }
  expect(suggest(s, row).account).toBe('6815')
  expect(suggest(s, { ...row, incoming: true }).account).toBe('6815')
  expect(applies(s.rules[0], row.text)).toBe(false)
  const [bad] = await preview(
    file({ kontierungsregeln: [{ muster: 'West', konto: '99999' }, ...kontierungsregeln] })
  )
  expect(bad.notes?.join()).toContain('Regelnummern 1')
  const paused = bad.prepare()
  expect(paused.rules.every((r) => r.paused)).toBe(true)
  expect(paused.log.some((l) => l.action.includes('Regelnummern 1'))).toBe(true)
})

it('erkennt die zusammengehörigen Zeilen der V2-Bankvorschau ohne den Abschluss zu verändern', async () => {
  const importFp = 'bank|2024-06-07|11900|C|sommer'
  const buchungen = [
    { ...row('B-CAMT-1234-0', '2024-06-07', '1800', '4400', 100, 'Sommer'), importFp },
    { ...row('B-CAMT-1234-0-1', '2024-06-07', '1800', '3806', 19, 'USt 19 % · Sommer'), importFp },
  ]
  const load = async (rows: Row[]) => {
    const [c] = await preview(file({ anlagen: [] }, { buchungen: rows, ausgangsrechnungen: [] }))
    return c.prepare()
  }
  const s = await load(buchungen)
  expect(s.entries[1].taxOf).toBe(s.entries[0].id)
  expect(s.entries.map((e) => e.cents)).toEqual([10000, 1900])
  expect(s.original?.closing.buchungen).toEqual(buchungen)
  s.bank.push({ id: 'b', date: '2024-06-07', incoming: true, cents: 11900, text: 'Sommer' })
  expect(reconciliation(s)[0].entry).toBe(s.entries[0].id)
  expect(vatReturn(s, '2024-06').values).toEqual({ '81': 10000, '83': 1900 })
  for (const change of [
    { importFp: 'andere Buchung' },
    { betrag: 18 },
    { storniert: true },
    { haben: '3801' },
  ]) {
    const other = await load([buchungen[0], { ...buchungen[1], ...change }])
    expect(other.entries[0].split).toBeUndefined()
    expect(other.entries[1].taxOf).toBeUndefined()
  }
})

it('gleiche Rechnung in V2 und V3 ergibt dieselben Kontensalden, GuV und Voranmeldung bis zum Ausgleich', async () => {
  const datum = '2024-03-04'
  const original = {
    ...invoice('R-111', datum, 226),
    positionen: [
      { bezeichnung: 'Service', menge: 1, einzelpreis: 100, ustSatz: 19 },
      { bezeichnung: 'Buch', menge: 1, einzelpreis: 100, ustSatz: 7 },
    ],
  }
  const buchungen = legacy.invoices.buchungenAusRechnung(original, '1')
  const [candidate] = await preview(
    file({ anlagen: [] }, { buchungen, ausgangsrechnungen: [original] })
  )
  const imported = candidate.prepare()
  const run = (s: State, a: Action) =>
    schema.parse(change(s, a, { tenant: 'test', name: 'Ada', role: 'owner' }))
  const address = { street: 'Weg 2', zip: '12345', city: 'Stadt' }
  const base = empty('Alt GmbH', 2024)
  base.stationery = {
    address,
    iban: 'DE89370400440532013000',
    tax: '123',
    email: 'info@example.org',
    phone: '',
    footer: '',
    accent: '#123456',
  }
  base.invoices.push({
    id: 'new',
    customer: 'Kunde A',
    description: 'Rechnung',
    cents: 22600,
    due: '2024-03-28',
    direction: 'out',
    lines: original.positionen.map((p) => ({
      text: p.bezeichnung,
      quantity: p.menge,
      unitCents: p.einzelpreis * 100,
      rate: p.ustSatz,
    })),
  })
  const issued = run(base, {
    type: 'issue',
    id: 'new',
    number: original.nummer,
    date: datum,
    service: datum,
    address,
  })
  function pay(s: State) {
    const row = { id: 'bank', text: 'Zahlung R-111', date: '2024-03-11', cents: 22600, incoming: true }
    expect(suggest(s, row).credit).toBe('1200')
    const draft = run(s, {
      type: 'booking',
      payload: { date: row.date, text: row.text, cents: row.cents, debit: '1800', credit: '1200' },
    })
    const posted = run(draft, { type: 'approve', id: draft.drafts.at(-1)!.id })
    return run(posted, { type: 'payment', id: s.invoices[0].id, entry: posted.entries.at(-1)!.id })
  }
  for (const [a, b] of [
    [imported, issued],
    [pay(imported), pay(issued)],
  ]) {
    expect(balance(a).totals).toEqual(balance(b).totals)
    expect(balance(a).closing.werte.guv).toEqual(balance(b).closing.werte.guv)
    expect(open(a).map((i) => i.outstanding)).toEqual(open(b).map((i) => i.outstanding))
    expect(vatReturn(a, '2024-03').values).toEqual(vatReturn(b, '2024-03').values)
    expect(vatReturn(b, '2024-03').due).toBe(2600)
  }
  const storno = { ...original, art: 'STORNO', nummer: 'S-1', datum: '2024-04-04' }
  const expected = legacy.invoices.buchungenAusRechnung(storno, '2')
  const done = run(issued, {
    type: 'cancelInvoice',
    id: 'new',
    number: storno.nummer,
    date: storno.datum,
    reason: 'Fehler',
  })
  expect(
    done.entries
      .slice(buchungen.length)
      .map((e) => [e.debit, e.credit, e.cents])
      .sort()
  ).toEqual(expected.map((b) => [b.soll, b.haben, Math.round(b.betrag * 100)]).sort())
})

it('hält Buchungen vor dem Rumpfgeschäftsjahr aus dem V3-Journal heraus', async () => {
  const b = row('B1', '2024-02-29', '6300', '1800', 100, 'Miete')
  const short = { gjVon: '2024-03-01', ausgangsrechnungen: [], buchungen: [b] }
  const [whole, one] = await preview(file({}, short), '', true)
  expect(whole.blocked).toBe(true)
  expect(one.issues).toHaveLength(1)
  expect(() => one.prepare({ 0: '2024-02-28' })).toThrow(/Ersatzdatum/)
  const state = one.prepare({ 0: '2024-03-01' })
  expect(balance(state).closing.gjVon).toBe('2024-03-01')
  expect(state.entries[0].date).toBe('2024-03-01')
  expect(state.original?.closing.buchungen).toEqual([b])
  expect(() => valid(state, { ...state.entries[0], date: b.datum })).toThrow(/Geschäftsjahr/)
  const [locked] = await preview(file({}, { ...short, buchungen: [{ ...b, fest: true }] }))
  expect(() => locked.prepare({ 0: '2024-03-01' })).toThrow(/Festgeschriebene/)
  const [duplicates] = await preview(file({}, { buchungen: [b, b] }))
  expect(duplicates.blocked).toBe(true)
})

it('kombiniert Bestand ohne Buchwert und bereits gebuchte AfA im Brutto-Anlagenspiegel', async () => {
  const { journalSource } = await import('../packages/accounting/statements.ts')
  const { grossAssets } = await import('../packages/accounting/fiscal.ts')
  const { acquisitions } = await import('../packages/accounting/assets.ts')
  const anlagen = [
    { ...laptop, anschaffungsdatum: '2023-01-03', anschaffungskosten: 3200, nutzungsdauer: 1 },
    {
      ...laptop,
      id: 'B1',
      anschaffungsdatum: '2024-01-03',
      anschaffungskosten: 1700,
      nutzungsdauer: 1,
    },
  ]
  const buchungen = [
    row('KA', '2024-01-01', '1800', '2900', 37500, 'Kapital'),
    row('AN', '2024-01-03', '0650', '1800', 1700, 'Zugang'),
    { ...row('AF', '2024-12-31', '6220', '0650', 1700, 'AfA'), afaQuelle: 'B1:2024' },
  ]
  const [c] = await preview(file({ anlagen }, { buchungen, ausgangsrechnungen: [] }))
  const s = c.prepare()
  expect(acquisitions(s)).toHaveLength(0)
  const columns = grossAssets(journalSource(s).firm, '2024-01-01', '2024-12-31', {}, [])
  expect(columns[0].values).toMatchObject({
    gross: 4900,
    'gross.addition': 1700,
    'accDepr.DeprPeriod': 1700,
    'accDepr.beginning': 3200,
    all: 0,
  })
  expect(nextYear(s, 'Buchhaltung').assets).toHaveLength(2)
})
it.each([
  'Teilzahlung R-1.10',
  'Teilzahlung AR.R-1',
  'Teilzahlung R-10',
  'Sammelzahlung R-1 und R-10',
  'Zahlung R-999',
  'Zahlung ohne Referenz',
])('gleicht eine Forderung beim Import nicht allein nach Betrag aus · %s', async (text) => {
  const [candidate] = await preview(
    file(
      { anlagen: [] },
      {
        buchungen: [row('B-1', '2024-03-20', '1800', '1200', 119, text)],
        ausgangsrechnungen: [invoice('R-1', '2024-03-01', 119), invoice('R-10', '2024-03-01', 238)],
      }
    )
  )
  const s = candidate.prepare()
  expect(s.invoices.map((i) => i.paidBy)).toEqual([undefined, undefined])
  expect(open(s).map((i) => i.outstanding)).toEqual([11900, 23800])
  const { auditZip } = await import('../packages/reporting/audit.ts')
  const { unzipSync } = await import('fflate')
  expect(unzipSync(await auditZip(s))['Zahlungen.csv']).toBeUndefined()
})

it('erhält Positionen und das Datum der ausgestellten Rechnungen samt Bezug zu beiden Journalzeilen', async () => {
  const { auditZip } = await import('../packages/reporting/audit.ts')
  const { unzipSync, strFromU8 } = await import('fflate')
  const { parse } = await import('csv-parse/sync')
  const issued = {
    ...invoice('AR-M', '2024-03-05', 119),
    leistungsdatum: '2024-03-04',
    buchungId: 'B-AR-515-0',
    positionen: [{ bezeichnung: 'Montage', menge: 1, einzelpreis: 100, ustSatz: 19 }],
  }
  const [candidate] = await preview(
    file(
      { anlagen: [] },
      {
        buchungen: legacy.invoices.buchungenAusRechnung(issued, '515'),
        ausgangsrechnungen: [issued],
      }
    )
  )
  const s = candidate.prepare()
  const files = unzipSync(await auditZip(s))
  const get = (name: string) =>
    parse(strFromU8(files[name + '.csv']), { columns: true, delimiter: ';' }) as Record<
      string,
      string
    >[]
  const id = s.invoices[0].id
  expect(get('Rechnungen')).toMatchObject([
    { RechnungID: id, Datum: '2024-03-05', Leistung: '2024-03-04', Quellbuchung: 'B-AR-515-0' },
  ])
  expect(get('Positionen')).toMatchObject([
    { RechnungID: id, Beschreibung: 'Montage', Netto: '100,00', Steuersatz: '19' },
  ])
  const rows = get('Journal')
  expect(rows).toHaveLength(2)
  expect(rows.every((x) => x.RechnungID === id && x.VorgangID === rows[0].VorgangID)).toBe(true)
})

it.each([
  ['2024', 'Wertstellung 05.03.2024 Kunde', false],
  ['119', 'Überweisung 119,00 EUR', false],
  ['R-1', 'Überweisung R-1.', true],
  ['R-1.10', 'Überweisung R-1.10', true],
] as const)('erkennt nur vollständige Rechnungsreferenzen · %s und %s', async (nr, text, paid) => {
  const [candidate] = await preview(
    file(
      { anlagen: [] },
      {
        buchungen: [row('B-1', '2024-03-20', '1800', '1200', 119, text)],
        ausgangsrechnungen: [invoice(nr, '2024-03-01', 119)],
      }
    )
  )
  const s = candidate.prepare()
  expect(s.invoices[0].paidBy).toBe(paid ? s.entries[0].id : undefined)
})

it('erhält bei Skonto die Steueraufteilung der Jahresakte auch nach dem Vortrag', async () => {
  const original = {
    ...invoice('R-2468', '2024-03-04', 226),
    positionen: [
      { bezeichnung: 'Service', menge: 1, einzelpreis: 100, ustSatz: 19 },
      { bezeichnung: 'Buch', menge: 2, einzelpreis: 50, ustSatz: 7 },
    ],
  }
  const buchungen = legacy.invoices.buchungenAusRechnung(original, '1')
  const [candidate] = await preview(
    file({ anlagen: [] }, { buchungen, ausgangsrechnungen: [original] })
  )
  const imported = candidate.prepare()
  const run = (s: State, a: Action) =>
    schema.parse(change(s, a, { tenant: 't', name: 'Ada', role: 'owner' }))
  const { post } = await import('./postings.ts')
  const { auditZip } = await import('../packages/reporting/audit.ts')
  const { unzipSync } = await import('fflate')
  for (const initial of [imported, nextYear(imported, 'Ada')]) {
    const s = post(initial, {
      date: initial.year + '-04-04',
      cents: 21922,
      debit: '1800',
      credit: '1200',
      text: 'Überweisung R-2468',
    })
    const action = {
      type: 'settlePayment',
      id: s.invoices[0].id,
      entry: s.entries.at(-1)!.id,
      reason: 'Skonto',
    } as const
    expect(() => run(s, { ...action, rate: 19 })).toThrow(/Steuersatz/)
    const paid = run(s, action)
    expect(open(paid)).toHaveLength(0)
    const split = paid.invoices[0].allowance!.split
    expect(split).toHaveLength(2)
    expect(split).toContainEqual({ rate: 7, net: 300, tax: 21 })
    expect(split).toContainEqual({ rate: 19, net: 300, tax: 57 })
    expect(vatReturn(paid, initial.year + '-04')).toMatchObject({
      blocked: [],
      values: { 81: -300, 86: -300, 83: -78 },
    })
    const zip = unzipSync(await auditZip(paid))
    expect(zip['Zahlungen.csv']).toBeDefined()
    const undone = run(paid, { type: 'undoPayment', id: action.id, entry: action.entry })
    expect(vatReturn(undone, initial.year + '-04').due).toBe(0)
  }
})

it('stellt mehrere Zahlungen mit derselben Referenz vor dem OP-Ausgleich zur Prüfung', async () => {
  const [candidate] = await preview(
    file(
      { anlagen: [] },
      {
        buchungen: [
          row('a', '2024-03-05', '1800', '1200', 30, 'Teilzahlung R-111'),
          row('b', '2024-03-06', '1800', '1200', 119, 'Zahlung R-111'),
        ],
        ausgangsrechnungen: [invoice('R-111', '2024-03-01', 119)],
      }
    )
  )
  expect(candidate.prepare().invoices[0].paidBy).toBeUndefined()
})

it('berichtigt bei einer sonstigen EU-Leistung den belegten Erlös statt eines unklaren Nullsteuersatzes', async () => {
  const original = { ...invoice('R-EU', '2024-03-04', 200), besonderheit: 'INNERGEM_LEISTUNG' }
  const buchungen = legacy.invoices.buchungenAusRechnung(original, '1')
  const [candidate] = await preview(
    file({ anlagen: [] }, { buchungen, ausgangsrechnungen: [original] })
  )
  const { post } = await import('./postings.ts')
  const imported = candidate.prepare()
  for (const initial of [imported, nextYear(imported, 'Ada')]) {
    const s = post(initial, {
      date: initial.year + '-04-04',
      cents: 19400,
      text: 'Überweisung R-EU',
      debit: '1800',
      credit: '1200',
    })
    const paid = schema.parse(
      change(
        s,
        { type: 'settlePayment', id: s.invoices[0].id, entry: s.entries.at(-1)!.id, reason: 'Skonto' },
        { tenant: 't', role: 'owner', name: 'Ada' }
      )
    )
    expect(paid.entries.at(-1)).toMatchObject({ debit: '4336', credit: '1200', cents: 600 })
    expect(vatReturn(paid, s.year + '-04')).toMatchObject({ blocked: [], values: { 21: -600 } })
  }
})
