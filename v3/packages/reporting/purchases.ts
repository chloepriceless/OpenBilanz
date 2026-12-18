import { journalDate } from '../accounting/company.ts'
import { check, id, today, type State, type Action } from '../core/schema.ts'

type Settings = NonNullable<State['business']>
type Command = Extract<
  Action,
  { type: 'purchase' | 'receivePurchase' | 'cancelPurchase' | 'countStock' }
>
const pair = (order: string, article: string) => order + ':' + article
export function purchases(s: State, asOf = today()) {
  const received = new Map<string, number>()
  for (const m of s.business?.moves ?? []) {
    if (!m.order) continue
    const key = pair(m.order, m.article)
    received.set(key, (received.get(key) ?? 0) + m.units)
  }
  return (s.business?.orders ?? []).map((o) => {
    const items = o.items.map((i) => {
      const delivered = (i.prior ?? 0) + (received.get(pair(o.id, i.article)) ?? 0)
      return { ...i, delivered, open: o.cancel ? 0 : i.units - delivered }
    })
    const open = items.some((i) => i.open > 0)
    const status = o.cancel
      ? 'Rest storniert'
      : !open
        ? 'Geliefert'
        : items.some((i) => i.delivered)
          ? 'Teillieferung'
          : 'Bestellt'
    return { ...o, items, open, status, overdue: !!(open && o.expected && o.expected < asOf) }
  })
}
export function validatePurchases(s: State) {
  const names = new Set<string>(),
    ids = new Set<string>(),
    lines = new Map<string, string>()
  const suppliers = new Set(s.contacts.map((c) => c.id))
  const articles = new Map(s.articles.map((a) => [a.id, a]))
  for (const o of purchases(s)) {
    const number = o.number.toLowerCase()
    check(!ids.has(o.id) && !names.has(number), 'Bestellnummer bereits vergeben.')
    names.add(number)
    ids.add(o.id)
    check(
      suppliers.has(o.supplier) && o.date <= s.year + '-12-31' && (!o.expected || o.expected >= o.date),
      'Lieferant oder Liefertermin prüfen.'
    )
    for (const i of o.items) {
      const a = articles.get(i.article),
        key = pair(o.id, i.article)
      check(
        a?.kind === 'Artikel' &&
          a.sku === i.sku &&
          (a.measure ?? 'C62') === i.measure &&
          (!i.open || !a.archived),
        'Bestellartikel, Einheit oder Archivierung prüfen.'
      )
      check(!lines.has(key) && i.delivered <= i.units, 'Doppelte Position oder zu große Liefermenge.')
      lines.set(key, o.date)
    }
  }
  for (const m of s.business?.moves ?? [])
    if (m.order) {
      const date = lines.get(pair(m.order, m.article))
      check(
        date && m.date >= date && m.units > 0 && !m.jobItem && m.counted === undefined,
        'Wareneingang und Bestelldatum prüfen.'
      )
    }
}
export function carryOrders(s: State) {
  const pending = new Map(
    purchases(s)
      .filter((o) => o.open)
      .map((o) => [o.id, o])
  )
  const references = new Map<string, Set<string>>()
  for (const m of s.business?.moves ?? [])
    if (m.order) {
      const refs = references.get(m.order) ?? new Set<string>()
      refs.add(m.reason.toLowerCase())
      references.set(m.order, refs)
    }
  return s.business?.orders?.flatMap((o) => {
    const p = pending.get(o.id)
    return p
      ? [
          {
            ...o,
            priorReferences: [...(o.priorReferences ?? []), ...(references.get(o.id) ?? [])],
            items: o.items.map((i, n) => ({ ...i, prior: p.items[n].delivered })),
          },
        ]
      : []
  })
}
export function purchaseChange(s: State, b: Settings, a: Command, ref: string) {
  if (a.type === 'purchase') {
    const p = a.payload
    const c = s.contacts.find((c) => c.id === p.supplier)
    check(c && !c.archived && c.kind !== 'Kunde', 'Aktiven Lieferanten auswählen.')
    check(journalDate(s, p.date), 'Bestelldatum im Geschäftsjahr angeben.')
    const items = p.items.map((item) => {
      const r = s.articles.find((x) => x.id === item.article)
      check(r?.kind === 'Artikel' && !r.archived && r.sku, 'Aktiven Lagerartikel auswählen.')
      return { ...item, sku: r.sku, name: r.name, measure: r.measure ?? ('C62' as const) }
    })
    ;(b.orders ??= []).push({ ...p, id: ref, vendor: c.name, items })
    return 'Bestellung · ' + p.number + ' · ' + c.name
  }
  const seen = new Set<string>()
  for (const i of 'items' in a ? a.items : []) {
    check(!seen.has(i.article), 'Jeden Artikel nur einmal angeben.')
    seen.add(i.article)
  }
  if (a.type === 'countStock') {
    check(a.date <= today(), 'Inventurzählungen dürfen nicht in der Zukunft liegen.')
    check(journalDate(s, a.date), 'Zähltag im Geschäftsjahr angeben.')
    const corrected = a.correction
      ? b.moves.findLast((m) => m.article === a.items[0].article)
      : undefined
    if (a.correction) {
      check(
        a.items.length === 1 &&
          corrected?.id === a.correction &&
          corrected.counted !== undefined &&
          !corrected.order &&
          !corrected.jobItem,
        'Nur die letzte Inventur ohne Folgebewegungen korrigieren.'
      )
      check(corrected.counted === a.items[0].expected, 'Bestand geändert. Inventur erneut prüfen.')
      b.moves.splice(b.moves.indexOf(corrected), 1)
    }
    const latest = new Map<string, string>(),
      balances = new Map<string, number>()
    for (const m of b.moves) {
      balances.set(m.article, (balances.get(m.article) ?? 0) + m.units)
      if ((latest.get(m.article) ?? '') < m.date) latest.set(m.article, m.date)
    }
    for (const i of a.items) {
      check((latest.get(i.article) ?? '') <= a.date, 'Zähltag liegt vor der letzten Lagerbewegung.')
      const before = i.expected - (corrected?.units ?? 0)
      check((balances.get(i.article) ?? 0) === before, 'Bestand geändert. Inventur erneut prüfen.')
      b.moves.push({
        article: i.article,
        id: id(),
        date: a.date,
        units: i.units - before,
        previousCounts: corrected
          ? [
              ...(corrected.previousCounts ?? []),
              {
                id: corrected.id,
                date: corrected.date,
                reason: corrected.reason,
                units: corrected.units,
                counted: corrected.counted!,
              },
            ]
          : undefined,
        counted: i.units,
        reason: a.reason,
      })
    }
    return corrected
      ? 'Inventurkorrektur · ' + corrected.id + ' · ' + a.reason
      : 'Inventur · ' + a.items.length + ' Positionen · ' + a.reason
  }
  const order = b.orders?.find((o) => o.id === a.id),
    report = purchases(s).find((o) => o.id === a.id)
  check(order && report?.open, 'Bestellung bereits abgeschlossen oder nicht vorhanden.')
  if (a.type === 'cancelPurchase') {
    order.cancel = a.reason
    return 'Rest storniert · ' + order.number + ' · ' + a.reason
  }
  check(journalDate(s, a.date), 'Wareneingang im Geschäftsjahr angeben.')
  check(a.date <= today(), 'Wareneingänge dürfen nicht in der Zukunft liegen.')
  check(
    !order.priorReferences?.includes(a.reference.toLowerCase()) &&
      !b.moves.some(
        (m) => m.order === order.id && m.reason.toLowerCase() === a.reference.toLowerCase()
      ),
    'Lieferschein bereits erfasst.'
  )
  for (const i of a.items) {
    const item = report.items.find((x) => x.article === i.article)
    check(item && i.units <= item.open, 'Liefermenge übersteigt die offene Menge.')
    b.moves.push({ ...i, id: id(), date: a.date, reason: a.reference, order: a.id })
  }
  return 'Wareneingang · ' + order.number + ' · ' + a.reference
}
