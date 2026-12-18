import { z } from 'zod'
import legacy from '../fachlogik/index.cjs'
import {
  account,
  check,
  empty,
  id,
  schema,
  type Action,
  type Entry,
  type State,
} from '../core/schema.ts'
import { nativeBook, type V2Book, type V2Record as RecordData } from '../database/v2.ts'
import { bankPairs } from './split.ts'
import { balance, oldBooking } from './index.ts'
import { corrections, monthOf, sourceRow } from './seal.ts'
import { numberTaken } from '../invoices/cancel.ts'
import { payments } from '../invoices/ledger.ts'
import { settings } from '../tax/ustva.ts'

export type Files = NonNullable<State['yearFiles']>
export type FileAction = Extract<Action, { type: 'yearFile' }>
const rows = (v: unknown): RecordData[] => (Array.isArray(v) ? v : [])
const primary = (book: Files) => book.abschluesse.find((a) => a.id === book.connected)
const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v))
function stable(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(stable)
  if (x && typeof x === 'object')
    return Object.fromEntries(
      Object.entries(x)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, stable(v)])
    )
  return x
}
const same = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b))
const period = (a: RecordData) => [a.gjVon, a.gjBis, a.stichtag, a.art]
export const independent = (s: State) => !!s.yearFiles && !s.yearFiles.connected

// Whole archives retain the original date ranges, all companies and all years.
// They have no second editable calendar-year journal.
export function archiveWorkspace(book: V2Book) {
  const b = nativeBook(structuredClone(book))
  for (const closing of b.abschluesse)
    for (const row of rows(closing.buchungen)) {
      check(
        inPeriod(closing, row.datum),
        'Ungültiges Buchungsdatum oder Datum außerhalb des Geschäftsjahres in ' +
          String(closing.bezeichnung || closing.id) +
          ' · ' +
          String(row.id || 'Buchung') +
          '. Unter „Sicherung einlesen“ den einzelnen Abschluss prüfen.'
      )
    }
  const a = b.abschluesse[0]
  const u = b.unternehmen.find((x) => x.mandantId === a?.mandantId) ?? b.unternehmen[0]
  const year = Number(String(a?.stichtag).slice(0, 4))
  const state = empty(
    String(u?.name || a?.bezeichnung || 'Jahresakten'),
    year >= 1900 && year <= 2200 ? year : new Date().getFullYear()
  )
  state.yearFiles = { mandanten: b.mandanten, unternehmen: b.unternehmen, abschluesse: b.abschluesse }
  return schema.parse(state)
}

function initial(s: State): Files {
  const m = String(s.original?.firm.mandantId || 'standard')
  const connected = String(s.original?.closing.id || 'JA-' + s.year)
  const addr = s.stationery?.address
  const { cash, small } = settings(s)
  const firm = clean({
    mandantId: m,
    rechtsform: 'GmbH',
    strasse: addr?.street,
    plz: addr?.zip,
    ort: addr?.city,
    steuernummer: s.stationery?.tax,
    ...s.original?.firm,
    name: s.company,
    versteuerungsart: cash ? 'ist' : 'soll',
    kleinunternehmer: small ? 'ja' : 'nein',
  })
  const a = clean({
    bezeichnung: 'Jahresabschluss ' + s.year,
    merkmale: {},
    anhang: {},
    status: 'ENTWURF',
    ...balance(s).closing,
    ...s.original?.closing,
    id: connected,
    mandantId: m,
    buchungen: [],
  })
  return { connected, mandanten: [{ id: m, name: s.company }], unternehmen: [firm], abschluesse: [a] }
}
export const rowId = (e: Entry) => String(e.fileRow?.id || e.legacyId || 'V3-' + e.id)
// Imported bank pairs may be sealed together in the year file. The native
// bank workflow keeps its own links and is finalized in the monthly journal.
export function sealablePair(s: State, e: Entry) {
  return !!(
    (e.fileRow || e.legacyId) &&
    (e.split || e.taxOf) &&
    !e.locked &&
    !s.closed.includes(monthOf(e.date))
  )
}
// Build the lookup once per snapshot, even for large imported journals.
export function protectedRows(s: State) {
  const links = corrections(s)
  for (const a of s.assets) if (a.entry) links.add(a.entry)
  for (const b of s.bank) if (b.entry) links.add(b.entry)
  for (const i of s.invoices)
    for (const key of [...payments(i), ...(i.allowance?.entries ?? [])]) links.add(key)
  const keys = new Set<string>()
  for (const e of s.entries)
    if (
      links.has(e.id) ||
      e.split ||
      e.taxOf ||
      e.invoice ||
      e.bank ||
      e.document ||
      e.depreciation ||
      e.series ||
      e.debit === '9000' ||
      e.credit === '9000' ||
      s.closed.includes(monthOf(e.date)) ||
      !e.date.startsWith(s.year + '-')
    )
      keys.add(rowId(e))
  return keys
}
function project(s: State) {
  const getRow = sourceRow(s)
  const keys = new Map(s.entries.map((e) => [e.id, rowId(e)]))
  const docs = new Map(s.documents.map((d) => [d.id, d]))
  const reversed = new Set(s.entries.map((e) => e.reversalOf).filter(Boolean))
  const projected = s.entries.map((e): RecordData => {
    const saved = getRow(e)
    const native = {
      ...oldBooking(e),
      id: keys.get(e.id),
      ...(e.reversalOf ? { stornoVon: keys.get(e.reversalOf) } : {}),
    }
    const row = saved ? { ...saved, datum: e.date, id: keys.get(e.id) } : native
    const doc = e.document && docs.get(e.document)
    return {
      ...row,
      ...(doc && !saved?.beleg ? { beleg: { name: doc.name, sha256: doc.hash } } : {}),
      ...(reversed.has(e.id) ? { storniert: true } : {}),
      ...(e.locked ? { fest: true } : {}),
    }
  })
  // Append seals in their original order. A later seal for an earlier month
  // must never renumber an existing proof in a subsequent OBZ export.
  if (s.seals.length) {
    const order = new Map(s.seals.map((seal, i) => [seal.month, i]))
    const sealed = projected.filter((b, i) => b.hash || order.has(monthOf(s.entries[i].date)))
    const rank = (r: RecordData) => order.get(monthOf(String(r.datum))) ?? -1
    legacy.audit.fortschreiben(sealed.sort((a, b) => rank(a) - rank(b)))
  }
  return projected
}

