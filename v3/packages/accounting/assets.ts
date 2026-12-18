import legacy from '../fachlogik/index.cjs'
import { fileFirm } from './company.ts'
import { corrections, monthOf, sourceRow } from './seal.ts'
import { id, check, type State, type Entry, type Booking } from '../core/schema.ts'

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
const acquisitionKey = (account: unknown, date: unknown, cents: number) =>
  [account, date, cents].join(':')
const registrationKey = (a: Record<string, unknown>) =>
  acquisitionKey(a.konto, a.anschaffungsdatum, Math.round(legacy.calc.num(a.anschaffungskosten) * 100))

function eligible(s: State, exclude: Set<string>) {
  const unavailable = corrections(s)
  for (const a of s.assets) unavailable.add(a.entry)
  return s.entries.filter(
    (e) =>
      e.credit !== '9000' &&
      !!expense[e.debit] &&
      e.date.startsWith(s.year + '-') &&
      !exclude.has(acquisitionKey(e.debit, e.date, e.cents)) &&
      !unavailable.has(e.id)
  )
}

// Once an acquisition is kept in an annual register it must not be offered a
// second time as an unregistered journal asset, even before the first posting.
export function acquisitions(s: State) {
  const raw = fileFirm(s)?.anlagen
  const exclude = new Set<string>()
  if (Array.isArray(raw)) for (const a of raw) if (a) exclude.add(registrationKey(a))
  return eligible(s, exclude)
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
// A migrated or carried asset may still be visible in the annual file.
// Preserve explicit source keys. For earlier workspaces join only unique matches.
export function assetSources(s: State) {
  const mapping = new Map<string, string>()
  const rows = fileFirm(s)?.anlagen
  const keys = new Map<string, string[]>()
  const match = (account: string, date: string, cost: number, life: number, name: string) =>
    JSON.stringify([account, date, cost, life, name])
  if (Array.isArray(rows))
    rows.forEach((r, i) => {
      if (!r) return
      const name = String(r.bezeichnung || r.konto || 'Anlage ' + (i + 1))
        .trim()
        .slice(0, 120)
      const key = match(
        String(r.konto),
        String(r.anschaffungsdatum),
        Math.round(legacy.calc.num(r.anschaffungskosten) * 100),
        legacy.calc.num(r.nutzungsdauer) * 12,
        name
      )
      const sources = keys.get(key) ?? []
      sources.push(String(r.id || 'idx' + i))
      keys.set(key, sources)
    })
  const entries = new Map(s.entries.map((e) => [e.id, e]))
  const candidates = new Map<string, string[]>()
  for (const a of s.assets) {
    if (a.registerSource) {
      mapping.set(a.id, a.registerSource)
      continue
    }
    const e = entries.get(a.entry)
    if (!a.carried && !e) continue
    const info = a.carried ?? e!
    const values = keys.get(match(info.debit, info.date, info.cents, a.life, a.name))
    if (values?.length !== 1) continue
    const ids = candidates.get(values[0]) ?? []
    ids.push(a.id)
    candidates.set(values[0], ids)
  }
  const claimed = new Set(mapping.values())
  for (const [key, ids] of candidates)
    if (ids.length === 1 && !claimed.has(key)) mapping.set(ids[0], key)
  return mapping
}
// Copy a recorded disposal to the annual view without replacing positional IDs
// or modifying an older original. This also keeps it out of subsequent years.
export function annualAssets(s: State, rows: unknown[]) {
  const keys = assetSources(s)
  const disposed = new Map(
    s.assets.flatMap((a) =>
      a.disposal && keys.has(a.id) ? [[keys.get(a.id)!, a.disposal] as const] : []
    )
  )
  return rows.map((row, i) => {
    const r = row as Record<string, unknown>
    const disposal = disposed.get(String(r?.id || 'idx' + i))
    return disposal ? { ...r, abgangDatum: disposal.date, abgangGrund: disposal.reason } : r
  })
}
export function assetRegister(s: State) {
  const ignore = corrections(s)
  const mapping = assetSources(s),
    source = sourceRow(s)
  const annual = new Map<string, Entry[]>()
  const direct = new Map<string, Entry[]>()
  for (const e of s.entries) {
    if (ignore.has(e.id)) continue
    const key = source(e)?.afaQuelle
    if (e.depreciation) direct.set(e.depreciation, [...(direct.get(e.depreciation) ?? []), e])
    else if (typeof key === 'string') annual.set(key, [...(annual.get(key) ?? []), e])
  }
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
    const registerSource = mapping.get(a.id)
    const other = registerSource ? (annual.get(registerSource + ':' + s.year) ?? []) : []
    const effective = [...(direct.get(a.id) ?? []), ...other]
    const posted = effective[0]
    const pending = s.drafts.find((d) => d.depreciation === a.id)
    const conflict =
      effective.length > 1 ||
      (!!posted && !!pending) ||
      other.some(
        (e) =>
          e.date !== booking.date ||
          e.debit !== booking.debit ||
          e.credit !== booking.credit ||
          e.cents !== booking.cents
      )
    return {
      ...a,
      registerSource,
      conflict,
      account: entry.debit,
      date: entry.date,
      cost: entry.cents,
      plan,
      booking,
      posted: posted?.id,
      pending: pending?.id,
      canPropose: !conflict && !posted && !pending && !s.closed.includes(12) && !!booking.cents,
    }
  })
}

