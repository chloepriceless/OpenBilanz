import { invoiceVat } from '../invoices/annual-vat.ts'
import { recordChanges } from './history.ts'
import { carryBusiness } from '../reporting/business.ts'
import { completed, billState } from '../invoices/jobs.ts'
import { fileView, independent } from './year-files.ts'
import { balance, finder, fileFirm } from './index.ts'
import { annualRegister, annualAssets, assetRegister, legacyAssets } from './assets.ts'
import { check, empty, id, schema, sum, type State, type Booking } from '../core/schema.ts'
import { remaining } from '../invoices/index.ts'
import { canonicalHash } from '../invoices/evidence.ts'
import { accountReport } from '../invoices/time-account.ts'
import { comparison } from '../database/migration.ts'

export function openingPlan(s: State) {
  const lookup = finder(s)
  const { totals, bilanz, guv, unknown } = balance(s)
  const year = s.year + 1
  const issues: string[] = [],
    warnings: string[] = []
  if (independent(s)) issues.push('Das Folgejahr in den Jahresakten anlegen.')
  const rows: Booking[] = []
  const result = Math.round(guv.jahresergebnis * 100)
  function post(account: string, net: number, text: string) {
    if (!net) return
    if (Math.abs(net) > 100_000_000_000) issues.push('Betragsgrenze bei Konto ' + account)
    rows.push({
      date: year + '-01-01',
      text,
      debit: net > 0 ? account : '9000',
      credit: net > 0 ? '9000' : account,
      cents: Math.abs(net),
    })
  }
  for (const [code, t] of Object.entries(totals)) {
    const account = lookup(code)
    if (account && ['AKTIV', 'PASSIV'].includes(account.seite))
      post(code, t.soll - t.haben, 'Eröffnung · ' + account.name)
  }
  if (result) post(result > 0 ? '2970' : '2978', -result, 'Ergebnisvortrag ' + s.year)
  const control = sum(rows.map((r) => (r.debit === '9000' ? r.cents : -r.cents)))
  if (year > 2200) issues.push('Jahresgrenze erreicht')
  if (unknown.length) issues.push('Unbekannte Konten · ' + unknown.join(', '))
  if (!bilanz.ausgeglichen || control || totals['9000']?.soll !== totals['9000']?.haben)
    issues.push('Bilanz und Saldo auf 9000 prüfen')
  if (s.entries.some((e) => !e.date.startsWith(s.year + '-') || e.credit === e.debit))
    issues.push('Ungültige Buchungen im Journal')
  // Die Eröffnung beruht immer auf dem Journal. Eine Abweichung zu den V2-Abschlusswerten
  // sperrt nicht dauerhaft, sondern muss im Dialog bewusst bestätigt werden.
  const diff = s.original ? comparison(s) : null
  const deviation =
    diff && !diff.equal
      ? 'Abweichung zum importierten V2-Abschluss: Bilanzsumme V2 ' +
        euro(diff.previous) +
        ' € · Journal ' +
        euro(diff.journal) +
        ' €, Ergebnis V2 ' +
        euro(diff.profitBefore) +
        ' € · Journal ' +
        euro(diff.profitAfter) +
        ' €. Die Eröffnung übernimmt die Journalsalden. Nur fortfahren, wenn diese stimmen.'
      : undefined
  if (deviation) warnings.push(deviation)
  const openMonths = new Set(
    s.entries.map((e) => Number(e.date.slice(5, 7))).filter((m) => !s.seals.some((x) => x.month === m))
  )
  if (openMonths.size)
    warnings.push(openMonths.size + ' Monate mit Buchungen sind noch nicht festgeschrieben.')
  if (s.jobs.some((j) => j.timers?.length))
    issues.push('Vor dem Jahreswechsel alle Stempelzeiten übernehmen oder verwerfen.')
  if (s.drafts.length || s.bank.some((r) => !r.entry))
    warnings.push('Offene Entwürfe und Bankumsätze bleiben im Vorjahr.')
  if (s.timeBook?.accounts.length) {
    warnings.push(
      'Nur unbefristete Wochenmodelle werden fortgesetzt. Zeitsaldo und Resturlaub werden vorgetragen. Urlaubsanspruch und Feiertage des neuen Jahres ergänzen.'
    )
    const ended = timeCarry(s)
      .filter((x) => !x.account && (x.balance || x.rest))
      .map((x) => x.worker)
    if (ended.length)
      warnings.push(
        'Befristete Zeitkonten mit Saldo oder Resturlaub werden nicht fortgesetzt · ' + ended.join(', ')
      )
    for (const x of timeCarry(s))
      if (x.account && Math.abs(x.balance) > 1000000)
        issues.push('Zeitsaldo außerhalb der Grenze · ' + x.worker)
  }
  const assets = assetRegister(s)
  const annual = annualRegister(s)
  if (annual.some((a) => a.issue))
    issues.push('Abweichende oder doppelte Abschreibungen in der Jahresakte klären.')
  if (annual.some((a) => a.missing))
    warnings.push(
      'Abschreibungen der Jahresakte ohne direkte Buchungszuordnung mit dem Journal abgleichen.'
    )
  if (assets.some((a) => a.conflict))
    issues.push('Abweichende oder doppelte Abschreibungen vor dem Jahreswechsel klären.')
  if (assets.some((a) => !a.posted && a.booking.cents))
    issues.push(
      'Vor dem Jahreswechsel offene Abschreibungen buchen und freigeben · ' +
        assets
          .filter((a) => !a.posted && a.booking.cents)
          .map((a) => a.name)
          .join(', ')
    )
  const invoices = s.invoices.filter((i) => !i.paidBy && !i.cancelled)
  return {
    year,
    rows,
    control,
    result,
    issues,
    warnings,
    assets: assets.filter((a) => !a.disposal).length + annual.filter((a) => !a.record.released).length,
    invoices: invoices.length,
    receivables: sum(invoices.filter((i) => i.direction === 'out').map((i) => remaining(s, i))),
    payables: sum(invoices.filter((i) => i.direction === 'in').map((i) => remaining(s, i))),
    deviation,
  }
}
const euro = (value: number) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Zeitsaldo zum 31.12. und nicht genommener Urlaub gehen als Anfangswerte ins Folgejahr.
function timeCarry(s: State) {
  return (s.timeBook?.accounts ?? []).map((a) => {
    const p = a.plans.at(-1)!
    const r = accountReport(s, a, s.year + '-12-31', s.year + '-12-31')
    const rest = a.leaveHalves === undefined ? undefined : Math.max(0, a.leaveHalves - r.booked)
    return {
      worker: a.worker,
      balance: r.balance,
      rest,
      account: p.until
        ? undefined
        : {
            worker: a.worker,
            id: a.id,
            opening: r.balance,
            ...(rest === undefined ? {} : { leaveHalves: rest }),
            plans: [{ from: s.year + 1 + '-01-01', week: [...p.week] }],
          },
    }
  })
}

