const x = [30, 59, 116, 187, 328, 371, 428, 484, 541]
const row = (y: number, ...values: string[]) =>
  values.flatMap((str, i) => (str ? [{ str, x: x[i], y }] : []))
const header = () =>
  row(
    630,
    'Pos.',
    'Referenz',
    'Artikelnummer',
    'Beschreibung',
    'Menge',
    'Listenpreis',
    'Nettopreis',
    'Nettowert',
    'L/B'
  )
export function basket() {
  return [
    [
      ...row(710, 'Warenkorb-Nummer', '', 'Beispiel'),
      ...header(),
      ...row(
        610,
        '100',
        'Intern',
        'A100',
        'Adapter',
        '2,000',
        '50,00 EUR',
        '7,50 EUR',
        '15,00 EUR',
        'L'
      ),
      ...row(601, '', '', '', 'klein', 'Stück'),
    ],
    [
      ...header(),
      ...row(610, '500', '', 'B500', 'Kabel', '1,500', '12,00 EUR', '2,20 EUR', '3,30 EUR', 'B'),
      ...row(601, '', '', '', 'rot', 'm'),
      ...row(580, '', '', '', 'Gesamtwert', '', '118,00 EUR', '-', '18,30 EUR'),
    ],
  ]
}