// The current journal is materialized only for the editor and OBZ export.
export function fileView(s: State): Files {
  const book = s.yearFiles ? structuredClone(s.yearFiles) : initial(s)
  const a = primary(book)
  if (a) {
    const firm = book.unternehmen.find((u) => u.mandantId === a.mandantId)
    const { cash, small } = settings(s)
    if (firm)
      Object.assign(firm, {
        versteuerungsart: cash ? 'ist' : 'soll',
        kleinunternehmer: small ? 'ja' : 'nein',
      })
    a.buchungen = project(s)
    if (
      a.status !== 'FESTGESTELLT' &&
      a.erfassungsmodus === 'BUCHHALTUNG' &&
      !a.geaendertAm &&
      !s.original
    )
      Object.assign(a, balance(s).closing)
  }
  return book
}

export function intactFiles(s: State) {
  try {
    if (!s.yearFiles) return !s.entries.some((e) => e.fileRow)
    const book = fileView(s)
    nativeBook(book)
    const ids = new Set(book.mandanten.map((m) => m.id))
    if ([...book.unternehmen, ...book.abschluesse].some((x) => !ids.has(x.mandantId))) return false
    if (!book.connected) return s.profile === 'capital' && !s.entries.length && !s.drafts.length
    const a = primary(book)
    if (
      !a ||
      !book.unternehmen.some((f) => f.mandantId === a.mandantId) ||
      rows(primary(s.yearFiles)?.buchungen).length
    )
      return false
    const data = rows(a.buchungen)
    if (new Set(data.map((b) => b.id)).size !== data.length) return false
    return s.entries.every(
      (e) =>
        !e.fileRow ||
        (e.fileRow.datum === e.date &&
          String(e.fileRow.soll) === e.debit &&
          String(e.fileRow.haben) === e.credit &&
          Math.round(Number(e.fileRow.betrag) * 100) === e.cents &&
          (!e.fileRow.fest || e.locked))
    )
  } catch {
    return false
  }
}

