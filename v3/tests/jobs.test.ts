import { post } from './postings.ts'
import { it, expect } from 'vitest'
import { change } from '../packages/core/index.ts'
import { schema, empty, type State, type Action } from '../packages/core/schema.ts'
import { nextYear } from '../packages/accounting/rollover.ts'
import { jobReport, billState, itemCost, shiftHours, type Item } from '../packages/invoices/jobs.ts'
import { remaining } from '../packages/invoices/ledger.ts'

const owner = { name: 'Lena', tenant: 'betrieb', role: 'owner' } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const base = () => empty('Lena', 2026, 'solo')
const start = '2026-03-19',
  due = '2026-04-15'
const job = {
  number: 'AU-1',
  title: 'Instandsetzung',
  customer: 'Kunde',
  start,
  status: 'Geplant' as const,
  rate: 19,
  notes: 'Torschlüssel links',
  budget: 30000,
}
const setup = () => run(base(), { type: 'job', payload: job })
const shift = { worker: 'Max', from: '08:00', to: '11:00', pause: 30 }
const work = {
  date: start,
  billable: true,
  shift,
  cost: 3000,
  line: {
    quantity: 2.5,
    unitCents: 6000,
    rate: 19,
    text: 'Montage',
    labor: true,
    measure: 'HUR' as const,
    workedOn: start,
  },
}
const stock = {
  date: start,
  billable: true,
  cost: 1680,
  line: {
    quantity: 2,
    unitCents: 2160,
    discount: { listCents: 2400, bps: 1000 },
    rate: 19,
    text: 'Ventil',
  },
}
const record = (s: State, payload: Omit<Item, 'id'>[] = [stock, work]) =>
  run(s, { type: 'recordJob', id: s.jobs[0].id, payload })
const bill = (s: State, items: number[], final = false) =>
  run(s, {
    type: 'billJob',
    id: s.jobs[0].id,
    items: items.map((i) => s.jobs[0].items[i].id),
    due: s.year + '-04-15',
    milestone: 'Einbau',
    final,
  })
