import { journalStart } from './company.ts'
import { check, type State } from '../core/schema.ts'
import { version } from '../core/version.ts'
import { monthStatus } from './closing.ts'
import { period, monthOf, sourceRow } from './seal.ts'
import { oldBooking } from './index.ts'
import legacy from '../fachlogik/index.cjs'

export type ReceiptOptions = ReturnType<typeof legacy.receipts.fromFeatures>
export function datevBatch(
  s: State,
  month: number,
  advisor: string,
  client: string,
  receipts?: ReceiptOptions
) {
  const status = monthStatus(s, month)
  check(status.entries && !status.invalid && month >= 1 && month <= 12, 'Monatsbuchungen prüfen')
  check(
    [advisor, client].every((v) => /^\d+$/.test(v)),
    'Berater- und Mandantennummer als Ziffern eingeben'
  )
  const source = sourceRow(s)
  const rows = s.entries
    .filter((e) => monthOf(e.date) === month)
    .map((e) => {
      const text = e.text.replace(/[\r\n\t]+/g, ' ').replace(/^[=+@-]/, "'$&")
      const original = source(e)
      const belegnummer = receipts?.receiptNumber ? String(original?.belegnummer ?? '') : ''
      const belegposition =
        receipts?.receiptNumber && receipts.receiptPosition ? String(original?.belegposition ?? '') : ''
      return {
        ...oldBooking(e),
        belegnummer,
        belegposition,
        text: belegposition ? text : text.slice(0, 60).replace(/[\uD800-\uDBFF]$/, ''),
      }
    })
  const batch = legacy.datev.erzeuge(
    {
      gjVon: journalStart(s),
      gjBis: period(s.year, month) + '-' + new Date(Date.UTC(s.year, month, 0)).getUTCDate(),
      bezeichnung: status.period,
      buchungen: rows,
    },
    { datevBeraterNr: advisor, datevMandantNr: client },
    receipts
  )
  // V2 writes the fiscal year start into both date fields. Only narrow the batch period.
  const [header, ...lines] = batch.split('\r\n')
  const fields = header.split(';')
  fields[8] = '"OpenBilanz v' + version + '"'
  const monthStart = status.period.replace('-', '') + '01'
  fields[14] = fields[12] > monthStart ? fields[12] : monthStart
  const output = [fields.join(';'), ...lines].join('\r\n')
  const parsed = legacy.datev.parse(output, receipts).buchungen
  check(
    parsed &&
      parsed.length === rows.length &&
      parsed.every((r, i) => {
        const row = rows[i]
        // A natural prefix such as "1. Rate" is indistinguishable from a
        // position on re-import. Verify that the exact original text survives.
        const samePosition =
          (r.belegposition ?? '') === row.belegposition ||
          (!row.belegposition && r.belegposition && row.text === r.belegposition + '. ' + r.text)
        return (
          r.soll === row.soll &&
          r.haben === row.haben &&
          r.datum === row.datum &&
          (r.belegnummer ?? '') === row.belegnummer &&
          samePosition &&
          Math.round(r.betrag * 100) === Math.round(row.betrag * 100)
        )
      }),
    'DATEV-Kontrolllesung fehlgeschlagen. Konten, Betrag, Datum und Belegangaben prüfen.'
  )
  return output
}
