import { valid } from '../accounting/index.ts'
import { check, id, type Booking, type Entry, type State } from '../core/schema.ts'
import legacy from '../fachlogik/index.cjs'
import { settings } from '../tax/ustva.ts'
import { linesFor, type Issue, type Letter } from './issue.ts'
import { lineNet, type Invoice, type Line } from './ledger.ts'

type Revenue = NonNullable<Invoice['journal']>
export const choices = {
  E: {
    '4100': '§ 4 Nr. 8 ff. ohne Vorsteuerabzug',
    '4150': 'Sonstige steuerfreie Umsätze mit Vorsteuerabzug',
  },
  AE: { '4337': 'Inland (§ 13b)', '4336': 'Sonstige Leistung im EU-Ausland (§ 18b)' },
  O: { '4338': 'Drittland', '4339': 'Anderes EU-Land' },
} as const

function accounts(l: Line, letter: Letter, revenue: Revenue): { erlos: string; ust?: string | null } {
  const { konten } = legacy.invoices
  if (letter.small) return { erlos: letter.date < '2026-01-01' ? '4185' : '4184' }
  if (l.rate === 19 || l.rate === 7) return konten('NORMAL', l.rate)
  check(!l.rate, 'Für diesen Steuersatz die Rechnung manuell buchen.')
  switch (l.category) {
    case 'K':
      return konten('INNERGEM_LIEFERUNG', 0)
    case 'G':
      return { erlos: '4120' }
    case 'Z':
      check(letter.date >= '2023-01-01', 'Nullsteuersatz erst ab 2023 verfügbar.')
      return { erlos: '4290' }
    case 'AE':
    case 'E':
    case 'O': {
      const account = revenue[l.category]
      check(account, 'Bitte das Erlöskonto für ' + l.category + ' auswählen.')
      return { erlos: account }
    }
    default:
      throw Error('Steuerkategorie prüfen.')
  }
}

// Die Rechnung rundet die Umsatzsteuer einmal je Satz, auch bei Minuten und Rabatten.
export function invoiceGroups(i: Invoice, letter: Letter, revenue: Revenue) {
  const groups = new Map<string, { rate: number; net: number; ust?: string | null }>()
  for (const l of linesFor(i, letter.rate, letter)) {
    const { erlos, ust } = accounts(l, letter, revenue)
    const net = (groups.get(erlos)?.net ?? 0) + lineNet(l)
    groups.set(erlos, { rate: l.rate, net, ust })
  }
  return groups
}

function rows(i: Invoice, letter: Letter, revenue: Revenue) {
  // Bei späterer Rechnungsstellung die Leistung im Leistungsmonat erfassen (§ 13 Abs. 1 Nr. 1a UStG).
  const date = letter.service.slice(0, 7) === letter.date.slice(0, 7) ? letter.date : letter.service
  check(
    letter.service <= letter.date && date.slice(0, 4) === letter.date.slice(0, 4),
    'Vorausrechnungen und jahresübergreifende Leistungen bitte manuell buchen.'
  )
  const base = {
    date,
    text: ('Rechnung ' + letter.number + ' · ' + i.customer).slice(0, 400).trim(),
    debit: '1200',
  }
  const result: Booking[] = []
  for (const [credit, g] of invoiceGroups(i, letter, revenue)) {
    // Innergemeinschaftliche Lieferung (§ 18b UStG): Rechnung, spätestens Ende des Folgemonats.
    let booked = date
    if (credit === '4125') {
      const limit = new Date(Date.UTC(+letter.service.slice(0, 4), +letter.service.slice(5, 7) + 1, 0))
        .toISOString()
        .slice(0, 10)
      booked = letter.date < limit ? letter.date : limit
    }
    result.push({ ...base, date: booked, credit, cents: g.net })
    const tax = Math.round((g.net * g.rate) / 100)
    if (g.ust && tax) result.push({ ...base, credit: g.ust, cents: tax })
  }
  check(
    result.reduce((sum, b) => sum + b.cents, 0) === i.cents,
    'Rechnungsbetrag und Buchungen stimmen nicht überein.'
  )
  return result
}