const approve = (s: State) => run(s, { type: 'approve', id: s.drafts[0].id })
function pay(s: State, partial = false) {
  const i = s.invoices[0]
  const entry = {
    id: 'pay' + s.revision,
    date: start,
    locked: false,
    debit: '1800',
    credit: '4000',
    text: 'Überweisung',
    cents: partial ? 1000 : remaining(s, i),
  }
  const booked = post(s, entry)
  return run(booked, {
    type: partial ? 'partialPayment' : 'payment',
    id: i.id,
    entry: booked.entries.at(-1)!.id,
  })
}
it('initializes old backups and checks order numbers, permissions and dates', () => {
  const { jobs, ...legacy } = base()
  expect(schema.parse(legacy).jobs).toEqual(jobs)
  const a = { type: 'job', payload: job } as const
  expect(() => change(base(), a, { ...owner, role: 'draft' })).toThrow(/Berechtigung/)
  expect(() => run(setup(), { ...a, payload: { ...job, number: 'au-1' } })).toThrow(/Auftragsnummer/)
  expect(() => run(base(), { ...a, payload: { ...job, target: '2026-02-01' } })).toThrow(/Zieltermin/)
  expect(() => record(setup(), [{ ...stock, date: '2025-01-01' }])).toThrow(/Geschäftsjahr/)
})
it('prevents a second invoice path via the same quote and retains a live job across years', () => {
  let s = run(base(), {
    type: 'quote',
    payload: {
      date: start,
      validUntil: due,
      address: { street: 'A', zip: '12345', city: 'B' },
      number: 'AN-1',
      customer: job.customer,
      description: 'Angebot',
      lines: [stock.line],
      costs: [stock.cost],
    },
  })
  const q = s.quotes[0]
  s = run(s, { type: 'job', payload: { ...job, quoteId: q.id } })
  expect(() => run(s, { type: 'convertQuote', id: q.id, due, lines: q.lines })).toThrow(/Auftrag/)
  expect(() => run(s, { type: 'job', payload: { ...job, number: 'AU-2', quoteId: q.id } })).toThrow()
  expect(nextYear(s, 'Lena').quotes[0].costs).toEqual([1680])
  const imported = record(s, [{ ...stock, source: 0 }])
  expect(() => record(imported, [{ ...stock, source: 0 }])).toThrow(/Angebotsposition/)
  expect(() => record(imported, [{ ...stock, source: 1 }])).toThrow(/Angebotsposition/)
})
it('checks shifts across jobs, allows adjacent shifts and calculates wages from minutes', () => {
  const s = record(setup())
  expect(s.jobs[0].status).toBe('In Arbeit')
  expect(() => record(s, [{ ...work, shift: { ...shift, pause: 180 } }])).toThrow()
  expect(() => record(s, [{ ...work, line: { ...work.line, quantity: 3 } }])).toThrow()
  const other = run(s, { type: 'job', payload: { ...job, number: 'AU-2' } })
  expect(() =>
    run(other, {
      type: 'recordJob',
      id: other.jobs[1].id,
      payload: [{ ...work, shift: { ...shift, worker: 'max' } }],
    })
  ).toThrow(/überschneiden/)
  const next = { ...shift, from: '11:00', to: '11:01', pause: 0 }
  const one = record(s, [{ ...work, shift: next, line: { ...work.line, quantity: shiftHours(next) } }])
    .jobs[0].items[2]
  expect(itemCost(one)).toBe(50)
})
it('includes non-billable time in costs and hides estimates while costs are missing', () => {
  let s = record(setup(), [
    { ...stock, cost: undefined },
    { ...work, billable: false },
  ])
  expect(jobReport(s, s.jobs[0])).toMatchObject({
    net: 4320,
    minutes: 150,
    cost: 7500,
    missing: 1,
    margin: null,
    percent: null,
  })
  expect(() => bill(s, [1])).toThrow()
  s = run(s, { type: 'costJob', id: s.jobs[0].id, item: s.jobs[0].items[0].id, cost: 1680 })
  expect(jobReport(s, s.jobs[0])).toMatchObject({ net: 4320, cost: 10860, missing: 0, margin: -6540 })
  expect(bill(s, [0], true).drafts).toHaveLength(1)
})
it('reserves drafted rows, releases them on rejection and prevents tampered backups', () => {
  const s = record(setup())
  expect(() => bill(s, [0, 0])).toThrow()
  expect(() => bill(s, [0], true)).toThrow()
  const draft = bill(s, [0])
  const j = draft.jobs[0]
  expect(() => bill(draft, [1])).toThrow(/Posteingang/)
  expect(() => run(draft, { type: 'removeJobItem', id: j.id, item: j.items[0].id })).toThrow()
  expect(() =>
    run(draft, { type: 'recordJob', id: j.id, replace: j.items[0].id, payload: [stock] })
  ).toThrow()
  const rejected = run(draft, { type: 'reject', id: draft.drafts[0].id })
  expect(rejected.jobs[0].bills).toEqual([])
  expect(jobReport(rejected, rejected.jobs[0]).unbilled).toBe(19320)
  const invalid = structuredClone(draft)
  invalid.jobs[0].items[0].line.text = 'Ersatz'
  expect(schema.safeParse(invalid).success).toBe(false)
  expect(nextYear(draft, 'Lena').jobs[0].bills).toHaveLength(0)
})
it('bills once per delivery, handles partial payments, and leaves employee and cost data private', () => {
  let s = approve(bill(record(setup()), [0]))
  expect(s.invoices[0].cents).toBe(5141)
  expect(() => bill(s, [0])).toThrow()
  const partial = pay(s, true)
  expect(jobReport(partial, partial.jobs[0])).toMatchObject({
    billed: 4320,
    paid: 1000,
    outstanding: 4141,
    unbilled: 15000,
  })
  expect(() => bill(partial, [1], true)).toThrow(/Abschlagszahlungen/)
  s = pay(partial)
  const n = nextYear(s, 'Lena')
  expect(n.invoices).toHaveLength(0)
  expect(n.jobs[0].bills[0].carried?.year).toBe(2026)
  expect(jobReport(n, n.jobs[0]).paid).toBe(5141)
  expect(() => bill(n, [0])).toThrow()
  expect(approve(bill(n, [1], true)).invoices[0].cents).toBe(17850)
  const final = approve(bill(s, [1], true))
  const i = final.invoices[1]
  expect(i.description).toMatch(/Restrechnung/)
  expect(i.cents).toBe(17850)
  expect(i.lines).toHaveLength(1)
  expect(JSON.stringify(i)).not.toMatch(/Torschlüssel|Max|worker|cost|1680/)
  expect(jobReport(final, final.jobs[0])).toMatchObject({
    billed: 19320,
    unbilled: 0,
    net: 19320,
    margin: 8460,
    paid: 5141,
    outstanding: 17850,
  })
  expect(() => record(final, [stock])).toThrow()
  expect(billState(final, final.jobs[0].bills[0]).unpaid).toBe(0)
  const carry = nextYear(final, 'Lena')
  expect(jobReport(carry, carry.jobs[0]).outstanding).toBe(17850)
})

