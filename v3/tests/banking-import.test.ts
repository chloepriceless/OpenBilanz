import { it, expect } from 'vitest'
import { parseBank, parseBankStatement } from '../packages/banking/index.ts'

it('Bankimport CSV überspringt 0,00-Zeilen und zählt sie statt abzubrechen', () => {
  const csv = 'Datum;Text;Betrag;Referenz\n2026-01-01;Info;0,00;a\n2026-01-02;Miete;-100,00;b\n2026-01-03;Hinweis;-0;c'
  const result = parseBankStatement(csv, 'csv')
  expect(result.skipped).toBe(2)
  expect(result.rows).toHaveLength(1)
  expect(result.rows[0]).toMatchObject({ cents: 10000, incoming: false, sourceId: 'b' })
  expect(parseBank(csv, 'csv')).toHaveLength(1)
  expect(() => parseBank('Datum;Text;Betrag\n2026-01-01;Info;0,00', 'csv')).toThrow(/0,00/)
})

it('Bankimport MT940 überspringt 0,00-Umsätze und bucht zum Buchungsdatum', () => {
  const sta = [
    ':60F:C260301EUR10,00',
    ':61:2603020302C0,00NTRFNONREF',
    ':86:Info',
    ':61:2603050304D5,00NTRFNONREF',
    ':86:?20Gebühr',
    ':62F:C260331EUR5,00',
  ].join('\n')
  const result = parseBankStatement(sta, 'mt940')
  expect(result.skipped).toBe(1)
  expect(result.rows).toEqual([{ date: '2026-03-04', text: 'Gebühr', cents: 500, incoming: false }])
})
