import { fileClosing, fileFirm, journalDate, journalStart } from './company.ts'
import { gross, splitBooking } from './split.ts'
import { settings } from '../tax/ustva.ts'
import legacy from '../fachlogik/index.cjs'
import { check, type State, type Booking, type Entry } from '../core/schema.ts'
export const accounts = legacy.accounts.alleKonten().sort((a, b) => a.nr.localeCompare(b.nr))
export { fileFirm } from './company.ts'
export function ownAccounts(s: State) {
  const own = fileFirm(s)?.eigeneKonten
  return Array.isArray(own) ? own : []
}
export function accountOptions(s: State) {
  const lookup = finder(s)
  const numbers = new Set([...accounts, ...ownAccounts(s)].map((a) => a.nr))
  return Array.from(numbers, (nr) => lookup(nr)!).filter(Boolean)
}
export const finder = (s: State) =>
  legacy.accounts.kontoFinderMit(ownAccounts(s), fileFirm(s)?.kontenNamen)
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
  const lookup = finder(s)
  const result = legacy.validate.pruefe(oldBooking(b), { kontoFinden: lookup })
  check(!result.fehler.length, result.fehler.join(' · '))
  check(lookup(b.debit) && lookup(b.credit), 'Konto unbekannt')
  check(journalDate(s, b.date), 'Datum außerhalb des Geschäftsjahres')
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
  if (b.taxRate) splitBooking(b, settings(s).small)
  return result.warnungen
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
export function balance(s: State) {
  const lookup = finder(s)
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
    legacy.transfer.salden2werte(salden, { guvVerfahren: 'GKV', eigeneKonten: ownAccounts(s) })
  const capital = kapitalGezeichnet ?? 0
  const saved = fileClosing(s)
  const annual = saved?.art === 'EROEFFNUNGSBILANZ' ? undefined : saved
  const closing = {
    art: 'JAHRESABSCHLUSS',
    guvVerfahren: 'GKV',
    erfassungsmodus: 'BUCHHALTUNG',
    gjVon: journalStart(s),
    gjBis: s.year + '-12-31',
    stichtag: s.year + '-12-31',
    groessenklasse: String(annual?.groessenklasse || 'KLEINST'),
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
export const missing = (e: Entry) => !e.reversalOf && !e.taxOf && !e.proof && !e.document
