import { duration, lockedItems, type Job } from './jobs.ts'
import { cell } from '../reporting/index.ts'

type Filter = { worker?: string; from?: string; to?: string; status?: string }
export function timeRows(jobs: Job[], filter: Filter = {}) {
  return jobs
    .flatMap((j) => {
      const used = lockedItems(j)
      return j.items.flatMap((r) => {
        if (
          !r.shift ||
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
      from: shift.from,
      to: shift.to,
      pause: shift.pause,
      minutes,
    }))
}
