import { validateSteuernummer } from 'validate-steuernummer'
import { presentation, requiredFields, requiredTotals } from './required-fields.ts'
import { missingTotals, details, accounts, fiscalInput, fiscal, grossAssets } from './fiscal.ts'
import { corrections } from './seal.ts'
import { assetRegister, bookedAssets, schedule } from './assets.ts'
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
        ...bookedAssets(s).map((a) => {
          const opt = { gjBeginnMonat: 1 }
          const dep = legacy.transfer.afaImJahr(a, s.year, opt)
          return {
            account: String(a.konto),
            cost: Math.round(legacy.calc.num(a.anschaffungskosten) * 100),
            first: String(a.anschaffungsdatum).startsWith(s.year + '-'),
            released: false,
            prior: Math.round(legacy.transfer.afaKumuliert(a, s.year - 1, opt) * 100),
            regular: Math.round(dep.afa * 100),
            impairment: Math.round((dep.teilwert ?? 0) * 100),
          }
        }),
      ],
      kontenNamen: firm?.kontenNamen,
      rechtsform: firm?.rechtsform,
      registergericht: asText(firm?.registergericht),
      hrNummer: asText(firm?.hrNummer),
      strasse: address?.street || asText(firm?.strasse),
      plz: address?.zip || asText(firm?.plz),
      ort: address?.city || asText(firm?.ort),
      steuernummer: s.stationery?.tax || asText(firm?.steuernummer),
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
    const n = typeof b.betrag === 'number' ? b.betrag * 100 : NaN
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
  const form = fiscalInput(raw.ebilanz, fiscalErrors)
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
    warnings.push('Ohne Kontennachweis. Die Datei enthält keine Härtefallerklärung.')
  const tax = fiscal(form, closing, result, opening, a.guvVerfahren, fiscalErrors, warnings)
  const assets = opening
    ? []
    : grossAssets(firm, a.gjVon ?? '', a.stichtag, bilanz.aktiva, warnings, form.assets === 'none')
  if (commercialOnly.some((id) => bilanz.aktiva[id] || bilanz.passiva[id])) {
    const msg =
      'Steuerlich unzulässige Positionen (selbst geschaffene immaterielle Werte, latente Steuern oder Vermögensverrechnung) auflösen.'
    if (form.basis !== 'HGBM' || form.status === 'E') fiscalErrors.push(msg)
    else warnings.push(msg)
  }
  if (![u.strasse, u.plz, u.ort].every((v) => v.trim()))
    warnings.push('Anschrift des Unternehmens ergänzen.')
  const detail = details(balances, tax, warnings, fiscalErrors)
  if (!opening && form.assets === 'none' && !assets.length)
    fiscalErrors.push('Fehlender Anlagenbestand widerspricht dem Verzeichnis oder der Bilanz.')
  const missing = missingTotals(
    result,
    a.guvVerfahren,
    tax,
    detail.values,
    assets,
    edition ?? editions(a.gjVon ?? '')[0]
  )
  for (const name of missing)
    (form.status === 'E' ? fiscalErrors : warnings).push(
      'Untergliederung für Summenmussfeld fehlt · ' + name
    )
  const mandatory = requiredFields
    .filter(
      ([name, method, basis, since, until, ed]) =>
        (!ed || ed === (edition ?? editions(a.gjVon ?? '')[0])) &&
        (!since || since <= a.stichtag) &&
        (!until || until >= a.stichtag) &&
        (method === 'neutral' || method === a.guvVerfahren) &&
        (!basis || basis === (form.basis === 'HGBM' ? 'commercial' : 'tax')) &&
        (name.startsWith('bs.') ||
          (!opening && name.startsWith(a.guvVerfahren === 'KLEINST' ? 'ismi.' : 'is.')))
    )
    .map(([name]) => name)
  if (form.status === 'E') {
    if (!form.business || !form.country)
      fiscalErrors.push('Unternehmensgegenstand und Land für endgültigen Bericht ergänzen.')
    if (!balances.length) fiscalErrors.push('Endgültiger Bericht benötigt Kontennachweise.')
    if (!opening && !Object.keys(tax.bvv).length)
      fiscalErrors.push('Betriebsvermögensvergleich erforderlich.')
    if (!opening && !assets.length)
      fiscalErrors.push('Anlagenspiegel vor endgültigem Export abstimmen.')
    if (form.basis === 'HGBM' && !tax.transfers.length)
      fiscalErrors.push('Handelsbilanz erfordert eine Überleitung.')
    if (![u.strasse, u.plz, u.ort].every((v) => v.trim()))
      fiscalErrors.push('Anschrift für endgültigen Bericht ergänzen.')
  }
  const xmlErrors = [...new Set([...errors, ...fiscalErrors])]
  if (!['GmbH', 'UG', 'gGmbH'].includes(u.rechtsform))
    xmlErrors.push('Rechtsform GmbH, gGmbH oder UG auswählen.')
  const selected = edition ?? editions(a.gjVon ?? '')[0]
  if (balances.length) {
    const issue = (message: string) => (form.status === 'E' ? xmlErrors : warnings).push(message)
    if (selected === '6.9' && !detail.accounts.some((r) => r.tag.startsWith('bs.')))
      issue('Taxonomie 6.9 benötigt mindestens einen Kontensaldo zur Bilanz.')
    const income = detail.accounts.some((r) => /^(is|ismi)\./.test(r.tag))
    if (opening && income)
      xmlErrors.push('Eine Eröffnungsbilanz darf keine GuV-Kontensalden enthalten.')
    if (!opening && !income)
      issue(
        selected === '6.9'
          ? 'Taxonomie 6.9 benötigt mindestens einen Kontensaldo zur angekündigten GuV.'
          : 'Zur angekündigten GuV fehlt eine werthaltige Position mit Kontennachweis.'
      )
  }
  const structuralErrors = [...xmlErrors]
  const numberError = /^(?!0{13})\d{13}$/.test(u.steuernummer)
    ? validateSteuernummer(u.steuernummer)
    : '13-stellige Steuernummer eintragen.'
  if (numberError) xmlErrors.push('Steuernummer prüfen · ' + numberError)
  if (a.stichtag >= new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date()))
    warnings.push('Echtübermittlung erst nach dem Bilanzstichtag möglich. Der Export ist ein Entwurf.')
  const available = editions(a.gjVon ?? '')
  const taxonomy = edition ?? available[0]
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
    parents: hierarchy(taxonomy, a.guvVerfahren === 'KLEINST'),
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
    validTaxNumber: !numberError,
    allowsPlaceholder: !u.steuernummer && form.status !== 'E',
    warnings,
    // Local validation only. The draft may omit the tax number but must
    // use exactly the same taxonomy, balances and controls as the export.
    validationXml() {
      check(available.includes(taxonomy), 'Keine passende Taxonomie für diesen Zeitraum.')
      check(!structuralErrors.length, structuralErrors.join(' '))
      check(!numberError || !u.steuernummer, 'Steuernummer prüfen · ' + numberError)
      check(form.status !== 'E' || !numberError, 'Für endgültige Berichte die Steuernummer ergänzen.')
      return legacy.xbrl.erzeugeXBRL(u, closing, opts).xml
    },
    xml(wrapper = false) {
      check(!xmlErrors.length, xmlErrors.join(' '))
      const exportXml = wrapper ? legacy.xbrl.erzeugeEBilanz : legacy.xbrl.erzeugeXBRL
      return exportXml(u, closing, opts).xml
    },
    async pdf() {
      check(!errors.length, errors.join(' '))
      return new Uint8Array(
        await legacy.statements.erzeuge({ ...firm, ...u }, closing, result, await import('pdf-lib'))
      )
    },
  }
}
