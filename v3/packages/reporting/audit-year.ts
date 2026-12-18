import { z } from 'zod'
import type { State } from '../core/schema.ts'
import { check } from '../core/schema.ts'
import type { V2Record } from '../database/v2.ts'
import { invoiceGroups } from '../invoices/postings.ts'
import { assetRegister } from '../accounting/assets.ts'
import { fileClosing, fileFirm } from '../accounting/company.ts'
import { corrections, sourceRow } from '../accounting/seal.ts'
import legacy from '../fachlogik/index.cjs'
import { registerInYear } from './audit-selection.ts'
import { inScope } from './audit-history.ts'
import type { Field } from './gdpdu.ts'

function rows(value: unknown): V2Record[] {
  return Array.isArray(value) ? value.filter((r) => r && typeof r === 'object') : []
}
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined)
const day = (v: unknown) => z.iso.date().safeParse(v).data
const amount = (v: unknown) =>
  v === undefined || v === null || v === '' ? undefined : Math.round(legacy.calc.num(v) * 100)

// Use the actual fixed invoice and its posting reference. An outstanding item
// can disappear on cancellation, while both issued documents remain relevant.
export function annualInvoices(s: State) {
  const issued = rows(fileClosing(s)?.ausgangsrechnungen).filter((r) => r.fest && r.nummer)
  const items = new Map(
    s.invoices.filter((i) => i.legacy && i.direction === 'out').map((i) => [i.number, i.id])
  )
  // A cancellation removes the open item. Keep its original key in the
  // annual export so the object's change history stays joinable.
  const removed = new Map<string, string>()
  for (const event of s.log) {
    if (!inScope(s, event)) continue
    for (const c of event.changes ?? []) {
      if (c.area !== 'Rechnung' || c.after || c.before?.direction !== 'out') continue
      const number = text(c.before.number)
      if (!number) continue
      check(
        !removed.has(number) || removed.get(number) === c.id,
        'Mehrdeutige Rechnungshistorie in der Jahresakte.'
      )
      removed.set(number, c.id)
    }
  }
  const byID = new Map<string, V2Record>()
  const rates = new Map<string, Map<string, number>>()
  const letters = new Map(s.letters.map((l) => [l.invoice, l]))
  for (const item of s.invoices) {
    const l = letters.get(item.id)
    if (!item.journal || !l) continue
    const accounts = new Map<string, number>()
    for (const [account, group] of invoiceGroups(item, l, item.journal)) {
      accounts.set(account, group.rate)
      if (group.ust) accounts.set(group.ust, group.rate)
    }
    rates.set(item.id, accounts)
  }
  const byGroup = new Map<string, string>()
  const invoices: Field[][] = []
  const positions: Field[][] = []
  const ids = new Map(
    issued.map((r) => [
      String(r.nummer),
      items.get(String(r.nummer)) ?? removed.get(String(r.nummer)) ?? 'Jahresakte-' + r.nummer,
    ])
  )
  check(ids.size === issued.length, 'Mehrdeutige Rechnungsnummer in der Jahresakte.')
  const byNumber = new Map(issued.map((r) => [String(r.nummer), r]))
  for (const r of issued) {
    const number = String(r.nummer)
    const id = ids.get(number)!
    byID.set(id, r)
    const group = /^(B-AR-.+-)0$/.exec(String(r.buchungId))
    if (group) {
      check(!byGroup.has(group[1]), 'Mehrdeutige Rechnungsbuchung in der Jahresakte.')
      byGroup.set(group[1], id)
    }
    const customer = text((r.kundeSnapshot as V2Record | undefined)?.name)
    const cancelled = byNumber.get(String(r.stornoDurch))
    const credit = r.art === 'STORNO'
    const type = credit ? 'Storno' : r.art === 'GUTSCHRIFT' ? 'Gutschrift' : 'Rechnung'
    if (!items.has(number))
      invoices.push([
        id,
        'Ausgang',
        number,
        customer,
        text(r.hinweis),
        day(r.datum),
        day(r.leistungszeitraumBis || r.leistungsdatum),
        day(r.faelligkeit),
        amount(r.brutto),
        undefined,
        credit || r.status === 'STORNIERT' ? 0 : undefined,
        undefined,
        undefined,
        undefined,
        text(r.stornoDurch),
        day(cancelled?.datum),
        undefined,
        undefined,
        undefined,
        type,
        text(r.stornoVon),
        text(r.status),
        'Jahresakte',
        text(r.versandAm),
        text(r.buchungId),
        day(r.leistungszeitraumVon),
      ])
    const accounts = new Map<string, number>()
    rates.set(id, accounts)
    for (const [index, p] of rows(r.positionen).entries()) {
      const qty = p.menge === undefined ? undefined : legacy.calc.num(p.menge)
      const unit = amount(p.einzelpreis)
      const net =
        qty !== undefined && unit !== undefined
          ? Math.round(legacy.ubl.positionsNetto(qty, unit / 100) * 100)
          : undefined
      const special = r.besonderheit && r.besonderheit !== 'NORMAL'
      const taxRule = legacy.ubl.STEUERLOGIK[String(r.besonderheit || 'NORMAL')]
      const rate = special ? 0 : p.ustSatz === undefined ? undefined : legacy.calc.num(p.ustSatz)
      if (rate === 7 || rate === 19) {
        const { erlos, ust } = legacy.invoices.konten('NORMAL', rate)
        accounts.set(erlos, rate)
        if (ust) accounts.set(ust, rate)
      }
      positions.push([
        id,
        index + 1,
        text(p.artikelnummer),
        text(p.bezeichnung),
        qty,
        text(p.einheit),
        unit === undefined ? undefined : unit / 100,
        net,
        rate,
        undefined,
        taxRule?.code ?? text(r.besonderheit),
        taxRule?.hinweis,
        undefined,
        undefined,
      ])
    }
  }
  function forRow(row?: V2Record) {
    const group = /^(B-AR-.+-)\d+$/.exec(String(row?.id))
    return group ? byGroup.get(group[1]) : undefined
  }
  return { invoices, positions, byID, forRow, rates, day, text }
}

