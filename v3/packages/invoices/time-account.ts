import { check, type Action, type State } from '../core/schema.ts'
import { plusDays } from '../automation/calendar.ts'
import { duration } from './worktime.ts'
import { cell } from '../reporting/index.ts'

type Book = NonNullable<State['timeBook']>
export type Account = Book['accounts'][number]
export type Event = Book['events'][number]['value']
type Command = Extract<
  Action,
  { type: 'timeAccount' | 'timeEvent' | 'removeTimeEvent' | 'removeTimeAccount' }
>
const key = (w: string) => w.trim().toLowerCase()
export function workerNames(s: State) {
  const names = new Map<string, string>()
  const add = (w: string) => {
    if (!names.has(key(w))) names.set(key(w), w)
  }
  for (const a of s.timeBook?.accounts ?? []) add(a.worker)
  for (const j of s.jobs) {
    for (const t of j.timers ?? []) add(t.worker)
    for (const r of j.items) if (r.shift) add(r.shift.worker)
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, 'de'))
}
function validate(s: State) {
  const b = s.timeBook
  if (!b) return
  const ids = new Set<string>(),
    workers = new Set<string>(),
    holidays = new Set<string>()
  const year = (d: string) => d.startsWith(s.year + '-')
  check(b.accounts.length <= 500 && b.events.length <= 20000, 'Zu viele Einträge im Zeitkonto.')
  for (const a of b.accounts) {
    check(
      !ids.has(a.id) && !workers.has(key(a.worker)),
      'Für diese Person besteht bereits ein Zeitkonto.'
    )
    workers.add(key(a.worker))
    ids.add(a.id)
    let last = ''
    for (const p of a.plans) {
      check(
        year(p.from) && p.from > last && (!p.until || (year(p.until) && p.until >= p.from)),
        'Beginn und Ende der Modelle im Geschäftsjahr prüfen. Zeiträume dürfen sich nicht überschneiden.'
      )
      last = p.until ?? p.from
    }
  }
  const events = new Map<string, Extract<Event, { worker: string }>[]>()
  for (const { id, value: e } of b.events) {
    check(!ids.has(id), 'Doppelter Eintrag im Zeitkonto.')
    ids.add(id)
    if (e.kind === 'Feiertag') {
      check(
        year(e.date) && !holidays.has(e.date),
        'Feiertag liegt außerhalb des Jahres oder ist bereits erfasst.'
      )
      holidays.add(e.date)
      continue
    }
    check(workers.has(key(e.worker)), 'Zeitkonto fehlt.')
    check(
      year(e.from) && year(e.until) && e.until >= e.from && (!e.half || e.from === e.until),
      'Zeitraum im Geschäftsjahr prüfen. Halbe Tage einzeln eintragen.'
    )
    const list = events.get(key(e.worker)) ?? []
    list.push(e)
    events.set(key(e.worker), list)
  }
  for (const list of events.values()) {
    list.sort((a, b) => a.from.localeCompare(b.from))
    for (let i = 1; i < list.length; i++)
      check(list[i - 1].until < list[i].from, 'Abwesenheiten dieser Person überschneiden sich.')
  }
}
export function accountsIntact(s: State) {
  try {
    validate(s)
    return true
  } catch {
    return false
  }
}
export function updateAccount(s: State, a: Command, ref: string) {
  const b: Book = (s.timeBook ??= { accounts: [], events: [] })
  const i = b.accounts.findIndex((x) => x.id === ref)
  let label: string
  switch (a.type) {
    case 'timeAccount': {
      if (a.id)
        check(
          i >= 0 && key(b.accounts[i].worker) === key(a.payload.worker),
          'Zeitkonto oder Kürzel stimmt nicht überein.'
        )
      const account = { ...a.payload, id: ref }
      account.plans.sort((a, b) => a.from.localeCompare(b.from))
      if (i < 0) b.accounts.push(account)
      else b.accounts[i] = account
      label = i < 0 ? 'Zeitkonto angelegt' : 'Zeitkonto geändert'
      break
    }
    case 'removeTimeAccount':
      check(i >= 0, 'Zeitkonto fehlt.')
      check(
        !b.events.some(
          ({ value: e }) => e.kind !== 'Feiertag' && key(e.worker) === key(b.accounts[i].worker)
        ),
        'Zuerst die Abwesenheiten der Person entfernen.'
      )
      b.accounts.splice(i, 1)
      label = 'Zeitkonto entfernt'
      break
    case 'timeEvent':
      b.events.push({ id: ref, value: a.payload })
      label = a.payload.kind === 'Feiertag' ? 'Feiertag eingetragen' : 'Abwesenheit eingetragen'
      break
    case 'removeTimeEvent': {
      const index = b.events.findIndex((x) => x.id === ref)
      check(index >= 0, 'Eintrag fehlt.')
      label = b.events[index].value.kind === 'Feiertag' ? 'Feiertag entfernt' : 'Abwesenheit entfernt'
      b.events.splice(index, 1)
      break
    }
  }
  validate(s)
  return label
}

