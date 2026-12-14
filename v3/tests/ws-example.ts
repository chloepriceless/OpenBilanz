const row = (y: number, ...cells: [number, string][]) => cells.map(([x, str]) => ({ x, y, str }))
const header = row(650, [57, 'Pos.'], [99, 'Artikel'], [385, 'Einzelpreis'], [485, 'Betrag'])
export function example(type: string) {
  return [
    [
      ...row(720, [56, 'WS Weinmann & Schanz GmbH']),
      ...row(690, [56, type + ' Nr. Test']),
      ...header,
      ...row(600, [57, '1'], [99, 'A-12'], [280, '3 Stk.'], [385, '1,00 EUR'], [485, '3,00 EUR']),
      ...row(585, [99, 'Testartikel']),
      ...row(570, [99, 'blau']),
      ...row(550, [99, 'Grundrabatt'], [385, '16,67 %']),
      ...row(535, [99, 'Nettopreis'], [385, '0,83 EUR'], [485, '2,50 EUR']),
      ...row(500, [99, 'Kommission Testauftrag']),
    ],
    [
      ...header,
      ...row(540, [99, 'Gesamt'], [485, '2,50 EUR']),
      ...row(525, [99, 'USt 19,00 % von: 2,50 EUR'], [485, '0,48 EUR']),
      ...row(510, [99, 'Endbetrag'], [485, '2,98 EUR']),
    ],
  ]
}
