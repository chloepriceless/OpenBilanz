import { gross } from '../accounting/split.ts'
import { corrections } from '../accounting/seal.ts'
import legacy from '../fachlogik/index.cjs'
import { bankRow, check, type State, type Row } from '../core/schema.ts'
import { matches } from '../accounting/index.ts'

export function parseBankStatement(
  text: string,
  format: 'mt940' | 'camt' | 'csv' | 'ibkr',
  existing: readonly Row[] = []
) {
  if (format === 'csv') {
    const [first, ...lines] = text.trim().split(/\r\n?|\n/)
    const header = legacy.datev.splitCsv(first, true)
    const columns = ['datum', 'text', 'betrag', 'referenz']
    check(
      header &&
        (header.length === 3 || header.length === 4) &&
        header.every((label, i) => label.trim().toLowerCase() === columns[i]),
      'CSV-Kopfzeile Datum;Text;Betrag;Referenz prüfen.'
    )
    let skipped = 0
    const rows = lines.flatMap((line, i) => {
      const parts = legacy.datev.splitCsv(line, true)
      const where = 'CSV-Zeile ' + (i + 2)
      check(parts, where + ' – Anführungszeichen prüfen.')
      // Keine zusätzliche Spalte als Referenz deuten. Sonst kann ein Teil
      // des Buchungstexts zum Betrag werden oder den Umsatz verschwinden lassen.
      check(
        parts.length === header.length,
        where + ' – ' + header.length + ' Spalten wie in der Kopfzeile erforderlich.'
      )
      const [date, description, money, sourceId] = parts.map((x) => x.trim())
      check(money, where + ' – Betrag fehlt.')
      check(!/^[-+]\s*[-+]/.test(money), 'Vorzeichen des Bankumsatzes prüfen.')
      const value = legacy.calc.eingabeCent(money.replace(/^[-+]/, ''))
      if (value === 0) {
        skipped++
        return []
      }
      return [
        bankRow.parse({
          date,
          text: description,
          cents: value,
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
    format === 'camt' ||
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
  const known = new Set(format === 'camt' ? existing.map(fingerprint) : [])
  const rows = result.tx.map((t) => {
    const description = (partner: string) => [partner, t.zweck].filter(Boolean).join(' · ') || 'Umsatz'
    const row = bankRow.parse({
      date: t.datum,
      text: description(t.partner),
      cents: Math.round(t.betrag * 100),
      incoming: t.eingang,
    })
    if (t.fruehererPartner !== undefined && !known.has(fingerprint(row))) {
      // Ein alter Treffer unter dem eigenen Firmennamen kann mehrere Zahlungen
      // meinen. Vor der Freigabe weder automatisch verwerfen noch erneut anlegen.
      check(
        !known.has(fingerprint({ ...row, text: description(t.fruehererPartner) })),
        'CAMT – möglicher Doppelimport am ' +
          row.date +
          '. Bereits mit abweichendem Partnernamen erfasst. Bankumsätze vergleichen und den Zeitraum eingrenzen.'
      )
    }
    return row
  })
  return { rows, skipped: Number(result.uebersprungen) || 0 }
}
export function parseBank(
  text: string,
  format: 'mt940' | 'camt' | 'csv' | 'ibkr',
  existing?: readonly Row[]
) {
  return parseBankStatement(text, format, existing).rows
}
export function parseBankFile(
  bytes: ArrayBuffer | Uint8Array,
  format: 'mt940' | 'camt' | 'csv' | 'ibkr',
  existing: readonly Row[] = []
) {
  const rows = parseBank(legacy.booking.decodeBank(bytes, format), format, existing)
  // Bei alten Zeichenfehlern ist der Text oder die Referenz als
  // Dublettenmerkmal unzuverlässig. Nur auf mögliche Treffer hinweisen.
  const key = (r: Omit<Row, 'id'>) => [r.date, r.cents, r.incoming].join('|')
  const damaged = new Set(existing.filter((r) => (r.sourceId ?? r.text).includes('\ufffd')).map(key))
  const conflict = rows.find((r) => damaged.has(key(r)))
  return { rows, conflict }
}
export function fingerprint(r: Omit<Row, 'id'>) {
  return JSON.stringify([r.sourceId ?? null, r.date, r.sourceId ? null : r.text, r.cents, r.incoming])
}
export function bankComparison(existing: readonly Row[]) {
  return legacy.importLog.bankAbgleich<Omit<Row, 'id'>>(existing, fingerprint)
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