// Compare the amounts actually carried on 1 January. Later payments, issues
// or cancellations in the new year must not change this baseline.
function compareItems(current: State, source: State) {
  const first = current.log[0]
  if (first?.ref !== '9000' || !first.changes) return null
  type Item = { id: string; direction: 'in' | 'out'; number?: string; cents: number }
  const opened = new Map<string, Item>()
  const expected = new Map<string, Item>()
  for (const { area, id, after } of first.changes) {
    if (area !== 'Rechnung') continue
    if (!after) return null
    if (after.cancelled || after.paidBy) continue
    const { direction, number, cents, priorPaid } = after
    if (
      (direction !== 'in' && direction !== 'out') ||
      typeof cents !== 'number' ||
      typeof priorPaid !== 'number' ||
      !Number.isSafeInteger(cents - priorPaid) ||
      priorPaid < 0 ||
      priorPaid >= cents
    )
      return null
    opened.set(direction + id, {
      id,
      direction,
      number: typeof number === 'string' ? number : undefined,
      cents: cents - priorPaid,
    })
  }
  for (const i of source.invoices) {
    if (i.paidBy || i.cancelled) continue
    const { id, number, direction } = i
    expected.set(direction + id, { id, number, direction, cents: remaining(source, i) })
  }
  const keys = new Set([...opened.keys(), ...expected.keys()])
  const differences = [...keys].flatMap((key) => {
    const before = opened.get(key),
      after = expected.get(key)
    const carried = before?.cents ?? 0,
      calculated = after?.cents ?? 0
    if (carried === calculated) return []
    const { id, direction, number } = after ?? before!
    return [{ id, direction, number, carried, calculated, delta: calculated - carried }]
  })
  return { count: keys.size, differences }
}

