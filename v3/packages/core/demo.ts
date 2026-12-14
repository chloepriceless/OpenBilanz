import { empty, id } from './schema.ts'
export function demo(year = new Date().getFullYear()) {
  const s = empty('Hafenblick GmbH', year)
  const add = (
    date: string,
    text: string,
    cents: number,
    debit: string,
    credit: string,
    proof?: string
  ) => s.entries.push({ id: id(), date, text, cents, debit, credit, locked: false, proof })
  add(year + '-01-01', 'Stammkapital', 2500000, '1800', '2900', 'Kontoauszug')
  const names = ['Studio Elbe', 'Nordwerk', 'Küstenkontor', 'Watt & Co.']
  const count = year === new Date().getFullYear() ? new Date().getMonth() + 1 : 12
  const dates = (month: number, day = 1) =>
    year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0')
  for (let m = 1; m <= count; m++) {
    add(dates(m), 'Atelier · Monatsmiete', 182000, '6310', '1800', 'Miete.pdf')
    add(
      dates(m, 3),
      names[m % 4] + ' · Designprojekt',
      [680, 752, 550, 862, 640, 910, 845, 940, 748, 1056, 932, 1140][m - 1] * 1000,
      '1800',
      '4000',
      'Rechnung.pdf'
    )
    add(
      dates(m, 5),
      'Studioausstattung',
      125000 + ((m * 65300) % 272000),
      m === 1 ? '0650' : '6815',
      '1800',
      m < count - 1 ? 'Einkauf.pdf' : undefined
    )
  }
  add(dates(count, 3), 'Nordwerk · Abschlag', 425000, '1800', '4000', 'Abschlag.pdf')
  s.invoices = [
    {
      id: id(),
      customer: 'Nordwerk',
      description: 'Markenentwicklung',
      direction: 'out',
      cents: 425000,
      due: dates(1),
    },
    {
      id: id(),
      customer: 'Studio Elbe',
      description: 'Webdesign',
      direction: 'out',
      cents: 258000,
      due: dates(12, 28),
    },
  ]
  s.items.push(
    {
      id: id(),
      date: dates(1),
      kind: 'Vertrag',
      monthly: true,
      name: 'Cloud-Hosting',
      cents: 4990,
      notes: 'Monatlicher Abschlag',
    },
    {
      id: id(),
      date: dates(1),
      kind: 'Depot',
      name: 'Beispieldepot',
      cents: 1200000,
      current: 1284000,
      notes: 'Beispielbewertung',
    }
  )
  s.rules.push({ id: id(), contains: 'Hetzner', maxCents: 50000, account: '6805' })
  s.bank.push(
    { id: id(), date: dates(count, 3), text: 'Hetzner · Cloud', cents: 4990, incoming: false },
    { id: id(), date: dates(count, 3), text: 'Nordwerk · Abschlag', cents: 425000, incoming: true }
  )
  s.drafts.push({
    id: id(),
    by: 'Beispiel',
    value: {
      type: 'booking',
      payload: {
        date: dates(count, 4),
        text: 'Bürobedarf',
        debit: '6815',
        credit: '1800',
        cents: 8320,
      },
    },
  })
  return s
}
