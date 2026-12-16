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
  // Keine zweite AfA im Importjahr.
  expect(s.assets).toHaveLength(0)
  expect(openingPlan(s).assets).toBe(1)
  const n = nextYear(s, 'Owner')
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