export function paymentBasis(s: State) {
  if (s.profile === 'solo') return 'Einzelprofil mit EÜR'
  const { cash, small } = settings(s)
  if (cash && !small) return 'Istversteuerung'
}

export function previewPosting(s: State, i: Invoice, letter: Letter, a: Issue) {
  const reason = paymentBasis(s) ?? (a.manual ? 'Manuelle Buchung gewählt' : undefined)
  if (reason) return { reason, bookings: [] }
  const bookings = rows(i, letter, a.revenue ?? {})
  for (const b of bookings) valid(s, b)
  return { bookings }
}

export function postInvoice(s: State, i: Invoice, letter: Letter, a: Issue) {
  const { bookings, reason } = previewPosting(s, i, letter, a)
  if (reason) return reason
  i.journal = a.revenue ?? {}
  for (const b of bookings)
    s.entries.push({ ...b, id: id(), invoice: i.id, locked: false, proof: 'Rechnung ' + letter.number })
  return 'Forderung auf 1200 gebucht'
}

// Im Folgejahr steht die Forderung im Saldenvortrag. Die Einzelzeilen bleiben im Vorjahr.
function journalRows(year: number, i: Invoice, letter: Letter, originals: Entry[]) {
  const base = rows(i, letter, i.journal!)
  const current = letter.date.startsWith(year + '-')
  const result: (Booking & { reversalOf?: string })[] = current ? [...base] : []
  const cancel = i.cancelled
  if (cancel && cancel.date.startsWith(year + '-')) {
    for (const b of base) {
      const original = originals.find((e) => e.credit === b.credit)
      check(!current || original, 'Ursprüngliche Rechnungsbuchung fehlt.')
      result.push({
        date: cancel.date,
        debit: b.credit,
        credit: b.debit,
        cents: b.cents,
        text: 'Storno ' + cancel.number + ' zu ' + letter.number,
        ...(original ? { reversalOf: original.id } : {}),
      })
    }
  }
  return result
}

export function postCancellation(s: State, i: Invoice, letter: Letter) {
  if (!i.journal) return
  const originals = s.entries.filter((e) => e.invoice === i.id)
  const opposite = journalRows(s.year, i, letter, originals).filter((b) => b.credit === '1200')
  for (const b of opposite) valid(s, b)
  for (const b of opposite)
    s.entries.push({
      ...b,
      id: id(),
      invoice: i.id,
      locked: false,
      proof: 'Stornorechnung ' + i.cancelled!.number,
    })
}

export function intactInvoices(s: State) {
  const grouped = new Map<string, Entry[]>()
  for (const e of s.entries)
    if (e.invoice) {
      const rows = grouped.get(e.invoice) ?? []
      rows.push(e)
      grouped.set(e.invoice, rows)
    }
  const letters = new Map(s.letters.map((l) => [l.invoice, l]))
  for (const i of s.invoices)
    if (i.journal) {
      const letter = letters.get(i.id)
      if (
        !letter ||
        i.legacy ||
        letter.date.slice(0, 4) > String(s.year) ||
        (i.cancelled && i.cancelled.date.slice(0, 4) > String(s.year))
      )
        return false
      const saved = grouped.get(i.id) ?? []
      grouped.delete(i.id)
      try {
        const expected = journalRows(
          s.year,
          i,
          letter,
          saved.filter((e) => e.debit === '1200')
        )
        if (
          expected.length !== saved.length ||
          expected.some((b, k) => {
            const e = saved[k]
            return (
              e.date !== b.date ||
              e.debit !== b.debit ||
              e.credit !== b.credit ||
              e.cents !== b.cents ||
              e.text !== b.text ||
              e.reversalOf !== b.reversalOf ||
              e.bank ||
              e.split ||
              e.taxOf
            )
          })
        )
          return false
      } catch {
        return false
      }
    }
  return !grouped.size
}
