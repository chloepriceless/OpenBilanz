import legacy from '../fachlogik/index.cjs'
import type { Booking, Entry } from '../core/schema.ts'

export type Rate = Exclude<Booking['taxRate'], 0 | undefined>
type Sides = Pick<Booking, 'debit' | 'credit'>

// Bankabgleich, Belegsuche und OP-Ausgleich beziehen sich auf die Zahlung.
// Bilanz, Steuer und Export verwenden dagegen jede Journalzeile einzeln.
export function gross(e: { cents: number; split?: Entry['split'] }) {
  return e.cents + (e.split?.tax ?? 0)
}
// SKR04 bank subaccounts. 1890 and 1895 are not ordinary payment accounts.
export const bankAccount = (nr: string) => /^18[0-5]0$/.test(nr)
export function rates(b: Sides) {
  const incoming = bankAccount(b.debit)
  if (incoming === bankAccount(b.credit)) return []
  const account = incoming ? b.credit : b.debit
  const auto = legacy.datev.automatik(account)
  return ([19, 7] as Rate[]).filter(
    (rate) =>
      (!auto || (auto.art === (incoming ? 'USt' : 'VSt') && auto.satz === rate)) &&
      !legacy.files.bankSteuerFehler(account, incoming, rate)
  )
}

export function splitBooking(b: Booking, small: boolean) {
  const { taxRate: rate, ...base } = b
  if (!rate) return { base }
  if (small) throw Error('Bei Kleinunternehmern ist keine Steueraufteilung möglich.')
  if (!rates(b).includes(rate))
    throw Error('Steuersatz passt nicht zu den Konten oder zur Zahlungsrichtung.')
  const incoming = bankAccount(b.debit)
  const [net, part] = legacy.files.bankBuchungen(
    { eingang: incoming, betrag: b.cents / 100, zweck: b.text },
    { bankKonto: incoming ? b.debit : b.credit, konto: incoming ? b.credit : b.debit, satz: rate }
  )
  if (!part) return { base } // Steuer rundet auf null Cent.
  const tax = Math.round(part.betrag * 100)
  return {
    base: { ...base, cents: Math.round(net.betrag * 100), split: { rate, tax } },
    tax: {
      date: b.date,
      text: part.text,
      debit: part.soll,
      credit: part.haben,
      cents: tax,
      ...(b.receiptDate && { receiptDate: b.receiptDate }),
      ...(b.receiptReference && { receiptReference: b.receiptReference }),
    },
  }
}

// Persistierte Paare auch vor der ersten Festschreibung prüfen. Der heutige
// Kleinunternehmerstatus ändert die Buchungen früherer Monate nicht.
export function intactSplits(entries: Map<string, Entry>) {
  const parts = new Map<string, Entry>()
  const reversals = new Map<string, string>()
  for (const e of entries.values()) {
    if (e.reversalOf) reversals.set(e.reversalOf, e.date)
    if (!e.taxOf) continue
    if (
      parts.has(e.taxOf) ||
      !entries.get(e.taxOf)?.split ||
      e.split ||
      e.bank ||
      e.reversalOf ||
      e.document
    )
      return false
    parts.set(e.taxOf, e)
  }
  for (const e of entries.values()) {
    if (!e.split) continue
    const t = parts.get(e.id)
    if (
      !t ||
      t.receiptDate !== e.receiptDate ||
      t.receiptReference !== e.receiptReference ||
      e.reversalOf ||
      t.date !== e.date ||
      t.locked !== e.locked ||
      reversals.get(e.id) !== reversals.get(t.id) ||
      gross(e) > 100_000_000_000
    )
      return false
    try {
      const expected = splitBooking({ ...e, cents: gross(e), taxRate: e.split.rate }, false).tax
      if (
        !expected ||
        expected.cents !== e.split.tax ||
        t.cents !== expected.cents ||
        t.debit !== expected.debit ||
        t.credit !== expected.credit
      )
        return false
    } catch {
      return false
    }
  }
  return true
}

// V2 gab einer aufgeteilten Bankzeile dieselbe importFp und der Steuerzeile
// die ID der Nettozeile mit Suffix -1. Nur eindeutige, unveränderte Beträge
// zusammenfassen. Alle Originalzeilen und ihre Prüfwerte bleiben erhalten.
export function bankPairs(entries: Entry[], rows: Record<string, unknown>[]) {
  const index = new Map<string, number>()
  for (const [i, row] of rows.entries()) {
    if (typeof row.id === 'string') index.set(row.id, index.has(row.id) ? -1 : i)
  }
  let count = 0
  for (const [i, e] of entries.entries()) {
    const key = rows[i].id
    if (typeof key !== 'string' || !/^B-(CAMT|IBKR|MT940)-\d+-\d+$/.test(key) || index.get(key) !== i)
      continue
    const j = index.get(key + '-1')
    if (j === undefined || j < 0) continue
    const t = entries[j]
    const fp = rows[i].importFp
    const cents = e.cents + t.cents
    const incoming = bankAccount(e.debit)
    if (
      typeof fp !== 'string' ||
      fp !== rows[j].importFp ||
      !fp.startsWith(['bank', e.date, cents, incoming ? 'C' : 'D', ''].join('|')) ||
      t.date !== e.date ||
      t.locked !== e.locked ||
      cents > 100_000_000_000 ||
      rows[i].storniert ||
      rows[j].storniert ||
      rows[i].stornoVon ||
      rows[j].stornoVon
    )
      continue
    for (const rate of rates(e)) {
      const expected = splitBooking({ ...e, cents, taxRate: rate }, false).tax
      if (
        expected &&
        expected.debit === t.debit &&
        expected.credit === t.credit &&
        expected.cents === t.cents
      ) {
        e.split = { rate, tax: t.cents }
        t.taxOf = e.id
        count++
        break
      }
    }
  }
  return count
}

// Gemeinsames Prädikat für Bankabgleich und Bankbuchung: gleicher Tag, Betrag und Richtung.
// So kann ein Umsatz nie eine Buchung aus einem anderen (ggf. gesperrten) Monat decken.
export function matches(row: { incoming: boolean; cents: number; date: string }, b: Booking) {
  return (
    b.debit !== '9000' &&
    b.credit !== '9000' &&
    row.date === b.date &&
    !('taxOf' in b && b.taxOf) &&
    row.cents === gross(b) &&
    (row.incoming ? b.debit : b.credit) === '1800'
  )
}