function mergeRows(s: State, before: RecordData, after: RecordData, firm: RecordData) {
  const prior = rows(before.buchungen)
  const next = rows(after.buchungen)
  const old = new Map(prior.map((r, k) => [r.id, { r, e: s.entries[k] }]))
  const keys = new Set(next.map((b) => b.id))
  check(keys.size === next.length, 'Doppelte Buchungskennung')
  const lookup = legacy.accounts.kontoFinderMit(rows(firm.eigeneKonten))
  const protectedKeys = protectedRows(s)
  const hasLink = (e: Entry) => e.locked || protectedKeys.has(rowId(e))
  for (const [key, { e }] of old)
    if (!keys.has(key))
      check(!hasLink(e), 'Verknüpfte oder gesperrte Buchung kann nicht gelöscht werden.')
  const pending = new Map<string, string>()
  const original = sourceRow(s)
  // Native archive links are projected for the editor. Do not copy a later
  // attachment back into the immutable source when persisting a chain hash.
  function chained(e: Entry, b: RecordData) {
    if (!e.document || original(e)?.beleg || !b.beleg) return { ...e, fileRow: b }
    const fileRow = { ...b }
    delete fileRow.beleg
    return { ...e, fileRow }
  }
  const entries: Entry[] = next.map((b) => {
    check(typeof b.id === 'string' && b.id, 'Buchungskennung fehlt.')
    const previous = old.get(b.id)
    const e = previous?.e
    if (e && same(previous.r, b)) {
      // A new V2 hash may point at this seal. Keep its assigned chain position.
      if (e.locked && b.hash && !e.fileRow?.hash && s.closed.includes(monthOf(e.date)))
        return chained(e, b)
      return e
    }
    const postingChanged =
      !previous ||
      ['soll', 'haben', 'betrag', 'datum', 'text', 'stornoVon', 'belegnummer', 'belegposition'].some(
        (k) => previous.r[k] !== b[k]
      )
    if (e && hasLink(e)) {
      check(!postingChanged, 'Gesperrte oder verknüpfte Buchung im V3-Journal prüfen.')
      if (
        sealablePair(s, e) &&
        b.fest &&
        b.hash &&
        same({ ...previous.r, fest: true, festAm: b.festAm, hash: b.hash, ketteNr: b.ketteNr }, b)
      )
        return { ...e, locked: true, fileRow: b }
      // Only the derived flag changes on the original. The actual reversal is
      // a new row checked below, including its amount, date and direction.
      if (same({ ...previous.r, storniert: b.storniert }, b)) {
        if (!e.fileRow && !e.legacyId) return e
        return chained(e, b)
      }
    }
    const date = String(b.datum),
      debit = String(b.soll),
      credit = String(b.haben),
      cents = Math.round(Number(b.betrag) * 100)
    // Chaining a previously sealed row only adds V2 proof fields. The V3 seal remains intact.
    if (
      e &&
      s.closed.includes(monthOf(date)) &&
      e.locked &&
      previous.r.fest &&
      b.fest &&
      same({ ...previous.r, hash: b.hash, ketteNr: b.ketteNr }, b)
    )
      return chained(e, b)
    check(
      !s.closed.includes(monthOf(date)) && date.startsWith(s.year + '-'),
      'Buchungsmonat gesperrt oder außerhalb des Geschäftsjahres.'
    )
    check(lookup(debit) && lookup(credit) && debit !== credit, 'Buchungskonten prüfen.')
    check(cents > 0 && Math.abs(Number(b.betrag) * 100 - cents) < 0.0001, 'Ungültiger Betrag.')
    const key = e?.id ?? id()
    if (b.stornoVon && (!e || !e.reversalOf)) pending.set(key, String(b.stornoVon))
    const proof = (b.beleg as RecordData | undefined)?.name
    return {
      ...e,
      id: key,
      date,
      debit,
      credit,
      cents,
      text: String(b.text || 'Buchung').trim() || 'Buchung',
      locked: !!(e?.locked || b.fest),
      fileRow: b,
      ...(proof ? { proof: String(proof) } : {}),
    }
  })
  // Only link two rows arriving together. Never change existing assignments
  // or a sealed month when an unrelated closing field is saved.
  const added = entries.filter((_, i) => !old.has(next[i].id))
  bankPairs(
    added,
    added.map((e) => e.fileRow!)
  )
  const byKey = new Map(next.map((r, k) => [r.id, entries[k]]))
  for (const e of entries)
    if (pending.has(e.id)) {
      const original = byKey.get(pending.get(e.id))
      check(
        original && !rowId(original).startsWith('B-AR-') && !protectedKeys.has(rowId(original)),
        'Verknüpfte Buchung über den zugehörigen Vorgang stornieren.'
      )
      e.reversalOf = original.id
    }
  s.entries = entries
}

function syncInvoices(s: State, prior: RecordData, closing: RecordData) {
  const old = rows(prior.ausgangsrechnungen).filter((r) => r.fest)
  for (const r of rows(closing.ausgangsrechnungen).filter((r) => r.fest)) {
    const number = String(r.nummer)
    const was = old.find((o) => o.nummer === number)
    if (was) {
      if (r.status === 'STORNIERT' && was.status !== 'STORNIERT') {
        const i = s.invoices.find((x) => x.legacy && x.number === number)
        if (i) {
          check(!payments(i).length && !i.priorPaid, 'Zuerst die Zahlung lösen.')
          s.invoices = s.invoices.filter((x) => x !== i)
        }
      }
      continue
    }
    check(!numberTaken(s, number), 'Rechnungsnummer bereits in V3 vergeben.')
    if (r.art !== 'STORNO')
      s.invoices.push({
        id: id(),
        direction: 'out',
        number,
        legacy: true,
        customer: String((r.kundeSnapshot as RecordData | undefined)?.name || 'Kunde'),
        description: 'Rechnung ' + number,
        cents: Math.round(Number(r.brutto) * 100),
        due: String(r.faelligkeit || r.datum),
      })
  }
}

