import { recordChanges } from '../accounting/history.ts'
import { archiveWorkspace, independent, inPeriod } from '../accounting/year-files.ts'
import { mentions } from '../invoices/ledger.ts'
import { bankAccount, bankPairs } from '../accounting/split.ts'
import { fileCount, decodeFile, v2Book, firmOf, type V2Record } from './v2.ts'
import { isEncryptedBackup, decryptBackup } from './encrypted-backup.ts'
import { z } from 'zod'
import legacy from '../fachlogik/index.cjs'
import { empty, check, id, schema, rule, contact, address, vatId, type State } from '../core/schema.ts'
import { balance, finder, lookup } from '../accounting/index.ts'
import { legacyAssets } from '../accounting/assets.ts'
import { legacyCorrections, reversalLinks } from '../accounting/seal.ts'
import { defaultRules } from '../invoices/sales.ts'

const raw = z.record(z.string(), z.unknown())
const legacyRow = z.object({
  datum: z.iso.date(),
  soll: z.coerce.string(),
  haben: z.coerce.string(),
  text: z.string().optional(),
  betrag: z.preprocess(
    (x) => (typeof x === 'string' ? legacy.calc.buchungsbetrag(x) : x),
    z.number().positive()
  ),
  fest: z.boolean().optional(),
  id: z.string().optional(),
  beleg: z.object({ name: z.string() }).nullish(),
})
type Issue = { row: number; reference: string; date: string; locked: boolean }
export type Candidate = {
  archive?: boolean
  blocked?: boolean
  title: string
  details?: { year: number; entries: number; documents: number; invoices: number }
  notes?: string[]
  issues: Issue[]
  prepare: (dates?: Record<number, string>) => State
}
function ready(state: State): Candidate {
  if (independent(state))
    return {
      archive: true,
      title: 'Jahresakten · ' + state.company + ' · ' + fileCount(state.yearFiles!),
      issues: [],
      prepare: () => state,
    }
  return {
    title: state.company,
    issues: [],
    prepare: () => state,
    details: {
      year: state.year,
      entries: state.entries.length,
      documents: state.documents.length,
      invoices: state.invoices.length,
    },
  }
}
export async function inspect(bytes: Uint8Array, password = '') {
  return (await preview(bytes, password)).map((c) => c.prepare())
}
export async function preview(
  bytes: Uint8Array,
  password = '',
  includeArchive: boolean | 'last' = false
): Promise<Candidate[]> {
  if (isEncryptedBackup(bytes)) {
    const state = await decryptBackup(bytes, password)
    return [ready(state)]
  }
  const input = z.record(z.string(), z.unknown()).parse(await decodeFile(bytes, password))
  if (input.version === 3) return [ready(schema.parse(input))]
  const source = v2Book(input)
  const choices = source.abschluesse.map((a, index): Candidate => {
    try {
      const m = String(a.mandantId)
      const firm = firmOf(source, a)
      const year = Number(z.iso.date().parse(a.stichtag).slice(0, 4))
      const company = String(firm.name || a.bezeichnung || m)
      const entries = z.array(raw).parse(a.buchungen ?? [])
      const ids = entries.map((e) => e.id).filter(Boolean)
      check(new Set(ids).size === ids.length, 'Doppelte Buchungskennung im Abschluss.')
      const chain = legacy.audit.pruefe(entries)
      check(!chain.bruchId, 'Prüfkette ist unterbrochen')
      unsupported(firm, a, year, entries)
      const issues = entries.flatMap((e, row) =>
        inPeriod(a, e.datum)
          ? []
          : [
              {
                row,
                reference: String(e.id || row + 1) + ' · ' + String(e.text || ''),
                date: String(e.datum || 'fehlt'),
                locked: !!e.fest,
              },
            ]
      )
      const candidate: Candidate = {
        title:
          company +
          ' · ' +
          String(a.bezeichnung || year) +
          (chain.ohneHash ? ' · ' + chain.ohneHash + ' gesperrt ohne Prüfwert' : ''),
        issues,
        prepare(dates = {}) {
          const state = empty(company, year)
          const changes = new Map<number, string>()
          for (const issue of issues) {
            check(!issue.locked, 'Festgeschriebene Buchung mit ungültigem Datum. Original prüfen.')
            const replacement = dates[issue.row]
            check(
              replacement && inPeriod(a, replacement),
              'Gültiges Ersatzdatum im Geschäftsjahr wählen'
            )
            changes.set(issue.row, replacement)
            state.log.push({
              at: new Date().toISOString(),
              by: 'Import',
              action: 'Datum in Kopie korrigiert · ' + issue.date.slice(0, 20) + ' → ' + replacement,
              ref: issue.reference,
              revision: ++state.revision,
            })
          }
          state.entries = entries.map((e, row) => {
            const b = legacyRow.parse(changes.has(row) ? { ...e, datum: changes.get(row) } : e)
            check(
              Math.abs(b.betrag * 100 - Math.round(b.betrag * 100)) < 0.0001,
              'Ungültige Nachkommastellen'
            )
            return {
              id: id(),
              date: b.datum,
              debit: b.soll,
              credit: b.haben,
              text: b.text?.trim() || 'Übernahme',
              cents: Math.round(b.betrag * 100),
              locked: !!b.fest,
              legacy: true,
              // V2 archives may predate booking IDs. The source index stays
              // stable when rows in the editable journal move or are deleted.
              ...(b.id ? { legacyId: b.id } : { legacyIndex: row }),
              proof: b.beleg?.name,
            }
          })
          state.original = { firm, closing: a }
          carryOver(state, firm, a)
          state.log.push({
            at: new Date().toISOString(),
            by: 'Import',
            action: 'Journal übernommen',
            ref: 'Übernahme',
            revision: ++state.revision,
          })
          recordChanges(state)
          return schema.parse(state)
        },
      }
      if (!issues.length) {
        const sample = candidate.prepare()
        candidate.notes = migrationNotes(sample)
        candidate.details = ready(sample).details
      }
      return candidate
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'Error' ? error.message : 'Abschlussdaten prüfen.'
      return {
        blocked: true,
        title: 'Abschluss ' + (index + 1) + ' gesperrt · ' + reason,
        issues: [],
        prepare() {
          throw Error(reason)
        },
      }
    }
  })
  if (includeArchive) {
    const insert = (candidate: Candidate) =>
      includeArchive === 'last' ? choices.push(candidate) : choices.unshift(candidate)
    try {
      const full = ready(archiveWorkspace(source))
      full.notes = [
        'Alle Mandanten und Zeiträume in einem Arbeitsbereich. Für die Übernahme nur eines Kalenderjahres wähle den einzelnen Abschluss.',
      ]
      insert(full)
    } catch (error) {
      insert({
        archive: true,
        blocked: true,
        title:
          'Jahresakten · ' +
          (error instanceof Error && error.name === 'Error'
            ? error.message
            : 'Kennungen und Prüfkette prüfen'),
        issues: [],
        prepare() {
          throw error
        },
      })
    }
  }
  return choices
}
// Beim Einzelimport nur Daten zulassen, die sich im Kalenderjahr abbilden lassen.
function unsupported(firm: V2Record, a: V2Record, year: number, entries: V2Record[]) {
  const problems: string[] = []
  if (a.art !== 'EROEFFNUNGSBILANZ') {
    const end = String(a.gjBis || a.stichtag),
      begin = String(a.gjVon || year + '-01-01')
    if (
      end !== a.stichtag ||
      end !== year + '-12-31' ||
      !z.iso.date().safeParse(begin).success ||
      !begin.startsWith(year + '-') ||
      begin > end
    )
      problems.push(
        'Abweichendes Wirtschaftsjahr ' +
          begin +
          ' bis ' +
          end +
          '. Für abweichende Zeiträume den gesamten Bestand als V3-Jahresakten übernehmen.'
      )
  }
  const own = new Map(
    (Array.isArray(firm.eigeneKonten) ? firm.eigeneKonten : []).map((k) => [
      String(k?.nr ?? ''),
      String(k?.name ?? ''),
    ])
  )
  const validOwn = new Set(
    (Array.isArray(firm.eigeneKonten) ? firm.eigeneKonten : [])
      .filter((k) => {
        const ref = lookup(k?.vorlage)
        return (
          ref &&
          /^\d{4}$/.test(k.nr) &&
          k.seite === ref.seite &&
          (k.kat ?? null) === (ref.kat ?? null) &&
          (k.pos ?? null) === (ref.pos ?? null)
        )
      })
      .map((k) => k.nr)
  )
  const unknown = [
    ...new Set(entries.flatMap((e) => [String(e.soll ?? ''), String(e.haben ?? '')])),
  ].filter((k) => k && !lookup(k) && !validOwn.has(k))
  if (unknown.length)
    problems.push(
      'Konten ohne V3-Entsprechung: ' +
        unknown
          .sort()
          .map((k) => (own.has(k) ? k + ' (eigenes Konto ' + (own.get(k) || 'ohne Namen') + ')' : k))
          .join(', ') +
        '. Vorlage prüfen oder den gesamten Bestand als V3-Jahresakten übernehmen.'
    )
  const invoices = Array.isArray(a.ausgangsrechnungen) ? (a.ausgangsrechnungen as V2Record[]) : []
  for (const r of invoices)
    if (r?.fest && r.status !== 'STORNIERT') {
      const cents = Math.round(legacy.calc.num(r.brutto) * 100)
      if (!(cents >= 1 && cents <= 100_000_000_000) || String(r.nummer ?? '').length > 60)
        problems.push(
          'Rechnung ' + String(r.nummer || '?') + ' mit Betrag oder Nummer außerhalb von V3.'
        )
    }
  check(!problems.length, 'Nicht übernehmbar · ' + problems.join(' · '))
}

