import { validateSteuernummer } from 'validate-steuernummer'
import { knownOffice } from './tax-offices.ts'
import { presentation, requiredFields, requiredTotals } from './required-fields.ts'
import { missingTotals, details, accounts, fiscalInput, fiscal, grossAssets } from './fiscal.ts'
import { corrections } from './seal.ts'
import { assetRegister, annualRegister, schedule } from './assets.ts'
import { z } from 'zod'
import { check, type State } from '../core/schema.ts'
import { version } from '../core/version.ts'
import type { V2Record } from '../database/v2.ts'
import { balance, oldBooking, ownAccounts, fileFirm } from './index.ts'
import legacy from '../fachlogik/index.cjs'

export function journalSource(s: State) {
  const firm = fileFirm(s)
  const reversed = corrections(s)
  const address = s.stationery?.address
  return {
    firm: {
      name: s.company,
      eigeneKonten: ownAccounts(s),
      anlagen: firm?.anlagen,
      legacyGross: s.entries.some(
        (e) =>
          !e.settlementHash &&
          !reversed.has(e.id) &&
          /^(Skonto|Zahlungsdifferenz) zu Rechnung /.test(e.proof ?? '') &&
          [e.debit, e.credit].some((n) => ['4736', '4731', '5736', '5731'].includes(n))
      ),
      nativeRegister: [
        ...assetRegister(s).map((asset) => {
          const prior = schedule({ date: asset.date, cents: asset.cost }, asset.life)
            .filter((p) => p.year < s.year)
            .reduce((sum, p) => sum + p.amount, 0)
          return {
            account: asset.account,
            cost: asset.cost,
            first: !asset.carried,
            released: !!asset.disposal,
            prior,
            regular: asset.posted ? asset.booking.cents : 0,
            impairment: 0,
          }
        }),
        ...annualRegister(s).map((a) => a.record),
      ],
      kontenNamen: firm?.kontenNamen,
      rechtsform: firm?.rechtsform,
      registergericht: asText(firm?.registergericht),
      hrNummer: asText(firm?.hrNummer),
      strasse: address?.street || asText(firm?.strasse),
      plz: address?.zip || asText(firm?.plz),
      ort: address?.city || asText(firm?.ort),
      steuernummer: s.stationery?.tax || asText(firm?.steuernummer),
      wirtschaftsidnr: asText(firm?.wirtschaftsidnr),
    },
    closing: { ...balance(s).closing, buchungen: s.entries.map(oldBooking) },
  }
}