export function intactAssets(s: State) {
  const available = new Set(
    eligible({ ...s, assets: [] }, new Set(bookedAssets(s).map(registrationKey))).map((e) => e.id)
  )
  const ids = new Set<string>(),
    sources = new Set<string>()
  for (const a of s.assets) {
    if (a.life < 1 || a.life > 1200 || sources.has(a.entry) || ids.has(a.id)) return false
    if (a.carried) {
      if (!expense[a.carried.debit] || +a.carried.date.slice(0, 4) >= s.year) return false
    } else if (!available.delete(a.entry)) return false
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

// Only depreciation already posted at takeover belongs to the deferred group.
// A correction made in the current journal must cancel the imported source too.
function depreciationSources(s: State) {
  const ignore = corrections(s)
  const source = sourceRow(s)
  return new Set(
    s.entries.flatMap((e) => {
      const key = source(e)?.afaQuelle
      return e.legacy && !ignore.has(e.id) && typeof key === 'string' ? [key] : []
    })
  )
}

export function importedAssetLinks(s: State) {
  const acquisition = new Set<string>(),
    depreciation = new Map<string, string>()
  const amounts = new Set(bookedAssets(s).map(registrationKey))
  const register = fileFirm(s)?.anlagen
  if (Array.isArray(register)) {
    const used = new Set(s.entries.map(sourceRow(s)).map((r) => r?.afaQuelle))
    register.forEach((a, i) => {
      if (a && used.has(String(a.id || 'idx' + i) + ':' + s.year)) amounts.add(registrationKey(a))
    })
  }
  const source = sourceRow(s)
  const rows = s.original?.firm.anlagen
  const keys = new Set(
    Array.isArray(rows) ? rows.map((r, i) => String(r?.id || 'idx' + i) + ':' + s.year) : []
  )
  for (const e of s.entries) {
    if (e.credit !== '9000' && amounts.has(acquisitionKey(e.debit, e.date, e.cents)))
      acquisition.add(e.id)
    if (!e.legacy) continue
    const key = source(e)?.afaQuelle
    if (typeof key === 'string' && keys.has(key)) depreciation.set(e.id, key.slice(0, -5))
  }
  return { acquisition, depreciation }
}

// Annual entries can exist alongside managed assets in the same workspace.
// Supply the fiscal report with both sets exactly once.
export function annualRegister(s: State) {
  const raw = fileFirm(s)?.anlagen
  if (!Array.isArray(raw)) return []
  const managed = new Set(assetSources(s).values())
  const ignore = corrections(s),
    source = sourceRow(s)
  const postings = new Map<string, Entry[]>()
  for (const entry of s.entries) {
    const key = source(entry)?.afaQuelle
    if (typeof key !== 'string' || ignore.has(entry.id)) continue
    const list = postings.get(key) ?? []
    list.push(entry)
    postings.set(key, list)
  }
  return raw.flatMap((asset, index) => {
    if (!asset) return []
    const key = String(asset.id || 'idx' + index)
    if (managed.has(key)) return []
    const opt = { gjBeginnMonat: 1 },
      t = legacy.transfer
    const year = t.anschaffungsJahr(asset, opt),
      end = t.abgangsJahr(asset, opt)
    if (!year || year > s.year || (end && end < s.year)) return []
    const life = Number(asset.nutzungsdauer)
    if (!Number.isInteger(life) || life < 1 || life > 200) return []
    const account = String(asset.konto),
      cost = Math.round(legacy.calc.num(asset.anschaffungskosten) * 100)
    const dep = t.afaImJahr(asset, s.year, opt)
    const dated = postings.get(key + ':' + s.year) ?? []
    const regular = Math.round(dep.afa * 100),
      impairment = Math.round((dep.teilwert ?? 0) * 100)
    const issue =
      dated.length > 1 || dated.some((e) => e.cents !== regular + impairment || e.credit !== account)
    const missing = regular + impairment > 0 && !dated.length
    const record = {
      account,
      cost,
      first: year === s.year,
      released: end === s.year,
      prior: Math.round(t.afaKumuliert(asset, s.year - 1, opt) * 100),
      regular,
      impairment,
    }
    return [{ record, key, issue, missing }]
  })
}

// A reversal makes the scheduled amount outstanding again. Bring the asset
// into the current register in the same revision as the reversing entry.
export function reopenDepreciation(s: State, base: Entry) {
  const key = importedAssetLinks(s).depreciation.get(base.id)
  if (!key || [...assetSources(s).values()].includes(key)) return
  const asset = legacyAssets(s).now.find((x) => x.registerSource === key)
  check(asset, 'AfA und zugehörige Anschaffung lassen sich nicht eindeutig zuordnen.')
  s.assets.push(asset)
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
    const registerSource = String(an.id || 'idx' + index)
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
        now.push({
          id: id(),
          registerSource,
          name,
          entry: id(),
          life,
          carried: { date, debit: account, cents },
        })
      else finished++
      return
    }
    if (an.methode === 'degressiv') return block('degressive AfA')
    if (legacy.calc.num(an.teilwertBetrag) > 0 || an.teilwertDatum) return block('Teilwertabschreibung')
    if (gone) return block('Abgang erfasst')
    if (!expense[account]) return block('Konto ' + account + ' ohne lineare AfA in V3')
    const booked = quellen.has(registerSource + ':' + s.year)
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
      later.push({ id: id(), registerSource, name, entry: id(), life, carried })
      return
    }
    if (start < s.year)
      return void now.push({ id: id(), registerSource, name, entry: id(), life, carried })
    const matches = s.entries.filter(
      (e) =>
        e.debit === account &&
        e.credit !== '9000' &&
        e.date === date &&
        e.cents === cents &&
        !skip.has(e.id)
    )
    if (matches.length !== 1) return block('Anschaffungsbuchung im Journal nicht eindeutig')
    now.push({ id: id(), registerSource, name, entry: matches[0].id, life })
  })
  return { now, later, blocked, notes, finished }
}
