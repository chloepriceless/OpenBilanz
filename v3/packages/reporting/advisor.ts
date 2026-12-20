import { bookingEvents } from './audit-history.ts'
import { bookingDocuments } from '../documents/links.ts'
import { zipSync, strToU8 } from 'fflate'
import { check, type State } from '../core/schema.ts'
import { balance, missing } from '../accounting/index.ts'
import { journalEntries, period, monthOf, evidence, intact, sourceRow } from '../accounting/seal.ts'
import { datevBatch, type ReceiptOptions } from '../accounting/datev.ts'
import { cell } from './index.ts'

export function selection(s: State, month: number) {
  check(Number.isInteger(month) && month >= 0 && month <= 12, 'Zeitraum prüfen')
  const scope = month ? period(s.year, month) : String(s.year)
  const resolve = bookingDocuments(s)
  const docs = new Map(s.documents.map((d) => [d.id, d.hash]))
  const conflicts: string[] = []
  const entries = journalEntries(s)
    .filter((e) => e.date.startsWith(scope + '-'))
    .map((e) => {
      const { hash, document } = resolve(e)
      if (document && hash && docs.get(document) !== hash) conflicts.push(e.id)
      return document && !e.document ? { ...e, document } : e
    })
  const documents = new Set(entries.flatMap((e) => (e.document ? [e.document] : [])))
  const seals = s.seals.filter((x) => !month || x.month === month)
  return {
    scope,
    entries,
    documents,
    seals,
    conflicts,
    missingCount: entries.filter(
      (e) => missing(e) || (!e.reversalOf && !e.taxOf && !e.document && !!resolve(e).hash)
    ).length,
  }
}
export async function sha256(data: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', data.slice())
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}
const table = (header: string, rows: string[][]) =>
  strToU8('\uFEFF' + [header, ...rows.map((row) => row.map(cell).join(';'))].join('\r\n'))
const euro = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
export async function originalBytes(doc: State['documents'][number]) {
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(doc.base64), (c) => c.charCodeAt(0))
  } catch {
    throw Error('Beleg nicht lesbar · ' + doc.name)
  }
  check(
    bytes.length && (await sha256(bytes)) === doc.hash,
    'Prüfsumme eines Belegs stimmt nicht · ' + doc.name
  )
  return bytes
}
export async function advisorZip(
  s: State,
  month: number,
  options: {
    attachments?: boolean
    datev?: { advisor: string; client: string }
    receipts?: ReceiptOptions
  } = {}
) {
  const { scope, entries, documents, seals, conflicts } = selection(s, month)
  check(!conflicts.length, 'Verknüpfter Beleg widerspricht dem gespeicherten Prüfwert.')
  check(entries.length, 'Keine Buchungen im Zeitraum')
  check(intact(s), 'Journal prüfen · Festschreibung oder Prüfsumme eines Belegs ungültig')
  const files: Record<string, Uint8Array> = {}
  const links = bookingEvents(s)
  const { totals } = balance({ ...s, entries })
  const source = sourceRow(s)
  const number = options.receipts?.receiptNumber
  const position = number && options.receipts?.receiptPosition
  files['Journal.csv'] = table(
    'ID;Datum;Text;Soll;Haben;Betrag EUR;Beleg-ID;Storno von;Steuer von' +
      (number ? ';Belegnummer' : '') +
      (position ? ';Belegposition' : ''),
    entries.map((e) => [
      e.id,
      e.date,
      e.text,
      e.debit,
      e.credit,
      euro(e.cents),
      e.document ?? '',
      e.reversalOf ?? '',
      links(e).partOf ?? '',
      ...(number ? [String(source(e)?.belegnummer ?? '')] : []),
      ...(position ? [String(source(e)?.belegposition ?? '')] : []),
    ])
  )
  files['Konten.csv'] = table(
    'Konto;Soll EUR;Haben EUR',
    Object.entries(totals)
      .sort()
      .map(([nr, v]) => [nr, euro(v.soll), euro(v.haben)])
  )
  const index: string[][] = []
  const docs = new Map(s.documents.map((d) => [d.id, d]))
  for (const id of documents) {
    const doc = docs.get(id)
    check(doc, 'Verknüpfter Beleg fehlt')
    let path = ''
    if (options.attachments) {
      const ext = {
        'application/pdf': 'pdf',
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'application/xml': 'xml',
      }[doc.mime]
      path = 'Belege/' + (index.length + 1) + '.' + ext
      files[path] = await originalBytes(doc)
    }
    index.push([id, doc.hash, path])
  }
  files['Belegindex.csv'] = table('Beleg-ID;SHA-256;Datei', index)
  for (const seal of seals)
    files['Nachweise/' + period(s.year, seal.month) + '.json'] = strToU8(
      JSON.stringify(evidence(s, seal))
    )
  if (options.datev) {
    const lines = new Map<number, number>()
    files['DATEV-Zuordnung.csv'] = table(
      'Stapel;Buchungsnummer im Stapel;Journal-ID;Beleg-ID;Storno von;Steuer von',
      entries.map((e) => {
        const m = monthOf(e.date),
          index = (lines.get(m) ?? 0) + 1
        lines.set(m, index)
        return [
          'EXTF_' + period(s.year, m) + '.csv',
          String(index),
          e.id,
          e.document ?? '',
          e.reversalOf ?? '',
          links(e).partOf ?? '',
        ]
      })
    )
    for (const m of new Set(entries.map((e) => monthOf(e.date))))
      files['EXTF_' + period(s.year, m) + '.csv'] = strToU8(
        datevBatch(s, m, options.datev.advisor, options.datev.client, options.receipts)
      )
  }
  const hashes: Record<string, string> = {}
  for (const [name, data] of Object.entries(files)) hashes[name] = await sha256(data)
  files['Manifest.json'] = strToU8(
    JSON.stringify(
      {
        format: 'OpenBilanz-Kanzlei-1',
        company: s.company,
        period: scope,
        entries: entries.length,
        attachments: !!options.attachments,
        seals: seals.map(({ month, hash }) => ({ month, hash })),
        sha256: hashes,
      },
      null,
      2
    )
  )
  return zipSync(files, { level: 1 })
}