type Sequence = NonNullable<State['numbering']>['invoice']
// Rechnungsnummern aus V2 bleiben vergeben: V3 setzt den Kreis hinter den höchsten V2-Stand.
function invoiceSequence(firm: V2Record, year: number, numbers: string[]) {
  const rn = (firm.rechnungsnummern ?? {}) as V2Record
  const pattern = String(rn.schema || 'RE-{JAHR}-{NR:04}')
  const yearly = /\{JAHR\}/.test(pattern)
  const counters = (rn.zaehler && typeof rn.zaehler === 'object' ? rn.zaehler : {}) as V2Record
  let counter = Number(counters[yearly ? String(year) : '*']) || 0
  if (!rn.zaehler && Number(rn.naechste) > 0 && (!yearly || Number(rn.jahr) === year))
    counter = Number(rn.naechste)
  const match = /^([A-Za-z0-9_-]{1,14})-(?:\{JAHR\}-)?\{NR(?::(\d+))?\}$/.exec(pattern)
  const prefix = match?.[1]
  const fits =
    !!prefix &&
    Object.entries(defaultRules).every(
      ([kind, r]) => kind === 'invoice' || r.prefix.toLowerCase() !== prefix.toLowerCase()
    )
  const sequence: Sequence = fits
    ? { prefix, start: 1, digits: Math.min(9, Math.max(1, Number(match?.[2] || 1))) }
    : { ...defaultRules.invoice }
  const base = (sequence.prefix + '-' + year + '-').toLowerCase()
  let start = Math.max(1, fits ? counter : 1)
  for (const n of numbers) {
    const tail = n.toLowerCase().startsWith(base) ? n.slice(base.length) : ''
    if (/^\d{1,9}$/.test(tail)) start = Math.max(start, Number(tail) + 1)
  }
  check(start <= 999999999, 'Rechnungsnummernkreis erschöpft')
  return {
    sequence: { ...sequence, start },
    note: fits
      ? 'Nummernkreis ' + pattern + ' übernommen · nächste Nummer ab ' + start
      : 'Nummernschema ' +
        pattern +
        ' ist in V3 nicht abbildbar. Neue Rechnungen erhalten ' +
        sequence.prefix +
        '-' +
        year +
        '-…; die V2-Nummern bleiben vergeben.',
  }
}

