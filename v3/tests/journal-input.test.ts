import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
import { cents, vatCents } from '../packages/core/schema.ts'
import legacy from '../packages/fachlogik/index.cjs'

const require = createRequire(import.meta.url)
const edit = require('../packages/fachlogik/buchungspruefung.js').bearbeite
const compare = require('../packages/fachlogik/import-protokoll.js').dubletten
const transfer = require('../packages/fachlogik/umbuchung.js').buchungen
const templates = require('../packages/fachlogik/vorlagen.js')
const utils = require('../packages/fachlogik/booking-utils.js')
const row = { datum: '2025-08-31', text: 'Miete', soll: '6310', haben: '1800' }

it('wählt einen möglichen früheren Bankimport mit Zeichenfehler in der Jahresakte vorsorglich ab', () => {
  const prior = { importFp: 'bank|2026-03-05|500|D|geb\ufffdhr m\ufffdrz' }
  const t = { datum: '2026-03-05', betrag: 5, eingang: false, zweck: 'Gebühr März' }
  const cases = [t, { ...t, datum: '2026-03-06' }, { ...t, betrag: 6 }, { ...t, eingang: true }]
  expect(compare('bank', cases, [prior])).toEqual([true, false, false, false])
  expect(compare('bank', [t], [{ ...prior, storniert: true }])).toEqual([false])
})

it.each([
  ['1.234,56', 1234.56],
  ['1234.56', 1234.56],
  ['1.234', 1234],
  ['+1.234,00', 1234],
  ['0,01', 0.01],
  [1234.56, 1234.56],
] as const)(
  'bewahrt den gespeicherten Betrag %s bei Textkorrektur und DATEV-Abgleich',
  (betrag, value) => {
    const original = Object.freeze({ ...row, betrag })
    const r = edit(original, { betrag: String(value).replace('.', ','), text: 'Büromiete' })
    expect(r.ok).toBe(true)
    expect(r.buchung).toEqual({ ...original, text: 'Büromiete' })
    expect(r.aenderungen).toEqual([{ feld: 'text', alt: row.text, neu: 'Büromiete' }])
    expect(
      compare(
        'datev',
        [
          { ...row, betrag: value },
          { ...row, betrag: value + 0.01 },
        ],
        [original]
      )
    ).toEqual([true, false])
    expect(templates.anwenden(original, row.datum).betrag).toBe(value)
  }
)

it('erkennt echte Betragsänderungen und schützt feste Buchungen und Stornos', () => {
  const original = { ...row, betrag: '1.234,56' }
  const fields = { betrag: '1.234,57' }
  expect(edit(original, fields)).toMatchObject({
    ok: true,
    buchung: { betrag: 1234.57 },
    aenderungen: [{ feld: 'betrag', alt: '1.234,56', neu: 1234.57 }],
  })
  for (const flags of [{ fest: true }, { stornoVon: 'A' }])
    expect(edit({ ...original, ...flags }, fields).ok).toBe(false)
  expect(edit(original, { betrag: 1.234 }).ok).toBe(false)
})

it('akzeptiert gängige Centbeträge in Buchung, Umbuchung und Steuerfeld gleich', () => {
  for (const input of [
    '1234,56',
    '1.234,56',
    '1234.56',
    '1 234,56',
    '1\u00a0234,56',
    '1\u202f234,56',
    '1.234,56 €',
    '€1.234,56',
    '1234,56 EUR',
  ]) {
    expect(cents(input)).toBe(123456)
    expect(vatCents('83', '-' + input)).toBe(-123456)
    expect(edit({ ...row, betrag: 1 }, { betrag: input }).buchung.betrag).toBe(1234.56)
    const result = transfer({ von: '1800', nach: '1600', betrag: input, ueberTransit: true })
    expect(result.buchungen).toMatchObject([{ betrag: 1234.56 }, { betrag: 1234.56 }])
  }
  expect(cents('1.234.567,89')).toBe(123456789)
  expect(cents('0.01')).toBe(1)
  expect(cents('+12,55')).toBe(1255)
  expect(cents(',50')).toBe(50)
  expect(cents('.05')).toBe(5)
  expect(() => vatCents('83', '-+12,55')).toThrow()
  expect(() => cents('++12,55')).toThrow()
  expect(vatCents('83', '0')).toBe(0)
})

it('weist ungültige und mehrdeutige Eingaben vollständig ab', () => {
  for (const betrag of [
    '1.23,45',
    '12,34,56',
    '12,34mals',
    '12e3',
    '1.2.3',
    '1 2 3',
    '1.234.56',
    '1,234.56',
    '12,345',
    '12.345',
    '1€2',
    '12,34.56',
    '1,2.3',
    '1 23,45',
    '1.234.567,891',
    '€12€',
  ]) {
    expect(() => cents(betrag), betrag).toThrow()
    expect(() => vatCents('83', betrag), betrag).toThrow()
    expect(edit({ ...row, betrag: 12 }, { betrag }).ok, betrag).toBe(false)
    expect(transfer({ von: '1800', nach: '1600', betrag }).buchungen, betrag).toEqual([])
  }
  expect(legacy.calc.buchungsbetrag('12.345')).toBe(12345)
})

it('kopiert in den richtigen Kalendermonat des Geschäftsjahres', () => {
  const a = { gjVon: '2025-07-01', gjBis: '2026-06-30', stichtag: '2026-06-30' }
  expect(utils.copyDate({ ...a, letztesErfassungsdatum: '2025-10-25' }, row)).toBe('2025-10-31')
  expect(utils.copyDate({ ...a, buchungen: [{ datum: '2025-11-05' }] }, row)).toBe('2025-11-30')
  expect(utils.copyDate({ ...a, letztesErfassungsdatum: '2026-02-01' }, row)).toBe('2026-02-28')
  expect(utils.copyDate({ ...a, buchungen: [row], letztesErfassungsdatum: '2024-02-29' }, row)).toBe(
    row.datum
  )
  expect(() =>
    utils.copyDate({ ...a, letztesErfassungsdatum: '2025-10-25' }, { datum: '2025-09-31' })
  ).toThrow()
  const leap = { gjVon: '2023-07-01', gjBis: '2024-06-30', letztesErfassungsdatum: '2024-02-12' }
  expect(utils.copyDate(leap, row)).toBe('2024-02-29')
  expect(() => utils.copyDate({ ...leap, gjBis: '2024-02-16' }, row)).toThrow()
})
