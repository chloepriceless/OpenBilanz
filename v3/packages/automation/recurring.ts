import { journalDate } from '../accounting/company.ts'
import { gross } from '../accounting/split.ts'
import { check, id, today, type State, type Booking } from '../core/schema.ts'
import { finder, valid } from '../accounting/index.ts'
import { calendar } from './calendar.ts'
import { monthOf, corrections } from '../accounting/seal.ts'

type Series = State['series'][number]
export function validateSeries(s: State, r: Omit<Series, 'id' | 'paused'>) {
  const lookup = finder(s)
  check(journalDate(s, r.date), 'Startdatum im laufenden Geschäftsjahr wählen')
  check(
    lookup(r.debit) &&
      lookup(r.credit) &&
      r.debit !== r.credit &&
      ![r.debit, r.credit].includes('9000'),
    'Konten prüfen'
  )
  check(
    !s.series.some(
      (x) =>
        x.text === r.text &&
        x.cents === r.cents &&
        x.debit === r.debit &&
        x.credit === r.credit &&
        x.date === r.date
    ),
    'Serie bereits vorhanden'
  )
}

export function occurrences(s: State, r: Series, asOf = today()) {
  const ignored = corrections(s)
  const rows = []
  for (const date of calendar(s.year, r)) {
    const month = monthOf(date)
    const booking: Booking = { date, text: r.text, debit: r.debit, credit: r.credit, cents: r.cents }
    const same = (b: Booking) =>
      date === b.date && r.cents === gross(b) && r.debit === b.debit && r.credit === b.credit
    const similar = s.entries.filter((e) => !ignored.has(e.id) && same(e))
    const proposed = s.drafts.filter((d) => d.value.type === 'booking' && same(d.value.payload))
    const posted = similar.some((e) => e.series === r.id || e.text === r.text)
    const pending = proposed.some(
      (d) => d.series === r.id || (d.value.type === 'booking' && d.value.payload.text === r.text)
    )
    const conflict = similar.length > 0 || proposed.length > 0
    const status = posted
      ? 'Gebucht'
      : pending
        ? 'Entwurf'
        : s.closed.includes(month)
          ? 'Gesperrt'
          : r.paused
            ? 'Pausiert'
            : conflict
              ? 'Ähnlicher Satz'
              : date <= asOf
                ? 'Fällig'
                : 'Geplant'
    rows.push({ date, booking, status })
  }
  return rows
}
export function generate(s: State, r: Series, dates: string[], by: string) {
  const available = occurrences(s, r)
  for (const date of dates) {
    const row = available.find((x) => x.date === date)
    check(
      row && ['Fällig', 'Geplant', 'Ähnlicher Satz'].includes(row.status),
      'Termin bereits belegt, pausiert oder gesperrt'
    )
    valid(s, row.booking)
    s.drafts.push({ id: id(), series: r.id, by, value: { type: 'booking', payload: row.booking } })
    row.status = 'Entwurf'
  }
}
