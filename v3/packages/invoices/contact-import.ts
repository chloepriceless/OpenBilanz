import { parse } from 'csv-parse/browser/esm/sync'
import { check, contact, type State } from '../core/schema.ts'
import { discountRate } from './pricing.ts'
export const fieldNames = {
  name: 'Name oder Firma',
  first: 'Vorname',
  last: 'Nachname',
  kind: 'Kontaktart',
  email: 'E-Mail',
  phone: 'Telefon',
  street: 'Straße',
  nr: 'Hausnummer',
  zip: 'PLZ',
  city: 'Ort',
  discount: 'Rabatt (%)',
  labor: 'Rabatt auf Arbeit',
  notes: 'Notiz',
}
type Field = keyof typeof fieldNames
const aliases: Record<Field, string[]> = {
  name: [
    'name',
    'firma',
    'organisation',
    'unternehmen',
    'firmenname',
    'kontaktname',
    'company',
    'companyname',
    'businessname',
    'nameoderfirma',
    'organisationname',
  ],
  first: ['vorname', 'firstname', 'givenname'],
  last: ['nachname', 'lastname', 'familyname', 'surname'],
  kind: [
    'typ',
    'kontaktart',
    'kontaktkategorie',
    'art',
    'kategorie',
    'category',
    'type',
    'contacttype',
  ],
  email: ['email', 'emailadresse', 'mail', 'emailaddress', 'emailgeschaeftlich'],
  phone: ['telefon', 'telefonnummer', 'phone', 'phonenumber', 'tel', 'mobil', 'mobile'],
  street: [
    'strasse',
    'street',
    'adresse',
    'streetaddress',
    'address',
    'strasseundhausnummer',
    'strassehausnummer',
  ],
  nr: ['hausnummer', 'housenumber', 'hausnr', 'hnr'],
  zip: ['plz', 'postleitzahl', 'zip', 'postalcode', 'zipcode', 'postcode'],
  city: ['ort', 'stadt', 'city', 'town'],
  discount: ['rabatt', 'kundenrabatt', 'discount'],
  labor: ['rabattaufarbeit', 'arbeitsrabatt'],
  notes: ['notiz', 'notizen', 'bemerkung', 'notes', 'note'],
}
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replaceAll('ß', 'ss')
    .replaceAll('ä', 'ae')
    .replace(/[^a-z0-9]/g, '')
export const fields = Object.keys(fieldNames) as Field[]
export const template = '\ufeff' + fields.map((k) => fieldNames[k]).join(';') + '\r\n'
export function readContacts(text: string) {
  const header = text
    .replace(/^\ufeff/, '')
    .trimStart()
    .split(/\r?\n/, 1)[0]
  const delimiter = [';', ',', '\t'].sort((a, b) => header.split(b).length - header.split(a).length)[0]
  const [headers, ...rows] = parse(text, {
    delimiter,
    bom: true,
    trim: true,
    skip_empty_lines: true,
    max_record_size: 16000,
  }) as string[][]
  check(
    headers && headers.length <= 100 && rows.length > 0 && rows.length <= 500,
    'Bitte eine Kopfzeile und 1 bis 500 Kontakte auswählen.'
  )
  const mapping = Object.fromEntries(
    fields.map((k) => [k, headers.findIndex((h) => aliases[k].includes(normalize(h)))])
  ) as Record<Field, number>
  return { headers, rows, mapping }
}
export function reviewContacts(s: State, sheet: ReturnType<typeof readContacts>) {
  const used = new Set(s.contacts.map((c) => c.name.toLowerCase()))
  const emails = new Set(s.contacts.map((c) => c.email.toLowerCase()).filter(Boolean))
  return sheet.rows.map((row, index) => {
    const get = (k: Field) => (row[sheet.mapping[k]] ?? '').trim()
    const name = get('name') || [get('first'), get('last')].filter(Boolean).join(' ')
    const street = [get('street'), get('nr')].filter(Boolean).join(' '),
      zip = get('zip'),
      city = get('city')
    const group = normalize(get('kind'))
    const kind =
      ['kunde', 'kunden', 'customer', 'client', 'debitor'].includes(group) || !get('kind')
        ? 'Kunde'
        : ['lieferant', 'lieferanten', 'supplier', 'vendor', 'kreditor'].includes(group)
          ? 'Lieferant'
          : ['beides', 'beide', 'both', 'kundelieferant', 'kundeundlieferant'].includes(group)
            ? 'Beides'
            : undefined
    const email = get('email')
    try {
      check(name, 'Name fehlt')
      check(!used.has(name.toLowerCase()), 'Name bereits vorhanden')
      check(kind, 'Unbekannte Kontaktart')
      check(!(street || zip || city) || (street && zip && city), 'Anschrift unvollständig')
      const bps = discountRate(get('discount').replace(/%$/, ''))
      const labor = get('labor').toLowerCase()
      check(
        ['', 'ja', 'nein', '1', '0', 'true', 'false', 'yes', 'no'].includes(labor),
        'Arbeitsrabatt prüfen'
      )
      check(bps || !['ja', 'yes', '1', 'true'].includes(labor), 'Arbeitsrabatt ohne Rabattsatz')
      check(!bps || kind !== 'Lieferant', 'Lieferantenrabatt nicht unterstützt')
      const item = contact.safeParse({
        name,
        kind,
        email,
        phone: get('phone'),
        notes: get('notes'),
        address: street ? { street, zip, city } : undefined,
        discount: bps ? { bps, labor: ['ja', 'yes', '1', 'true'].includes(labor) } : undefined,
      })
      check(item.success, 'E-Mail und Feldlängen prüfen')
      used.add(name.toLowerCase())
      const duplicate = !!email && emails.has(email.toLowerCase())
      if (email) emails.add(email.toLowerCase())
      return { index, name, item: item.data, duplicate }
    } catch (e) {
      return { index, name, error: e instanceof Error ? e.message : 'Zeile prüfen' }
    }
  })
}
