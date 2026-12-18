import { journalDate } from '../accounting/company.ts'
import { calendar, plusDays } from '../automation/calendar.ts'
import { monthOf } from '../accounting/seal.ts'
import { check, id, today, type Action, type State } from '../core/schema.ts'
import { validateInvoice } from './index.ts'
import type { Invoice } from './ledger.ts'

export type Plan = State['invoicePlans'][number]
export type Schedule = Extract<Action, { type: 'invoicePlan' }>['payload']

export function addPlan(s: State, i: Invoice, options: Schedule, key: string) {
  check(i.direction === 'out', 'Nur Ausgangsrechnungen können als Vorlage dienen.')
  check(
    journalDate(s, options.date) && (!options.end || options.end >= options.date),
    'Beginn und Ende der Serie prüfen.'
  )
  const { contactId, customer, description, cents, lines } = i
  const template = {
    contactId,
    customer,
    description,
    cents,
    lines: lines?.map(({ workedOn, ...line }) => line),
  }
  const plan = { ...options, id: key, template, paused: false }
  check(
    !s.invoicePlans.some((p) => p.name.toLowerCase() === options.name.toLowerCase()),
    'Serienname bereits vergeben.'
  )
  check(!contactId || client(s, plan), 'Aktiven Kunden auswählen.')
  s.invoicePlans.push(plan)
}
function client(s: State, p: Plan) {
  return s.contacts.find((c) => c.id === p.template.contactId && !c.archived && c.kind !== 'Lieferant')
}
function payload(s: State, p: Plan, date: string) {
  return {
    ...p.template,
    customer: client(s, p)?.name ?? p.template.customer,
    due: plusDays(date, p.terms),
    direction: 'out' as const,
  }
}
export function invoiceDates(s: State, p: Plan, asOf = today()) {
  const active = !p.template.contactId || !!client(s, p)
  return calendar(s.year, p).map((date) => {
    const item = payload(s, p, date)
    const same = (x: { slot?: Invoice['slot'] }) => x.slot?.plan === p.id && x.slot.date === date
    const similar = (
      i: Pick<Invoice, 'direction' | 'contactId' | 'customer' | 'cents' | 'due' | 'description'>
    ) =>
      i.direction === 'out' &&
      i.cents === item.cents &&
      i.due === item.due &&
      i.description === item.description &&
      (item.contactId ? i.contactId === item.contactId : i.customer === item.customer)
    const status = s.invoices.some(same)
      ? 'Übernommen'
      : s.drafts.some(same)
        ? 'Entwurf'
        : p.paused
          ? 'Pausiert'
          : !active
            ? 'Kontakt prüfen'
            : s.closed.includes(monthOf(date))
              ? 'Gesperrt'
              : s.invoices.some(similar) ||
                  s.drafts.some((d) => d.value.type === 'invoice' && similar(d.value.payload))
                ? 'Ähnlicher Posten'
                : date <= asOf
                  ? 'Fällig'
                  : 'Geplant'
    return { date, due: item.due, status, available: status === 'Fällig' || status === 'Geplant' }
  })
}
export function validateSlot(s: State, slot: NonNullable<Invoice['slot']>, i: Omit<Invoice, 'id'>) {
  const plan = s.invoicePlans.find((p) => p.id === slot.plan)
  check(
    plan && invoiceDates(s, plan).some((x) => x.date === slot.date && x.available),
    'Serientermin gesperrt, pausiert oder bereits belegt.'
  )
  const expected = payload(s, plan, slot.date)
  check(
    i.due === expected.due &&
      i.cents === expected.cents &&
      i.customer === expected.customer &&
      i.contactId === expected.contactId &&
      i.description === expected.description &&
      i.direction === 'out' &&
      JSON.stringify(i.lines) === JSON.stringify(expected.lines),
    'Serienvorlage prüfen.'
  )
}
export function prepareInvoices(s: State, p: Plan, dates: string[], by: string) {
  for (const date of dates) {
    const invoice = payload(s, p, date)
    const slot = { plan: p.id, date }
    validateSlot(s, slot, invoice)
    validateInvoice(s, invoice)
    s.drafts.push({ id: id(), by, slot, value: { type: 'invoice', payload: invoice } })
  }
}
