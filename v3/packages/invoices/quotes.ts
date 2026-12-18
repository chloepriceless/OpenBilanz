import { isSmallBusiness } from '../accounting/company.ts'
import { check, id, type State, type Action } from '../core/schema.ts'
import { totals } from './ledger.ts'
import { validateInvoice } from './index.ts'
export type Quote = State['quotes'][number]
export function addQuote(s: State, q: Extract<Action, { type: 'quote' }>['payload'], key: string) {
  check(
    q.date.startsWith(s.year + '-') && q.validUntil >= q.date,
    'Angebotsdatum und Gültigkeit prüfen.'
  )
  check(
    !s.quotes.some((x) => x.number.toLowerCase() === q.number.toLowerCase()),
    'Angebotsnummer bereits vergeben.'
  )
  if (isSmallBusiness(s))
    check(
      q.lines.every((l) => !l.rate),
      '§ 19 UStG aktiv. Ausgangspositionen ohne Umsatzsteuer anlegen.'
    )
  check(!q.costs || q.costs.length === q.lines.length, 'Kosten je Position prüfen.')
  check(totals(q.lines), 'Positionen und Platzhalter prüfen.')
  check(
    !q.contactId ||
      s.contacts.some(
        (c) => c.id === q.contactId && !c.archived && c.kind !== 'Lieferant' && c.name === q.customer
      ),
    'Kundenkontakt prüfen.'
  )
  s.quotes.push({
    ...q,
    small: isSmallBusiness(s) || undefined,
    id: key,
    paper: structuredClone(s.stationery),
  })
}
export function convertQuote(
  s: State,
  q: Quote,
  a: Extract<Action, { type: 'convertQuote' }>,
  by: string
) {
  check(!q.invoice, 'Für dieses Angebot liegt bereits eine Rechnung oder ein Entwurf vor.')
  const summary = totals(a.lines)
  check(summary && a.due >= q.date, 'Positionen und Fälligkeit prüfen.')
  const customer = s.contacts.find((c) => c.id === q.contactId)?.name ?? q.customer
  const payload = {
    direction: 'out' as const,
    customer,
    contactId: q.contactId,
    number: a.number,
    description: q.description,
    due: a.due,
    lines: a.lines,
    cents: summary.gross,
  }
  validateInvoice(s, payload)
  q.invoice = id()
  s.drafts.push({ id: q.invoice, by, value: { type: 'invoice', payload } })
}