// Compare the two explicitly selected snapshots. A company name and a year
// alone are not a workspace identifier. Never look up or change a tenant here.
export function compareOpening(current: State, source: State) {
  const previous = current.previous
  check(previous && !independent(current), 'Kein übernommener Saldenvortrag vorhanden.')
  check(
    source.year === previous.year && source.year + 1 === current.year,
    'Sicherung des Vorjahres ' + previous.year + ' auswählen.'
  )
  check(
    !independent(source) && source.profile === current.profile && source.company === current.company,
    'Firma und Profil der Sicherung stimmen nicht mit dem Folgejahr überein.'
  )
  check(
    source.revision >= previous.revision,
    'Die Sicherung ist älter als der zur Eröffnung verwendete Stand.'
  )
  check(
    !previous.hash || source.seals.some((entry) => entry.hash === previous.hash),
    'Der bei der Eröffnung erfasste Monatsabschluss fehlt in der Sicherung.'
  )
  const link = current.log[0]?.changes?.find((c) => c.area === 'Einstellungen' && c.id === 'Eröffnung')
    ?.after?.logHash
  check(
    link === undefined || link === canonicalHash(source.log.slice(0, previous.revision)),
    'Die Sicherung hat bis zur Eröffnung einen anderen Änderungsverlauf. Prüfe Firma und Vorjahresstand.'
  )
  const expected = openingPlan(source)
  check(!expected.issues.length, 'Vorjahr prüfen. ' + expected.issues.join(' · '))
  // Net by account. A carried result and an existing equity balance may
  // produce two lines for the same account. Operating entries are unrelated.
  function totals(rows: Booking[]) {
    const result = new Map<string, number>()
    for (const row of rows) {
      if (row.debit !== '9000' && row.credit !== '9000') continue
      check(row.debit !== row.credit, 'Gegenkonto der Eröffnungsbuchung prüfen.')
      const debit = row.credit === '9000'
      const account = debit ? row.debit : row.credit
      result.set(account, sum([result.get(account) ?? 0, debit ? row.cents : -row.cents]))
    }
    return result
  }
  const actual = totals(current.entries),
    planned = totals(expected.rows)
  const accounts = [...new Set([...actual.keys(), ...planned.keys()])].sort()
  const differences = accounts.flatMap((account) => {
    const carried = actual.get(account) ?? 0,
      calculated = planned.get(account) ?? 0
    return carried === calculated
      ? []
      : [{ account, carried, calculated, delta: sum([calculated, -carried]) }]
  })
  return {
    company: current.company,
    year: current.year,
    revision: current.revision,
    previousYear: previous.year,
    openingRevision: previous.revision,
    comparedRevision: source.revision,
    historyMatched: link !== undefined,
    openItems: compareItems(current, source),
    accounts: accounts.length,
    differences,
  }
}

