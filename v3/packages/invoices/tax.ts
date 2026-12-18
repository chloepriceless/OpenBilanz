import { check } from '../core/schema.ts'
import type { Line } from './ledger.ts'

// EN 16931 VAT category codes (UNTDID 5305) and the wording required on the invoice.
export const categories = {
  S: { label: 'Regelbesteuerung', total: 'USt', short: '', text: '' },
  Z: {
    label: 'Nullsteuersatz',
    total: 'Nullsteuersatz',
    short: '0 %',
    text: 'Nullsteuersatz nach § 12 Abs. 3 UStG.',
  },
  E: { label: 'Steuerfrei', total: 'Steuerfrei', short: 'frei', text: '' },
  AE: {
    label: 'Steuerschuldnerschaft des Leistungsempfängers',
    total: 'Reverse Charge',
    short: 'RC',
    text: 'Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG).',
  },
  K: {
    label: 'Innergemeinschaftliche Lieferung',
    total: 'Innergem. Lieferung',
    short: 'igL',
    text: 'Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b, § 6a UStG).',
  },
  G: {
    label: 'Ausfuhrlieferung',
    total: 'Ausfuhr',
    short: 'Ausfuhr',
    text: 'Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a, § 6 UStG).',
  },
  O: {
    label: 'Nicht im Inland steuerbar',
    total: 'Nicht steuerbar',
    short: 'n. stb.',
    text: 'Nicht im Inland steuerbare Leistung.',
  },
} as const
export type Category = keyof typeof categories
export const smallText = 'Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG.'

// Older lines without a category count as standard rated; issuing them with 0 % is blocked.
export const categoryOf = (l: Pick<Line, 'category'>, small = false): Category =>
  small ? 'E' : (l.category ?? 'S')
// The legally required wording of a category always stays; a note only adds to it.
export function reasonOf(
  l: Pick<Line, 'category' | 'rate' | 'exemption'>,
  small = false,
  euService = false
) {
  if (small) return smallText
  const text: string =
    euService && l.category === 'AE'
      ? 'Steuerschuldnerschaft des Leistungsempfängers (§ 3a Abs. 2 UStG, Art. 196 MwStSystRL).'
      : categories[categoryOf(l)].text
  const note = l.exemption?.trim()
  if (!note) return text
  return !text || note.includes(text) ? note : text + ' ' + note
}

export type Parties = { small?: boolean; buyerVat?: string; sellerVat?: string }
// § 14 Abs. 4 Nr. 8 and § 14a UStG: every line without VAT names its reason, and reverse
// charge or intra-community supplies carry the VAT identification numbers.
export function checkTax(lines: Line[], p: Parties, parties = true) {
  if (p.small) {
    check(
      lines.every((l) => !l.rate && !l.category && !l.exemption),
      '§ 19 UStG aktiv. Ausgangspositionen ohne Umsatzsteuer anlegen.'
    )
    return
  }
  const reasons = new Map<Category, string>()
  for (const l of lines) {
    if (l.rate) {
      check(
        (!l.category || l.category === 'S') && !l.exemption,
        'Positionen mit Umsatzsteuer haben keinen Befreiungsgrund.'
      )
      continue
    }
    check(
      l.category && l.category !== 'S',
      'Für Positionen mit 0 % die Steuerkategorie und den Grund angeben (§ 14 Abs. 4 Nr. 8 UStG).'
    )
    const reason = reasonOf(l)
    check(reason, 'Für steuerfreie Positionen die Befreiungsvorschrift angeben, z. B. § 4 Nr. 14 UStG.')
    check(
      (reasons.get(l.category) ?? reason) === reason,
      'Gleiche Steuerkategorie mit einheitlichem Befreiungsgrund angeben.'
    )
    reasons.set(l.category, reason)
  }
  if (!parties) return
  if (reasons.has('AE') || reasons.has('K'))
    check(
      p.buyerVat,
      'USt-IdNr. des Kunden am Kontakt hinterlegen (§ 14a UStG, Reverse Charge oder innergemeinschaftliche Lieferung).'
    )
  // Intra-community supplies and services to other member states need both numbers.
  if (reasons.has('K') || (reasons.has('AE') && !p.buyerVat?.startsWith('DE')))
    check(p.sellerVat, 'Eigene USt-IdNr. im Briefpapier hinterlegen (§ 14a UStG).')
}