const amount = z
  .union([
    z.number(),
    z
      .string()
      .trim()
      .regex(/^(?:-?(?:\d+(?:[.,]\d{0,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{0,2})?))?$/),
    z.null(),
  ])
  .refine((x) => {
    const cents = legacy.calc.num(x) * 100
    return Number.isSafeInteger(Math.round(cents)) && Math.abs(cents - Math.round(cents)) < 0.0001
  })
const values = z.record(z.string(), amount).default({})
const schema = z.object({
  art: z.enum(['JAHRESABSCHLUSS', 'EROEFFNUNGSBILANZ']),
  stichtag: z.string(),
  gjVon: z.string().optional(),
  gjBis: z.string().optional(),
  groessenklasse: z.enum(['KLEINST', 'KLEIN', 'MITTEL', 'GROSS']).default('KLEINST'),
  guvVerfahren: z.enum(['GKV', 'UKV', 'KLEINST']).default('GKV'),
  erfassungsmodus: z.enum(['BUCHHALTUNG', 'DIREKT']).optional(),
  werte: z.object({ aktiva: values, passiva: values, guv: values }).prefault({}),
  kapital: values,
  anhang: z.record(z.string(), z.unknown()).optional(),
  buchungen: z.array(z.record(z.string(), z.unknown())).default([]),
})
type Closing = z.infer<typeof schema>
type Side = keyof Closing['werte']
type Position = (typeof legacy.positions.AKTIVA)[number]
function flatten(nodes: Position[], level = 0): (Position & { level: number })[] {
  return nodes.flatMap((p) => [{ ...p, level }, ...flatten(p.kinder ?? [], level + 1)])
}
export function sections(a: Pick<Closing, 'guvVerfahren' | 'art'>) {
  return (
    [
      { side: 'aktiva', name: 'Aktiva', nodes: legacy.positions.AKTIVA },
      { side: 'passiva', name: 'Passiva', nodes: legacy.positions.PASSIVA },
      { side: 'guv', name: 'Gewinn und Verlust', nodes: legacy.positions.guvSchema(a.guvVerfahren) },
    ] as const
  )
    .filter((x) => x.side !== 'guv' || a.art === 'JAHRESABSCHLUSS')
    .map((x) => ({ ...x, rows: flatten(x.nodes) }))
}
export function manual(p: Position) {
  return !p.auto && !p.formel && !['P.A.I', 'P.A.V', 'F', 'P.A'].includes(p.id)
}
export const asText = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
export function company(firm: V2Record) {
  const name = asText(firm.name) || asText(firm.firma)
  return {
    name,
    strasse: asText(firm.strasse),
    plz: asText(firm.plz),
    ort: asText(firm.ort),
    steuernummer: asText(firm.steuernummer),
    wirtschaftsidnr: asText(firm.wirtschaftsidnr),
    rechtsform:
      asText(firm.rechtsform) ||
      (/\bgGmbH\b/i.test(name)
        ? 'gGmbH'
        : /\bUG\b/i.test(name)
          ? 'UG'
          : /\bGmbH\b/i.test(name)
            ? 'GmbH'
            : ''),
  }
}

function ledger(a: Closing, errors: string[], firm: V2Record, manual?: string) {
  const own = Array.isArray(firm.eigeneKonten) ? firm.eigeneKonten : []
  const lookup = legacy.accounts.kontoFinderMit(own, firm.kontenNamen)
  const totals = manual ? accounts(manual, errors) : new Map<string, number>()
  const rows = manual ? [] : a.buchungen
  const audit = legacy.audit.pruefe(rows)
  if (audit.bruchId) errors.push('Die Prüfkette des Journals ist unterbrochen.')
  for (const b of rows) {
    let n = NaN
    try {
      n = legacy.calc.buchungsbetrag(b.betrag) * 100
    } catch {
      /* reported below */
    }
    const cents = Math.round(n)
    if (
      !z.iso.date().safeParse(b.datum).success ||
      String(b.datum) < String(a.gjVon) ||
      String(b.datum) > String(a.gjBis) ||
      !Number.isSafeInteger(cents) ||
      cents <= 0 ||
      Math.abs(cents - n) > 0.0001 ||
      asText(b.soll) === asText(b.haben)
    ) {
      errors.push('Betrag, Konten oder Datum einer Buchung prüfen.')
      continue
    }
    for (const [nr, value] of [
      [asText(b.soll), cents],
      [asText(b.haben), -cents],
    ] as const) {
      const sum = (totals.get(nr) ?? 0) + value
      if (!Number.isSafeInteger(sum)) errors.push('Kontosumme zu groß.')
      totals.set(nr, sum)
    }
  }
  const balances = []
  const salden: Record<string, { soll: number; haben: number }> = {}
  // VAT and input-tax accounts are netted to one balance; each one is tagged where that balance is shown.
  const vat = legacy.transfer.ustNetto(
    Object.fromEntries(
      [...totals].map(([nr, c]) => [nr, { soll: Math.max(c, 0) / 100, haben: Math.max(-c, 0) / 100 }])
    ),
    own
  )
  for (const [nr, cents] of [...totals].sort(([x], [y]) => x.localeCompare(y))) {
    const k = lookup(nr)
    if (!k) {
      errors.push('Unbekanntes Konto ' + nr)
      continue
    }
    if (k.seite === 'EBK') {
      if (!cents) continue
      errors.push('Eröffnungsbilanzkonto nicht ausgeglichen.')
      continue
    }
    const tag =
      nr === '2910'
        ? legacy.taxonomy.KAPITAL.nichtEingefordert
        : k.seite === 'PASSIV' && k.pos === 'P.A.I'
          ? legacy.taxonomy.KAPITAL.gezeichnet
          : k.pos
            ? legacy.taxonomy.bilanzElement(legacy.transfer.ausweis(k, cents / 100, vat)?.pos ?? k.pos)
            : legacy.taxonomy.guvElement(legacy.accounts.KAT_GUV[k.kat ?? '']?.[a.guvVerfahren])
    if (!tag) {
      errors.push('Taxonomiezuordnung fehlt für Konto ' + nr)
      continue
    }
    salden[nr] = { soll: Math.max(cents, 0) / 100, haben: Math.max(-cents, 0) / 100 }
    if (
      typeof k.name !== 'string' ||
      !k.name.trim() ||
      /[^\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(k.name)
    )
      errors.push('Kontobezeichnung für Konto ' + nr + ' prüfen.')
    balances.push({ nr, name: k.name, tag, amount: cents / 100 })
  }
  const { aktiva, passiva, guv, kapitalGezeichnet, kapitalNichtEingefordert, fehler } =
    legacy.transfer.salden2werte(salden, { ...a, eigeneKonten: own })
  for (const error of fehler) errors.push(error)
  const capital = kapitalGezeichnet ?? 0
  const calculated = {
    werte: { aktiva, passiva, guv },
    kapital: {
      gezeichnet: capital,
      eingezahlt: capital - kapitalNichtEingefordert,
      nichtEingefordert: kapitalNichtEingefordert,
      eingefordertOffen: 0,
    },
  }
  return { balances, calculated, unverified: audit.ohneHash }
}

export type Taxonomy = '6.9' | '6.10'
// Technical guide B.7 and the Bilanz character set. Apply only to exported
// text facts, never to the journal, source documents or the PDF.
const unsupportedText =
  /[^\x20-\x7e\xa1-\xa3\xa5\xa7\xaa-\xb3\xb5\xb9-\xbb\xbf-\xff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u20ac]/u

function checkText(errors: string[], field: string, value: string) {
  const code = unsupportedText.exec(value)?.[0].codePointAt(0)
  if (code !== undefined) {
    const point = code.toString(16).toUpperCase().padStart(4, '0')
    errors.push(field + ' enthält ein für die E-Bilanz unzulässiges Zeichen (U+' + point + ').')
  }
}

export function editions(start: string): Taxonomy[] {
  switch (start.slice(0, 4)) {
    case '2025':
      return ['6.9']
    case '2026':
      return ['6.9', '6.10']
    case '2027':
      return ['6.10']
    default:
      return []
  }
}
// B.14.10: follow the presentation roles of this entry point, including
// parents of mandatory NIL facts. An income statement tag may occur in both roles.
const hierarchies = new Map<string, Map<string, string[]>>()
function hierarchy(edition: Taxonomy, micro: boolean) {
  const role = micro ? 'incomeStatementMicroBilG' : 'incomeStatement'
  const key = edition + role
  const cached = hierarchies.get(key)
  if (cached) return cached
  const map = new Map<string, string[]>()
  for (const [network, parent, links, ed] of presentation) {
    if ((ed && ed !== edition) || (network !== 'balanceSheet' && network !== role)) continue
    for (const child of links.split(' ')) {
      const tag = child.startsWith('.') ? parent + child : child
      const names = map.get(tag) ?? []
      names.push(parent)
      map.set(tag, names)
    }
  }
  hierarchies.set(key, map)
  return map
}

export function statement(firm: V2Record, raw: V2Record, edition?: Taxonomy) {
  const u = company(firm)
  const a = schema.parse(raw)
  const opening = a.art === 'EROEFFNUNGSBILANZ'
  // Opening balances and their journal cover the opening date only. Keep the
  // first financial year's end for the GCD and duration contexts (B.8, B.18).
  const firstYearEnd = a.gjBis
  if (opening) a.gjVon = a.gjBis = a.stichtag
  const errors: string[] = [],
    warnings: string[] = []
  if (
    ![a.gjVon, a.gjBis, a.stichtag].every((d) => z.iso.date().safeParse(d).success) ||
    String(a.gjVon) > String(a.gjBis) ||
    a.stichtag !== a.gjBis
  )
    errors.push('Geschäftsjahr und Stichtag prüfen.')
  if (
    !u.name.trim() ||
    Object.values(u).some((s) => /[^\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(s))
  )
    errors.push('Firmendaten prüfen.')
  const direct = (a.erfassungsmodus ?? (a.buchungen.length ? 'BUCHHALTUNG' : 'DIREKT')) === 'DIREKT'
  const fiscalErrors: string[] = []
  // A preliminary filing still needs the required report parts. Keep the
  // separate local instance available while those inputs are being prepared.
  const incomplete: string[] = []
  const form = fiscalInput(raw.ebilanz, fiscalErrors)
  if (opening) {
    form.openingEnd ??= firstYearEnd ?? ''
    const end = form.openingEnd
    const anniversary = String(Number(a.stichtag.slice(0, 4)) + 1) + a.stichtag.slice(4)
    if (!end) {
      incomplete.push('Ende des ersten Wirtschaftsjahres ergänzen.')
      if (form.status !== 'E')
        warnings.push(
          'Ende des ersten Wirtschaftsjahres ergänzen. Der Entwurf umfasst bisher nur den Eröffnungsstichtag.'
        )
    } else if (!z.iso.date().safeParse(end).success || end < a.stichtag || end >= anniversary)
      fiscalErrors.push(
        'Ende des ersten Wirtschaftsjahres prüfen. Der Zeitraum ab Eröffnung darf höchstens zwölf Monate umfassen.'
      )
  }
  if (firm.legacyGross)
    (form.status === 'E' ? fiscalErrors : warnings).push(
      'Ältere Brutto-Ausgleichsbuchung. Steueraufteilung und Jahresergebnis vor dem endgültigen Abschluss prüfen und die Zuordnung berichtigen.'
    )
  if (!direct && form.accounts)
    fiscalErrors.push('Manuelle Kontennachweise sind nur bei Direkteingabe möglich.')
  const journal = direct
    ? form.accounts
      ? ledger(a, fiscalErrors, firm, form.accounts)
      : null
    : ledger(a, errors, firm)
  if (journal?.unverified) warnings.push('Festgeschriebene Buchungen ohne Prüfwert vorhanden.')
  if (!direct && journal && !raw.werte && !raw.kapital) Object.assign(a, journal.calculated)
  const closing = { ...a, rechtsform: u.rechtsform, entwurf: true }
  const xmlClosing = opening && form.openingEnd ? { ...closing, gjBis: form.openingEnd } : closing
  for (const { side, rows } of sections(a)) {
    const known = new Set(rows.map((p) => p.id))
    for (const [key, value] of Object.entries(a.werte[side])) {
      if (!known.has(key) && legacy.calc.num(value))
        errors.push('Unbekannte Position ' + key + ' prüfen.')
    }
  }
  if (opening && Object.values(a.werte.guv).some((v) => legacy.calc.num(v)))
    errors.push('Eine Eröffnungsbilanz enthält GuV-Beträge.')
  if (direct && a.buchungen.length)
    warnings.push('Direkteingabe aktiv. Das gespeicherte Journal wird nicht ausgewertet.')
  if (Object.values(a.kapital).some((v) => legacy.calc.num(v) < 0))
    errors.push('Negative Kapitalangaben prüfen.')
  const result = legacy.calc.berechne(closing)
  const { bilanz, guv } = result
  const computed = { aktiva: bilanz.aktiva, passiva: bilanz.passiva, guv: guv.werte }
  if (!bilanz.summeAktiva && !bilanz.summePassiva) errors.push('Leere Bilanz prüfen.')
  if (journal) {
    const check = legacy.calc.berechne({ ...closing, ...journal.calculated })
    const expected = {
      aktiva: check.bilanz.aktiva,
      passiva: check.bilanz.passiva,
      guv: check.guv.werte,
    }
    if (
      (Object.keys(expected) as Side[]).some((side) =>
        Object.keys(expected[side]).some((id) => expected[side][id] !== computed[side][id])
      ) ||
      legacy.calc.num(a.kapital.gezeichnet) !== journal.calculated.kapital.gezeichnet
    )
      (direct ? fiscalErrors : errors).push(
        direct
          ? 'Kontennachweise weichen vom Abschluss ab.'
          : 'Gespeicherte Positionen weichen vom Journal ab. Zuordnung prüfen.'
      )
  }
  for (const { text, stufe } of legacy.calc.pruefe(closing).meldungen)
    (stufe === 'fehler' ? errors : warnings).push(text)
  const commercialOnly = ['A.I.1', 'D', 'E', 'P.E']
  const forbidden = commercialOnly.map((id) => legacy.taxonomy.bilanzElement(id)!)
  const balances = (journal?.balances ?? []).filter((row) => {
    if (form.basis === 'HGBM' || !forbidden.includes(row.tag)) return true
    if (row.amount) fiscalErrors.push('Steuerlich unzulässiger Kontennachweis für Konto ' + row.nr)
    else warnings.push('Nullsaldo für steuerlich unzulässige Position ausgelassen · Konto ' + row.nr)
    return false
  })
  if (!balances.length)
    incomplete.push('Kontennachweise ergänzen. OpenBilanz erstellt keine Härtefallerklärung.')
  const tax = fiscal(form, closing, result, opening, a.guvVerfahren, fiscalErrors, warnings)
  const assets = grossAssets(
    firm,
    a.gjVon ?? '',
    a.stichtag,
    bilanz.aktiva,
    warnings,
    form.assets === 'none',
    opening
  )
  if (commercialOnly.some((id) => bilanz.aktiva[id] || bilanz.passiva[id])) {
    const msg =
      'Steuerlich unzulässige Positionen (selbst geschaffene immaterielle Werte, latente Steuern oder Vermögensverrechnung) auflösen.'
    if (form.basis !== 'HGBM') fiscalErrors.push(msg)
    else incomplete.push(msg)
  }
  const xmlFirm = {
    ...u,
    strasse: u.strasse.trim(),
    plz: u.plz.trim(),
    ort: u.ort.trim(),
    wirtschaftsidnr: u.wirtschaftsidnr.trim(),
  }
  if (xmlFirm.wirtschaftsidnr && !legacy.ustid.pruefeWIdNrBilanz(xmlFirm.wirtschaftsidnr))
    fiscalErrors.push(
      'Wirtschafts-Identifikationsnummer prüfen. Für die E-Bilanz sind DE, neun Ziffern mit gültiger Prüfziffer, Bindestrich und fünfstelliges Unterscheidungsmerkmal ab 00001 erforderlich.'
    )
  if (form.house && xmlFirm.strasse.endsWith(' ' + form.house))
    xmlFirm.strasse = xmlFirm.strasse.slice(0, -form.house.length - 1).trimEnd()
  const addressMissing =
    !xmlFirm.strasse || xmlFirm.strasse === form.house || !xmlFirm.plz || !xmlFirm.ort
  for (const [field, text] of [
    ['Firmenname', u.name],
    ['Straße', xmlFirm.strasse],
    ['PLZ', xmlFirm.plz],
    ['Ort', xmlFirm.ort],
  ]) {
    checkText(fiscalErrors, field, text)
    if (text.length > 99999)
      fiscalErrors.push(field + ' darf für die E-Bilanz höchstens 99.999 Zeichen enthalten.')
  }
  checkText(fiscalErrors, 'Hausnummer', form.house)
  checkText(fiscalErrors, 'Land', form.country)
  checkText(fiscalErrors, 'Unternehmensgegenstand', form.business)
  for (const row of balances) checkText(fiscalErrors, 'Kontobezeichnung für Konto ' + row.nr, row.name)
  const detail = details(balances, tax, warnings, fiscalErrors)
  if (form.assets === 'none' && !assets.length)
    fiscalErrors.push('Fehlender Anlagenbestand widerspricht dem Verzeichnis oder der Bilanz.')
  const available = editions(a.gjVon ?? '')
  const taxonomy = edition ?? available[0]
  const missing = missingTotals(result, a.guvVerfahren, tax, detail.values, assets, taxonomy)
  for (const name of missing) incomplete.push('Untergliederung für Summenmussfeld fehlt · ' + name)
  // B.14.2.2 and B.14.3.1.15: MicroBilG uses GKV and shares is.* facts
  // with the full statement. Only include facts in the selected presentation.
  const micro = a.guvVerfahren === 'KLEINST'
  const parents = hierarchy(taxonomy, micro)
  const format = micro ? 'GKV' : a.guvVerfahren
  const mandatory = requiredFields
    .filter(
      ([name, method, basis, since, until, ed]) =>
        (!ed || ed === taxonomy) &&
        (!since || since <= (a.gjVon ?? '')) &&
        (!until || until >= a.stichtag) &&
        (method === 'neutral' || method === format) &&
        (!basis || basis === (form.basis === 'HGBM' ? 'commercial' : 'tax')) &&
        (name.startsWith('bs.') || (!opening && parents.has(name)))
    )
    .map(([name]) => name)
  if (form.status === 'E' && (!form.business || !form.country))
    fiscalErrors.push('Unternehmensgegenstand und Land für endgültigen Bericht ergänzen.')
  // Technical guide B.12, B.14.3.1, B.14.12 and B.15, including status V.
  if (!opening && !Object.keys(tax.bvv).length)
    incomplete.push('Betriebsvermögensvergleich erforderlich. Alle vier Werte ergänzen.')
  if (!assets.length) incomplete.push('Anlagenspiegel vor dem E-Bilanz-Export abstimmen.')
  if (form.basis === 'HGBM' && !tax.transfers.length)
    incomplete.push(
      'Handelsbilanz erfordert eine Überleitung. Bei identischen Ansätzen Einheitsbilanz ausdrücklich wählen.'
    )
  const xmlErrors = [...new Set([...errors, ...fiscalErrors])]
  if (!['GmbH', 'UG', 'gGmbH'].includes(u.rechtsform))
    xmlErrors.push('Rechtsform GmbH, gGmbH oder UG auswählen.')
  if (u.rechtsform === 'gGmbH')
    warnings.push(
      'Die E-Bilanz verwendet für die gGmbH die Rechtsform GmbH. Der Firmenname bleibt erhalten. Bei steuerpflichtigen wirtschaftlichen Geschäftsbetrieben die besonderen Berichtspflichten prüfen. Dieser Entwurf enthält dafür keine gesonderte Gewinnermittlung.'
    )
  if (balances.length) {
    if (taxonomy === '6.9' && !detail.accounts.some((r) => r.tag.startsWith('bs.')))
      incomplete.push('Taxonomie 6.9 benötigt mindestens einen Kontensaldo zur Bilanz.')
    const income = detail.accounts.some((r) => /^(is|ismi)\./.test(r.tag))
    if (opening && income)
      xmlErrors.push('Eine Eröffnungsbilanz darf keine GuV-Kontensalden enthalten.')
    if (!opening && !income)
      incomplete.push(
        taxonomy === '6.9'
          ? 'Taxonomie 6.9 benötigt mindestens einen Kontensaldo zur angekündigten GuV.'
          : 'Zur angekündigten GuV fehlt eine werthaltige Position mit Kontennachweis.'
      )
  }
  if (addressMissing)
    incomplete.push('Anschrift für die E-Bilanz ergänzen. Straße, PLZ und Ort sind erforderlich.')
  const structuralErrors = [...xmlErrors]
  xmlErrors.push(...incomplete)
  if (form.status === 'E') structuralErrors.push(...incomplete)
  // B.14.3.1.18 permits BF4 in place of a missing ST13 only at opening.
  // An invalid or conflicting number must never fall back to that exception.
  const officeOnly = opening && !u.steuernummer && !!form.office
  const office = officeOnly ? form.office : u.steuernummer.slice(0, 4)
  let numberError: string | undefined
  if (!officeOnly && !/^(?!0{13})\d{13}$/.test(u.steuernummer))
    numberError =
      opening && !u.steuernummer
        ? 'Bei Eröffnung Steuernummer oder vierstellige Bundesfinanzamtsnummer eintragen.'
        : '13-stellige Steuernummer eintragen.'
  else if (!knownOffice(office))
    numberError =
      'Bundesfinanzamtsnummer im lokalen Prüfstand nicht als Empfänger gefunden. Zuständiges Finanzamt prüfen.'
  else if (form.office && form.office !== office)
    numberError = 'Bundesfinanzamtsnummer stimmt nicht mit der Steuernummer überein.'
  else if (!officeOnly) numberError = validateSteuernummer(u.steuernummer)
  const allowsPlaceholder = !u.steuernummer && !form.office && form.status !== 'E'
  if (numberError) xmlErrors.push('Steuernummer prüfen · ' + numberError)
  if (a.stichtag >= new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date()))
    warnings.push('Echtübermittlung erst nach dem Bilanzstichtag möglich. Der Export ist ein Entwurf.')
  if (!available.includes(taxonomy))
    xmlErrors.push(
      'Keine passende Taxonomie gewählt. Unterstützt wird Geschäftsjahresbeginn 2025 bis 2027.'
    )
  if (!opening)
    warnings.push(
      'Der Einzelentwurf enthält keine Vorjahresspalte. Für den Vergleich nach § 265 Abs. 2 HGB in den Jahresakten das Vorjahr verknüpfen.'
    )
  const valued = new Set([...detail.accounts.map((r) => r.tag), ...Object.keys(detail.values)])
  for (const [side, fields] of Object.entries(a.werte)) {
    for (const [id, n] of Object.entries(fields)) {
      // Preserve actual account balances (including zero) through detail.accounts.
      // An empty direct-entry line must not create an unsupported zero fact.
      if (n === null || n === '' || legacy.calc.num(n) === 0) continue
      const tag = side === 'guv' ? legacy.taxonomy.guvElement(id) : legacy.taxonomy.bilanzElement(id)
      if (tag) valued.add(tag)
    }
  }
  for (const name of ['AKTIVA_SUMME', 'PASSIVA_SUMME', 'P.A'])
    valued.add(legacy.taxonomy.bilanzElement(name)!)
  // A calculated zero can be supported by offsetting values. Never manufacture
  // a zero for an unused branch of the statement tree.
  for (const fact of legacy.taxonomy.guvFakten(
    a.guvVerfahren,
    legacy.positions.guvSchema(a.guvVerfahren),
    guv.werte
  )) {
    if (fact.wert !== 0) valued.add(fact.el)
  }
  for (const [name, links, ed] of [...requiredTotals].reverse()) {
    if (ed && ed !== taxonomy) continue
    if (links.split(' ').some((k) => valued.has(k.startsWith('.') ? name + k : k))) valued.add(name)
  }
  // Capital is generated from the capital schedule, not the position tree.
  if (
    legacy.calc.num(a.kapital.gezeichnet) ||
    balances.some((row) => row.tag === legacy.taxonomy.KAPITAL.gezeichnet)
  )
    valued.add(legacy.taxonomy.KAPITAL.eingefordertesKapital)
  const opts = {
    valued,
    version,
    legal: u.rechtsform,
    balances: detail.accounts,
    taxonomy,
    fiscal: tax,
    assets,
    mandatory,
    parents,
    forbidden,
    detail: detail.values,
  }
  const calculatedAccount = taxonomy === '6.10' && !!balances.length && !opening && !!guv.jahresergebnis
  if (taxonomy === '6.10' && balances.length && bilanz.fehlbetrag > 0)
    warnings.push(
      'Berechneter Fehlbetrag auf der Aktiv- und Passivseite. Beide Kontennachweise ohne eigenes Sachkonto prüfen.'
    )
  if (calculatedAccount)
    warnings.push(
      'Jahresergebnis ist berechnet. Kontennachweis ohne eigenes Sachkonto nach Taxonomie 6.10 prüfen.'
    )
  return {
    a,
    available,
    taxonomy,
    tax,
    calculatedAccount,
    assets,
    computed,
    bilanz,
    guv,
    balances: balances.map((row, i) => ({ ...row, target: detail.accounts[i].tag })),
    errors: [...new Set(errors)],
    xmlErrors,
    validTaxNumber: !!u.steuernummer && !numberError,
    validRecipient: !numberError,
    allowsPlaceholder,
    canValidate:
      available.includes(taxonomy) && !structuralErrors.length && (!numberError || allowsPlaceholder),
    warnings,
    // Local validation only. The draft may omit the tax number but must
    // use exactly the same taxonomy, balances and controls as the export.
    validationXml() {
      check(available.includes(taxonomy), 'Keine passende Taxonomie für diesen Zeitraum.')
      check(!structuralErrors.length, structuralErrors.join(' '))
      check(!numberError || allowsPlaceholder, 'Steuernummer prüfen · ' + numberError)
      return legacy.xbrl.erzeugeXBRL(xmlFirm, xmlClosing, opts).xml
    },
    xml(wrapper = false) {
      check(!xmlErrors.length, xmlErrors.join(' '))
      const exportXml = wrapper ? legacy.xbrl.erzeugeEBilanz : legacy.xbrl.erzeugeXBRL
      return exportXml(xmlFirm, xmlClosing, opts).xml
    },
    async pdf() {
      check(!errors.length, errors.join(' '))
      return new Uint8Array(
        await legacy.statements.erzeuge({ ...firm, ...u }, closing, result, await import('pdf-lib'))
      )
    },
  }
}