// Always construct a fresh workspace, never append opening balances to an existing one.
export function nextYear(s: State, by: string) {
  const plan = openingPlan(s)
  check(!plan.issues.length, plan.issues.join(' · '))
  const n = empty(s.company, plan.year, s.profile)
  n.previous = { year: s.year, revision: s.revision, hash: s.seals.at(-1)?.hash }
  n.entries = plan.rows.map((r) => ({ ...r, id: id(), locked: true, proof: 'Vortrag aus ' + s.year }))
  // Unapproved drafts stay in the old year. Retain the settled item references,
  // but never transfer their payments or create a second receivable.
  n.jobs = structuredClone(
    s.jobs.filter((j) => !completed(s, j) || j.bills.some((b) => billState(s, b).unpaid))
  )
  for (const j of n.jobs) {
    j.bills = j.bills.filter((b) => b.carried || s.invoices.some((i) => i.id === b.invoice))
    for (const b of j.bills) {
      const i = s.invoices.find((x) => x.id === b.invoice)
      if (i?.paidBy) b.carried = { year: s.year, number: i.number }
    }
  }
  n.quotes = structuredClone(
    s.quotes.filter(
      (q) =>
        !q.invoice &&
        (s.jobs.some((j) => j.quoteId === q.id)
          ? n.jobs.some((j) => j.quoteId === q.id)
          : q.history?.at(-1)?.status === 'Angenommen' ||
            (q.history?.at(-1)?.status !== 'Abgelehnt' &&
              (q.validUntil >= plan.year + '-01-01' ||
                (q.history?.at(-1)?.followUp ?? '') >= plan.year + '-01-01')))
    )
  )
  n.numbering = structuredClone(s.numbering)
  n.pricing = structuredClone(s.pricing)
  n.articles = structuredClone(s.articles)
  n.contacts = structuredClone(s.contacts)
  n.stationery = structuredClone(s.stationery)
  n.letters = structuredClone(
    s.letters.filter((l) => s.invoices.some((i) => i.id === l.invoice && !i.paidBy))
  )
  n.rules = structuredClone(s.rules)
  n.tasks = structuredClone(s.tasks.filter((t) => !t.done))
  n.invoicePlans = structuredClone(
    s.invoicePlans.filter(
      (x) =>
        !x.end ||
        x.end >= n.year + '-01-01' ||
        s.invoices.some((i) => !i.paidBy && i.slot?.plan === x.id)
    )
  )
  n.series = structuredClone(s.series.filter((x) => !x.end || x.end >= n.year + '-01-01'))
  n.items = structuredClone(
    s.items.filter(
      (x) =>
        ['Vertrag', 'Darlehen', 'Beteiligung', 'Depot', 'Immobilie', 'Fremdwährung'].includes(x.kind) &&
        (!x.end || x.end >= n.year + '-01-01')
    )
  )
  for (const i of s.invoices) {
    if (i.paidBy) continue
    const next = structuredClone(i)
    const groups = invoiceVat(s, i)
    if (groups !== undefined) next.annualVat = structuredClone(groups)
    // A credit note clears the receivable without any cash receipt.
    if (i.cancelled) delete next.priorPaid
    else next.priorPaid = i.cents - remaining(s, i)
    delete next.instalments
    delete next.receipt // Original bleibt beim Vorjahr.
    n.invoices.push(next)
  }
  for (const a of assetRegister(s)) {
    if (a.disposal) continue
    n.assets.push({
      id: a.id,
      registerSource: a.registerSource,
      name: a.name,
      entry: a.entry,
      life: a.life,
      carried: { date: a.date, debit: a.account, cents: a.cost },
    })
  }
  // V2-Anlagen, deren AfA im Importjahr schon im V2-Journal stand, kommen erst jetzt hinzu.
  n.assets.push(...legacyAssets(s).later)
  if (s.timeBook) {
    const accounts = timeCarry(s).flatMap((x) => (x.account ? [x.account] : []))
    if (accounts.length) n.timeBook = { accounts, events: [] }
  }
  carryBusiness(s, n)
  n.log.push({
    at: new Date().toISOString(),
    by,
    action: 'Eröffnung aus ' + s.year + ' · Stand ' + s.revision,
    ref: '9000',
    revision: ++n.revision,
  })
  if (plan.deviation)
    n.log.push({
      at: new Date().toISOString(),
      by,
      action: ('Bestätigt · ' + plan.deviation).slice(0, 400),
      ref: '9000',
      revision: ++n.revision,
    })
  const before = balance(s)
  const firm = fileFirm(s)
  if (firm) {
    const files = fileView(n)
    files.abschluesse[0].buchungen = []
    files.abschluesse[0].groessenklasse = before.closing.groessenklasse
    // Retain the identity of the connected firm, including its non-default
    // tenant key. The new year's defaults must not change its legal form.
    const mandantId = firm.mandantId || files.mandanten[0].id
    files.mandanten[0].id = files.abschluesse[0].mandantId = mandantId
    files.unternehmen[0] = {
      ...files.unternehmen[0],
      ...structuredClone(firm),
      ...(Array.isArray(firm.anlagen)
        ? { anlagen: annualAssets(s, structuredClone(firm.anlagen)) }
        : {}),
      mandantId,
      name: n.company,
    }
    n.yearFiles = files
  }
  const b = balance(n)
  check(
    b.bilanz.ausgeglichen &&
      Math.round(b.bilanz.summeAktiva * 100) === Math.round(before.bilanz.summeAktiva * 100) &&
      !Math.round(b.guv.jahresergebnis * 100),
    'Eröffnungsbilanz weicht ab'
  )
  recordChanges(n, undefined, n.log[0], s)
  return schema.parse(n)
}
