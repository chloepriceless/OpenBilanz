import { corrections } from '../accounting/seal.ts'
import legacy from '../accounting/legacy.cjs'
import { bankRow, check, cents, type State, type Row } from '../core/schema.ts'
import { matches } from '../accounting/index.ts'
export function parseBank(text: string, format: 'mt940' | 'camt' | 'csv' | 'ibkr') {
  if (format === 'csv')
    return text
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((line) => {
        const [date, description, money, sourceId] = line.split(';')
        check(money, 'CSV erwartet Datum;Text;Betrag;Referenz')
        return bankRow.parse({
          date,
          text: description,
          cents: cents(money.replace(/^[-+]/, '')),
          incoming: !money.startsWith('-'),
          sourceId: sourceId || undefined,
        })
      })
  check(!/<!DOCTYPE|<!ENTITY/i.test(text), 'XML mit externen Definitionen nicht unterstützt')
  check(
    !/(?:Ccy|currency)=["'](?!EUR)[A-Z]{3}["']|:6[02][FM]:[CD]\d{6}(?!EUR)[A-Z]{3}/i.test(text),
    'Fremdwährung erkannt. Bitte einen EUR-Auszug verwenden.'
  )
  const result =
    format === 'mt940'
      ? legacy.mt940.parse(text)
      : format === 'ibkr'
        ? legacy.files.parseIbkrFlex(text)
        : legacy.files.parseCamt(text)
  check(result.tx?.length, result.fehler || 'Keine Umsätze')
  return result.tx.map((t) =>
    bankRow.parse({
      date: t.datum,
      text: [t.partner, t.zweck].filter(Boolean).join(' · ') || 'Umsatz',
      cents: Math.round(t.betrag * 100),
      incoming: t.eingang,
    })
  )
}
export function fingerprint(r: Omit<Row, 'id'>) {
  return r.sourceId || JSON.stringify([r.date, r.text, r.cents, r.incoming])
}
export function candidates(s: State, r: Row) {
  const ignore = corrections(s)
  return s.entries.filter(
    (e) =>
      !ignore.has(e.id) && matches(r, e) && e.date === r.date && !s.bank.some((x) => x.entry === e.id)
  )
}
