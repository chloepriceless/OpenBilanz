import { isSmallBusiness } from '../accounting/company.ts'
import {
  minute,
  duration,
  shiftHours,
  chargeMinutes,
  validateShift,
  checkPauses,
  tick,
} from './worktime.ts'
export { duration, shiftHours, timerMinutes } from './worktime.ts'
import { check, id, sum, type State, type Action } from '../core/schema.ts'
import { totals, remaining, lineNet } from './ledger.ts'
import { validateInvoice } from './index.ts'
import { checkTax } from './tax.ts'

export type Job = State['jobs'][number]
export type Item = Job['items'][number]
export type Bill = Job['bills'][number]
export type Shift = NonNullable<Item['shift']>
export type Timer = NonNullable<Job['timers']>[number]
type Command = Extract<
  Action,
  {
    type:
      | 'startTimer'
      | 'tickTimer'
      | 'discardTimer'
      | 'job'
      | 'recordJob'
      | 'costJob'
      | 'removeJobItem'
      | 'billJob'
  }
>
type Invoices = Pick<State, 'invoices'>
// A cancelled bill keeps its reference in the job but neither locks its items nor settles the job.
export const cancelledBill = (s: Invoices, b: Bill) =>
  !!s.invoices.find((i) => i.id === b.invoice)?.cancelled