// Kunden, ausgestellte Rechnungen samt erkennbarer Zahlung, Nummernkreis, § 19 und Anlagen.
function carryOver(state: State, firm: V2Record, a: V2Record) {
  const year = state.year
  const notes: string[] = []
  const reversals = reversalLinks(state)
  const data = (a.buchungen ?? []) as V2Record[]
  const reversed = new Set(reversals.values())
  for (const [index, entry] of state.entries.entries()) {
    if (data[index].stornoVon) {
      const base = reversals.get(entry.id)
      check(base, 'Original zum Storno fehlt. Importbestand prüfen.')
      entry.reversalOf = base
    }
    if (data[index].storniert && !reversed.has(entry.id))
      notes.push(
        'Stornomarkierung ohne Gegenbuchung. Original prüfen · ' + String(data[index].id ?? index + 1)
      )
  }
  const pairs = bankPairs(state.entries, data)
  if (pairs) notes.push('Bankumsätze aus V2 mit zugehöriger Steuerbuchung verknüpft · ' + pairs)
  if (firm.kleinunternehmer === true || firm.kleinunternehmer === 'ja') {
    state.business = {
      small: true,
      minimum: [],
      moves: [],
      drives: [],
      allocations: [],
      ignored: [],
    }
    notes.push('Kleinunternehmer § 19 UStG aus V2 übernommen')
  }
  // V2 suchte nur in Bankumsätzen, in Listenreihenfolge und ohne Betragsgrenze.
  // Eine nicht übernehmbare Regel darf keine nachrangige Regel aktivieren.
  if (Array.isArray(firm.kontierungsregeln)) {
    const rules = firm.kontierungsregeln
    const invalid: number[] = []
    for (const [i, r] of rules.entries()) {
      const parsed = rule.safeParse({
        contains: r?.muster,
        account: String(r?.konto ?? ''),
        bankOnly: true,
        maxCents: 100_000_000_000,
      })
      if (
        !parsed.success ||
        !finder(state)(parsed.data.account) ||
        ['1800', '9000'].includes(parsed.data.account)
      ) {
        invalid.push(i + 1)
        continue
      }
      state.rules.push({ ...parsed.data, id: id() })
    }
    if (invalid.length) {
      for (const r of state.rules) r.paused = true
      notes.push(
        'Bankregeln aus V2 prüfen · Regelnummern ' +
          invalid.join(', ') +
          ' bleiben im Original. Übernommene Regeln sind bis zur Prüfung pausiert.'
      )
    } else if (rules.length)
      notes.push(rules.length + ' Kontierungsregeln aus V2 für Bankumsätze übernommen')
  }
  const people = new Map<string, string>()
  for (const k of Array.isArray(firm.kunden) ? (firm.kunden as V2Record[]) : []) {
    const name = String(k?.name ?? '')
      .trim()
      .slice(0, 120)
    if (!name) continue
    const text = (v: unknown) => String(v ?? '').trim()
    const place = address.safeParse({ street: text(k.strasse), zip: text(k.plz), city: text(k.ort) })
    const mail = contact.shape.email.safeParse(text(k.email))
    const vat = vatId.safeParse(text(k.ustId))
    const extra = [
      text(k.ustId) && !vat.success && 'USt-IdNr. ' + text(k.ustId),
      text(k.land) && text(k.land) !== 'DE' && 'Land ' + text(k.land),
      !place.success && [text(k.strasse), text(k.plz), text(k.ort)].filter(Boolean).join(' '),
      !mail.success && 'E-Mail ' + text(k.email),
      'aus V2',
    ].filter(Boolean)
    const key = id()
    people.set(String(k.id ?? ''), key)
    state.contacts.push({
      id: key,
      name,
      kind: 'Kunde',
      ...(place.success ? { address: place.data } : {}),
      ...(vat.success ? { vatId: vat.data } : {}),
      email: mail.success ? mail.data : '',
      phone: '',
      notes: extra.join(' · ').slice(0, 600),
    })
  }
  if (people.size) notes.push(people.size + ' Kunden übernommen')
  const issued = (Array.isArray(a.ausgangsrechnungen) ? (a.ausgangsrechnungen as V2Record[]) : [])
    .filter((r) => r?.fest && r.nummer)
    .sort((x, y) => String(x.datum).localeCompare(String(y.datum)))
  const drafts =
    (Array.isArray(a.ausgangsrechnungen) ? a.ausgangsrechnungen : []).length - issued.length
  if (firm.rechnungsnummern || issued.length) {
    const numbering = invoiceSequence(
      firm,
      year,
      issued.map((r) => String(r.nummer))
    )
    state.numbering = { ...structuredClone(defaultRules), invoice: numbering.sequence }
    notes.push(numbering.note)
  }
  const skip = legacyCorrections(state)
  // A V2 cancellation is a separate STORNO document with a positive amount. Together with
  // the cancelled original it nets to zero, so neither is an open receivable; both numbers
  // stay reserved through the preserved original (numberTaken).
  const active = issued.filter((r) => r.status !== 'STORNIERT' && r.art !== 'STORNO')
  const cents = (r: V2Record) => Math.round(legacy.calc.num(r.brutto) * 100)
  // Look at every explicitly mentioned number before checking the amount.
  // An equal amount alone cannot settle a different invoice or a partial payment.
  const paymentByNumber = new Map<V2Record, State['entries']>()
  for (const entry of state.entries) {
    if (skip.has(entry.id) || !bankAccount(entry.debit) || entry.credit !== '1200') continue
    const hits = issued.filter((r) => mentions(entry.text, String(r.nummer)))
    if (hits.length !== 1) continue
    const r = hits[0]
    if (entry.date < String(r.datum)) continue
    const candidates = paymentByNumber.get(r) ?? []
    candidates.push(entry)
    paymentByNumber.set(r, candidates)
  }
  for (const r of active) {
    const number = String(r.nummer),
      value = cents(r),
      date = String(r.datum)
    const due = z.iso.date().safeParse(r.faelligkeit).success ? String(r.faelligkeit) : date
    const customer =
      String((r.kundeSnapshot as V2Record | undefined)?.name ?? '').trim() || 'Kunde ' + number
    const lines = Array.isArray(r.positionen) ? (r.positionen as V2Record[]) : []
    const description =
      lines
        .map((p) => String(p?.bezeichnung ?? '').trim())
        .filter(Boolean)
        .join(' · ')
        .slice(0, 400) || 'Rechnung ' + number
    const named = paymentByNumber.get(r)
    const paid = named?.length === 1 && named[0].cents === value ? named[0] : undefined
    const contactId = people.get(String(r.kundeId ?? ''))
    state.invoices.push({
      id: id(),
      direction: 'out',
      number,
      customer: customer.slice(0, 400),
      description,
      cents: value,
      due: due < date ? date : due,
      legacy: true,
      ...(contactId && state.contacts.find((c) => c.id === contactId)?.name === customer
        ? { contactId }
        : {}),
      ...(paid ? { paidBy: paid.id } : {}),
    })
  }
  const open = state.invoices.filter((i) => !i.paidBy)
  if (active.length)
    notes.push(
      active.length +
        ' ausgestellte Rechnungen übernommen · ' +
        open.length +
        ' ohne zugeordnete Zahlung. Zahlungen ggf. unter Offene Posten zuordnen.'
    )
  if (issued.length > active.length)
    notes.push(
      issued.length -
        active.length +
        ' stornierte Rechnungen und Stornorechnungen nur als vergebene Nummern'
    )
  if (drafts > 0)
    notes.push(
      drafts + ' Rechnungsentwürfe bleiben im V2-Original und sind unter Jahresakten bearbeitbar'
    )
  const receivable = state.entries.reduce(
    (t, e) => t + (e.debit === '1200' ? e.cents : 0) - (e.credit === '1200' ? e.cents : 0),
    0
  )
  const outstanding = open.reduce((t, i) => t + i.cents, 0)
  if (active.length && receivable !== outstanding)
    notes.push(
      'Konto 1200 zeigt ' +
        (receivable / 100).toFixed(2).replace('.', ',') +
        ' €, offene übernommene Rechnungen ' +
        (outstanding / 100).toFixed(2).replace('.', ',') +
        ' €. Offene Posten aus Vorjahren und Zahlungen prüfen.'
    )
  const assets = legacyAssets(state)
  check(
    !assets.blocked.length,
    'Nicht übernehmbar · Anlagen ohne V3-Entsprechung: ' +
      assets.blocked.join(', ') +
      '. V3 kennt nur lineare AfA ohne Abgang und Teilwert.'
  )
  state.assets.push(...assets.now)
  if (assets.now.length) notes.push(assets.now.length + ' Anlagen ins Verzeichnis übernommen')
  if (assets.later.length)
    notes.push(
      assets.later.length + ' Anlagen mit gebuchter V2-AfA folgen als Vortrag beim Jahreswechsel'
    )
  if (assets.finished)
    notes.push(assets.finished + ' vollständig abgeschriebene Anlagen nicht übernommen')
  notes.push(...assets.notes)
  for (const action of notes)
    state.log.push({
      at: new Date().toISOString(),
      by: 'Import',
      action: action.slice(0, 400),
      ref: 'V2',
      revision: ++state.revision,
    })
}
export function migrationNotes(s: State) {
  return s.log.filter((l) => l.ref === 'V2' && l.by === 'Import').map((l) => l.action)
}
export function comparison(s: State) {
  const source = s.original?.closing
  if (!source) return null
  const before = legacy.calc.berechne(source),
    after = balance({
      ...s,
      entries: s.entries.slice(0, Array.isArray(source.buchungen) ? source.buchungen.length : 0),
    })
  return {
    previous: before.bilanz.summeAktiva,
    journal: after.bilanz.summeAktiva,
    profitBefore: before.guv.jahresergebnis,
    profitAfter: after.guv.jahresergebnis,
    unknown: after.unknown,
    equal:
      before.bilanz.summeAktiva === after.bilanz.summeAktiva &&
      before.bilanz.summePassiva === after.bilanz.summePassiva &&
      before.guv.jahresergebnis === after.guv.jahresergebnis &&
      !after.unknown.length,
  }
}
export async function originalBackup(s: State, password: string) {
  check(password.trim().length >= 14, 'Mindestens 14 Zeichen verwenden.')
  check(s.original, 'Kein Original importiert')
  return legacy.backup.packen(
    { unternehmen: [s.original.firm], abschluesse: [s.original.closing] },
    password
  )
}