// A posted annual depreciation can still reside only in the annual register.
// Join on the original asset key, never on a generated rollover identifier.
export function auditAssets(s: State) {
  const active = assetRegister(s)
  const register: Field[][] = active.map((x) => [
    x.id,
    x.name,
    x.account,
    x.date,
    x.cost,
    x.life,
    x.carried ? undefined : x.entry,
    x.posted,
    x.disposal?.date,
    x.disposal?.reason,
    'Anlagenverzeichnis',
    x.registerSource,
    'linear',
    undefined,
    undefined,
    undefined,
  ])
  const source = sourceRow(s),
    ignore = corrections(s)
  const byEntry = new Map<string, string>()
  const nativeBySource = new Map<string, number>()
  function index<T>(map: Map<string, T[]>, key: string, item: T) {
    const list = map.get(key) ?? []
    list.push(item)
    map.set(key, list)
  }
  for (const [i, x] of active.entries()) {
    if (!x.carried) byEntry.set(x.entry, x.id)
    if (x.registerSource) {
      check(!nativeBySource.has(x.registerSource), 'Doppelte Anlagenkennung im Verzeichnis.')
      nativeBySource.set(x.registerSource, i)
    }
  }
  const access = new Map<string, string[]>(),
    depreciations = new Map<string, string[]>()
  for (const e of s.entries) {
    const key = source(e)?.afaQuelle
    if (typeof key === 'string') index(depreciations, key, e.id)
    if (!ignore.has(e.id) && e.credit !== '9000')
      index(access, [e.debit, e.date, e.cents].join(':'), e.id)
  }
  const raw = registerInYear(s, fileFirm(s)?.anlagen)
  const acquisitions = new Map<string, number>()
  for (const r of raw) {
    const key = [r.konto, r.anschaffungsdatum, amount(r.anschaffungskosten)].join(':')
    acquisitions.set(key, (acquisitions.get(key) ?? 0) + 1)
  }
  for (const r of raw) {
    const date = day(r.anschaffungsdatum)
    const disposed = day(r.abgangDatum)
    const key = String(r.id)
    const account = text(r.konto),
      cost = amount(r.anschaffungskosten)
    const years = legacy.calc.num(r.nutzungsdauer),
      life = years ? years * 12 : undefined
    const values = [account, date, cost].join(':')
    const native = nativeBySource.get(key)
    const id = native === undefined ? 'Jahresakte-' + key : active[native].id
    const entries = access.get(values)
    const acquisition = acquisitions.get(values) === 1 && entries?.length === 1 ? entries[0] : undefined
    if (acquisition && !byEntry.has(acquisition)) byEntry.set(acquisition, id)
    const dates = depreciations.get(key + ':' + s.year) ?? []
    const posted = dates.filter((entry) => !ignore.has(entry))
    for (const suffix of ['', 'abgang-bw:', 'abgang-gewinn:', 'abgang-verlust:'])
      for (const entry of depreciations.get(key + ':' + suffix + s.year) ?? []) byEntry.set(entry, id)
    const disposal = disposed && disposed <= s.year + '-12-31' ? disposed : undefined
    const writeDown = day(r.teilwertDatum)
    const impairment = writeDown && writeDown <= s.year + '-12-31' ? writeDown : undefined
    if (native !== undefined) {
      register[native][11] = key
      continue
    }
    register.push([
      id,
      text(r.bezeichnung),
      account,
      date,
      cost,
      life,
      acquisition,
      posted.length === 1 ? posted[0] : undefined,
      disposal,
      text(r.abgangGrund),
      'Jahresakte',
      key,
      text(r.methode),
      disposal ? amount(r.abgangErloes) : undefined,
      impairment,
      impairment ? amount(r.teilwertBetrag) : undefined,
    ])
  }
  return { register, byEntry }
}