export function inPeriod(closing: RecordData, value: unknown) {
  const end = String(closing.gjBis || closing.stichtag)
  const start = String(closing.gjVon || end.slice(0, 4) + '-01-01')
  return (
    typeof value === 'string' && z.iso.date().safeParse(value).success && value >= start && value <= end
  )
}

type Changes = NonNullable<State['log'][number]['journal']>
// Record changes server-side from both snapshots, never from the editable file protocol.
// Older archives without unique row IDs use position as a fallback to preserve every row.
function trace(
  journal: Changes,
  book: Files,
  mandant: string,
  closing: string,
  from: unknown,
  to: unknown
) {
  const prior = rows(from),
    next = rows(to)
  const unique = (list: RecordData[]) =>
    list.every((b) => b.id) && new Set(list.map((b) => b.id)).size === list.length
  const byId = unique(prior) && unique(next)
  const index = (list: RecordData[]) => new Map(list.map((b, i) => [byId ? b.id : i, b]))
  const old = index(prior),
    current = index(next)
  for (const key of new Set([...old.keys(), ...current.keys()])) {
    const before = old.get(key),
      after = current.get(key)
    if (same(before, after)) continue
    journal.push({
      mandant,
      closing,
      connected: book.connected === closing,
      ...(before ? { before: structuredClone(before) } : {}),
      ...(after ? { after: structuredClone(after) } : {}),
    })
  }
}

