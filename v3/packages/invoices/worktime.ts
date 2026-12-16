import { check, id, type Action } from '../core/schema.ts'
import { plusDays } from '../automation/calendar.ts'
import type { Shift, Timer } from './jobs.ts'

export const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
export const duration = (v: Shift) => minute(v.to) - minute(v.from) - v.pause + (v.clockChange ?? 0)
export const chargeMinutes = (v: Shift) => v.billedMinutes ?? duration(v)
export const shiftHours = (v: Shift) => Math.round((chargeMinutes(v) * 1000) / 60) / 1000
// Minutes are stored on the line only where three-decimal hours would round the amount.
export const exactMinutes = (v: Shift) => {
  const n = chargeMinutes(v)
  return (n * 1000) % 60 ? n : undefined
}
export const followingDay = (date: string, other: string) =>
  date.slice(0, 4) === other.slice(0, 4) && plusDays(date, 1) === other
export type Break = NonNullable<Shift['breaks']>[number]
export function breakMinutes(from: string, to: string, breaks: Break[]) {
  let last = from,
    total = 0
  for (const b of breaks) {
    check(
      b.from >= last && b.to > b.from && b.to <= to,
      'Pausen müssen innerhalb der Schicht liegen, in Reihenfolge stehen und dürfen sich nicht überschneiden.'
    )
    total += minute(b.to) - minute(b.from)
    last = b.to
  }
  return total
}
export function checkPauses(s: Pick<Shift, 'from' | 'to' | 'breaks' | 'pause'>) {
  if (s.breaks)
    check(
      breakMinutes(s.from, s.to, s.breaks) === s.pause,
      'Pausen und Gesamtzeit stimmen nicht überein.'
    )
}
export function validateShift(v: Shift) {
  check(
    v.to > v.from && Number.isInteger(v.pause) && v.pause >= 0 && duration(v) > 0,
    'Ende und Pause prüfen. Es muss Arbeitszeit übrig bleiben.'
  )
  checkPauses(v)
  check(
    v.billedMinutes === undefined ||
      (Number.isInteger(v.billedMinutes) && v.billedMinutes > 0 && v.billedMinutes <= 1500),
    'Abrechnungsminuten prüfen.'
  )
}

export function timerMinutes(t: Timer, date: string, at: string) {
  let end = minute(t.last)
  if (t.status === 'running') {
    if (date === t.date) end = Math.max(end, minute(at))
    if (date > t.date) end = 1440 + (followingDay(t.date, date) ? minute(at) : 0)
  }
  return end - minute(t.from) - t.pause
}

function advance(t: Timer, at: string, status: Timer['status']) {
  check(at >= t.last, 'Uhrzeit liegt vor der letzten Änderung.')
  if (t.status === 'paused' && at > t.last) {
    // Older timers may only have a total. Never invent individual breaks for these.
    if (t.breaks || !t.pause) (t.breaks ??= []).push({ from: t.last, to: at })
    t.pause += minute(at) - minute(t.last)
  }
  t.last = at
  t.status = status
}

type Tick = Extract<Action, { type: 'tickTimer' }>
export function tick(t: Timer, a: Tick): Timer | undefined {
  check(
    t.status !== 'stopped' &&
      (a.command === 'stop' ||
        (a.command === 'pause' ? t.status === 'running' : t.status === 'paused')),
    'Status der Stempeluhr prüfen.'
  )
  check(!a.next || a.command === 'stop', 'Wechsel nur beim Stoppen möglich.')
  const status = { pause: 'paused', resume: 'running', stop: 'stopped' }[a.command] as Timer['status']
  if (a.date === t.date) {
    advance(t, a.at, status)
    return
  }
  // The previous calendar day remains separately reviewable. Never fabricate missing days.
  const split = followingDay(t.date, a.date)
  check(
    split || (!a.next && a.date > t.date && a.command === 'stop'),
    'Die alte Stempelzeit zuerst bis Mitternacht abschließen.'
  )
  const prior = t.status
  advance(t, '24:00', 'stopped')
  if (!split || (!minute(a.at) && status === 'stopped')) return
  const part: Timer = {
    id: id(),
    worker: t.worker,
    task: t.task,
    kind: t.kind,
    date: a.date,
    from: '00:00',
    last: '00:00',
    pause: 0,
    status: prior,
  }
  advance(part, a.at, status)
  if (status === 'stopped' && minute(part.last) === part.pause) return
  return part
}
