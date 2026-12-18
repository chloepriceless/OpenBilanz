// Synthetic fixtures only. No accounting file, network or credentials are read.
import { statement, type Taxonomy } from '../packages/accounting/statements.ts'
import { version } from '../packages/core/version.ts'

function cases(edition: Taxonomy) {
  const firm = {
    name: 'Testbetrieb GmbH',
    rechtsform: 'GmbH',
    steuernummer: '5133081508159',
    strasse: 'Testweg 1',
    plz: '12345',
    ort: 'Musterstadt',
  }
  const closing = {
    art: 'JAHRESABSCHLUSS',
    gjVon: '2026-01-01',
    gjBis: '2026-12-31',
    stichtag: '2026-12-31',
    kapital: { gezeichnet: 25000, eingezahlt: 25000 },
    werte: { aktiva: { 'B.IV': 25150 }, guv: { 'gkv.1': 150 } },
  }
  const tax = {
    status: 'E',
    basis: 'HAOE',
    business: 'Handel & Service',
    country: 'Deutschland',
    house: '1',
    previous: '25000',
    correction: '0',
    contribution: '0',
    distribution: '0',
    assets: 'none',
    accounts: '1800;25150\n2900;-25000\n4400;-150',
  }
  const opening = {
    art: 'EROEFFNUNGSBILANZ',
    stichtag: closing.gjVon,
  }
  const noComparison = { previous: '', correction: '', contribution: '', distribution: '' }
  const equipment = {
    konto: '0650',
    anschaffungsdatum: '2026-01-01',
    anschaffungskosten: 1200,
    nutzungsdauer: 6,
  }
  function payload(data = {}, fields = {}, company = {}) {
    return statement(
      { ...firm, ...company },
      { ...closing, ...data, ebilanz: { ...tax, ...fields } },
      edition
    ).xml(true)
  }
  return {
    Jahresabschluss: payload(),
    Steuerbilanz: payload({}, { basis: 'AO' }, { wirtschaftsidnr: 'DE123456788-00001' }),
    Vorlaeufig: payload({}, { status: 'V' }),
    Rumpfjahr: payload({ gjVon: '2026-07-01' }, { revision: 'G' }),
    Eroeffnung: payload(
      { ...opening, werte: { aktiva: { 'B.IV': 25000 } } },
      { ...noComparison, accounts: '1800;25000\n2900;-25000' }
    ),
    EroeffnungOhneSteuernummer: payload(
      { ...opening, werte: { aktiva: { 'B.IV': 25000 } } },
      { ...noComparison, office: '5133', accounts: '1800;25000\n2900;-25000' },
      { steuernummer: '' }
    ),
    EroeffnungAnlage: payload(
      { ...opening, werte: { aktiva: { 'B.IV': 24000, 'A.II': 1000 } } },
      { ...noComparison, assets: 'register', accounts: '0650;1000\n1800;24000\n2900;-25000' },
      {
        anlagen: [
          { ...equipment, anschaffungsdatum: '2025-01-01', abgangDatum: '2026-03-05' },
          { ...equipment, anschaffungsdatum: '2026-02-01' },
        ],
      }
    ),
    UG: payload(
      { guvVerfahren: 'UKV', werte: { aktiva: { 'B.IV': 25150 }, guv: { 'ukv.1': 150 } } },
      { revision: 'B' },
      { name: 'Testbetrieb UG (haftungsbeschränkt)', rechtsform: 'UG' }
    ),
    gGmbH: payload(
      { guvVerfahren: 'KLEINST', werte: { aktiva: { 'B.IV': 25150 }, guv: { 'kst.1': 150 } } },
      {},
      { name: 'Testbetrieb gGmbH', rechtsform: 'gGmbH' }
    ),
    Verlust: payload(
      { werte: { passiva: { 'P.C.2': 1000 }, guv: { 'gkv.8': 26000 } } },
      { accounts: '1800;-1000\n2900;-25000\n6310;26000' }
    ),
    Ausgeglichen: payload(
      { werte: { aktiva: { 'B.IV': 25000 }, guv: { 'gkv.1': 150, 'gkv.8': 150 } } },
      { accounts: '1800;25000\n2900;-25000\n4400;-150\n6815;150' }
    ),
    Ueberleitung: payload(
      { werte: { aktiva: { 'B.IV': 25100 }, guv: { 'gkv.1': 150, 'gkv.8': 50 } } },
      {
        basis: 'HGBM',
        accounts: '1800;25100\n2900;-25000\n4400;-150\n6815;50',
        changes: 'P.B.3;gkv.8;10;6815',
      }
    ),
    MicroUeberleitung: payload(
      {
        guvVerfahren: 'KLEINST',
        werte: { aktiva: { 'B.IV': 25100 }, guv: { 'kst.1': 150, 'kst.6': 50 } },
      },
      {
        basis: 'HGBM',
        accounts: '1800;25100\n2900;-25000\n4400;-150\n6815;50',
        changes: 'P.B.3;kst.6;10;6815\nB.IV;kst.1;5;4400;1800',
      }
    ),
    Anlage: payload(
      { werte: { aktiva: { 'B.IV': 23950, 'A.II': 1000 }, guv: { 'gkv.1': 150, 'gkv.7': 200 } } },
      {
        assets: 'register',
        accounts: '1800;23950\n0650;1000\n2900;-25000\n4400;-150\n6220;200',
      },
      { anlagen: [equipment] }
    ),
  }
}

process.stdout.write(JSON.stringify({ version, '6.9': cases('6.9'), '6.10': cases('6.10') }))
