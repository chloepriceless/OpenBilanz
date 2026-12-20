import type { State, Entry } from '../core/schema.ts'
import { sourceRow, reversalLinks } from '../accounting/seal.ts'
import { fileClosing } from '../accounting/company.ts'
import { onlyBank } from '../automation/rules.ts'
import { canonicalJSON } from '../invoices/evidence.ts'
import { settings } from '../tax/ustva.ts'
import { purchases } from './purchases.ts'
import type { dataSet } from './gdpdu.ts'
import { registerInYear, type AuditSelection } from './audit-selection.ts'

type Table = ReturnType<typeof dataSet>['table']
type Event = State['log'][number]
type Change = NonNullable<Event['changes']>[number]

// Do not infer a historical creation time from a later edit or seal.
export function bookingEvents(s: State) {
  const created = new Map<string, Event>(),
    drafted = new Map<string, Event>()
  const payments = new Map<string, string>()
  function settlement(record?: Record<string, unknown>) {
    const allowance = record?.allowance as { entries?: unknown } | undefined
    const payment = record?.paidBy
    if (typeof payment !== 'string' || !Array.isArray(allowance?.entries)) return
    for (const entry of allowance.entries) if (typeof entry === 'string') payments.set(entry, payment)
  }
  // An undo clears the open-item assignment, but does not dissolve the
  // original transaction or its relationship to the reversing entries.
  for (const invoice of s.invoices) settlement(invoice)
  for (const event of s.log) {
    for (const id of event.prepared ?? []) drafted.set(id, event)
    if (event.action === 'booking') drafted.set(event.ref, event)
    if (event.action.startsWith('approve booking')) created.set(event.ref, event)
    for (const c of event.changes ?? []) {
      if (c.area === 'Rechnung') {
        settlement(c.before)
        settlement(c.after)
      }
      if (c.area === 'Buchung' && !c.before && c.after) created.set(c.id, event)
    }
  }
  const sourceFor = sourceRow(s)
  const byID = new Map(s.entries.map((e) => [e.id, e]))
  const reversals = reversalLinks(s)
  const cancellations = new Map([...reversals].map(([id, base]) => [base, id]))
  return (e: Entry) => {
    const posted = created.get(e.id),
      draft = drafted.get(e.taxOf ?? e.id)
    const reversal = reversals.get(e.id)
    const base = reversal ? byID.get(reversal) : undefined
    const source = base ?? e
    const main = source.taxOf ?? payments.get(source.id) ?? source.settlementHash ?? source.id
    const row = sourceFor(source)
    const incoming = row?.eRechnungHash ? /^(B-ER-\d+)-\d+$/.exec(String(row.id)) : null
    const shared = source.invoice ? 'Rechnung-' + source.invoice : (incoming?.[1] ?? 'Buchung-' + main)
    const group = (reversal ? 'Storno-' : '') + shared
    const taxBase = e.taxOf ? byID.get(e.taxOf) : base?.taxOf ? byID.get(base.taxOf) : undefined
    const rate = (e.split ?? base?.split ?? taxBase?.split)?.rate
    return { posted, draft, group, rate, partOf: base?.taxOf ? cancellations.get(base.taxOf) : e.taxOf }
  }
}

// A first year-file action can materialize the default firm at the same
// time as it creates a separate client. Filter the event before its changes.
export function inScope(s: State, event: Event) {
  const scope = event.scope
  if (!scope)
    return (
      !event.action.startsWith('Jahresakten · ') ||
      !!event.journal?.some(
        (j) =>
          j.connected && j.closing === s.yearFiles?.connected && j.mandant === fileClosing(s)?.mandantId
      )
    )
  return (
    scope.mandant === fileClosing(s)?.mandantId &&
    (!scope.closing || scope.closing === s.yearFiles?.connected)
  )
}

