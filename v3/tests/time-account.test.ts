import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { empty, schema, type Action, type State } from '../packages/core/schema.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import {
  accountReport,
  accountCSV,
  workerNames,
  type Event,
} from '../packages/invoices/time-account.ts'
import { shiftHours } from '../packages/invoices/worktime.ts'

const owner = { tenant: 'test', name: 'Test', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const worker = 'AB',
  monday = '2024-01-01',
  tuesday = '2024-01-02',
  wednesday = '2024-01-03'
const plan = { from: monday, week: [480, 450, 480, 480, 240, 0, 0] }
const model = { worker, opening: -30, leaveHalves: 50, plans: [plan] }
const command = { type: 'timeAccount', payload: model } as const
const base = () => run(empty('Test', 2024), command)
const event = (s: State, payload: Event) => run(s, { type: 'timeEvent', payload })
const leave = { kind: 'Urlaub', worker, from: monday, until: '2024-01-07', half: false } as const
const report = (s: State, to: string, from = monday) =>
  accountReport(s, s.timeBook!.accounts[0], from, to)
function work(s: State) {
  const job = run(s, {
    type: 'job',
    payload: {
      number: 'AU1',
      title: 'Arbeit',
      start: monday,
      customer: 'Test',
      rate: 19,
      status: 'Geplant',
      notes: '',
    },
  })
  const shift = { worker: 'ab', from: '08:00', to: '10:00', pause: 15, billedMinutes: 30 }
  const line = {
    measure: 'HUR' as const,
    quantity: shiftHours(shift),
    labor: true,
    unitCents: 1000,
    rate: 19,
    text: 'Montage',
    workedOn: monday,
  }
  return run(job, {
    type: 'recordJob',
    id: job.jobs[0].id,
    payload: [
      { date: monday, billable: true, shift, line },
      {
        date: monday,
        billable: false,
        shift: { worker: 'AB', from: '10:00', to: '11:00', pause: 0 },
        line: { ...line, quantity: 1, rate: 0, unitCents: 0 },
      },
    ],
  })
}
it('zählt Nettoarbeit inkl. intern, ohne Rechnungsminuten und offene Stempelzeiten', () => {
  const s = work(base())
  const n = run(s, {
    type: 'startTimer',
    id: s.jobs[0].id,
    worker,
    task: 'Offen',
    date: monday,
    from: '12:00',
  })
  expect(workerNames(n)).toEqual(['AB'])
  expect(report(n, monday)).toMatchObject({ actual: 165, scheduled: 480, balance: -345, credit: 0 })
  expect(report(n, monday).rows[0].notes).toContain('Stempelzeit offen')
  expect(report(n, tuesday, tuesday)).toMatchObject({ actual: 0, opening: -345, balance: -795 })
})
it('berücksichtigt Feiertage und freie Tage beim Urlaub und unterscheidet geplant und genommen', () => {
  const s = event(event(base(), leave), { kind: 'Feiertag', date: tuesday })
  expect(report(s, tuesday)).toMatchObject({ leave: 2, booked: 8, balance: -30, credit: 930 })
  expect(report(s, '2024-01-07')).toMatchObject({
    leave: 8,
    scheduled: 2130,
    credit: 2130,
    balance: -30,
  })
  const n = run(s, { type: 'removeTimeEvent', id: s.timeBook!.events[1].id })
  expect(report(n, tuesday).booked).toBe(10)
})
it('begrenzt bezahlte Fehlzeit, zeigt Konflikte und zählt Feiertagseinsätze zusätzlich', () => {
  const s = work(base())
  const sick = event(s, { ...leave, kind: 'Krank' })
  expect(report(sick, monday).rows[0]).toMatchObject({
    worked: 165,
    allowance: 315,
    delta: 0,
    notes: ['Arbeit und Abwesenheit prüfen'],
  })
  expect(JSON.stringify(sick.log)).not.toContain('Krank')
  expect(report(event(s, { kind: 'Feiertag', date: monday }), monday).balance).toBe(135)
})
it('unterscheidet halbe Tage, unbezahlte Freistellung und Abbau von Zeitguthaben', () => {
  const a = event(base(), { ...leave, until: monday, half: true })
  const b = event(a, { ...leave, kind: 'Freizeitausgleich', from: tuesday, until: tuesday })
  const c = event(b, { ...leave, kind: 'Unbezahlt frei', from: wednesday, until: wednesday })
  expect(report(c, wednesday)).toMatchObject({ credit: 240, scheduled: 930, balance: -720, leave: 1 })
})
it('wechselt unterjährig, verarbeitet Schaltjahre und übernimmt nur unbefristete Modelle', () => {
  const a = base()
  const b = run(a, {
    ...command,
    id: a.timeBook!.accounts[0].id,
    payload: { ...model, plans: [{ from: tuesday, week: [300, 300, 300, 300, 0, 0, 0] }, plan] },
  })
  expect(report(b, wednesday).scheduled).toBe(1080)
  expect(report(b, '2024-12-31').rows).toHaveLength(366)
  const last = event(work(b), leave)
  const closing = report(last, '2024-12-31')
  const next = nextYear(last, 'Chef')
  // Saldo zum 31.12. und Resturlaub (Anspruch abzüglich genommener halber Tage) werden vorgetragen.
  expect(closing.balance).not.toBe(0)
  expect(closing.booked).toBeGreaterThan(0)
  expect(next.timeBook).toEqual({
    events: [],
    accounts: [
      {
        worker,
        id: b.timeBook!.accounts[0].id,
        opening: closing.balance,
        leaveHalves: 50 - closing.booked,
        plans: [{ from: '2025-01-01', week: [300, 300, 300, 300, 0, 0, 0] }],
      },
    ],
  })
  expect(report(next, '2025-01-01', '2025-01-01')).toMatchObject({
    balance: closing.balance - 300,
    actual: 0,
  })
  const until = run(empty('Test', 2024), {
    ...command,
    payload: { ...model, plans: [{ ...plan, until: tuesday }] },
  })
  expect(report(until, wednesday).scheduled).toBe(930)
  expect(nextYear(until, 'Chef').timeBook).toBeUndefined()
})
it('prüft Zeiträume, eindeutige Kürzel, Berechtigung und beschädigte Sicherungen', () => {
  const s = base()
  expect(() => change(s, command, { ...owner, role: 'draft' })).toThrow(/Berechtigung/)
  expect(() => run(s, { ...command, payload: { ...model, worker: ' ab ' } })).toThrow(/bereits/)
  expect(() => event(s, { ...leave, half: true })).toThrow(/Halbe/)
  expect(() => event(s, { ...leave, until: '2025-01-01' })).toThrow()
  expect(() => event(s, { ...leave, worker: 'NN' })).toThrow()
  const n = event(s, leave)
  expect(() => event(n, { ...leave, kind: 'Krank' })).toThrow(/überschneiden/)
  expect(() => run(n, { type: 'removeTimeAccount', id: s.timeBook!.accounts[0].id })).toThrow(
    /Abwesenheiten/
  )
  const invalid = structuredClone(n)
  invalid.timeBook!.accounts[0].plans.push(plan)
  expect(schema.safeParse(invalid).success).toBe(false)
  expect(schema.safeParse(JSON.parse(JSON.stringify(s))).success).toBe(true)
})
it('exportiert die interne Auswahl mit vorzeichenbehafteten Minuten und geschütztem Kürzel', () => {
  const s = run(empty('Test', 2024), { ...command, payload: { ...model, worker: '=1+1' } })
  const csv = accountCSV(s.timeBook!.accounts[0], report(s, monday))
  expect(csv).toContain("'=1+1")
  expect(csv).toContain(';480;0;0;-480;-510;')
  expect(csv).not.toContain(tuesday)
})
