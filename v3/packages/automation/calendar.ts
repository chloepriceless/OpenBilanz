import { monthOf, period } from '../accounting/seal.ts'

export function plusDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
}
// Clamp each occurrence against the original day, including after a short February.
export function calendar(year: number, r: { date: string; end?: string; interval: number }) {
  const start = +r.date.slice(0, 4) * 12 + monthOf(r.date)
  const day = +r.date.slice(8)
  const dates: string[] = []
  for (let month = 1; month <= 12; month++) {
    const distance = year * 12 + month - start
    if (distance < 0 || distance % r.interval !== 0) continue
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const date = period(year, month) + '-' + String(Math.min(day, last)).padStart(2, '0')
    if (!r.end || date <= r.end) dates.push(date)
  }
  return dates
}