it('saves pauses and consumes a stopped timer with its reviewed shift exactly once', () => {
  let s = setup()
  const id = s.jobs[0].id
  const cmd = {
    type: 'startTimer',
    id,
    worker: 'Max',
    task: 'Montage',
    date: start,
    from: '08:00',
  } as const
  expect(() => change(s, cmd, { ...owner, role: 'draft' })).toThrow('Berechtigung')
  s = run(s, cmd)
  expect(() => run(s, { ...cmd, worker: 'max' })).toThrow('bereits')
  expect(() => nextYear(s, 'Lena')).toThrow('Stempelzeiten')
  expect(() => record(s)).toThrow('überschneiden')
  const timer = s.jobs[0].timers![0].id
  const tick = (command: 'pause' | 'resume' | 'stop', at: string) =>
    run(s, { type: 'tickTimer', id, timer, command, date: start, at })
  s = tick('pause', '09:00')
  expect(() => tick('pause', '09:01')).toThrow()
  expect(() => tick('resume', '08:59')).toThrow()
  s = tick('resume', '09:20')
  s = tick('pause', '10:50')
  s = tick('stop', '11:00')
  expect(s.jobs[0].timers![0].pause).toBe(30)
  const complete = { type: 'recordJob' as const, id, timer, payload: [work] }
  expect(() => run(s, { ...complete, payload: [stock] })).toThrow()
  s = run(s, complete)
  expect(s.jobs[0].timers).toHaveLength(0)
  expect(() => run(s, complete)).toThrow()
  expect(jobReport(s, s.jobs[0]).minutes).toBe(150)
})
it('caps an overnight clock at midnight and blocks final billing with open times', () => {
  let s = record(setup(), [stock])
  const id = s.jobs[0].id
  s = run(s, { type: 'startTimer', id, worker: 'Max', task: 'Montage', date: start, from: '23:55' })
  expect(() => bill(s, [0], true)).toThrow('Stempelzeiten')
  const timer = s.jobs[0].timers![0].id
  s = run(s, { type: 'tickTimer', command: 'stop', id, timer, date: due, at: '02:10' })
  expect(s.jobs[0].timers![0].last).toEqual('24:00')
  const end = { ...shift, from: '23:55', to: '24:00', pause: 0 }
  s = run(s, {
    type: 'recordJob',
    id,
    timer,
    payload: [{ ...work, shift: end, line: { ...work.line, quantity: shiftHours(end) } }],
  })
  expect(jobReport(s, s.jobs[0]).minutes).toBe(5)
})
it('keeps the filtered customer proof separate from internal shifts, reports, staff names and prices', async () => {
  const { timeRows, timeCSV, customerTime } = await import('../packages/invoices/timesheet.ts')
  const s = record(setup(), [
    { ...work, report: 'Vertraulich' },
    { ...work, shift: { ...shift, worker: '=Intern' }, billable: false },
  ])
  const j = s.jobs[0]
  expect(timeRows([j], { worker: 'max', from: start, to: start })).toHaveLength(1)
  expect(timeRows([j], { from: due })).toHaveLength(0)
  expect(timeCSV(timeRows([j]))).toContain("'=Intern")
  expect(customerTime(j)).toEqual([
    { date: start, task: 'Montage', from: '08:00', to: '11:00', pause: 30, minutes: 150 },
  ])
  expect(customerTime(j, { status: 'Intern' })).toEqual([])
})

