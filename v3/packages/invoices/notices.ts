import { check, today, type State } from '../core/schema.ts'
import { plusDays } from '../automation/calendar.ts'
import { remaining } from './ledger.ts'
import type { Invoice } from './ledger.ts'

export const stages = ['Zahlungserinnerung', '1. Mahnung', '2. Mahnung']

export function noticeStatus(i: Invoice, asOf = today()) {
  const last = i.notices?.at(-1)
  const level = last?.stage ?? (i.reminded ? 1 : 0)
  const next = last?.followUp ?? (i.reminded ? plusDays(i.reminded, 7) : plusDays(i.due, 1))
  const late = i.direction === 'out' && !i.paidBy && !i.cancelled && i.due < asOf
  return {
    level,
    next,
    late,
    ready: late && asOf >= next && level < stages.length,
    action: stages[level] ?? 'Persönlich prüfen',
    days: late ? Math.round((Date.parse(asOf) - Date.parse(i.due)) / 86400000) : 0,
  }
}
export function markNotice(s: State, i: Invoice, by: string, followUp?: string) {
  const date = today()
  const status = noticeStatus(i, date)
  check(status.ready, 'Rechnung nicht überfällig oder nächste Mahnstufe noch nicht fällig.')
  const next = followUp ?? plusDays(date, 7)
  check(next > date, 'Wiedervorlage nach dem heutigen Tag wählen.')
  ;(i.notices ??= []).push({
    stage: status.level + 1,
    cents: remaining(s, i),
    date,
    followUp: next,
    by,
  })
  i.reminded = date
  return status.action + ' vermerkt · ' + (i.number ?? i.id)
}
