import { journalDate, journalStart } from '../accounting/company.ts'
import { bankAccount } from '../accounting/split.ts'
import { purchaseChange, purchases, validatePurchases, carryOrders } from './purchases.ts'
import { check, today, id, sum, type State, type Action } from '../core/schema.ts'
import { finder, valid } from '../accounting/index.ts'
import { sourceRow, reversalLinks, monthOf } from '../accounting/seal.ts'
import { review } from '../automation/review.ts'
import { sameFiling, settings, vatReturn } from '../tax/ustva.ts'

type Settings = NonNullable<State['business']>
type Change = Extract<
  Action,
  {
    type:
      | 'smallBusiness'
      | 'vatSettings'
      | 'fileVat'
      | 'allocate'
      | 'purchase'
      | 'receivePurchase'
      | 'cancelPurchase'
      | 'countStock'
      | 'movement'
      | 'minimum'
      | 'drive'
      | 'cancelDrive'
      | 'mailTemplate'
      | 'ignoreHint'
      | 'learnedBatch'
  }
>
// Reversals are reported in their own month with the opposite sign of the original
// and follow its allocation. Earlier (possibly sealed) months stay unchanged.
export function incomeReport(s: State, month = 0) {
  const links = reversalLinks(s)
  const source = sourceRow(s)
  function depreciation(e: State['entries'][number] | undefined) {
    if (!e) return false
    const key = source(e)?.afaQuelle
    return (
      !!e.depreciation ||
      (typeof key === 'string' && key.endsWith(':' + s.year) && !key.includes(':abgang-'))
    )
  }
  const choices = new Map(s.business?.allocations.map((x) => [x.entry, x.kind]))
  const lookup = finder(s)
  const cash = (v: string) => bankAccount(v) || v === '1600'
  const byId = new Map(s.entries.map((e) => [e.id, e]))
  const rows = s.entries.flatMap((e) => {
    if (
      [e.debit, e.credit].includes('9000') ||
      (month && monthOf(e.date) !== month) ||
      !e.date.startsWith(s.year + '-')
    )
      return []
    const incoming = cash(e.debit)
    // A depreciation reversal carries only reversalOf: classify it via its original
    // and report the opposite amount on the same expense account.
    const reversal = links.get(e.id)
    const undo = !!reversal && depreciation(byId.get(reversal))
    if (!depreciation(e) && !undo && incoming === cash(e.credit)) return []
    const other = incoming || undo ? e.credit : e.debit
    const side = lookup(other)?.seite
    const auto = side === 'ERTRAG' ? 'Einnahme' : side === 'AUFWAND' ? 'Ausgabe' : 'Prüfen'
    const selected = choices.get(reversal ?? e.id)
    const kind = selected ?? auto
    const value = incoming || undo ? e.cents : -e.cents
    return [{ e, other, kind, selected, auto, value }]
  })
  const total = (kind: string) => sum(rows.filter((r) => r.kind === kind).map((r) => r.value))
  const income = total('Einnahme'),
    expenses = -total('Ausgabe') || 0
  return {
    rows,
    income,
    expenses,
    net: income - expenses,
    open: rows.filter((r) => r.kind === 'Prüfen').length,
  }
}
export function inventory(s: State) {
  const incoming = new Map<string, number>()
  for (const o of purchases(s))
    for (const item of o.items)
      incoming.set(item.article, (incoming.get(item.article) ?? 0) + item.open)
  const counts = new Map<string, number>(),
    minimum = new Map(s.business?.minimum.map((x) => [x.article, x.units]))
  for (const m of s.business?.moves ?? []) counts.set(m.article, (counts.get(m.article) ?? 0) + m.units)
  return s.articles
    .filter((a) => a.kind === 'Artikel' && (!a.archived || counts.get(a.id)))
    .map((article) => {
      const units = counts.get(article.id) ?? 0,
        min = minimum.get(article.id) ?? 0,
        ordered = incoming.get(article.id) ?? 0
      return {
        article,
        units,
        min,
        shortfall: Math.max(0, min - units),
        ordered,
        reorder: article.archived ? 0 : Math.max(0, min - units - ordered),
        cost: article.purchaseCents ? Math.round((units * article.purchaseCents) / 1000) : undefined,
      }
    })
}
export function consumption(s: State) {
  const used = new Set(s.business?.moves.map((m) => m.jobItem))
  const articles = new Map(inventory(s).map((r) => [r.article.sku, r]))
  return s.jobs.flatMap((j) =>
    j.items.flatMap((item) => {
      const r = articles.get(item.line.sku)
      if (!r || used.has(item.id) || !material(s, item, r.article)) return []
      return [{ job: j.number, item, ...r }]
    })
  )
}
function material(
  s: State,
  item: State['jobs'][number]['items'][number],
  a: State['articles'][number]
) {
  const l = item.line
  return (
    item.date.startsWith(s.year + '-') &&
    !l.labor &&
    !l.travel &&
    l.sku === a.sku &&
    (l.measure ?? 'C62') === (a.measure ?? 'C62')
  )
}
export function trips(s: State) {
  const last = new Map<string, number>()
  return (s.business?.drives ?? [])
    .slice()
    .sort((x, y) => x.date.localeCompare(y.date) || x.start - y.start)
    .map((d) => {
      const key = d.vehicle.replace(/[\s-]/g, '').toUpperCase(),
        prev = last.get(key)
      if (!d.cancel) last.set(key, d.end)
      const km = d.end - d.start
      return {
        ...d,
        km,
        gap: d.cancel || prev === undefined ? 0 : d.start - prev,
        cost: d.cancel ? 0 : km * d.rate + d.parking + d.hotel + d.other,
      }
    })
}