it('splits the next calendar day including pauses that span midnight', () => {
  const s = setup()
  const id = s.jobs[0].id
  const night = run(s, {
    type: 'startTimer',
    id,
    worker: 'LM',
    task: 'Störung',
    kind: 'Fahrt',
    date: start,
    from: '22:30',
  })
  const timer = night.jobs[0].timers![0].id
  const next = '2026-03-20'
  const paused = run(night, {
    type: 'tickTimer',
    id,
    timer,
    command: 'pause',
    date: start,
    at: '23:50',
  })
  const resumed = run(paused, {
    type: 'tickTimer',
    id,
    timer,
    command: 'resume',
    date: next,
    at: '00:15',
  })
  expect(resumed.jobs[0].timers).toMatchObject([
    {
      date: start,
      status: 'stopped',
      last: '24:00',
      pause: 10,
      breaks: [{ from: '23:50', to: '24:00' }],
    },
    {
      date: next,
      status: 'running',
      from: '00:00',
      kind: 'Fahrt',
      pause: 15,
      breaks: [{ from: '00:00', to: '00:15' }],
    },
  ])
  const other = resumed.jobs[0].timers![1].id
  const done = run(resumed, {
    type: 'tickTimer',
    id,
    timer: other,
    command: 'stop',
    date: next,
    at: '02:05',
  })
  expect(done.jobs[0].timers![1].last).toEqual('02:05')
  const early = run(paused, { type: 'tickTimer', id, timer, command: 'stop', date: next, at: '00:05' })
  expect(early.jobs[0].timers).toHaveLength(1)
  const midnight = run(night, {
    type: 'tickTimer',
    id,
    timer,
    command: 'stop',
    date: next,
    at: '00:00',
  })
  expect(midnight.jobs[0].timers).toHaveLength(1)
  const overnight = run(night, {
    type: 'tickTimer',
    id,
    timer,
    command: 'stop',
    date: next,
    at: '01:00',
  })
  expect(overnight.jobs[0].timers).toHaveLength(2)
})
it('switches jobs at one exact boundary and rolls back an invalid switch', () => {
  let s = run(setup(), { type: 'job', payload: { ...job, number: 'AU-2' } })
  const id = s.jobs[0].id,
    target = s.jobs[1].id
  s = run(s, { type: 'startTimer', id, worker: 'LM', task: 'Montage', date: start, from: '08:30' })
  const timer = s.jobs[0].timers![0].id
  const next = { job: target, task: 'Zum Kunden', kind: 'Fahrt' as const }
  const cmd = { type: 'tickTimer', command: 'stop', id, timer, at: '09:45', date: start, next } as const
  expect(() => run(s, { ...cmd, next: { ...next, job: 'missing' } })).toThrow()
  expect(() => run(s, { ...cmd, command: 'pause' })).toThrow()
  expect(s.jobs[0].timers![0].status).toBe('running')
  const changed = run(s, cmd)
  expect(changed.jobs[0].timers![0]).toMatchObject({ last: '09:45', status: 'stopped' })
  expect(changed.jobs[1].timers![0]).toMatchObject({
    worker: 'LM',
    from: '09:45',
    status: 'running',
    kind: 'Fahrt',
  })
  expect(() => run(changed, cmd)).toThrow()
})
it('keeps entered breaks consistent with the total on edits and restores', () => {
  const breaks = [
    { from: '09:00', to: '09:10' },
    { from: '09:15', to: '09:35' },
  ]
  const s = record(setup(), [{ ...work, shift: { ...shift, breaks } }])
  for (const b of [
    [{ from: '07:59', to: '08:29' }],
    [{ from: '10:40', to: '11:10' }],
    [
      { from: '09:00', to: '09:20' },
      { from: '09:10', to: '09:20' },
    ],
    [{ from: '09:00', to: '09:15' }],
    breaks.slice().reverse(),
  ]) {
    const copy = structuredClone(s)
    copy.jobs[0].items[0].shift!.breaks = b
    expect(schema.safeParse(copy).success).toBe(false)
  }
})
it('uses actual minutes for cost and proof, agreed minutes for billing and distinct types for reporting', async () => {
  const { timeRows, timeCSV, customerTime, dailyTime } =
    await import('../packages/invoices/timesheet.ts')
  const s = record(setup(), [
    {
      ...work,
      line: { ...work.line, quantity: 2 },
      shift: { ...shift, kind: 'Fahrt', billedMinutes: 120 },
    },
    {
      ...work,
      billable: false,
      line: { ...work.line, quantity: 1, rate: 0, unitCents: 0 },
      shift: { worker: 'MAX', from: '11:00', to: '12:00', pause: 0, kind: 'Rüstzeit' },
    },
  ])
  const j = s.jobs[0]
  expect(jobReport(s, j)).toMatchObject({ minutes: 210, cost: 10500, net: 12000 })
  expect(timeRows([j], { kind: 'Fahrt' })[0]).toMatchObject({ minutes: 150, billed: 120 })
  expect(timeCSV(timeRows([j]))).toContain('"Rüstzeit"')
  expect(dailyTime(timeRows([j]))).toMatchObject([{ minutes: 210, billed: 120, count: 2, pause: 30 }])
  expect(customerTime(j)).toHaveLength(1)
  expect(customerTime(j)[0].minutes).toEqual(150)
  const issued = approve(bill(s, [0], true)).invoices[0]
  expect(issued.lines![0].quantity).toBe(2)
  expect(JSON.stringify(issued)).not.toMatch(/Max|Fahrt|Rüstzeit|billedMinutes/)
  expect(() => record(setup(), [{ ...work, line: { ...work.line, unitCents: 0 } }])).toThrow()
  expect(() =>
    record(setup(), [{ ...work, billable: false, shift: { ...shift, billedMinutes: 150 } }])
  ).toThrow()
})
it('rejects a conflicting team batch and handles an explicit clock correction', () => {
  const s = record(setup(), [work])
  expect(() => record(s, [{ ...work, shift: { ...shift, worker: 'Alex' } }, work])).toThrow(
    /überschneiden/
  )
  expect(s.jobs[0].items).toHaveLength(1)
  for (const clockChange of [-60, 60] as const) {
    const v = { worker: 'LM', from: '01:00', to: '04:00', pause: 0, clockChange }
    const a = record(setup(), [{ ...work, shift: v, line: { ...work.line, quantity: shiftHours(v) } }])
    expect(jobReport(a, a.jobs[0]).minutes).toBe(180 + clockChange)
  }
})
