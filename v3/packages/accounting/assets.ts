import { corrections, monthOf } from './seal.ts'
import type { State, Entry, Booking } from '../core/schema.ts'

const expense: Record<string, string> = {
  '0100': '6200',
  '0135': '6200',
  '0400': '6220',
  '0440': '6220',
  '0500': '6220',
  '0520': '6220',
  '0540': '6220',
  '0650': '6220',
}
export function acquisitions(s: State) {
  const unavailable = corrections(s)
  for (const a of s.assets) unavailable.add(a.entry)
  return s.entries.filter(
    (e) =>
      e.credit !== '9000' &&
      !!expense[e.debit] &&
      e.date.startsWith(s.year + '-') &&
      !unavailable.has(e.id)
  )
}

// Cumulative rounding avoids a residual cent and makes the last month exact.
export function schedule(entry: Pick<Entry, 'date' | 'cents'>, life: number) {
  const start = Number(entry.date.slice(0, 4))
  const result = []
  let elapsed = 0,
    prior = 0
  for (let year = start; elapsed < life; year++) {
    const months = Math.min(life - elapsed, year === start ? 13 - monthOf(entry.date) : 12)
    elapsed += months
    const cumulative = Math.round((entry.cents * elapsed) / life)
    result.push({ year, months, amount: cumulative - prior, bookValue: entry.cents - cumulative })
    prior = cumulative
  }
  return result
}
export function assetRegister(s: State) {
  const ignore = corrections(s)
  return s.assets.map((a) => {
    const entry = a.carried ?? s.entries.find((e) => e.id === a.entry)!
    const plan = schedule(entry, a.life).filter((p) => p.year >= s.year)
    const booking: Booking = {
      text: 'AfA · ' + a.name,
      date: s.year + '-12-31',
      debit: expense[entry.debit],
      credit: entry.debit,
      cents: plan[0]?.amount ?? 0,
    }
    const posted = s.entries.find((e) => e.depreciation === a.id && !ignore.has(e.id))
    const pending = s.drafts.find((d) => d.depreciation === a.id)
    return {
      ...a,
      account: entry.debit,
      date: entry.date,
      cost: entry.cents,
      plan,
      booking,
      posted: posted?.id,
      pending: pending?.id,
      canPropose: !posted && !pending && !s.closed.includes(12) && !!booking.cents,
    }
  })
}

export function intactAssets(s: State) {
  const eligible = new Set(acquisitions({ ...s, assets: [] }).map((e) => e.id))
  const ids = new Set<string>(),
    sources = new Set<string>()
  for (const a of s.assets) {
    if (a.life < 1 || a.life > 1200 || sources.has(a.entry) || ids.has(a.id)) return false
    if (a.carried) {
      if (
        !expense[a.carried.debit] ||
        +a.carried.date.slice(0, 4) >= s.year ||
        !schedule(a.carried, a.life).some((p) => p.year === s.year)
      )
        return false
    } else if (!eligible.delete(a.entry)) return false
    sources.add(a.entry)
    ids.add(a.id)
  }
  const plans = new Map(assetRegister(s).map((a) => [a.id, a.booking]))
  const ignore = corrections(s)
  const active = new Set<string>()
  function valid(id: string, b: Booking, reversed: boolean) {
    const plan = plans.get(id)
    if (
      !plan ||
      b.date !== plan.date ||
      b.cents !== plan.cents ||
      b.debit !== plan.debit ||
      b.credit !== plan.credit ||
      b.text !== plan.text ||
      b.bank
    )
      return false
    if (reversed) return true
    if (active.has(id)) return false
    active.add(id)
    return true
  }
  for (const e of s.entries)
    if (e.depreciation && !valid(e.depreciation, e, ignore.has(e.id))) return false
  for (const d of s.drafts)
    if (
      d.depreciation &&
      (d.value.type !== 'booking' || !valid(d.depreciation, d.value.payload, false))
    )
      return false
  return true
}
