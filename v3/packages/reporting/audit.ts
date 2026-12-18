import legacy from '../fachlogik/index.cjs'
import { bookingEvents, extendedTables, inScope } from './audit-history.ts'
import { strToU8, strFromU8, zipSync, unzipSync } from 'fflate'
import { check, schema, type State } from '../core/schema.ts'
import { version } from '../core/version.ts'
import { journalMonth } from '../accounting/company.ts'
import { gross } from '../accounting/split.ts'
import { balance, finder } from '../accounting/index.ts'
import { annualInvoices, auditAssets } from './audit-year.ts'
import { archivedXml, evidence, intact, period, sourceRow, documentHash } from '../accounting/seal.ts'
import { payments, remaining, lineNet, lineUnit, exactPrice, unitEUR } from '../invoices/ledger.ts'
import { categoryOf, reasonOf } from '../invoices/tax.ts'
import { linesFor } from '../invoices/issue.ts'
import { auditSelection, type AuditSelection } from './audit-selection.ts'
import { dataSet, escapeMarkup as esc } from './gdpdu.ts'
import { originalBytes, sha256 } from './advisor.ts'

type Files = Record<string, Uint8Array>
const fileNo = (i: number) => String(i + 1).padStart(6, '0')
const ext = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/xml': 'xml',
}
const link = (path: string, title: string) => `<a href="${path}">${esc(title)}</a>`
const monetaryField = (value: unknown) =>
  value === undefined || value === null || value === ''
    ? undefined
    : Math.round(legacy.calc.buchungsbetrag(value) * 100)
const yes = (value: boolean) => (value ? 'ja' : 'nein')

function register(
  s: State,
  a: AuditSelection,
  paths: Map<string, string>,
  copies: Map<string, string>,
  xmlLinks: string[],
  originals: Map<string, string>,
  credits: Map<string, string>,
  annualFiles: Map<string, string>
) {
  const names = new Map(a.documents.map((d) => [d.id, d.source?.filename ?? d.name]))
  const doc = (id?: string) => (id ? link(paths.get(id)!, names.get(id)!) : '–')
  const journal = a.rows.map(
    ({ e, document, hash, xml, annualXml, reversal }) =>
      `<tr><td>${e.date}</td><td>${esc(e.text)}<br><small>${esc(e.id)}</small></td><td>${(e.cents / 100).toFixed(2).replace('.', ',')}</td><td>${document ? doc(document) : annualXml ? link(annualFiles.get(annualXml)!, 'Jahresakte · UBL') : xml ? link((e.credit === '1200' ? credits : originals).get(xml)!, 'Original-XML') : esc(e.proof || (reversal ? 'Storno' : 'Keine Datei'))}${hash && !document ? '<br>Originaldatei fehlt' : ''}</td></tr>`
  )
  return strToU8(`<!doctype html><html lang="de"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Belegverzeichnis ${s.year}</title>
<style>body{font:16px/1.5 system-ui;color:#172e43;max-width:70rem;margin:auto;padding:2rem}table{border-collapse:collapse;width:100%}td,th{padding:.65rem;border-bottom:1px solid #d5e0e3;text-align:left}td,li{overflow-wrap:anywhere}th{background:#e8f4ef}a{color:#00695c}small{color:#556879}td:first-child{white-space:nowrap}</style>
<h1>${esc(s.company)} · ${s.year}</h1>
<p>${a.rows.length} Buchungen · ${a.documents.length} Belegdateien · ${a.outgoingXml} Ausgangs-XML inkl. Stornos · ${copies.size} Rechnungskopien</p>
<p>${a.missing.length} Buchungen ohne eigene Belegdatei (ohne Stornos) · ${a.unlocked} nicht festgeschrieben. ${link('Hinweise.txt', 'Hinweise zum Umfang')}</p>
<h2>Buchungen</h2><table><thead><tr><th>Datum</th><th>Buchung und ID</th><th>EUR</th><th>Original oder Hinweis</th></tr></thead><tbody>${journal.join('\n')}</tbody></table>
<h2>Eingangsrechnungen mit Original</h2><ul>${s.invoices
    .filter((i) => i.receipt)
    .map(
      (i) =>
        '<li>' +
        esc(i.customer) +
        ' · ' +
        esc(i.number || i.description) +
        ' · ' +
        doc(i.receipt) +
        '</li>'
    )
    .join('')}</ul>
<h2>Alle Originaldateien</h2><ul>${a.documents.map((d) => '<li>' + doc(d.id) + ' · ' + esc(d.id) + (a.linked.has(d.id) ? '' : ' · ohne Zuordnung') + '</li>').join('')}</ul>
<h2>Ausgestellte E-Rechnungen und Stornos · gespeicherte XML</h2><ul>${xmlLinks.join('')}</ul>
<h2>Ausgestellte Rechnungen · neu erzeugte PDF-Kopien</h2><ul>${s.letters.map((l) => '<li>' + link(copies.get(l.invoice)!, l.number + ' · ' + l.date + ' · ' + l.recipient) + '</li>').join('')}</ul></html>`)
}

