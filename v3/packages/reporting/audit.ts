import { strToU8, strFromU8, zipSync, unzipSync } from 'fflate'
import { check, type State } from '../core/schema.ts'
import { version } from '../core/version.ts'
import { balance, finder } from '../accounting/index.ts'
import { assetRegister } from '../accounting/assets.ts'
import { evidence, intact, period, sourceRow } from '../accounting/seal.ts'
import { payments, remaining, lineNet, lineUnit, unitEUR } from '../invoices/ledger.ts'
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
const yes = (value: boolean) => (value ? 'ja' : 'nein')

function register(
  s: State,
  a: AuditSelection,
  paths: Map<string, string>,
  copies: Map<string, string>,
  xmlLinks: string[],
  originals: Map<string, string>,
  credits: Map<string, string>
) {
  const names = new Map(a.documents.map((d) => [d.id, d.name]))
  const doc = (id?: string) => (id ? link(paths.get(id)!, names.get(id)!) : '–')
  const journal = a.rows.map(
    ({ e, document, hash, xml }) =>
      `<tr><td>${e.date}</td><td>${esc(e.text)}<br><small>${esc(e.id)}</small></td><td>${(e.cents / 100).toFixed(2).replace('.', ',')}</td><td>${document ? doc(document) : xml ? link((e.credit === '1200' ? credits : originals).get(xml)!, 'Original-XML') : esc(e.proof || (e.reversalOf ? 'Storno' : 'Keine Datei'))}${hash && !document ? '<br>Originaldatei fehlt' : ''}</td></tr>`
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
  fonts?: Uint8Array[]
) {
  check(new Set(s.documents.map((d) => d.id)).size === s.documents.length, 'Doppelte Beleg-ID')
  check(intact(s), 'Journal oder Festschreibung prüfen')
  const a = auditSelection(s, extras)
  check(a.rows.length === s.entries.length, 'Buchung außerhalb des Geschäftsjahres')
  check(!a.broken.length, 'Verknüpfter Beleg fehlt · ' + a.broken.join(', '))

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
  table(
    'Journal',
    'Buchungen einschließlich Stornos. BelegID verweist auf Belege, StornoVon auf BuchungID.',
    'BuchungID Datum:Datum Text Soll Haben Betrag:EUR Festgeschrieben Gesperrt Herkunft BelegID Datei Hinweis StornoVon AltID AltSHA256 AnlageID RechnungID Belegnummer Belegposition Leistungsdatum Rechnungsdatum Rechnungseingang EUNetto SteuerVon Steuersatz',
    a.rows.map(({ e, document, hash, origin, sealed }) => [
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
      e.reversalOf,
      e.legacyId ?? (e.fileRow?.id ? String(e.fileRow.id) : undefined),
      hash,
      e.depreciation,
      e.invoice,
      field(source(e)?.belegnummer),
      field(source(e)?.belegposition),
      field(source(e)?.leistungsdatum),
      field(source(e)?.rechnungsdatum),
      field(source(e)?.rechnungseingang),
      field(source(e)?.euNetto),
      e.taxOf,
      e.split?.rate,
    ])
  )
  table(
    'Konten',
    'Verwendete Konten mit Jahresumsätzen, Saldo Soll minus Haben.',
    'Konto Bezeichnung Soll:EUR Haben:EUR Saldo:EUR',
    Object.entries(totals)
      .sort()
      .map(([nr, v]) => [nr, lookup(nr)?.name, v.soll, v.haben, v.soll - v.haben])
  )
  table(
    'Belege',
    'Unveränderte Originale. Datei ist relativ zum Paketstamm.',
    'BelegID Originalname Format Datei SHA256 Zugeordnet',
    a.documents.map((d) => [d.id, d.name, d.mime, paths.get(d.id), d.hash, yes(a.linked.has(d.id))])
  )
  table(
    'Bank',
    'Nur im Journal zugeordnete Umsätze.',
    'UmsatzID Datum:Datum Text Richtung Betrag:EUR BuchungID',
    s.bank
      .filter((b) => b.entry && entries.has(b.entry))
      .map((b) => [b.id, b.date, b.text, b.incoming ? 'Eingang' : 'Ausgang', b.cents, b.entry])
  )
  table(
    'Anlagen',
    'Anlagenverzeichnis mit Anschaffung und gebuchter Abschreibung.',
    'AnlageID Bezeichnung Konto Anschaffung:Datum Kosten:EUR Monate:0 ZugangID AfABuchungID Abgang:Datum Abgangsgrund',
    assetRegister(s).map((x) => [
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
    ])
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
    'RechnungID Richtung Nummer Partner Beschreibung Datum:Datum Leistung:Datum Faellig:Datum Brutto:EUR VorjahrBezahlt:EUR Offen:EUR Kopie BelegID OriginalXML Stornonummer Stornodatum:Datum Stornogrund StornoXML',
    s.invoices.map((i) => {
      const l = letters.get(i.id)
      return [
        i.id,
        i.direction === 'out' ? 'Ausgang' : 'Eingang',
        i.number,
        i.customer,
        i.description,
        l?.date,
        l?.service,
        i.due,
        i.cents,
        i.priorPaid ?? 0,
        remaining(s, i),
        copies.get(i.id),
        i.receipt,
        originals.get(i.id),
        i.cancelled?.number,
        i.cancelled?.date,
        i.cancelled?.reason,
        credits.get(i.id),
      ]
    })
  )
  table(
    'Positionen',
    'Rechnungspositionen soweit erfasst.',
    'RechnungID Position:0 Artikel Beschreibung Menge:3 Einheit EinzelpreisNetto:4 Netto:EUR Steuersatz:0',
    s.invoices.flatMap((i) => {
      const l = letters.get(i.id)
      return (l ? linesFor(i, l.rate) : (i.lines ?? [])).map((p, k) => [
        i.id,
        k + 1,
        p.sku,
        p.text,
        p.quantity,
        lineUnit(p),
        unitEUR(p),
        lineNet(p),
        p.rate,
      ])
    })
  )
  table(
    'Zahlungen',
    'Verbindung zwischen Rechnungen und Journal einschließlich Teilzahlungen.',
    'RechnungID BuchungID Betrag:EUR',
    s.invoices.flatMap((i) => payments(i).map((id) => [i.id, id, entries.get(id)?.cents]))
  )
  for (const seal of s.seals)
    files['Nachweise/' + period(s.year, seal.month) + '.json'] = strToU8(
      JSON.stringify(evidence(s, seal))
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
    'Revision:0 ZeitpunktUTC Benutzer Aktion Referenz',
    s.log.filter((x) => refs.has(x.ref)).map((x) => [x.revision, x.at, x.by, x.action, x.ref])
  )
  table(
    'Belegverlauf',
    'Dokumentierte Zuordnungen ab Version 3.3, auch nach Monatsabschluss.',
    'Revision:0 ZeitpunktUTC Benutzer BuchungID BelegID SHA256',
    s.log.flatMap((x) =>
      (x.links ?? []).map((l) => [x.revision, x.at, x.by, l.entry, l.document, l.hash])
    )
  )
  const journalRow = (row?: Record<string, unknown>) =>
    row
      ? JSON.stringify(
          Object.fromEntries(
            [
              'id',
              'datum',
              'text',
              'soll',
              'haben',
              'betrag',
              'belegnummer',
              'belegposition',
              'leistungsdatum',
              'rechnungsdatum',
              'rechnungseingang',
              'euNetto',
              'eRechnungHash',
            ]
              .filter((key) => ['string', 'number'].includes(typeof row[key]))
              .map((key) => [key, row[key]])
          )
        )
      : ''
  table(
    'Buchungsverlauf',
    'Änderungen über die Jahresakten und die Buchungs-API im verbundenen Journal. Vorher und Nachher enthalten Buchungsfelder als JSON ohne eingebettete Belege.',
    'Revision:0 ZeitpunktUTC Benutzer Mandant Abschluss Vorher Nachher',
    s.log.flatMap((x) =>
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
  files['Belegverzeichnis.html'] = register(s, a, paths, copies, xmlLinks, originals, credits)
  files['Hinweise.txt'] =
    strToU8(`OpenBilanz ${version} · ${s.company} · Geschäftsjahr ${s.year} · Revision ${s.revision}
Festgeschrieben bedeutet nachgeprüfter V3-Monatsnachweis. Gesperrt bezeichnet die Bearbeitungssperre des Satzes.
Nachweisformat 4 bindet zusätzlich die Ausstellungsdaten von Rechnungen und Stornos.
Nachweisformat 3 umfasst zusätzliche Steuerfelder und die Prüfsumme des Protokolls vor der Festschreibung.
Bei älteren Formaten Steuerdaten und Verlauf zusätzlich abgleichen. Nachweise mit getrennt gesicherten Referenzen vergleichen.
Ein Vortrag oder eine importierte Sperre allein belegt keine V3-Festschreibung. Alte Nachweise separat prüfen.
ZIP vollständig entpacken. Belegverzeichnis.html öffnet die lokalen Beleglinks.
${a.rows.length} Buchungen, ${a.unlocked} ohne Festschreibung, ${a.missing.length} ohne eigene Datei (ohne Stornos).
${a.outgoingXml} Ausgangs-XML inkl. Stornos. ${paths.size} Belegdateien, davon ${paths.size - a.linked.size} ausdrücklich hinzugefügt. ${copies.size} neu erzeugte Rechnungskopien.
${a.income ? 'EÜR-Arbeitsübersicht mit ' + a.income.open + ' ungeklärten Zuordnungen. Keine amtliche Anlage EÜR.' : ''}
Umfang: Daten des Arbeitsbereichs zum Exportzeitpunkt. Enthält nur Tabellen mit Daten.
Keine Entwürfe, privaten Fahrten, unzugeordneten Bankzeilen oder Rohdaten alter Sicherungen.
Das Protokoll ist ein Auszug. Fehlende Originale und weitere angeforderte Unterlagen separat bereitstellen.
Gespeicherte XML-Dateien im Ordner E-Rechnungen · ${originals.size} Rechnungen und ${credits.size} Stornos.
Rechnungen.csv verbindet RechnungID mit OriginalXML und StornoXML. Die Stornonummer bezieht sich auf dieselbe Rechnung.
Die Kopien ersetzen keine übermittelten Originalrechnungen. Bei V2-Belegen kann nur ein Dateihinweis vorliegen.
Prüfungsanforderung, Verfahrensdokumentation und weitere Datenquellen gesondert prüfen.

index.xml beschreibt Tabellen, Feldtypen und Beziehungen im GDPdU-Format mit lokaler Teil-DTD.
CSV: UTF-8 ohne BOM, Semikolon, CRLF, Kopfzeile über SkipNumBytes übersprungen.
Text in doppelten Anführungszeichen. Innere Anführungszeichen verdoppelt.
Backslash verdoppelt, Zeilenumbrüche als \\r und \\n, Nullzeichen als \\0, Formelanfänge mit Apostroph geschützt.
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
