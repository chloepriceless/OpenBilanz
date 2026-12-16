import legacy from '../fachlogik/index.cjs'
import { check, type State, type Booking, type Entry } from '../core/schema.ts'
export const accounts = legacy.accounts.KONTEN
export const lookup = legacy.accounts.kontoFinden
export const oldBooking = (b: Booking) => ({
  datum: b.date,
  text: b.text,
  betrag: b.cents / 100,
  soll: b.debit,
  haben: b.credit,
})
export function valid(s: State, b: Booking) {
  check(
    b.debit !== '9000' && b.credit !== '9000',
    'Konto 9000 ist für den automatischen Jahresvortrag reserviert.'
  )
  const result = legacy.validate.pruefe(oldBooking(b))
  check(!result.fehler.length, result.fehler.join(' · '))
  check(lookup(b.debit) && lookup(b.credit), 'Konto unbekannt')
  check(b.date.startsWith(s.year + '-'), 'Datum außerhalb des Geschäftsjahres')
  check(!s.closed.includes(Number(b.date.slice(5, 7))), 'Monat bereits abgeschlossen')
  if (b.document)
    check(
      s.documents.some((d) => d.id === b.document),
      'Beleg nicht gefunden'
    )
  if (b.bank)
    check(
      s.bank.some((x) => x.id === b.bank && !x.entry && matches(x, b)),
      'Bankumsatz passt nicht oder ist bereits zugeordnet'
    )
  return result.warnungen
}
// Gemeinsames Prädikat für Bankabgleich und Bankbuchung: gleicher Tag, Betrag und Richtung.
// So kann ein Umsatz nie eine Buchung aus einem anderen (ggf. gesperrten) Monat decken.
export function matches(row: { incoming: boolean; cents: number; date: string }, b: Booking) {
  return (
    b.debit !== '9000' &&
    b.credit !== '9000' &&
    row.date === b.date &&
    row.cents === b.cents &&
    (row.incoming ? b.debit : b.credit) === '1800'
  )
}
export function balance(s: State) {
  const totals: Record<string, { soll: number; haben: number }> = {}
  for (const b of s.entries) {
    const debit = (totals[b.debit] ??= { soll: 0, haben: 0 })
    const credit = (totals[b.credit] ??= { soll: 0, haben: 0 })
    debit.soll += b.cents
    credit.haben += b.cents
    check(Number.isSafeInteger(debit.soll) && Number.isSafeInteger(credit.haben), 'Kontosumme zu groß')
  }
  const salden = Object.fromEntries(
    Object.entries(totals).map(([k, v]) => [k, { soll: v.soll / 100, haben: v.haben / 100 }])
  )
  const { aktiva, passiva, guv, kapitalGezeichnet, kapitalNichtEingefordert } =
    legacy.transfer.salden2werte(salden, { guvVerfahren: 'GKV' })
  const capital = kapitalGezeichnet ?? 0
  const closing = {
    art: 'JAHRESABSCHLUSS',
    guvVerfahren: 'GKV',
    erfassungsmodus: 'BUCHHALTUNG',
    gjVon: s.year + '-01-01',
    gjBis: s.year + '-12-31',
    stichtag: s.year + '-12-31',
    groessenklasse: 'KLEINST',
    kapital: {
      gezeichnet: capital,
      eingezahlt: capital - kapitalNichtEingefordert,
      nichtEingefordert: kapitalNichtEingefordert,
      eingefordertOffen: 0,
    },
    werte: { aktiva, passiva, guv },
  }
  return {
    closing,
    totals,
    ...legacy.calc.berechne(closing),
    unknown: Object.keys(totals).filter((k) => !lookup(k)),
  }
}
export const missing = (e: Entry) => !e.reversalOf && !e.proof && !e.document