async function invoiceCopies(s: State, files: Files, fonts?: Uint8Array[]) {
  const copies = new Map<string, string>()
  if (!s.letters.length) return copies
  const { makePDF, loadFonts } = await import('../invoices/pdf.ts')
  const typefaces = fonts ?? (await loadFonts())
  const invoices = new Map(s.invoices.map((i) => [i.id, i]))
  for (const [index, l] of s.letters.entries()) {
    const item = invoices.get(l.invoice)
    check(item && !copies.has(l.invoice), 'Ausgestellte Rechnung prüfen · ' + l.number)
    const path = 'Rechnungskopien/' + fileNo(index) + '.pdf'
    files[path] = await makePDF(item, l, typefaces)
    copies.set(item.id, path)
  }
  return copies
}

export async function auditZip(
  s: State,
  extras: ReadonlySet<string> = new Set(),
  fonts?: Uint8Array[],
  options: { rules?: boolean } = {}
) {
  check(new Set(s.documents.map((d) => d.id)).size === s.documents.length, 'Doppelte Beleg-ID')
  const a = auditSelection(s, extras)
  check(a.rows.length === s.entries.length, 'Buchung außerhalb des Geschäftsjahres')
  check(!a.broken.length, 'Verknüpfter Beleg fehlt · ' + a.broken.join(', '))

  check(!a.conflicts.length, 'Verknüpfter Beleg weicht vom gespeicherten Prüfwert ab. Original prüfen.')
  check(intact(s), 'Journal oder Festschreibung prüfen')
  check(schema.safeParse(s).success, 'Prüfsumme, Daten und Verknüpfungen des Prüfungsbestands prüfen.')
  const files: Files = {}
  const { table, finish } = dataSet(s, files)
  const paths = new Map<string, string>()
  const hashes: Record<string, string> = {}
  for (const [i, d] of a.documents.entries()) {
    const path = 'Belege/' + fileNo(i) + '.' + ext[d.mime]
    files[path] = await originalBytes(d)
    hashes[path] = d.hash
    paths.set(d.id, path)
  }
  const copies = await invoiceCopies(s, files, fonts)
  const source = sourceRow(s)
  const xmlLinks: string[] = []
  const letters = new Map(s.letters.map((l) => [l.invoice, l]))
  const originals = new Map<string, string>()
  const credits = new Map<string, string>()
  for (const [index, i] of s.invoices.entries()) {
    const store = (xml: string, prefix: string, number: string) => {
      const path = 'E-Rechnungen/' + prefix + '-' + fileNo(index) + '.xml'
      files[path] = strToU8(xml)
      xmlLinks.push('<li>' + link(path, prefix + ' ' + number) + '</li>')
      return path
    }
    const l = letters.get(i.id)
    if (l?.einvoice) originals.set(i.id, store(l.einvoice, 'Rechnung', l.number))
    if (i.cancelled?.einvoice)
      credits.set(i.id, store(i.cancelled.einvoice, 'Storno', i.cancelled.number))
  }
  const field = (x: unknown) => (typeof x === 'string' || typeof x === 'number' ? x : undefined)
  const lookup = finder(s)
  const entries = new Map(s.entries.map((e) => [e.id, e]))
  const { totals } = balance(s)
  const invoiceItems = new Map(s.invoices.map((i) => [i.id, i]))
  const taxAccounts = new Map([
    ['3806', 19],
    ['3801', 7],
    ['1406', 19],
    ['1401', 7],
  ])
  const metadata = bookingEvents(s)
  const annual = annualInvoices(s)
  const annualFiles = new Map<string, string>()
  const variants: [string, string, string, string, string][] = []
  for (const [id, r] of annual.byID) {
    const archived = archivedXml(r)
    if (!archived) continue
    for (const syntax of ['ubl', 'cii'] as const) {
      const ext = syntax.toUpperCase()
      const number = String(r.nummer)
      const path =
        'E-Rechnungen/Jahresakte-' + fileNo(Math.floor(variants.length / 2)) + '-' + ext + '.xml'
      files[path] = strToU8(archived[syntax])
      variants.push([id, number, ext, path, syntax === 'ubl' ? archived.ublSHA256 : archived.ciiSHA256])
      xmlLinks.push('<li>' + link(path, 'Jahresakte · ' + number + ' · ' + ext) + '</li>')
      if (syntax === 'ubl') annualFiles.set(number, path)
    }
  }
  table(
    'Rechnungsdateien',
    'Bei der Ausstellung in der Jahresakte gespeicherte Ausgabevarianten. Tatsächlich gewählten Versandweg und Datei separat nachweisen.',
    'RechnungID Nummer Syntax Datei SHA256',
    variants
  )
  const assets = auditAssets(s)
  const sealByMonth = new Map(s.seals.map((x) => [x.month, x]))
  const bankByEntry = new Map(s.bank.filter((b) => b.entry).map((b) => [b.entry, b.id]))
  const bankDetails = new Map(
    s.log.flatMap((x) =>
      (x.changes ?? [])
        .filter((c) => c.area === 'Bank' && !c.before && c.after)
        .map((c) => [c.id, x] as const)
    )
  )
  table(
    'Journal',
    'Buchungen einschließlich Stornos. BelegID verweist auf Belege, StornoVon auf BuchungID.',
    'BuchungID Datum:Datum Text Soll Haben Betrag:EUR Festgeschrieben Gesperrt Herkunft BelegID Datei Hinweis StornoVon AltID AltSHA256 AnlageID RechnungID Belegnummer Belegposition Leistungsdatum Rechnungsdatum Rechnungseingang EUNetto:EUR SteuerVon Steuersatz VorgangID ErfasstUTC ErfasstVon Erfassungsrevision:0 GebuchtUTC GebuchtVon Buchungsrevision:0 Buchungsperiode FestgeschriebenUTC UmsatzID Steuerbetrag:EUR Steuerkonto UStIDNr AfAQuelle Belegdatum Belegreferenz BelegnummerRechnung SteuernummerAussteller UStIDAussteller Waehrung',
    a.rows.map(({ e, document, hash, origin, sealed, reversal }) => {
      const row = source(e)
      const annualID = annual.forRow(row)
      const invoiceID = e.invoice ?? annualID
      const letter = invoiceID ? letters.get(invoiceID) : undefined
      const original = annualID ? annual.byID.get(annualID) : undefined
      const documentData =
        invoiceID && e.credit === '1200' ? invoiceItems.get(invoiceID)?.cancelled : letter
      const date = documentData?.date ?? field(original?.datum) ?? field(row?.rechnungsdatum)
      const service =
        letter?.service ??
        field(original?.leistungszeitraumBis || original?.leistungsdatum) ??
        field(row?.leistungsdatum)
      const taxAccount =
        taxAccounts.has(e.debit) !== taxAccounts.has(e.credit)
          ? taxAccounts.has(e.debit)
            ? e.debit
            : e.credit
          : undefined
      const invoiceRate = invoiceID
        ? annual.rates.get(invoiceID)?.get(e.debit === '1200' ? e.credit : e.debit)
        : undefined
      const issuer = original?.ausstellerSnapshot as Record<string, unknown> | undefined
      const recipient = original?.kundeSnapshot as Record<string, unknown> | undefined
      const { posted, draft, group, rate, partOf } = metadata(e)
      const captured = draft ?? posted
      const taxPart = e.taxOf || (reversal && entries.get(reversal)?.taxOf)
      const tax = monetaryField(row?.steuerbetrag)
      return [
        e.id,
        e.date,
        e.text,
        e.debit,
        e.credit,
        e.cents,
        yes(sealed),
        yes(e.locked),
        origin,
        document,
        document && paths.get(document),
        e.proof,
        reversal,
        e.legacyId ?? (e.fileRow?.id ? String(e.fileRow.id) : undefined),
        hash,
        e.depreciation ?? assets.byEntry.get(e.id),
        invoiceID,
        field(source(e)?.belegnummer),
        field(source(e)?.belegposition),
        service,
        date,
        field(source(e)?.rechnungseingang),
        monetaryField(row?.euNetto),
        partOf,
        rate ??
          field(row?.steuersatz) ??
          invoiceRate ??
          (taxAccount ? taxAccounts.get(taxAccount) : undefined),
        annualID ? 'Rechnung-' + annualID : group,
        captured?.at,
        captured?.by,
        captured?.revision,
        posted?.at,
        posted?.by,
        posted?.revision,
        e.date.slice(0, 7),
        sealByMonth.get(Number(e.date.slice(5, 7)))?.at,
        bankByEntry.get(e.id),
        taxPart || taxAccount ? e.cents : tax,
        taxAccount,
        field(row?.ustIdNr) ?? letter?.buyerVat ?? field(recipient?.ustId),
        field(row?.afaQuelle),
        e.receiptDate ?? field(row?.belegdatum) ?? date,
        e.receiptReference ?? field(row?.belegreferenz),
        documentData?.number ?? field(original?.nummer),
        letter?.stationery.tax ?? field(issuer?.stNr),
        letter?.stationery.vatId ?? field(issuer?.ustId),
        'EUR',
      ]
    })
  )
  table(
    'Konten',
    'Verwendete Konten mit Jahresumsätzen, Saldo Soll minus Haben.',
    'Konto Bezeichnung Soll:EUR Haben:EUR Saldo:EUR Kontoart Kontotyp Position Kategorie',
    Object.entries(totals)
      .sort()
      .map(([nr, v]) => {
        const account = lookup(nr)
        const side = account?.seite
        const type =
          side === 'ERTRAG' || side === 'AUFWAND'
            ? 'GuV'
            : side === 'EBK'
              ? 'Eröffnung'
              : side
                ? 'Bilanz'
                : undefined
        return [
          nr,
          account?.name,
          v.soll,
          v.haben,
          v.soll - v.haben,
          side,
          type,
          account?.pos,
          account?.kat,
        ]
      })
  )
  table(
    'Belege',
    'Unveränderte Originale. Datei ist relativ zum Paketstamm.',
    'BelegID Originalname Format Datei SHA256 Zugeordnet Ablagename Textfassungen:0',
    a.documents.map((d) => [
      d.id,
      d.source?.filename ?? d.name,
      d.mime,
      paths.get(d.id),
      d.hash,
      yes(a.linked.has(d.id)),
      d.name,
      d.verifiedTexts?.length ?? 0,
    ])
  )
  table(
    'Belegtexte',
    'Vom Benutzer bestätigte Volltexte als UTF-8, fortlaufend je Beleg. Das Original bleibt unverändert.',
    'BelegID Fassung:0 Revision:0 BestaetigtUTC Benutzer Datei SHA256',
    a.documents.flatMap((d, i) =>
      (d.verifiedTexts ?? []).map((v, n) => {
        const event = s.log[v.revision - 1]
        const path = 'Belegtexte/' + fileNo(i) + '-' + (n + 1) + '.txt'
        files[path] = strToU8(v.text)
        return [d.id, n + 1, v.revision, event.at, event.by, path, v.hash]
      })
    )
  )
  table(
    'Bank',
    'Nur im Journal zugeordnete Umsätze.',
    'UmsatzID Datum:Datum Text Richtung Betrag:EUR BuchungID Quellreferenz ImportUTC Benutzer',
    s.bank
      .filter((b) => b.entry && entries.has(b.entry))
      .map((b) => [
        b.id,
        b.date,
        b.text,
        b.incoming ? 'Eingang' : 'Ausgang',
        b.cents,
        b.entry,
        b.sourceId,
        bankDetails.get(b.id)?.at,
        bankDetails.get(b.id)?.by,
      ])
  )
  table(
    'Anlagen',
    'Anlagenverzeichnis mit Anschaffung und gebuchter Abschreibung.',
    'AnlageID Bezeichnung Konto Anschaffung:Datum Kosten:EUR Monate:0 ZugangID AfABuchungID Abgang:Datum Abgangsgrund Herkunft QuellID Methode Erloes:EUR Teilwertdatum:Datum Teilwert:EUR',
    assets.register
  )
  table(
    'Fahrten',
    'Geschäftliche Fahrten einschließlich Stornierungen.',
    'FahrtID Datum:Datum Fahrzeug Fahrer Von Nach Zweck StartKm:0 EndeKm:0 Satz:EUR Hotel:EUR Parken:EUR Sonstiges:EUR Kosten:EUR Stornogrund BelegID',
    a.drives.map((d) => [
      d.id,
      d.date,
      d.vehicle,
      d.driver,
      d.from,
      d.to,
      d.reason,
      d.start,
      d.end,
      d.rate,
      d.hotel,
      d.parking,
      d.other,
      d.cost,
      d.cancel,
      d.document,
    ])
  )
  if (a.income) {
    table(
      'EUER',
      'EÜR-Arbeitsübersicht mit signiertem Zahlungsbetrag, einschließlich ungeklärter Fälle.',
      'BuchungID Datum:Datum Gegenkonto Zuordnung Herkunft Betrag:EUR',
      a.income.rows.map((r) => [
        r.e.id,
        r.e.date,
        r.other,
        r.kind,
        r.selected ? 'manuell' : 'automatisch',
        r.value,
      ])
    )
    table(
      'EUERSummen',
      'EÜR-Arbeitsstand. Ungeklärte und neutrale Zeilen sind nicht eingerechnet.',
      'Einnahmen:EUR Ausgaben:EUR Ergebnis:EUR Ungeklaert:0',
      [[a.income.income, a.income.expenses, a.income.net, a.income.open]]
    )
  }

  table(
    'Rechnungen',
    'Rechnungsposten im Arbeitsbereich einschließlich offener Vorträge. Kopie ist ein neu erzeugtes PDF.',
    'RechnungID Richtung Nummer Partner Beschreibung Datum:Datum Leistung:Datum Faellig:Datum Brutto:EUR VorjahrBezahlt:EUR Offen:EUR Kopie BelegID OriginalXML Stornonummer Stornodatum:Datum Stornogrund StornoXML KontaktID Belegart StornoVonNummer Status Herkunft VersandUTC Quellbuchung LeistungVon:Datum',
    [
      ...s.invoices.map((i) => {
        const l = letters.get(i.id)
        const original = annual.byID.get(i.id)
        return [
          i.id,
          i.direction === 'out' ? 'Ausgang' : 'Eingang',
          i.number,
          i.customer,
          i.description,
          l?.date ?? annual.day(original?.datum),
          l?.service ?? annual.day(original?.leistungszeitraumBis || original?.leistungsdatum),
          i.due,
          i.cents,
          i.cancelled ? 0 : (i.priorPaid ?? 0),
          remaining(s, i),
          copies.get(i.id),
          i.receipt,
          originals.get(i.id),
          i.cancelled?.number,
          i.cancelled?.date,
          i.cancelled?.reason,
          credits.get(i.id),
          i.contactId,
          'Rechnung',
          undefined,
          i.cancelled ? 'Storniert' : annual.text(original?.status),
          original ? 'Jahresakte' : i.legacy ? 'Vortrag' : 'Journal',
          annual.text(original?.versandAm),
          annual.text(original?.buchungId),
          annual.day(original?.leistungszeitraumVon),
        ]
      }),
      ...annual.invoices,
    ]
  )
  table(
    'Positionen',
    'Rechnungspositionen soweit erfasst.',
    'RechnungID Position:0 Artikel Beschreibung Menge:4 Einheit EinzelpreisNetto:8 Netto:EUR Steuersatz:2 RabattBasispunkte:0 UStKategorie Befreiungsgrund Minuten:0 Arbeitstag:Datum',
    [
      ...s.invoices.flatMap((i) => {
        if (annual.byID.has(i.id)) return []
        const l = letters.get(i.id)
        return (l ? linesFor(i, l.rate, l) : (i.lines ?? [])).map((p, k) => [
          i.id,
          k + 1,
          p.sku,
          p.text,
          p.minutes === undefined ? p.quantity : Math.round((p.minutes * 10000) / 60) / 10000,
          lineUnit(p),
          p.discount?.exact ? exactPrice(p.discount) : unitEUR(p),
          lineNet(p),
          p.rate,
          p.discount?.bps,
          l ? categoryOf(p, l.small) : p.category,
          l ? reasonOf(p, l.small, l.euService) : p.exemption,
          p.minutes,
          p.workedOn,
        ])
      }),
      ...annual.positions,
    ]
  )
  table(
    'Zahlungen',
    'Tatsächliche Zahlung einschließlich Steuer und Teilzahlungen. BuchungID benennt bei Aufteilung die Grundbuchung.',
    'RechnungID BuchungID Betrag:EUR',
    s.invoices.flatMap((i) => payments(i).map((id) => [i.id, id, gross(entries.get(id)!)]))
  )
  for (const seal of s.seals)
    files['Nachweise/' + period(s.year, seal.month) + '.json'] = strToU8(
      JSON.stringify(evidence(s, seal))
    )
  const months = new Map<number, number>()
  for (const { e } of a.rows) {
    const m = Number(e.date.slice(5, 7))
    months.set(m, (months.get(m) ?? 0) + 1)
  }
  table(
    'Monatsstatus',
    'Sperre des gesamten Monats zum Exportzeitpunkt. Gesperrt im Journal beschreibt nur die Einzelzeile.',
    'Monat Buchungen:0 VorlaeufigGesperrt Festgeschrieben',
    Array.from({ length: 12 }, (_, i) => i + 1)
      .filter((m) => journalMonth(s, m) || s.closed.includes(m) || months.has(m))
      .map((m) => [
        period(s.year, m),
        months.get(m) ?? 0,
        yes(s.closed.includes(m) && !sealByMonth.has(m)),
        yes(sealByMonth.has(m)),
      ])
  )
  table(
    'Festschreibungen',
    'Monatsnachweise und Verkettung. SHA256 bezieht sich auf die JSON-Datei.',
    'Monat ZeitpunktUTC Benutzer Revision:0 SHA256 Vorgaenger Datei Format:0',
    s.seals.map((x) => [
      period(s.year, x.month),
      x.at,
      x.by,
      x.revision,
      x.hash,
      x.previous,
      'Nachweise/' + period(s.year, x.month) + '.json',
      x.format ?? 1,
    ])
  )
  const revisions = extendedTables(s, a, table, options.rules)
  const refs = new Set([
    ...entries.keys(),
    ...paths.keys(),
    ...letters.keys(),
    ...s.invoices.map((i) => i.id),
    ...s.seals.map((x) => x.id),
    ...s.assets.map((x) => x.id),
    ...a.drives.map((x) => x.id),
  ])
  table(
    'Protokoll',
    'Protokollauszug mit direkt zuordenbaren Referenzen.',
    'Revision:0 ZeitpunktUTC Benutzer Aktion Referenz Rolle Zugangskennung',
    s.log
      .filter((x) => inScope(s, x))
      .filter(
        (x) =>
          refs.has(x.ref) ||
          x.journal?.some((j) => j.connected && j.closing === s.yearFiles?.connected) ||
          x.links?.some((l) => paths.has(l.document)) ||
          x.prepared?.some((id) => entries.has(id)) ||
          revisions.has(x.revision) ||
          x.action.startsWith('Monat gesperrt ') ||
          x.action.startsWith('Monat geöffnet ')
      )
      .map((x) => [x.revision, x.at, x.by, x.action, x.ref, x.role, x.accessId])
  )
  table(
    'Belegverlauf',
    'Dokumentierte Zuordnungen ab Version 3.3, auch nach Monatsabschluss.',
    'Revision:0 ZeitpunktUTC Benutzer BuchungID BelegID SHA256',
    s.log.flatMap((x) =>
      (x.links ?? []).map((l) => [x.revision, x.at, x.by, l.entry, l.document, l.hash])
    )
  )
  const journalRow = (row?: Record<string, unknown>) => {
    if (!row) return ''
    const keys = [
      'id',
      'datum',
      'text',
      'soll',
      'haben',
      'betrag',
      'belegnummer',
      'belegposition',
      'belegdatum',
      'belegreferenz',
      'leistungsdatum',
      'rechnungsdatum',
      'rechnungseingang',
      'euNetto',
      'eRechnungHash',
      'stornoVon',
      'storniert',
      'fest',
      'festAm',
      'afaQuelle',
      'steuerbetrag',
      'steuersatz',
      'ustIdNr',
      'hash',
      'ketteNr',
      'ketteVersion',
    ]
    const data = Object.fromEntries(
      keys
        .filter((key) => ['string', 'number', 'boolean'].includes(typeof row[key]))
        .map((key) => [key, row[key]])
    )
    const attachment = row.beleg as Record<string, unknown> | undefined
    return JSON.stringify({
      ...data,
      belegSHA256: documentHash(row),
      belegname: field(attachment?.name),
    })
  }
  table(
    'Buchungsverlauf',
    'Änderungen über die Jahresakten und die Buchungs-API im verbundenen Journal. Vorher und Nachher enthalten Buchungsfelder als JSON ohne eingebettete Belege.',
    'Revision:0 ZeitpunktUTC Benutzer Mandant Abschluss Vorher Nachher',
    s.log
      .filter((x) => inScope(s, x))
      .flatMap((x) =>
        (x.journal ?? [])
          .filter((j) => j.connected && j.closing === s.yearFiles?.connected)
          .map((j) => [
            x.revision,
            x.at,
            x.by,
            j.mandant,
            j.closing,
            journalRow(j.before),
            journalRow(j.after),
          ])
      )
  )
  const counts = finish()
  files['Belegverzeichnis.html'] = register(
    s,
    a,
    paths,
    copies,
    xmlLinks,
    originals,
    credits,
    annualFiles
  )
  files['Hinweise.txt'] =
    strToU8(`OpenBilanz ${version} · ${s.company} · Geschäftsjahr ${s.year} · Revision ${s.revision}
Festgeschrieben bedeutet nachgeprüfter V3-Monatsnachweis. Gesperrt bezeichnet die Bearbeitungssperre des Satzes. Monatsstatus.csv unterscheidet vorläufige Sperren und endgültige Festschreibungen.
Nachweisformat 5 bindet zusätzlich die Bankumsätze, ihre Buchungsbezüge und die zugehörigen Ausstellungsdaten der Jahresakte.
Nachweisformat 4 bindet zusätzlich die Ausstellungsdaten von Rechnungen und Stornos.
Nachweisformat 3 umfasst zusätzliche Steuerfelder und die Prüfsumme des Protokolls vor der Festschreibung.
Bei älteren Formaten Steuerdaten und Verlauf zusätzlich abgleichen. Nachweise mit getrennt gesicherten Referenzen vergleichen.
Ein Vortrag oder eine importierte Sperre allein belegt keine V3-Festschreibung. Alte Nachweise separat prüfen.
ZIP vollständig entpacken. Belegverzeichnis.html öffnet die lokalen Beleglinks.
${a.rows.length} Buchungen, ${a.unlocked} ohne Festschreibung, ${a.missing.length} ohne eigene Datei (ohne Stornos).
${a.outgoingXml} Ausgangs-XML inkl. Stornos. ${paths.size} Belegdateien, davon ${paths.size - a.linked.size} ausdrücklich hinzugefügt. ${copies.size} neu erzeugte Rechnungskopien.
${a.income ? 'EÜR-Arbeitsübersicht mit ' + a.income.open + ' ungeklärten Zuordnungen. Keine amtliche Anlage EÜR.' : ''}
Das Paket zeigt die gewählte Firma und das Geschäftsjahr zum Exportzeitpunkt. Nur Tabellen mit Daten sind enthalten.
Außerhalb der Auswahl · Unzugeordnete Bankumsätze ${a.unmatchedBank} · Entwürfe ${a.drafts} · Weitere Belegdateien ${s.documents.length - a.documents.length}
Private Fahrten, die vollständige Verfahrensdokumentation, unbestätigte Suchtexte und Rohdaten alter Sicherungen sind nicht enthalten. Weitere angeforderte Daten aus den Originalsystemen ergänzen.
${options.rules ? 'Kontierungsregeln und ihr verfügbarer Änderungsverlauf sind enthalten. Sie dokumentieren Vorschläge, die endgültige Kontierung steht im Journal.' : 'Kontierungsregeln und deren Verlauf wurden nicht ausgewählt.'}
Das Protokoll ist ein Auszug. Aenderungen.csv enthält die zugehörigen Feldstände ab Einführung des Änderungsnachweises.
Belege.csv verwendet den überlieferten Quelldateinamen, sonst den gespeicherten Ablagenamen. Belegtexte.csv enthält alle ausdrücklich bestätigten Fassungen der ausgewählten Originale.
Im Journal bezeichnet Datum den Buchungstag, ErfasstUTC den Entwurf oder die erste protokollierte Erfassung und GebuchtUTC die Übernahme. Bei Importen gilt der Zeitpunkt der Übernahme in diesen Arbeitsbereich. Leer bedeutet unbekannt.
VorgangID verbindet Teilbuchungen. BuchungID ist der eindeutige Journalschlüssel. Belegdatum und BelegnummerRechnung stammen aus der hinterlegten Quelle, leere Werte aus dem Original ergänzen. Bei den Steuerkonten 1401, 1406, 3801 und 3806 wird der Kontensatz ergänzend ausgewiesen. SteuerVon verweist auf die Grundbuchung. Bei getrennten Bankbuchungen steht der Steuerbetrag in der Steuerzeile. Zahlungen.csv enthält den vollen Zahlbetrag einschließlich Steuer.
Bei minutengenau abgerechneten Positionen gilt für den Nettobetrag der Stundenpreis mal Minuten geteilt durch 60. Menge zeigt die auf vier Nachkommastellen gerundeten Stunden.
Die Anlagen enthalten auch Bestände aus der verbundenen Jahresakte. QuellID und AfAQuelle ermöglichen den Abgleich. Eindeutige Zugänge tragen den Buchungsschlüssel.
Ausgangsrechnungen der Jahresakte werden über die ursprüngliche Buchungsgruppe zugeordnet. Belegart Storno kehrt den ausgewiesenen positiven Betrag um. StornoVonNummer bezeichnet die ursprüngliche Rechnung. Leere Zahlungsfelder bedeuten unbekannt.
Die Einstellungen sind der aktuelle Stand. Voranmeldungen sind eigene Vermerke und keine amtlichen Bestätigungen.
Fehlende Originale und weitere angeforderte Unterlagen separat bereitstellen.
Gespeicherte XML-Dateien im Ordner E-Rechnungen · ${originals.size} Rechnungen, ${credits.size} Stornos und ${variants.length} Varianten aus Jahresakten.
Rechnungsdateien.csv bezeichnet gespeicherte UBL- und CII-Ausgaben der Jahresakte. Jeweils dieselbe Rechnung, kein weiterer Umsatz. Tatsächliche Versanddatei, Hybrid-PDF und Versandnachweis gesondert bereithalten.
Rechnungen.csv verbindet RechnungID mit OriginalXML und StornoXML. Die Stornonummer bezieht sich auf dieselbe Rechnung.
Die Kopien ersetzen keine übermittelten Originalrechnungen. Bei V2-Belegen kann nur ein Dateihinweis vorliegen.
Prüfungsanforderung, Verfahrensdokumentation und weitere Datenquellen gesondert prüfen.

index.xml beschreibt Tabellen, Feldtypen und Beziehungen im GDPdU-Format mit lokaler Teil-DTD.
CSV: UTF-8 ohne BOM, Semikolon, CRLF, Kopfzeile über SkipNumBytes übersprungen.
Text in doppelten Anführungszeichen. Innere Anführungszeichen verdoppelt.
Backslash verdoppelt, Zeilenumbrüche als \\r und \\n, Nullzeichen als \\0, Formelanfänge und führende Apostrophe mit einem zusätzlichen Apostroph geschützt.
Beträge in EUR mit Dezimalkomma. Datumsformat JJJJ-MM-TT.
Manifest.json enthält SHA-256 aller übrigen Dateien. Keine digitale Signatur.
`)
  for (const [path, bytes] of Object.entries(files))
    if (!hashes[path]) hashes[path] = await sha256(bytes)
  files['Manifest.json'] = strToU8(
    JSON.stringify(
      {
        format: 'OpenBilanz-Pruefung-1',
        version,
        company: s.company,
        year: s.year,
        profile: s.profile,
        revision: s.revision,
        created: new Date().toISOString(),
        counts,
        sha256: hashes,
      },
      null,
      2
    )
  )
  const archive = zipSync(files, { level: 1 })
  const unpacked = unzipSync(archive)
  const manifest = JSON.parse(strFromU8(unpacked['Manifest.json']))
  check(
    (manifest.counts.Journal ?? 0) === s.entries.length &&
      Object.keys(unpacked).length === Object.keys(files).length,
    'Prüfpaket unvollständig.'
  )
  for (const name of Object.keys(hashes))
    check(
      unpacked[name] &&
        (await sha256(unpacked[name])) === hashes[name] &&
        manifest.sha256[name] === hashes[name],
      'Prüfsumme im Archiv weicht ab.'
    )
  return archive
}
