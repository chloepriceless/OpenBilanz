import { journalStart } from '../accounting/company.ts'
import { strToU8 } from 'fflate'
import { check, type State } from '../core/schema.ts'
import { cell } from './index.ts'

// Derived from the supported layout only. No external resolution or network required.
const definition = `<!-- OpenBilanz: lokales Teilprofil des GDPdU-Beschreibungsstandards -->
<!ELEMENT DataSet (Version,DataSupplier,Media)>
<!ELEMENT DataSupplier (Name,Location,Comment)>
<!ELEMENT Media (Name,Table+)>
<!ELEMENT Table (URL,Name,Description,Validity,UTF8,DecimalSymbol,DigitGroupingSymbol,SkipNumBytes,VariableLength)>
<!ELEMENT Validity (Range,Format)>
<!ELEMENT Range (From,To)>
<!ELEMENT UTF8 EMPTY>
<!ELEMENT VariableLength (ColumnDelimiter,RecordDelimiter,TextEncapsulator,VariablePrimaryKey?,VariableColumn+,ForeignKey*)>
<!ELEMENT VariablePrimaryKey (Name,AlphaNumeric)>
<!ELEMENT ForeignKey (Name,References)>
<!ELEMENT References (#PCDATA)>
<!ELEMENT VariableColumn (Name,(AlphaNumeric|Numeric|Date))>
<!ELEMENT AlphaNumeric EMPTY>
<!ELEMENT Numeric (Accuracy)>
<!ELEMENT Date (Format)>
${'Version Name Location Comment URL Description Format From To DecimalSymbol DigitGroupingSymbol SkipNumBytes ColumnDelimiter RecordDelimiter TextEncapsulator Accuracy'
  .split(' ')
  .map((tag) => '<!ELEMENT ' + tag + ' (#PCDATA)>')
  .join('\n')}`

export const escapeMarkup = (text: string) =>
  text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '�')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

export type Field = string | number | bigint | undefined
// Monetary values enter in cents. Avoid floating point rounding in sums near MAX_SAFE_INTEGER.
function format(value: Field, type: string) {
  if (value === undefined) return ''
  if (typeof value === 'bigint') {
    check(type === '8' && value >= 0n, 'Einzelpreis prüfen')
    const digits = value.toString().padStart(9, '0')
    return digits.slice(0, -8) + ',' + digits.slice(-8)
  }
  if (type === 'EUR') {
    check(typeof value === 'number' && Number.isSafeInteger(value), 'Ungültiger Centbetrag')
    const digits = String(Math.abs(value)).padStart(3, '0')
    return (value < 0 ? '-' : '') + digits.slice(0, -2) + ',' + digits.slice(-2)
  }
  if (typeof value === 'number') {
    check(Number.isFinite(value), 'Ungültige Zahl')
    return String(value).replace('.', ',')
  }
  // One physical record per line, even with multiline names and booking texts.
  return cell(
    (value.startsWith("'") ? "'" + value : value)
      .replaceAll('\\', '\\\\')
      .replaceAll('\r', '\\r')
      .replaceAll('\n', '\\n')
      .replaceAll('\0', '\\0')
  )
}

// Primary keys are the first column of the named tables. Equally named fields
// in other tables refer to them. Emit links only if data exists on both sides.
const targets = new Map([
  ['BuchungID', 'Journal'],
  ['Konto', 'Konten'],
  ['BelegID', 'Belege'],
  ['RechnungID', 'Rechnungen'],
  ['AnlageID', 'Anlagen'],
  ['UmsatzID', 'Bank'],
  ['ArtikelID', 'Lagerartikel'],
  ['BestellungID', 'Bestellungen'],
  ['KontaktID', 'Geschaeftspartner'],
  ['BewegungID', 'Lagerbewegungen'],
  ['MeldungID', 'Meldungen'],
])

const aliases = new Map([
  ['StornoVon', 'BuchungID'],
  ['SteuerVon', 'BuchungID'],
  ['ZugangID', 'BuchungID'],
  ['AfABuchungID', 'BuchungID'],
  ['Soll', 'Konto'],
  ['Haben', 'Konto'],
])

