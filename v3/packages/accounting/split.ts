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
    tax: { date: b.date, text: part.text, debit: part.soll, credit: part.haben, cents: tax },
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