function validate(s: State) {
  const b = s.business
  const zero = (lines: { rate: number }[]) => lines.every((l) => l.rate === 0)
  for (const q of s.quotes) if (q.small) check(zero(q.lines), 'Steuerstatus prüfen')
  for (const l of s.letters)
    if (l.small)
      check(
        zero(s.invoices.find((i) => i.id === l.invoice)?.lines ?? [{ rate: l.rate ?? -1 }]),
        'Steuerstatus prüfen'
      )
  for (const j of s.jobs)
    for (const p of j.papers ?? []) if (p.small) check(zero(p.lines), 'Steuerstatus prüfen')
  if (!b) return
  const unique = (values: string[]) =>
    check(new Set(values).size === values.length, 'Doppelte Zuordnung')
  unique(b.moves.map((m) => m.id))
  unique(b.drives.map((d) => d.id))
  unique(b.minimum.map((m) => m.article))
  unique(b.allocations.map((a) => a.entry))
  unique(b.ignored)
  const entries = new Set(s.entries.map((e) => e.id))
  const bank = new Set(s.bank.map((e) => e.id))
  check(
    b.allocations.every((x) => entries.has(x.entry)) && b.ignored.every((x) => bank.has(x)),
    'Zuordnung fehlt'
  )
  const articles = new Map(s.articles.filter((a) => a.kind === 'Artikel').map((a) => [a.id, a]))
  const items = new Map(s.jobs.flatMap((j) => j.items.map((i) => [i.id, i] as const)))
  const used = new Set<string>(),
    balances = new Map<string, number>()
  validatePurchases(s)
  for (const m of b.minimum) check(articles.has(m.article), 'Lagerartikel fehlt')
  for (const m of b.moves.slice().sort((a, b) => a.date.localeCompare(b.date))) {
    const a = articles.get(m.article)
    check(a && m.date.startsWith(s.year + '-'), 'Artikel und Geschäftsjahr prüfen')
    const n = (balances.get(m.article) ?? 0) + m.units
    check(n >= 0 && n <= 100000000, 'Bestand muss an jedem Buchungstag zwischen 0 und 100.000 liegen.')
    check(
      m.counted === undefined ? m.units !== 0 : !m.order && !m.jobItem && m.counted === n,
      'Inventurzählung stimmt nicht mehr. Rückdatierte Bewegungen prüfen.'
    )
    balances.set(m.article, n)
    if (m.jobItem) {
      const r = items.get(m.jobItem)
      check(
        r &&
          material(s, r, a) &&
          m.date === r.date &&
          !used.has(r.id) &&
          m.units === -Math.round(r.line.quantity * 1000),
        'Material bereits entnommen oder Position geändert.'
      )
      used.add(r.id)
    }
  }
  const docs = new Set(s.documents.map((d) => d.id)),
    jobs = new Set(s.jobs.map((j) => j.id))
  for (const d of trips(s)) {
    check(
      d.date.startsWith(s.year + '-') && d.end > d.start && d.gap >= 0,
      'Geschäftsjahr und Kilometerstände prüfen. Fahrten dürfen sich nicht überschneiden.'
    )
    check(
      d.kind === 'Geschäftlich' || (!d.rate && !d.parking && !d.hotel && !d.other && !d.job),
      'Kosten und Aufträge nur für Geschäftsfahrten.'
    )
    check(
      (!d.document || docs.has(d.document)) && (!d.job || jobs.has(d.job)),
      'Beleg oder Auftrag fehlt.'
    )
  }
}
export function businessIntact(s: State) {
  try {
    validate(s)
    return true
  } catch {
    return false
  }
}
export function carryBusiness(s: State, n: State) {
  // Das Folgejahr hat keine V2-Stammdaten mehr: Was daraus galt (§ 19, Ist-Versteuerung), wird
  // ausdrücklich vorgetragen.
  const o = settings(s)
  if (!s.business) {
    if (o.small || o.cash)
      n.business = {
        small: o.small,
        ...(o.cash ? { cash: true } : {}),
        minimum: [],
        moves: [],
        drives: [],
        allocations: [],
        ignored: [],
      }
    return
  }
  const { small, minimum, templates, vat } = s.business
  // Die Sondervorauszahlung wird jedes Jahr neu festgesetzt und nicht vorgetragen.
  const { special: _, ...carried } = vat ?? { special: 0 }
  n.business = {
    small,
    ...(vat ? { vat: carried as typeof vat } : o.cash ? { cash: true } : {}),
    minimum: structuredClone(minimum),
    templates: structuredClone(templates),
    allocations: [],
    ignored: [],
    drives: [],
    orders: carryOrders(s),
    moves: inventory(s)
      .filter((r) => r.units)
      .map((r) => ({
        article: r.article.id,
        date: n.year + '-01-01',
        units: r.units,
        id: id(),
        reason: 'Vortrag ' + s.year,
      })),
  }
}
export function businessChange(s: State, a: Change, by: string, ref: string) {
  const b: Settings = (s.business ??= {
    small: settings(s).small,
    minimum: [],
    moves: [],
    drives: [],
    allocations: [],
    ignored: [],
  })
  let note: string
  switch (a.type) {
    case 'smallBusiness':
      b.small = a.enabled
      b.prior = a.prior
      b.current = a.current
      note = '§ 19 UStG ' + (b.small ? 'aktiviert' : 'deaktiviert')
      break
    case 'vatSettings': {
      const v = a.payload
      check(
        !v.special || (v.period === 'month' && v.extension),
        'Eine Sondervorauszahlung gibt es nur bei monatlicher Abgabe mit Dauerfristverlängerung (§ 47 UStDV).'
      )
      b.vat = v
      note =
        'Voranmeldung · ' +
        (v.period === 'month' ? 'monatlich' : 'vierteljährlich') +
        (v.extension ? ' · Dauerfristverlängerung' : '') +
        (v.cash ? ' · Ist-Versteuerung' : ' · Soll-Versteuerung')
      break
    }
    case 'fileVat': {
      const r = vatReturn(s, a.period, a.drittland ?? 0)
      check(
        r.period.to >= journalStart(s) && a.date >= journalStart(s),
        'Voranmeldung vor Beginn des Geschäftsjahres.'
      )
      check(!r.blocked.length, 'Voranmeldung gesperrt. ' + r.blocked[0])
      const prior = (b.filings ?? []).filter((f) => f.period === a.period).at(-1)
      // Eine abgegebene Voranmeldung lässt sich auch dann berichtigen, wenn danach keine mehr
      // abzugeben wäre (z. B. Kleinunternehmer nach Storno der § 13b-Leistung).
      check(r.required || prior, 'Für diesen Zeitraum ist keine Voranmeldung abzugeben.')
      check(a.date >= r.period.from && a.date <= today(), 'Übermittlungsdatum prüfen.')
      check(
        !prior ||
          !sameFiling(prior.values, r.values) ||
          (prior.reported83 !== undefined &&
            a.reported83 !== undefined &&
            prior.reported83 !== a.reported83),
        'Diese Werte sind für den Zeitraum bereits als übermittelt erfasst.'
      )
      ;(b.filings ??= []).push({
        id: ref,
        period: a.period,
        at: new Date().toISOString(),
        by,
        date: a.date,
        values: r.values,
        ...(a.reported83 !== undefined ? { reported83: a.reported83 } : {}),
        revision: s.revision,
        ...(a.drittland ? { drittland: a.drittland } : {}),
        ...(prior ? { corrected: true } : {}),
      })
      note = 'Voranmeldung ' + r.period.label + (prior ? ' berichtigt' : ' übermittelt')
      break
    }
    case 'allocate': {
      const p = a.payload
      check(
        incomeReport(s).rows.some((x) => x.e.id === p.entry),
        'Buchung prüfen'
      )
      check(!reversalLinks(s).has(p.entry), 'Ein Storno folgt der Zuordnung der Originalbuchung.')
      b.allocations = b.allocations.filter((x) => x.entry !== p.entry)
      if (p.kind !== 'Automatisch') b.allocations.push(p)
      note = 'EÜR · ' + p.entry + ' · ' + p.kind
      break
    }
    case 'minimum':
      b.minimum = b.minimum.filter((m) => m.article !== a.payload.article).concat(a.payload)
      note = 'Mindestmenge · ' + a.payload.article
      break
    case 'purchase':
    case 'receivePurchase':
    case 'cancelPurchase':
    case 'countStock':
      note = purchaseChange(s, b, a, ref)
      break
    case 'movement':
      check(a.payload.date <= today(), 'Lagerbewegungen dürfen nicht in der Zukunft liegen.')
      check(journalDate(s, a.payload.date), 'Lagerbewegung im Geschäftsjahr angeben.')
      b.moves.push({ ...a.payload, id: ref })
      note = 'Lager · ' + a.payload.reason
      break
    case 'drive':
      check(journalDate(s, a.payload.date), 'Fahrt im Geschäftsjahr angeben.')
      b.drives.push({ ...a.payload, id: ref })
      note = 'Fahrt · ' + a.payload.vehicle
      break
    case 'cancelDrive': {
      const d = b.drives.find((x) => x.id === a.id)
      check(d && !d.cancel, 'Fahrt fehlt oder storniert')
      d.cancel = a.reason
      note = 'Fahrt storniert · ' + a.reason
      break
    }
    case 'mailTemplate':
      check(!/[\r\n]/.test(a.payload.subject), 'Betreff einzeilig eingeben')
      b.templates = { ...b.templates, [a.kind]: a.payload }
      note = 'E-Mail-Vorlage geändert'
      break
    case 'ignoreHint':
      check(!a.ignore || review(s).bank.some((x) => x.id === a.id && x.proposal), 'Vorschlag fehlt')
      b.ignored = b.ignored.filter((i) => i !== a.id)
      if (a.ignore) b.ignored.push(a.id)
      note = a.ignore ? 'Vorschlag ausgeblendet' : 'Vorschlag wiederhergestellt'
      break
    case 'learnedBatch': {
      const rows = new Map(review(s).bank.map((r) => [r.id, r]))
      for (const v of a.rows) {
        const row = rows.get(v.bank)
        check(
          row?.proposal?.account === v.account && !row.ambiguous && !b.ignored.includes(v.bank),
          'Vorschläge erneut prüfen.'
        )
        rows.delete(row.id)
        const {
          date,
          text,
          cents,
          proposal: { debit, credit },
        } = row
        const payload = {
          date,
          text,
          cents,
          debit,
          credit,
          bank: row.id,
          document: row.receipt?.reference ? row.receipt.document : undefined,
        }
        valid(s, payload)
        s.drafts.push({ id: id(), by, value: { type: 'booking', payload } })
      }
      note = 'Buchungsvorschläge vorbereitet · ' + a.rows.length
      break
    }
  }
  validate(s)
  return note
}
