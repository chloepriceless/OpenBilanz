import { journalStart } from './company.ts'
import { check, type State } from '../core/schema.ts'
import { version } from '../core/version.ts'
import { monthStatus } from './closing.ts'
import { period, monthOf } from './seal.ts'
import { oldBooking } from './index.ts'
import legacy from '../fachlogik/index.cjs'

export function datevBatch(s: State, month: number, advisor: string, client: string) {
  const status = monthStatus(s, month)
  check(status.entries && !status.invalid && month >= 1 && month <= 12, 'Monatsbuchungen prüfen')
  check(
    [advisor, client].every((v) => /^\d+$/.test(v)),
    'Berater- und Mandantennummer als Ziffern eingeben'
  )
  const rows = s.entries
    .filter((e) => monthOf(e.date) === month)
    .map((e) => {
      const text = e.text.replace(/[\r\n\t]+/g, ' ').replace(/^[=+@-]/, "'$&")
      return {
        ...oldBooking(e),
        text: text.slice(0, 60).replace(/[\uD800-\uDBFF]$/, ''),
      }
    })
  const batch = legacy.datev.erzeuge(
    {
      gjVon: journalStart(s),
      gjBis: period(s.year, month) + '-' + new Date(Date.UTC(s.year, month, 0)).getUTCDate(),
      bezeichnung: status.period,
      buchungen: rows,
    },
    { datevBeraterNr: advisor, datevMandantNr: client }
  )
  // V2 writes the fiscal year start into both date fields. Only narrow the batch period.
  const [header, ...lines] = batch.split('\r\n')
  const fields = header.split(';')
  fields[8] = '"OpenBilanz v' + version + '"'
  const monthStart = status.period.replace('-', '') + '01'
  fields[14] = fields[12] > monthStart ? fields[12] : monthStart
  const output = [fields.join(';'), ...lines].join('\r\n')
  const parsed = legacy.datev.parse(output).buchungen
  check(
    parsed &&
      parsed.length === rows.length &&
      parsed.every((r, i) => {
        const row = rows[i]
        return (
          r.soll === row.soll &&
          r.haben === row.haben &&
          r.datum === row.datum &&
          Math.round(r.betrag * 100) === Math.round(row.betrag * 100)
        )
      }),
    'DATEV-Kontrolllesung fehlgeschlagen. Konten, Betrag oder Datum weichen ab.'
  )
  return output
}