// A later effective date supersedes an open pattern. A gap has no contractual target.
export function accountReport(s: State, a: Account, from: string, through: string) {
  const year = s.year + '-',
    name = key(a.worker)
  const times = new Map<string, number>(),
    pending = new Set<string>()
  for (const j of s.jobs) {
    for (const r of j.items)
      if (r.shift && key(r.shift.worker) === name && r.date.startsWith(year))
        times.set(r.date, (times.get(r.date) ?? 0) + duration(r.shift))
    for (const t of j.timers ?? []) if (key(t.worker) === name) pending.add(t.date)
  }
  const events = new Map<string, Extract<Event, { worker: string }>>(),
    holidays = new Set<string>()
  for (const { value: e } of s.timeBook?.events ?? []) {
    if (e.kind === 'Feiertag') holidays.add(e.date)
    else if (key(e.worker) === name)
      for (let d = e.from; d <= e.until; d = plusDays(d, 1)) events.set(d, e)
  }
  const rows = []
  let balance = a.opening,
    opening = balance,
    scheduled = 0,
    actual = 0,
    credit = 0,
    leave = 0,
    booked = 0,
    index = -1
  for (let date = year + '01-01'; date <= year + '12-31'; date = plusDays(date, 1)) {
    if (a.plans[index + 1]?.from === date) index++
    const p = a.plans[index]
    const active = p && (!p.until || date <= p.until)
    const target = active ? p.week[(new Date(date).getUTCDay() + 6) % 7] : 0
    const worked = times.get(date) ?? 0
    const holiday = holidays.has(date),
      e = holiday ? undefined : events.get(date)
    const share = e?.half ? Math.round(target / 2) : target
    const halves = e?.kind === 'Urlaub' && target ? (e.half ? 1 : 2) : 0
    booked += halves
    if (date > through) continue
    if (halves) leave += halves
    const unpaid = e?.kind === 'Unbezahlt frei' ? share : 0
    const due = target - unpaid
    const paid = e && e.kind !== 'Freizeitausgleich' && !unpaid ? share : 0
    const allowance = holiday ? target : Math.min(paid, Math.max(0, due - worked))
    const delta = worked + allowance - due
    balance += delta
    if (date < from) {
      opening = balance
      continue
    }
    scheduled += due
    actual += worked
    credit += allowance
    const notes = []
    if (pending.has(date)) notes.push('Stempelzeit offen')
    if (!active && worked) notes.push('Arbeit außerhalb des Modells')
    if (e && worked > target - share) notes.push('Arbeit und Abwesenheit prüfen')
    if (due && !worked && !allowance && !e) notes.push('Kein Eintrag')
    rows.push({
      date,
      worked,
      due,
      allowance,
      delta,
      balance,
      notes,
      kind: holiday ? 'Feiertag' : e ? (e.half ? '½ ' : '') + e.kind : '',
    })
  }
  return { rows, opening, balance, scheduled, actual, credit, leave, booked }
}
export function accountCSV(a: Account, report: ReturnType<typeof accountReport>) {
  return (
    '\ufeff' +
    [
      [
        'Person',
        'Tag',
        'Eintrag',
        'Soll (Min.)',
        'Arbeit (Min.)',
        'Gutschrift (Min.)',
        'Differenz (Min.)',
        'Saldo (Min.)',
        'Hinweise',
      ]
        .map(cell)
        .join(';'),
      ...report.rows.map((r) =>
        [
          cell(a.worker),
          cell(r.date),
          cell(r.kind),
          r.due,
          r.worked,
          r.allowance,
          r.delta,
          r.balance,
          cell(r.notes.join(', ')),
        ].join(';')
      ),
    ].join('\r\n')
  )
}
