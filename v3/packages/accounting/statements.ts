import { z } from 'zod'
import { check, type State } from '../core/schema.ts'
import { version } from '../core/version.ts'
import type { V2Record } from '../database/v2.ts'
import { balance, oldBooking, ownAccounts, fileFirm } from './index.ts'
import legacy from '../fachlogik/index.cjs'

export function journalSource(s: State) {
  const firm = fileFirm(s)
  const address = s.stationery?.address
  return {
    firm: {
      name: s.company,
      eigeneKonten: ownAccounts(s),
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

function ledger(a: Closing, errors: string[], firm: V2Record) {
  const own = Array.isArray(firm.eigeneKonten) ? firm.eigeneKonten : []
  const lookup = legacy.accounts.kontoFinderMit(own, firm.kontenNamen)
  const totals = new Map<string, number>()
  const audit = legacy.audit.pruefe(a.buchungen)
  if (audit.bruchId) errors.push('Die Prüfkette des Journals ist unterbrochen.')
  for (const b of a.buchungen) {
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
    if (!cents) continue
    if (k.seite === 'EBK') {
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
  const journal = direct ? null : ledger(a, errors, firm)
  if (journal?.unverified) warnings.push('Festgeschriebene Buchungen ohne Prüfwert vorhanden.')
  if (journal && !raw.werte && !raw.kapital) Object.assign(a, journal.calculated)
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
      errors.push('Gespeicherte Positionen weichen vom Journal ab. Zuordnung prüfen.')
  }
  for (const { text, stufe } of legacy.calc.pruefe(closing).meldungen)
    (stufe === 'fehler' ? errors : warnings).push(text)
  const balances = journal?.balances ?? []
  if (!balances.length)
    warnings.push('Ohne Kontennachweis. Die Datei enthält keine Härtefallerklärung.')
  const xmlErrors = [...new Set(errors)]
  if (!['GmbH', 'UG', 'gGmbH'].includes(u.rechtsform))
    xmlErrors.push('Rechtsform GmbH, gGmbH oder UG auswählen.')
  const structuralErrors = [...xmlErrors]
  if (!/^(?!0{13})\d{13}$/.test(u.steuernummer)) xmlErrors.push('13-stellige Steuernummer eintragen.')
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
  if (!opening)
    warnings.push(
      'Der Anlagenspiegel ist im XML-Entwurf nicht enthalten. Vor einer Einreichung ergänzen.'
    )
  const opts = { version, legal: u.rechtsform, balances, taxonomy }
  return {
    a,
    available,
    taxonomy,
    computed,
    bilanz,
    guv,
    balances,
    errors: [...new Set(errors)],
    xmlErrors,
    warnings,
    // Local validation only. The draft may omit the tax number but must
    // use exactly the same taxonomy, balances and controls as the export.
    validationXml() {
      check(available.includes(taxonomy), 'Keine passende Taxonomie für diesen Zeitraum.')
      check(!structuralErrors.length, structuralErrors.join(' '))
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