export function updateFiles(s: State, a: FileAction, journal: Changes) {
  const book = fileView(s)
  check(s.profile === 'capital', 'Jahresakten erfordern das Profil für Kapitalgesellschaften.')
  const m = a.mandant
  const tenant = book.mandanten.find((x) => x.id === m)
  const firm = book.unternehmen.find((x) => x.mandantId === m)
  const all = book.abschluesse.filter((x) => x.mandantId === m)
  const connected = primary(book)
  if (a.op === 'create') {
    check(!tenant && a.name, 'Mandant bereits vorhanden.')
    book.mandanten.push({ id: m, name: a.name, angelegtAm: new Date().toISOString() })
  } else {
    check(tenant, 'Mandant nicht vorhanden.')
    if (a.op === 'export') book.exported = { at: new Date().toISOString(), revision: s.revision + 1 }
    if (a.op === 'clear') {
      check(connected?.mandantId !== m, 'Der aktuelle V3-Arbeitsbereich bleibt erhalten.')
      for (const c of all) {
        check(c.status !== 'FESTGESTELLT', 'Ein festgestellter Abschluss muss erhalten bleiben.')
        legacy.audit.pruefeStand(c, null, m)
        trace(journal, book, m, String(c.id), c.buchungen, [])
      }
      book.unternehmen = book.unternehmen.filter((u) => u !== firm)
      book.abschluesse = book.abschluesse.filter((c) => c.mandantId !== m)
    }
    if (a.op === 'company' || a.op === 'invoice') {
      check(a.firm, 'Unternehmensdaten fehlen.')
      const u = clean(a.firm)
      legacy.audit.firma(firm, u, m)
      u.mandantId = m
      if (connected?.mandantId === m) {
        check(u.name === s.company, 'Firmenname im verbundenen Arbeitsbereich nicht änderbar.')
        if (s.business) {
          s.business.small = u.kleinunternehmer === 'ja' || u.kleinunternehmer === true
          s.business.cash = u.versteuerungsart === 'ist'
          if (s.business.vat) s.business.vat.cash = s.business.cash
        }
      }
      const used = new Set(
        all.flatMap((c) => rows(c.buchungen).flatMap((b) => [String(b.soll), String(b.haben)]))
      )
      const before = new Map(rows(firm?.eigeneKonten).map((k) => [k.nr, k]))
      const after = new Map(rows(u.eigeneKonten).map((k) => [k.nr, k]))
      check(after.size === rows(u.eigeneKonten).length, 'Doppelte Kontonummer.')
      const classification = (k: RecordData) => [k.vorlage, k.seite, k.pos, k.kat]
      for (const [nr, k] of before) {
        const next = after.get(nr)
        if (used.has(String(nr)))
          check(
            next && same(classification(k), classification(next)),
            'Bebuchtes Konto muss erhalten bleiben.'
          )
      }
      for (const [nr, k] of after) {
        const old = before.get(nr)
        if (!old && connected?.mandantId === m)
          check(account.safeParse(nr).success, 'Das V3-Journal benötigt vierstellige Kontonummern.')
        if (!old || old.name !== k.name)
          check(typeof k.name === 'string' && k.name.trim(), 'Kontenbezeichnung fehlt.')
        if (old && same(classification(old), classification(k))) continue
        check(
          typeof nr === 'string' && /^\d+$/.test(nr) && (old || !legacy.accounts.standardKonto(nr)),
          'Ungültige oder bereits vergebene Kontonummer.'
        )
        const v = legacy.accounts.standardKonto(String(k.vorlage))
        check(
          v && v.seite !== 'EBK' && same(classification(k), [k.vorlage, v.seite, v.pos, v.kat]),
          'Kontenzuordnung prüfen.'
        )
      }
      if (firm) book.unternehmen[book.unternehmen.indexOf(firm)] = u
      else book.unternehmen.push(u)
      if (u.name) tenant.name = String(u.name)
    }
    if (a.op === 'invoice' || a.op === 'save' || a.op === 'remove') {
      check(a.closing && typeof a.closing.id === 'string' && a.closing.id, 'Abschlusskennung fehlt.')
      const old = book.abschluesse.find((x) => x.id === a.closing!.id)
      check(!old || old.mandantId === m, 'Abschluss gehört einem anderen Mandanten.')
      check(old?.status !== 'FESTGESTELLT', 'Der Abschluss ist festgestellt und schreibgeschützt.')
      if (a.op === 'remove') {
        check(old && old.id !== book.connected, 'Der verbundene Abschluss kann nicht gelöscht werden.')
        legacy.audit.pruefeStand(old, null, m)
        trace(journal, book, m, String(old.id), old.buchungen, [])
        book.abschluesse = book.abschluesse.filter((x) => x !== old)
      } else {
        const c: RecordData = clean({ ...a.closing, mandantId: m })
        if (a.op === 'invoice') {
          check(old, 'Abschluss fehlt.')
          legacy.invoices.pruefeVergabe(old, c, all, true)
        } else {
          const fixed = (x?: RecordData) => rows(x?.ausgangsrechnungen).filter((r) => r.fest)
          check(same(fixed(old), fixed(c)), 'Festgeschriebene Rechnung nur über die Rechnung ändern.')
        }
        const existing = new Map(rows(old?.buchungen).map((b) => [b.id, b]))
        const retained = new Set(rows(c.buchungen).map((b) => b.id))
        for (const row of rows(c.buchungen)) {
          if (row.stornoVon && existing.has(row.stornoVon))
            check(retained.has(row.stornoVon), 'Originalbuchung zum Storno muss erhalten bleiben.')
          const previous = existing.get(row.id)
          if (previous && same(previous, row) && old && same(period(old), period(c))) continue
          check(inPeriod(c, row.datum), 'Datum außerhalb des Geschäftsjahres oder ungültig.')
          for (const k of ['belegnummer', 'belegposition']) {
            if (row[k] !== undefined)
              check(
                typeof row[k] === 'string' && /^\d*$/.test(row[k]),
                'Belegangaben müssen Ziffernfolgen sein.'
              )
          }
        }
        legacy.audit.pruefeStand(old, c, m)
        trace(journal, book, m, String(c.id), old?.buchungen, c.buchungen)
        if (c.id === book.connected && old) {
          check(same(period(old), period(c)), 'Zeitraum des verbundenen Journals ist festgelegt.')
          mergeRows(s, old, c, firm!)
          syncInvoices(s, old, c)
        }
        if (old) book.abschluesse[book.abschluesse.indexOf(old)] = c
        else book.abschluesse.push(c)
      }
    }
  }
  const main = primary(book)
  if (main) main.buchungen = []
  s.yearFiles = book
  schema.parse(s)
  return (
    'Jahresakten · ' +
    {
      company: 'Unternehmensdaten',
      invoice: 'Rechnung',
      save: 'Abschluss gespeichert',
      remove: 'Abschluss entfernt',
      create: 'Mandant angelegt',
      clear: 'Mandant geleert',
      export: 'OBZ gesichert',
    }[a.op] +
    ' · ' +
    m +
    ' · ' +
    String(a.closing?.id ?? '')
  )
    .slice(0, 400)
    .trim()
}
