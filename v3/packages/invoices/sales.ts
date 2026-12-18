import { isSmallBusiness, journalDate } from '../accounting/company.ts'
import { check, id, today, type State, type Action } from '../core/schema.ts'
import type { Job } from './jobs.ts'
import type { Quote } from './quotes.ts'
import { totals, type Invoice } from './ledger.ts'
import { fileNumbers } from './cancel.ts'
import { giroText } from './giro.ts'
export const seriesNames = {
  quote: 'Angebot',
  job: 'Auftrag',
  confirmation: 'Auftragsbestätigung',
  delivery: 'Lieferschein',
  invoice: 'Rechnung',
}
type Series = keyof typeof seriesNames
export type Rules = NonNullable<State['numbering']>
export type Paper = NonNullable<Job['papers']>[number]
export type Dispatch = Extract<Action, { type: 'dispatch' }>['payload']
export type Touch = Extract<Action, { type: 'quoteStatus' }>['payload']
type Change = Extract<Action, { type: 'numbering' | 'quoteStatus' | 'dispatch' | 'importContacts' }>
const seq = (prefix: string) => ({ prefix, start: 1, digits: 3 })
export const defaultRules: Rules = {
  quote: seq('AN'),
  job: seq('AU'),
  confirmation: seq('AB'),
  delivery: seq('LS'),
  invoice: seq('RE'),
}
const norm = (s: string) => s.trim().toLowerCase()
export function nextNumber(s: State, kind: Series, rules = s.numbering ?? defaultRules) {
  const { prefix, start, digits } = rules[kind]
  const base = prefix + '-' + s.year + '-'
  const numbers =
    kind === 'quote'
      ? s.quotes.map((q) => q.number)
      : kind === 'job'
        ? s.jobs.map((j) => j.number)
        : kind === 'invoice'
          ? [
              ...s.invoices,
              ...s.drafts.flatMap((d) => (d.value.type === 'invoice' ? [d.value.payload] : [])),
            ]
              .filter((i) => i.direction === 'out')
              .flatMap((i) => [i.number, (i as Partial<Invoice>).cancelled?.number])
          : s.jobs.flatMap((j) => j.papers?.filter((p) => p.kind === kind).map((p) => p.number) ?? [])
  if (kind === 'invoice') numbers.push(...fileNumbers(s))
  let next = start
  for (const n of numbers) {
    if (!n || !norm(n).startsWith(norm(base))) continue
    const tail = n.slice(base.length)
    if (/^\d{1,15}$/.test(tail)) next = Math.max(next, Number(tail) + 1)
  }
  return base + String(next).padStart(digits, '0')
}
export function quoteInfo(s: State, q: Quote, asOf = today()) {
  const last = q.history?.at(-1)
  const status = q.invoice
    ? 'Rechnung'
    : s.jobs.some((j) => j.quoteId === q.id)
      ? 'Auftrag'
      : (last?.status ?? 'Offen')
  const active = status === 'Offen' || status === 'Versendet'
  return {
    status,
    followUp: active ? last?.followUp : undefined,
    due: active && !!last?.followUp && last.followUp <= asOf,
    expired: active && q.validUntil < asOf,
  }
}
export function deliveryRows(j: Job) {
  const used = new Map<string, number>()
  for (const d of j.papers ?? [])
    for (const p of d.picks) used.set(p.item, (used.get(p.item) ?? 0) + Math.round(p.quantity * 1000))
  return j.items
    .filter((r) => r.billable && !r.line.labor && !r.line.travel)
    .map((r) => ({
      item: r.id,
      line: r.line,
      left: (Math.round(r.line.quantity * 1000) - (used.get(r.id) ?? 0)) / 1000,
    }))
}
function dispatchLines(s: State, j: Job, p: Dispatch) {
  if (p.kind === 'confirmation') {
    check(
      !p.picks.length && !j.papers?.some((d) => d.kind === p.kind),
      'Auftragsbestätigung bereits vorhanden oder ungültige Auswahl.'
    )
    return (
      s.quotes.find((q) => q.id === j.quoteId)?.lines ??
      j.items.filter((x) => x.billable).map((x) => x.line)
    )
  }
  const remaining = deliveryRows(j)
  check(new Set(p.picks.map((x) => x.item)).size === p.picks.length, 'Position doppelt ausgewählt.')
  return p.picks.map(({ item, quantity }) => {
    const r = remaining.find((r) => r.item === item)
    check(r && quantity > 0 && quantity <= r.left, 'Liefermenge übersteigt die Restmenge.')
    return { ...r.line, quantity }
  })
}
export function preparePaper(s: State, j: Job, p: Dispatch): Paper {
  check(s.stationery, 'Bitte zuerst das Briefpapier einrichten.')
  check(journalDate(s, p.date), 'Datum muss im Geschäftsjahr liegen.')
  check(
    !s.jobs.some((job) =>
      job.papers?.some((d) => d.kind === p.kind && norm(d.number) === norm(p.number))
    ),
    'Dokumentnummer bereits vergeben.'
  )
  const lines = dispatchLines(s, j, p)
  if (isSmallBusiness(s) && p.kind !== 'delivery')
    check(
      lines.every((l) => !l.rate),
      '§ 19 UStG aktiv. Ausgangspositionen ohne Umsatzsteuer anlegen.'
    )
  check(
    lines.length && lines.length <= 100 && (p.kind === 'delivery' || totals(lines)),
    'Zwischen 1 und 100 passende Positionen erforderlich.'
  )
  const q = s.quotes.find((q) => q.id === j.quoteId)
  const subject = [j.title, 'Auftrag ' + j.number, q ? 'Angebot ' + q.number : '']
    .filter(Boolean)
    .join(' · ')
  return {
    ...p,
    id: id(),
    subject,
    company: s.company,
    customer: j.customer,
    small: (p.kind === 'confirmation' && isSmallBusiness(s)) || undefined,
    paper: structuredClone(s.stationery),
    lines: structuredClone(lines),
  }
}
function checkTouch(q: Quote, t: Touch, previous?: Touch) {
  check(t.date >= (previous?.date ?? q.date), 'Statusdatum vor Angebot oder letztem Eintrag.')
  if (t.followUp)
    check(
      ['Offen', 'Versendet'].includes(t.status) && t.followUp >= t.date,
      'Wiedervorlage und Status prüfen.'
    )
}
function validate(s: State) {
  const names = new Set<string>(),
    ids = new Set<string>()
  if (s.numbering)
    check(
      new Set(Object.values(s.numbering).map((r) => norm(r.prefix))).size === 5,
      'Jeder Nummernkreis benötigt ein eigenes Kürzel.'
    )
  for (const q of s.quotes) {
    q.history?.forEach((t, n) => checkTouch(q, t, q.history?.[n - 1]))
    check(!q.invoice || q.history?.at(-1)?.status !== 'Abgelehnt', 'Abgelehntes Angebot mit Rechnung.')
  }
  for (const j of s.jobs) {
    const items = new Map(j.items.map((r) => [r.id, r]))
    let confirmed = false
    for (const p of j.papers ?? []) {
      const k = p.kind + '|' + norm(p.number)
      check(
        p.customer === j.customer && p.company === s.company && !names.has(k) && !ids.has(p.id),
        'Dokumentzuordnung prüfen.'
      )
      names.add(k)
      ids.add(p.id)
      if (p.kind === 'confirmation') {
        check(!confirmed && !p.picks.length && totals(p.lines), 'Auftragsbestätigung prüfen.')
        confirmed = true
      } else {
        check(
          p.picks.length === p.lines.length &&
            new Set(p.picks.map((x) => x.item)).size === p.picks.length,
          'Lieferschein prüfen.'
        )
        p.picks.forEach(({ item, quantity }, i) => {
          const r = items.get(item)
          check(
            r?.billable &&
              !r.line.labor &&
              !r.line.travel &&
              JSON.stringify({ ...r.line, quantity }) === JSON.stringify(p.lines[i]),
            'Lieferposition prüfen.'
          )
        })
      }
    }
    check(
      deliveryRows(j).every((r) => r.left >= 0),
      'Zu viel geliefert.'
    )
  }
  for (const l of s.letters)
    if (l.giro)
      check(
        giroText(
          l.company,
          l.stationery.iban,
          l.number,
          s.invoices.find((i) => i.id === l.invoice)?.cents ?? 0
        ),
        'QR-Zahlungsdaten prüfen.'
      )
}
export function salesIntact(s: State) {
  try {
    validate(s)
    return true
  } catch {
    return false
  }
}
export function salesChange(s: State, a: Change) {
  if (a.type === 'numbering') {
    s.numbering = a.payload
    validate(s)
    return 'Nummernkreise geändert'
  }
  if (a.type === 'importContacts') {
    const names = new Set(s.contacts.map((c) => norm(c.name)))
    for (const payload of a.payload) {
      check(!names.has(norm(payload.name)), 'Kontaktname bereits vorhanden.')
      check(!payload.discount || payload.kind !== 'Lieferant', 'Rabatt nur für Kunden möglich.')
      names.add(norm(payload.name))
      s.contacts.push({ ...payload, id: id() })
    }
    return 'Kontakte importiert · ' + a.payload.length
  }
  if (a.type === 'quoteStatus') {
    const q = s.quotes.find((q) => q.id === a.id)
    check(
      q && !q.invoice && !s.jobs.some((j) => j.quoteId === q.id),
      'Angebot fehlt oder ist bereits übernommen.'
    )
    checkTouch(q, a.payload, q.history?.at(-1))
    ;(q.history ??= []).push(a.payload)
    return 'Angebot ' + q.number + ' · ' + a.payload.status
  }
  const j = s.jobs.find((j) => j.id === a.id)
  check(j, 'Auftrag fehlt.')
  const paper = preparePaper(s, j, a.payload)
  ;(j.papers ??= []).push(paper)
  validate(s)
  return seriesNames[paper.kind] + ' · ' + paper.number
}