export function extendedTables(s: State, a: AuditSelection, table: Table, rules = false) {
  const docs = new Set(a.documents.map((x) => x.id))
  const bank = new Set(s.bank.filter((x) => x.entry).map((x) => x.id))
  const orders = purchases(s)
  const articles = new Set([
    ...(s.business?.moves ?? []).map((m) => m.article),
    ...orders.flatMap((o) => o.items.map((i) => i.article)),
  ])
  const contacts = new Set([...s.invoices.map((i) => i.contactId), ...orders.map((o) => o.supplier)])
  const tenant =
    fileClosing(s)?.mandantId ??
    (s.original ? String(s.original.firm.mandantId || 'standard') : undefined)
  function include(c: Change) {
    switch (c.area) {
      case 'Import':
      case 'Abschluss': {
        const data = c.after ?? c.before
        return !!data && data.mandantId === tenant && data.id === fileClosing(s)?.id
      }
      case 'Beleg':
        return docs.has(c.id)
      case 'Bank':
        return bank.has(c.id)
      case 'Stammdaten':
      case 'Anlagenverzeichnis':
        return c.id === tenant
      case 'Kontakt':
        return contacts.has(c.id)
      case 'Artikel':
        return articles.has(c.id)
      case 'Regel':
        return rules
      case 'Einstellungen':
        // Historical letterhead addresses stay with the workspace backup.
        return c.id !== 'Briefpapier'
      case 'Verfahrensdokumentation':
      case 'Abschlussdaten':
        return false
      default:
        return true
    }
  }
  function selected(c: Change): Change[] {
    if (!include(c)) return []
    if (c.area !== 'Anlagenverzeichnis') return [c]
    function snapshot(data?: Record<string, unknown>) {
      const anlagen = registerInYear(s, data?.anlagen)
      return anlagen.length ? { anlagen } : undefined
    }
    const before = snapshot(c.before)
    const after = snapshot(c.after)
    if (canonicalJSON(before ?? null) === canonicalJSON(after ?? null)) return []
    return [{ ...c, before, after }]
  }
  if (rules)
    table(
      'Kontierungsregeln',
      'Reihenfolge der Vorschläge, beginnend bei 1. Bedingungen enthalten JSON, Beträge sind einschließlich der Grenzen gültig. Die Buchung erfordert eine Freigabe.',
      'RegelID Prioritaet:0 Aktiv Suchtext Gegenkonto Minimum:EUR Maximum:EUR Richtung NurBank Modus Bedingungen',
      s.rules.map((r, index) => [
        r.id,
        index + 1,
        r.paused ? 'nein' : 'ja',
        r.contains,
        r.account,
        r.minCents,
        r.maxCents,
        r.incoming === undefined ? 'beide' : r.incoming ? 'Eingang' : 'Ausgang',
        onlyBank(r) ? 'ja' : 'nein',
        r.mode ?? 'all',
        r.conditions && canonicalJSON(r.conditions),
      ])
    )
  const revisions = new Set<number>()
  table(
    'Aenderungen',
    'Änderungen in der Prüfungsauswahl. Vorher und Nachher enthalten JSON, Beträge mit Schlüssel cents in Cent. Leere Seite bei Anlage oder Löschung.',
    'Revision:0 ZeitpunktUTC Benutzer Bereich ObjektID Vorher Nachher',
    s.log
      .filter((x) => inScope(s, x))
      .flatMap((x) =>
        (x.changes ?? []).flatMap(selected).map((c) => {
          revisions.add(x.revision)
          return [
            x.revision,
            x.at,
            x.by,
            c.area,
            c.id,
            c.before && canonicalJSON(c.before),
            c.after && canonicalJSON(c.after),
          ]
        })
      )
  )
  const imports = fileClosing(s)?.importLog
  const label = (x: unknown) => (typeof x === 'string' ? x : undefined)
  const count = (x: unknown) => (typeof x === 'number' && Number.isSafeInteger(x) ? x : undefined)
  table(
    'Importe',
    'Importprotokoll des verbundenen Abschlusses. Die importierten Quelldateien gesondert aufbewahren. Bei älteren Textimporten kann sich die Prüfsumme auf den dekodierten Text beziehen.',
    'Zeitpunkt Format Dateiname SHA256 Erkannt:0 Uebernommen:0 Uebersprungen:0 Von Bis',
    (Array.isArray(imports) ? imports : [])
      .filter((x) => x && typeof x === 'object')
      .map((x) => [
        label(x.zeit),
        label(x.format),
        label(x.dateiname),
        label(x.dateiHash),
        count(x.anzahlErkannt),
        count(x.anzahlUebernommen),
        count(x.anzahlUebersprungen),
        label(x.datumsbereich?.von),
        label(x.datumsbereich?.bis),
      ])
  )
  const v = settings(s)
  table(
    'Steuerparameter',
    'Zum Exportzeitpunkt im Arbeitsbereich wirksame Einstellungen. Änderungen siehe Aenderungen.',
    'Jahr:0 Profil Kleinunternehmer Besteuerung Turnus Dauerfrist Sondervorauszahlung:EUR Eingerichtet',
    [
      [
        s.year,
        s.profile,
        v.small ? 'ja' : 'nein',
        v.cash ? 'Ist' : 'Soll',
        v.period,
        v.extension ? 'ja' : 'nein',
        v.special,
        v.configured ? 'ja' : 'nein',
      ],
    ]
  )
  table(
    'Meldungen',
    'Erfasste Übermittlungen je Zeitraum. Drittlandsanteil, Berichtigungen und optional die manuell erfasste Kz 83 laut ELSTER-Protokoll. Kein amtlicher Nachweis.',
    'MeldungID Zeitraum StandRevision:0 ErfasstUTC Benutzer Meldedatum:Datum Berichtigung DrittlandNetto:EUR ErfassteKz83:EUR',
    (s.business?.filings ?? []).map((f) => [
      f.id,
      f.period,
      f.revision,
      f.at,
      f.by,
      f.date,
      f.corrected ? 'ja' : 'nein',
      f.drittland,
      f.reported83,
    ])
  )
  table(
    'Voranmeldungen',
    'Zum Meldezeitpunkt aufbereitete Buchhaltungswerte vor Rundung. Für die separat erfasste Kz 83 siehe Meldungen.',
    'MeldungID Zeitraum StandRevision:0 ErfasstUTC Benutzer Meldedatum:Datum Berichtigung Kennzahl Betrag:EUR',
    (s.business?.filings ?? []).flatMap((f) =>
      Object.entries(f.values).map(([k, value]) => [
        f.id,
        f.period,
        f.revision,
        f.at,
        f.by,
        f.date,
        f.corrected ? 'ja' : 'nein',
        k,
        value,
      ])
    )
  )
  table(
    'Ausgleiche',
    'Skonti und Zahlungsdifferenzen, getrennt nach Steuersatz. BuchungID bezeichnet die Schlusszahlung.',
    'RechnungID BuchungID Grund Satz:0 Netto:EUR Steuer:EUR Brutto:EUR',
    s.invoices.flatMap((i) =>
      i.allowance
        ? i.allowance.split.length
          ? i.allowance.split.map((g) => [
              i.id,
              i.paidBy,
              i.allowance!.reason,
              g.rate,
              g.net,
              g.tax,
              g.net + g.tax,
            ])
          : [[i.id, i.paidBy, i.allowance.reason, undefined, undefined, undefined, i.allowance.cents]]
        : []
    )
  )
  table(
    'Ausgleichsbuchungen',
    'Zuordnung der aktiv gebuchten Entgelt- und Steuerberichtigungen zum Rechnungsposten.',
    'RechnungID BuchungID',
    s.invoices.flatMap((i) => (i.allowance?.entries ?? []).map((id) => [i.id, id]))
  )
  table(
    'Geschaeftspartner',
    'Aktuelle Stammdaten der referenzierten Rechnungspartner und Lieferanten. Ausstellungsdaten und Originale gesondert beachten.',
    'KontaktID Name Art Strasse PLZ Ort Land UStIDNr',
    s.contacts
      .filter((c) => contacts.has(c.id))
      .map((c) => [
        c.id,
        c.name,
        c.kind,
        c.address?.street,
        c.address?.zip,
        c.address?.city,
        c.address?.country,
        c.vatId,
      ])
  )
  table(
    'Lagerartikel',
    'Artikel mit Bezug zu Lagerbewegungen und Bestellungen.',
    'ArtikelID Nummer Bezeichnung Beschreibung Einheit',
    s.articles.filter((x) => articles.has(x.id)).map((x) => [x.id, x.sku, x.name, x.text, x.measure])
  )
  table(
    'Bestellungen',
    'Lieferantenbestellungen mit Bestellstatus im Arbeitsbereich.',
    'BestellungID Nummer Datum:Datum KontaktID Lieferant Status Stornogrund Erwartet:Datum',
    orders.map((o) => [o.id, o.number, o.date, o.supplier, o.vendor, o.status, o.cancel, o.expected])
  )
  table(
    'Bestellpositionen',
    'Bestellte und gelieferte Mengen einschließlich Vortrag.',
    'BestellungID ArtikelID Nummer Bezeichnung Einheit Bestellt:3 Vorjahr:3 Geliefert:3 Offen:3 Einzelpreis:EUR',
    orders.flatMap((o) =>
      o.items.map((i) => [
        o.id,
        i.article,
        i.sku,
        i.name,
        i.measure,
        i.units / 1000,
        (i.prior ?? 0) / 1000,
        i.delivered / 1000,
        i.open / 1000,
        i.price,
      ])
    )
  )
  const moves = s.business?.moves ?? []
  table(
    'Lagerbewegungen',
    'Mengen mit Vorzeichen, Inventurzählungen, Begründung und Bezüge.',
    'BewegungID Datum:Datum ArtikelID Menge:3 Gezaehlt:3 Grund BestellungID Auftragsposition',
    moves.map((m) => [
      m.id,
      m.date,
      m.article,
      m.units / 1000,
      m.counted === undefined ? undefined : m.counted / 1000,
      m.reason,
      m.order,
      m.jobItem,
    ])
  )
  table(
    'Inventurverlauf',
    'Ersetzte Zählungen der jeweiligen Lagerbewegung.',
    'BewegungID VorherID Datum:Datum Menge:3 Gezaehlt:3 Grund',
    moves.flatMap((m) =>
      (m.previousCounts ?? []).map((x) => [
        m.id,
        x.id,
        x.date,
        x.units / 1000,
        x.counted / 1000,
        x.reason,
      ])
    )
  )
  return revisions
}