export const activeBills = (s: Invoices, j: Job) => j.bills.filter((b) => !cancelledBill(s, b))
export const lockedItems = (j: Job, s: Invoices) => new Set(activeBills(s, j).flatMap((b) => b.items))
export const settled = (j: Job, s: Invoices) => activeBills(s, j).some((b) => b.final)
export function itemCost(r: Item) {
  if (r.cost === undefined) return undefined
  return r.shift
    ? Math.floor((duration(r.shift) * r.cost + 30) / 60)
    : lineNet({ ...r.line, discount: undefined, unitTenThousandths: undefined, unitCents: r.cost })
}
export function billLabel(j: Job, b: Bill) {
  const type = b.final
    ? j.bills.slice(0, j.bills.indexOf(b)).some((x) => !x.final)
      ? 'Restrechnung'
      : 'Rechnung'
    : 'Abschlagsrechnung ' + (j.bills.indexOf(b) + 1)
  return [type, j.number, j.title, b.milestone].join(' · ')
}
export function jobForInvoice(s: State, invoice: string) {
  return s.jobs.find((j) => j.bills.some((b) => b.invoice === invoice))
}
export function billState(s: State, b: Bill) {
  const i = s.invoices.find((x) => x.id === b.invoice)
  const unpaid = i ? remaining(s, i) : 0
  return {
    number: i?.number ?? b.carried?.number,
    unpaid,
    status: b.carried
      ? 'Vorjahr · bezahlt'
      : !i
        ? 'In Prüfung'
        : i.cancelled
          ? 'Storniert'
          : !unpaid
            ? 'Bezahlt'
            : unpaid < i.cents
              ? 'Teilbezahlt'
              : 'Offen',
    draft: !i && !b.carried,
  }
}
function validJobs(s: State) {
  const names = new Set<string>(),
    ids = new Set<string>(),
    quotes = new Set<string>(),
    bills = new Set<string>()
  const shifts = new Map<string, Shift[]>()
  const running = new Set<string>(),
    timerIds = new Set<string>()
  function addShift(date: string, shift: Shift) {
    const key = date + '|' + shift.worker.toLowerCase()
    const list = shifts.get(key) ?? []
    list.push(shift)
    shifts.set(key, list)
  }
  for (const j of s.jobs) {
    check(!ids.has(j.id) && !names.has(j.number.toLowerCase()), 'Auftragsnummer bereits vergeben.')
    ids.add(j.id)
    names.add(j.number.toLowerCase())
    check(!j.target || j.target >= j.start, 'Zieltermin liegt vor dem Beginn.')
    if (j.contactId)
      check(
        s.contacts.some((c) => c.id === j.contactId),
        'Kontakt fehlt.'
      )
    const q = s.quotes.find((q) => q.id === j.quoteId)
    if (j.quoteId) {
      check(
        q &&
          !q.invoice &&
          q.history?.at(-1)?.status !== 'Abgelehnt' &&
          !quotes.has(q.id) &&
          q.contactId === j.contactId &&
          q.customer === j.customer,
        'Angebot ist bereits vergeben oder gehört zu einem anderen Kunden.'
      )
      quotes.add(j.quoteId)
    }
    check(
      !j.timers?.length || (!settled(j, s) && j.status === 'In Arbeit' && j.timers.length <= 100),
      'Vor Abschluss alle Stempelzeiten übernehmen oder verwerfen.'
    )
    for (const t of j.timers ?? []) {
      check(
        !timerIds.has(t.id) &&
          t.date.startsWith(s.year + '-') &&
          t.last >= t.from &&
          minute(t.last) - minute(t.from) >= t.pause &&
          (t.last !== '24:00' || t.status === 'stopped'),
        'Stempelzeit prüfen.'
      )
      checkPauses({ ...t, to: t.last })
      timerIds.add(t.id)
      if (t.status !== 'stopped') {
        const worker = t.worker.toLowerCase()
        check(!running.has(worker), 'Für diese Person läuft bereits eine Stempeluhr.')
        running.add(worker)
      }
      const to = t.status === 'stopped' ? t.last : '24:00'
      if (to > t.from) addShift(t.date, { worker: t.worker, from: t.from, to, pause: t.pause })
    }
    const rows = new Map(j.items.map((r) => [r.id, r]))
    check(
      rows.size === j.items.length && rows.size <= 5000,
      'Höchstens 5.000 eindeutige Einträge pro Auftrag.'
    )
    const sources = new Set<number>()
    for (const r of j.items) {
      if (r.source !== undefined) {
        check(
          q?.lines[r.source] && !sources.has(r.source),
          'Angebotsposition bereits übernommen oder nicht vorhanden.'
        )
        sources.add(r.source)
      }
      const internalTime =
        !r.billable &&
        r.shift &&
        r.line.labor &&
        r.line.measure === 'HUR' &&
        r.line.unitCents === 0 &&
        !r.line.discount &&
        !r.line.travel &&
        r.line.unitTenThousandths === undefined &&
        !r.line.rate
      check(
        (internalTime || (r.line.unitCents > 0 && totals([r.line]))) &&
          (!r.line.labor || r.line.workedOn === r.date) &&
          (!r.line.workedOn || r.date === r.line.workedOn),
        'Leistung, Datum und Preis prüfen.'
      )
      if (r.shift) {
        validateShift(r.shift)
        check(
          r.billable || r.shift.billedMinutes === undefined,
          'Interne Zeit hat keine Abrechnungsminuten.'
        )
        check(
          r.line.labor &&
            duration(r.shift) > 0 &&
            shiftHours(r.shift) === r.line.quantity &&
            (r.line.minutes === undefined || r.line.minutes === chargeMinutes(r.shift)),
          'Arbeitszeit und Pause prüfen.'
        )
        addShift(r.date, r.shift)
      }
      check((itemCost(r) ?? 0) <= 100_000_000_000, 'Kosten zu hoch.')
    }
    let last = false,
      draft = false
    const used = new Set<string>()
    for (const b of j.bills) {
      check(
        !last && !draft && !bills.has(b.invoice) && !s.quotes.some((q) => q.invoice === b.invoice),
        'Rechnungsbezug prüfen.'
      )
      bills.add(b.invoice)
      const i = s.invoices.find((i) => i.id === b.invoice)
      if (i?.cancelled) {
        // The Stornorechnung keeps the original lines. Its items are free for a new bill.
        check(
          !b.carried &&
            i.direction === 'out' &&
            i.contactId === j.contactId &&
            !s.drafts.some((d) => d.id === b.invoice),
          'Rechnungsbezug prüfen.'
        )
        continue
      }
      last = b.final
      const lines = b.items.map((k) => {
        const r = rows.get(k)
        check(r?.billable && !used.has(k), 'Diese Position wurde bereits abgerechnet oder ist intern.')
        used.add(k)
        return r.line
      })
      const gross = totals(lines)?.gross
      check(gross, 'Positionen und Summe prüfen.')
      const d = s.drafts.find((d) => d.id === b.invoice)
      if (b.carried) {
        check(!i && !d && b.carried.year < s.year, 'Vortrag prüfen.')
        continue
      }
      draft = !!d
      const payload = i ?? (d?.value.type === 'invoice' ? d.value.payload : undefined)
      check(
        payload &&
          !(i && d) &&
          !i?.slot &&
          !d?.slot &&
          payload.direction === 'out' &&
          payload.contactId === j.contactId &&
          (j.contactId || payload.customer === j.customer) &&
          payload.description === billLabel(j, b) &&
          payload.cents === gross &&
          JSON.stringify(payload.lines) === JSON.stringify(lines),
        'Rechnungspositionen passen nicht zum Auftrag.'
      )
    }
    check(
      !last || j.items.every((r) => !r.billable || used.has(r.id)),
      'Alle verbleibenden Leistungen auswählen.'
    )
  }
  for (const list of shifts.values()) {
    list.sort((a, b) => a.from.localeCompare(b.from))
    check(
      list.every((v, n) => !n || list[n - 1].to <= v.from),
      'Die Arbeitszeiten von ' + list[0].worker + ' überschneiden sich.'
    )
  }
}
export function jobsIntact(s: State) {
  try {
    validJobs(s)
    return true
  } catch {
    return false
  }
}
export function updateJob(s: State, a: Command, ref: string, by: string) {
  let action = ''
  if (a.type === 'job') {
    if (a.id) {
      const old = s.jobs.find((j) => j.id === a.id)
      check(
        old &&
          old.quoteId === a.payload.quoteId &&
          old.contactId === a.payload.contactId &&
          old.customer === a.payload.customer,
        'Kundenzuordnung prüfen.'
      )
      check(
        (!old.bills.length && !old.papers?.length) ||
          (old.number === a.payload.number && old.title === a.payload.title),
        'Nummer und Titel sind bereits in einem Dokument enthalten.'
      )
      s.jobs[s.jobs.indexOf(old)] = {
        ...a.payload,
        id: old.id,
        timers: old.timers,
        items: old.items,
        bills: old.bills,
        papers: old.papers,
      }
      action = 'Auftrag geändert'
    } else {
      const p = a.payload
      check(
        !p.contactId ||
          s.contacts.some(
            (c) =>
              c.id === p.contactId &&
              !c.archived &&
              c.kind !== 'Lieferant' &&
              (p.quoteId || p.customer === c.name)
          ),
        'Kundenkontakt prüfen.'
      )
      s.jobs.push({ ...p, id: ref, items: [], bills: [] })
      action = 'Auftrag angelegt'
    }
  } else {
    const j = s.jobs.find((j) => j.id === a.id)
    check(j, 'Auftrag fehlt.')
    const used = lockedItems(j, s)
    const changing =
      a.type === 'removeJobItem' ? a.item : a.type === 'recordJob' ? a.replace : undefined
    check(
      !changing || !j.papers?.some((d) => d.picks.some((p) => p.item === changing)),
      'Bereits auf einem Lieferschein enthalten.'
    )
    check(a.type === 'costJob' || !settled(j, s), 'Schlussabrechnung bereits erstellt.')
    if (a.type === 'startTimer') {
      check(j.status !== 'Fertig', 'Auftrag vor dem Start wieder öffnen.')
      j.status = 'In Arbeit'
      ;(j.timers ??= []).push({
        id: id(),
        date: a.date,
        kind: a.kind,
        worker: a.worker,
        task: a.task,
        from: a.from,
        last: a.from,
        status: 'running',
        pause: 0,
      })
      action = 'Stempeluhr gestartet'
    } else if (a.type === 'tickTimer' || a.type === 'discardTimer') {
      const t = j.timers?.find((t) => t.id === a.timer)
      check(t, 'Stempelzeit fehlt oder wurde bereits übernommen.')
      if (a.type === 'discardTimer') {
        j.timers = j.timers!.filter((row) => row !== t)
        action = 'Stempelzeit verworfen'
      } else {
        const continuation = tick(t, a)
        if (continuation) j.timers!.push(continuation)
        if (a.next) {
          const next = s.jobs.find((job) => job.id === a.next!.job)
          check(
            next && next.status !== 'Fertig' && !settled(next, s),
            'Zielauftrag ist bereits abgeschlossen oder fehlt.'
          )
          next.status = 'In Arbeit'
          ;(next.timers ??= []).push({
            id: id(),
            worker: t.worker,
            task: a.next.task,
            kind: a.next.kind,
            date: a.date,
            from: a.at,
            last: a.at,
            status: 'running',
            pause: 0,
          })
        }
        action = {
          pause: 'Stempeluhr pausiert',
          resume: 'Stempeluhr fortgesetzt',
          stop: a.next ? 'Tätigkeit gewechselt' : 'Stempeluhr gestoppt',
        }[a.command]
      }
    } else if (a.type === 'recordJob') {
      if (a.timer) {
        const t = j.timers?.find((t) => t.id === a.timer)
        const r = a.payload[0]
        check(
          t?.status === 'stopped' &&
            !a.replace &&
            a.payload.length === 1 &&
            r.date === t.date &&
            r.shift?.worker === t.worker,
          'Gestoppte Stempelzeit und Person prüfen.'
        )
        j.timers = j.timers!.filter((row) => row !== t)
      }
      if (isSmallBusiness(s))
        check(
          a.payload.every((x) => !x.line.rate),
          '§ 19 UStG aktiv. Ausgangspositionen ohne Umsatzsteuer anlegen.'
        )
      // Billable lines must be billable later: 0 % needs its category and reason now.
      for (const r of a.payload)
        if (r.billable) checkTax([r.line], { small: isSmallBusiness(s) }, false)
      check(
        a.payload.every(
          (r) =>
            r.date.startsWith(s.year + '-') ||
            j.items.some((old) => old.id === a.replace && old.date === r.date)
        ),
        'Leistungsdatum muss im aktuellen Geschäftsjahr liegen.'
      )
      if (a.replace) {
        const n = j.items.findIndex((r) => r.id === a.replace)
        check(
          n >= 0 && !used.has(a.replace) && a.payload.length === 1,
          'Nur eine freie Position kann ersetzt werden.'
        )
        j.items[n] = { ...a.payload[0], id: a.replace }
      } else {
        for (const r of a.payload) j.items.push({ ...r, id: id() })
      }
      if (j.status === 'Geplant') j.status = 'In Arbeit'
      action = a.replace ? 'Leistung geändert' : 'Leistungen erfasst · ' + a.payload.length
    } else if (a.type === 'removeJobItem' || a.type === 'costJob') {
      const item = j.items.find((r) => r.id === a.item)
      check(item, 'Eintrag fehlt.')
      if (a.type === 'costJob') {
        item.cost = a.cost
        action = 'Interne Kosten geändert'
      } else {
        check(!used.has(item.id), 'Bereits abgerechnete Leistung.')
        j.items = j.items.filter((r) => r !== item)
        action = 'Leistung entfernt'
      }
    } else {
      check(!j.bills.some((b) => billState(s, b).draft), 'Zuerst den Entwurf im Posteingang prüfen.')
      if (a.final)
        check(
          !j.bills.some((b) => billState(s, b).unpaid),
          'Bitte zuerst alle Abschlagszahlungen zuordnen.'
        )
      const lines = a.items.map((k) => {
        const r = j.items.find((r) => r.id === k)
        check(r?.billable && !used.has(k), 'Nur freie abrechenbare Leistungen auswählen.')
        used.add(k)
        return r.line
      })
      const value = totals(lines)
      check(value, 'Positionen prüfen.')
      check(
        a.due >= s.year + '-01-01' &&
          a.items.every((k) => j.items.find((r) => r.id === k)!.date <= a.due),
        'Fälligkeit vor Leistungsdatum oder Geschäftsjahr.'
      )
      const b = { invoice: id(), items: a.items, final: a.final, milestone: a.milestone }
      j.bills.push(b)
      const payload = {
        direction: 'out' as const,
        contactId: j.contactId,
        customer: s.contacts.find((c) => c.id === j.contactId)?.name ?? j.customer,
        description: billLabel(j, b),
        due: a.due,
        lines,
        cents: value.gross,
      }
      validateInvoice(s, payload)
      s.drafts.push({ id: b.invoice, by, value: { type: 'invoice', payload } })
      action = 'Entwurf · ' + payload.description
    }
  }
  validJobs(s)
  return action + ' · ' + s.jobs.find((j) => j.id === ref)!.number
}
// A job with no remaining amount can be completed without a zero-value bill.
export function completed(s: State, j: Job) {
  if (j.bills.some((b) => billState(s, b).draft)) return false
  if (settled(j, s)) return true
  if (j.status !== 'Fertig' || !activeBills(s, j).length) return false
  const used = lockedItems(j, s)
  return j.items.every((r) => !r.billable || used.has(r.id))
}
export function jobReport(s: State, j: Job) {
  const used = lockedItems(j, s)
  const lines = new Map(j.items.map((r) => [r.id, r.line]))
  const parts = ['Material', 'Arbeit', 'Anfahrt'].map((kind) => {
    const rows = j.items.filter(
      (r) => (r.line.labor ? 'Arbeit' : r.line.travel ? 'Anfahrt' : 'Material') === kind
    )
    const missing = rows.filter((r) => r.cost === undefined).length
    const cost = sum(rows.map((r) => itemCost(r) ?? 0))
    const net = sum(rows.map((r) => (r.billable ? lineNet(r.line) : 0)))
    return { kind, missing, cost, net, margin: missing ? null : net - cost }
  })
  const net = sum(parts.map((x) => x.net)),
    cost = sum(parts.map((x) => x.cost)),
    missing = sum(parts.map((x) => x.missing))
  const margin = missing ? null : net - cost
  const minutes = sum(
    j.items
      .filter((r) => r.line.labor)
      .map((r) => (r.shift ? duration(r.shift) : Math.round(r.line.quantity * 60)))
  )
  const unbilled = sum(j.items.map((r) => (r.billable && !used.has(r.id) ? lineNet(r.line) : 0)))
  let billed = 0,
    paid = 0,
    outstanding = 0
  for (const b of activeBills(s, j)) {
    const state = billState(s, b)
    if (state.draft) continue
    const amount = totals(b.items.map((k) => lines.get(k)!))!
    billed += amount.net
    paid += amount.gross - state.unpaid
    outstanding += state.unpaid
  }
  return {
    net,
    cost,
    missing,
    margin,
    percent: margin === null || !net ? null : Math.round((margin / net) * 1000) / 10,
    minutes,
    unbilled,
    billed,
    paid,
    outstanding,
    parts,
  }
}
