import legacy from '../fachlogik/index.cjs'
import { corrections, monthOf } from './seal.ts'
import { id, type State, type Entry, type Booking } from '../core/schema.ts'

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
  const booked = new Set(
    bookedAssets(s).map((a) =>
      [a.konto, a.anschaffungsdatum, Math.round(legacy.calc.num(a.anschaffungskosten) * 100)].join(':')
    )
  )
  return s.entries.filter(
    (e) =>
      e.credit !== '9000' &&
      !!expense[e.debit] &&
      e.date.startsWith(s.year + '-') &&
      !(e.legacy && booked.has([e.debit, e.date, e.cents].join(':'))) &&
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
      if (!expense[a.carried.debit] || +a.carried.date.slice(0, 4) >= s.year) return false
    } else if (!eligible.delete(a.entry)) return false
    if (
      a.disposal &&
      (!a.carried ||
        !a.disposal.date.startsWith(s.year + '-') ||
        schedule(a.carried, a.life).some((p) => p.year >= s.year))
    )
      return false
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

type Asset = State['assets'][number]
const iso = /^\d{4}-\d{2}-\d{2}$/
const real = (d: string) => iso.test(d) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d
// V2 rounds each linear year to the cent and puts the residue into the last year.
function v2Linear(cents: number, years: number, date: string, until: number) {
  let total = 0,
    rest = years * 12
  for (let year = +date.slice(0, 4); year < until && rest > 0; year++) {
    const months = Math.min(rest, year === +date.slice(0, 4) ? 13 - monthOf(date) : 12)
    total += Math.min(cents - total, Math.round((cents * months) / (years * 12)))
    rest -= months
  }
  return rest > 0 ? total : cents
}

function depreciationSources(s: State) {
  const journal = s.original?.closing.buchungen
  // Only effective V2 depreciation counts: both halves of a V2 storno pair are ignored.
  // stornoVon on the reversal is authoritative, the storniert mark on the original is derived.
  const rows = Array.isArray(journal) ? journal.map((b) => (b ?? {}) as Record<string, unknown>) : []
  const reversed = new Set(rows.map((b) => String(b.stornoVon ?? '')).filter(Boolean))
  return new Set(
    rows
      .filter((b) => !b.storniert && !b.stornoVon && !reversed.has(String(b.id ?? '')))
      .map((b) => String(b.afaQuelle ?? ''))
      .filter(Boolean)
  )
}

// Already posted in the imported year. Include in gross movements without
// creating another depreciation proposal or changing the original ledger.
export function bookedAssets(s: State) {
  const source = s.original?.firm.anlagen
  if (!Array.isArray(source)) return []
  const sources = depreciationSources(s)
  return source.filter((a, index) => a && sources.has(String(a.id || 'idx' + index) + ':' + s.year))
}

// Anlagen aus dem V2-Verzeichnis (unternehmensweit gehalten) für das Jahr der Übernahme.
// now: sofort im Verzeichnis. later: AfA dieses Jahres ist im V2-Journal bereits gebucht,
// die Anlage kommt erst mit dem Jahreswechsel als Vortrag. blocked: nicht abbildbar.
export function legacyAssets(s: State) {
  const source = s.original?.firm.anlagen
  const now: Asset[] = [],
    later: (Asset & { carried: NonNullable<Asset['carried']> })[] = [],
    blocked: string[] = [],
    notes: string[] = []
  let finished = 0
  if (!Array.isArray(source)) return { now, later, blocked, notes, finished }
  const quellen = depreciationSources(s)
  const skip = corrections(s)
  source.forEach((raw, index) => {
    const an = (raw ?? {}) as Record<string, unknown>
    const name = String(an.bezeichnung || an.konto || 'Anlage ' + (index + 1))
      .trim()
      .slice(0, 120)
    const account = String(an.konto ?? '')
    const date = String(an.anschaffungsdatum ?? '')
    const cents = Math.round(legacy.calc.num(an.anschaffungskosten) * 100)
    const years = parseInt(String(an.nutzungsdauer ?? ''), 10) || 0
    const gone = parseInt(String(an.abgangDatum ?? '').slice(0, 4), 10) || 0
    const block = (reason: string) => blocked.push(name + ' (' + reason + ')')
    if (!real(date) || !(cents > 0) || cents > 100_000_000_000 || years < 1)
      return block('Angaben unvollständig')
    const start = +date.slice(0, 4)
    if (start > s.year || (gone && gone < s.year)) return
    const life = years * 12
    // Check the bound first: schedule allocates one row per year of useful life.
    if (life > 1200) return block('Nutzungsdauer über 100 Jahre')
    if (!schedule({ date, cents }, life).some((p) => p.year >= s.year)) {
      if (
        !gone &&
        expense[account] &&
        an.methode !== 'degressiv' &&
        !an.teilwertDatum &&
        !legacy.calc.num(an.teilwertBetrag)
      )
        now.push({ id: id(), name, entry: id(), life, carried: { date, debit: account, cents } })
      else finished++
      return
    }
    if (an.methode === 'degressiv') return block('degressive AfA')
    if (legacy.calc.num(an.teilwertBetrag) > 0 || an.teilwertDatum) return block('Teilwertabschreibung')
    if (gone) return block('Abgang erfasst')
    if (!expense[account]) return block('Konto ' + account + ' ohne lineare AfA in V3')
    const key = String(an.id || 'idx' + index)
    const booked = quellen.has(key + ':' + s.year)
    const carried = { date, debit: account, cents }
    const difference =
      v2Linear(cents, years, date, s.year + (booked ? 1 : 0)) -
      (cents -
        (schedule(carried, life).find((p) => p.year === s.year - (booked ? 0 : 1))?.bookValue ?? cents))
    if (difference)
      notes.push(
        name + ': AfA-Rundung V2/V3 weicht um ' + Math.abs(difference) + ' Cent ab. Buchwert prüfen.'
      )
    if (booked) {
      later.push({ id: id(), name, entry: id(), life, carried })
      return
    }
    if (start < s.year) return void now.push({ id: id(), name, entry: id(), life, carried })
    const matches = s.entries.filter(
      (e) =>
        e.debit === account &&
        e.credit !== '9000' &&
        e.date === date &&
        e.cents === cents &&
        !skip.has(e.id)
    )
    if (matches.length !== 1) return block('Anschaffungsbuchung im Journal nicht eindeutig')
    now.push({ id: id(), name, entry: matches[0].id, life })
  })
  return { now, later, blocked, notes, finished }
}