export function dataSet(s: State, files: Record<string, Uint8Array>) {
  const tables: (() => string)[] = []
  const keys = new Map<string, Set<Field>>()
  const references: { field: string; values: Field[] }[] = []
  const counts: Record<string, number> = {}
  function table(name: string, description: string, columns: string, rows: Field[][]) {
    if (!rows.length) return
    const fields = columns.split(' ').map((part) => part.split(':'))
    const header = fields.map(([field]) => field).join(';') + '\r\n'
    const records = rows.map((row) => {
      check(row.length === fields.length, 'Spalten prüfen · ' + name)
      return row.map((field, i) => format(field, fields[i][1])).join(';') + '\r\n'
    })
    files[name + '.csv'] = strToU8(header + records.join(''))
    counts[name] = rows.length
    const links: { field: string; target: string }[] = []
    const schema = fields.map(([field, type], i) => {
      const key = name === 'Journal' || name === 'Anlagen' ? (aliases.get(field) ?? field) : field
      const target =
        key === 'Konto' && name !== 'Konten' && name !== 'Journal' ? undefined : targets.get(key)
      if (target === name && key === field) {
        check(
          i === 0 &&
            rows.every((row) => !!row[0]) &&
            new Set(rows.map((row) => row[0])).size === rows.length,
          'Schlüssel prüfen · ' + name
        )
        keys.set(field, new Set(rows.map((r) => r[0])))
        return '<VariablePrimaryKey><Name>' + field + '</Name><AlphaNumeric/></VariablePrimaryKey>'
      }
      if (target && rows.some((row) => row[i])) {
        links.push({ field, target })
        references.push({ field: key, values: rows.map((row) => row[i]) })
      }
      const tag =
        type === 'Datum'
          ? '<Date><Format>YYYY-MM-DD</Format></Date>'
          : type
            ? '<Numeric><Accuracy>' + (type === 'EUR' ? 2 : type) + '</Accuracy></Numeric>'
            : '<AlphaNumeric/>'
      return '<VariableColumn><Name>' + field + '</Name>' + tag + '</VariableColumn>'
    })
    tables.push(
      () => `<Table>
<URL>${name}.csv</URL><Name>${name}</Name><Description>${escapeMarkup(description)}</Description>
<Validity><Range><From>${escapeMarkup(journalStart(s))}</From><To>${s.year}-12-31</To></Range><Format>YYYY-MM-DD</Format></Validity>
<UTF8/><DecimalSymbol>,</DecimalSymbol><DigitGroupingSymbol>.</DigitGroupingSymbol>
<SkipNumBytes>${strToU8(header).length}</SkipNumBytes>
<VariableLength>
<ColumnDelimiter>;</ColumnDelimiter><RecordDelimiter>&#13;&#10;</RecordDelimiter><TextEncapsulator>"</TextEncapsulator>
${schema.join('\n')}
${links
  .filter(({ target }) => counts[target])
  .map(
    ({ field, target }) =>
      '<ForeignKey><Name>' + field + '</Name><References>' + target + '</References></ForeignKey>'
  )
  .join('\n')}
</VariableLength>
</Table>`
    )
  }
  function finish() {
    check(tables.length, 'Keine Daten im Geschäftsjahr')
    for (const { field, values } of references)
      check(
        values.every((v) => v === undefined || keys.get(field)?.has(v)),
        'Ungültiger Tabellenbezug · ' + field
      )
    files['OpenBilanz.dtd'] = strToU8(definition)
    files['index.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE DataSet SYSTEM "OpenBilanz.dtd">
<DataSet>
<Version>1.0</Version>
<DataSupplier><Name>${escapeMarkup(s.company)}</Name><Location>${escapeMarkup(s.stationery?.address.city ?? '')}</Location><Comment>OpenBilanz · ${s.year}</Comment></DataSupplier>
<Media><Name>OpenBilanz ${s.year}</Name>
${tables.map((t) => t()).join('\n')}
</Media>
</DataSet>`)
    return counts
  }
  return { table, finish }
}
