import { gross } from '../accounting/split.ts'
import { corrections } from '../accounting/seal.ts'
import legacy from '../fachlogik/index.cjs'
import { bankRow, check, cents, type State, type Row } from '../core/schema.ts'
import { matches } from '../accounting/index.ts'
// Zero-amount rows (e.g. statement notes) carry no booking. They are skipped and counted
// instead of failing the whole statement on the positive-amount schema.
const zeroAmount = (money: string) => /^[-+]?0+(?:[.,]0{0,2})?$/.test(money.replace(/\s|€/g, ''))
export function parseBankStatement(text: string, format: 'mt940' | 'camt' | 'csv' | 'ibkr') {
  if (format === 'csv') {
    check(
      /^Datum;Text;Betrag(?:;Referenz)?$/i.test(text.trim().split(/\r?\n/)[0]),
      'CSV-Kopfzeile Datum;Text;Betrag;Referenz prüfen.'
    )
    let skipped = 0
    const rows = text
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .flatMap((line) => {
        const parts = line.split(';')
        check(parts.length === 3 || parts.length === 4, 'CSV-Spalten prüfen.')
        const [date, description, money, sourceId] = parts.map((x) => x.trim())
        check(money, 'CSV erwartet Datum;Text;Betrag;Referenz')
        if (zeroAmount(money)) {
          skipped++
          return []
        }
        return [
          bankRow.parse({
            date,
            text: description,
            cents: cents(money.replace(/^[-+]/, '')),
            incoming: !money.startsWith('-'),
            sourceId: sourceId || undefined,
          }),
        ]
      })
    check(rows.length, 'Der Auszug enthält nur Umsätze über 0,00 € — nichts zu buchen.')
    return { rows, skipped }
  }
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
  const rows = result.tx.map((t) =>
    bankRow.parse({
      date: t.datum,
      text: [t.partner, t.zweck].filter(Boolean).join(' · ') || 'Umsatz',
      cents: Math.round(t.betrag * 100),
      incoming: t.eingang,
    })
  )
  return { rows, skipped: Number(result.uebersprungen) || 0 }
}
export function parseBank(text: string, format: 'mt940' | 'camt' | 'csv' | 'ibkr') {
  return parseBankStatement(text, format).rows
}
export function fingerprint(r: Omit<Row, 'id'>) {
  return JSON.stringify([r.sourceId ?? null, r.date, r.sourceId ? null : r.text, r.cents, r.incoming])
}
export function candidates(s: State, r: Row) {
  const ignore = corrections(s)
  return s.entries.filter(
    (e) =>
      !ignore.has(e.id) && matches(r, e) && e.date === r.date && !s.bank.some((x) => x.entry === e.id)
  )
}

// An automatic suggestion is unique in both directions. Count all unmatched rows,
// including those with pending drafts, before narrowing the list for display.
export function reconciliation(s: State) {
  const key = (date: string, cents: number, incoming: boolean) =>
    JSON.stringify([date, cents, incoming])
  const reserved = new Set(
    s.drafts.flatMap((d) =>
      d.value.type === 'booking' && d.value.payload.bank ? [d.value.payload.bank] : []
    )
  )
  const ignore = corrections(s)
  const counts = new Map<string, number>(),
    available = new Map<string, State['entries']>()
  for (const r of s.bank) {
    if (r.entry) {
      ignore.add(r.entry)
      continue
    }
    const k = key(r.date, r.cents, r.incoming)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  for (const e of s.entries) {
    if (
      e.taxOf ||
      ignore.has(e.id) ||
      e.debit === '9000' ||
      e.credit === '9000' ||
      (e.debit !== '1800' && e.credit !== '1800')
    )
      continue
    const k = key(e.date, gross(e), e.debit === '1800')
    const rows = available.get(k) ?? []
    rows.push(e)
    available.set(k, rows)
  }
  return s.bank
    .filter((r) => !r.entry)
    .map((r) => {
      const k = key(r.date, r.cents, r.incoming)
      const options = available.get(k) ?? []
      const pending = reserved.has(r.id)
      return {
        id: r.id,
        date: r.date,
        text: r.text,
        cents: r.cents,
        incoming: r.incoming,
        pending,
        candidates: options.map((e) => e.id),
        entry: !pending && counts.get(k) === 1 && options.length === 1 ? options[0].id : undefined,
      }
    })
}
export function reconcile(s: State, rows: { id: string; entry: string }[]) {
  const proposals = new Map(reconciliation(s).map((r) => [r.id, r.entry]))
  const ids = new Map(s.bank.map((r) => [r.id, r]))
  for (const { id, entry } of rows) {
    check(proposals.get(id) === entry, 'Zuordnung fehlt oder ist nicht mehr eindeutig')
    proposals.delete(id)
    ids.get(id)!.entry = entry
  }
}
