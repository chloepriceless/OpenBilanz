import { chargeMinutes } from './worktime.ts'
import { duration, lockedItems, type Job } from './jobs.ts'
import type { State } from '../core/schema.ts'
import { cell } from '../reporting/index.ts'

type Filter = { kind?: string; worker?: string; from?: string; to?: string; status?: string }
// Without the invoices every billed item counts as locked, including cancelled bills.
export function timeRows(
  jobs: Job[],
  filter: Filter = {},
  s: Pick<State, 'invoices'> = { invoices: [] }
) {
  return jobs
    .flatMap((j) => {
      const used = lockedItems(j, s)
      return j.items.flatMap((r) => {
        if (
          !r.shift ||
          (filter.kind && (r.shift.kind ?? 'Arbeit') !== filter.kind) ||
          (filter.worker && filter.worker.toLowerCase() !== r.shift.worker.toLowerCase()) ||
          (filter.from && r.date < filter.from) ||
          (filter.to && r.date > filter.to)
        )
          return []
        const status = !r.billable
          ? 'Intern'
          : used.has(r.id)
            ? 'In Rechnung oder Entwurf'
            : 'Abrechenbar'
        if (filter.status && status !== filter.status) return []
        return [
          {
            job: j.id,
            number: j.number,
            id: r.id,
            date: r.date,
            task: r.line.text,
            shift: r.shift,
            minutes: duration(r.shift),
            billed: r.billable ? chargeMinutes(r.shift) : 0,
            status,
          },
        ]
      })
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.shift.from.localeCompare(b.shift.from))
}
export type TimeRow = ReturnType<typeof timeRows>[number]
export function timeCSV(rows: TimeRow[]) {
  return (
    '\ufeff' +
    [
      [
        'Auftrag',
        'Datum',
        'Person',
        'Tätigkeit',
        'Von',
        'Bis',
        'Pause (Min.)',
        'Arbeit (Min.)',
        'Status',
        'Zeitart',
        'Pausenzeiten',
        'Uhrkorrektur (Min.)',
        'Rechnungszeit (Min.)',
      ],
      ...rows.map((r) => [
        r.number,
        r.date,
        r.shift.worker,
        r.task,
        r.shift.from,
        r.shift.to,
        String(r.shift.pause),
        String(r.minutes),
        r.status,
        r.shift.kind ?? 'Arbeit',
        r.shift.breaks?.map((b) => b.from + '–' + b.to).join(', ') ?? '',
        String(r.shift.clockChange ?? 0),
        String(r.billed),
      ]),
    ]
      .map((r) => r.map(cell).join(';'))
      .join('\r\n')
  )
}
// Only select fields intended for a customer. No internal time, reports, staff names or prices.
export function customerTime(j: Job, filter: Filter = {}) {
  return timeRows([j], filter)
    .filter((r) => r.status !== 'Intern')
    .map(({ date, task, shift, minutes }) => ({
      date,
      task,
      ...(shift.clockChange ? { clockChange: shift.clockChange } : {}),
      from: shift.from,
      to: shift.to,
      pause: shift.pause,
      minutes,
    }))
}

export function dailyTime(rows: TimeRow[]) {
  const days = new Map<
    string,
    { date: string; worker: string; minutes: number; pause: number; billed: number; count: number }
  >()
  for (const r of rows) {
    const key = r.date + '|' + r.shift.worker.toLowerCase()
    const entry = days.get(key) ?? {
      worker: r.shift.worker,
      date: r.date,
      minutes: 0,
      pause: 0,
      billed: 0,
      count: 0,
    }
    entry.minutes += r.minutes
    entry.pause += r.shift.pause
    entry.billed += r.billed
    entry.count++
    days.set(key, entry)
  }
  return [...days.values()]
}
