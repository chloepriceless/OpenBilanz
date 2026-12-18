import { fileClosing } from '../accounting/company.ts'
import type { State } from '../core/schema.ts'
import type { V2Record } from '../database/v2.ts'
import legacy from '../fachlogik/index.cjs'
import type { Invoice } from './ledger.ts'

type Groups = Invoice['annualVat']

// Keep exactly the gross weights used for the annual invoice, including
// rounding per rate. Null marks incomplete or contradictory source data.
export function annualVat(row: V2Record, cents: number): Groups {
  if (!Array.isArray(row.positionen) || !row.positionen.length) return undefined
  const kind = row.besonderheit || 'NORMAL'
  const supported = [
    'NORMAL',
    'KLEINUNTERNEHMER_19',
    'STEUERFREI_§4',
    'STEUERFREI_§4_OHNE_VST',
    'INNERGEM_LIEFERUNG',
    'REVERSE_CHARGE_13b',
    'INNERGEM_LEISTUNG',
  ] as const
  const category = supported.find((x) => x === kind)
  if (
    !category ||
    row.positionen.some(
      (p) =>
        !p ||
        typeof p !== 'object' ||
        legacy.calc.num(p.menge) <= 0 ||
        legacy.calc.num(p.einzelpreis) < 0 ||
        (category === 'NORMAL' && ![0, 7, 19, '0', '7', '19'].includes(p.ustSatz))
    )
  )
    return null
  const { agg, brutto } = legacy.ubl.summen(row)
  if (Math.round(brutto * 100) !== cents) return null
  const groups = Object.values(agg.gruppen)
    .filter((g) => g.netto > 0)
    .map((g) => ({
      rate: g.satz,
      gross: Math.round(g.netto * 100) + Math.round(g.ust * 100),
      ...(category !== 'NORMAL'
        ? {
            revenue:
              category === 'KLEINUNTERNEHMER_19' && String(row.datum) >= '2026-01-01'
                ? '4184'
                : legacy.invoices.konten(category, 0).erlos,
          }
        : {}),
    }))
  return groups.length && groups.reduce((sum, g) => sum + g.gross, 0) === cents ? groups : null
}

// Existing OB3 backups may still only have the source record. A rollover
// takes a snapshot before the connected reporting year changes.
export function invoiceVat(s: State, i: Invoice): Groups {
  if (!i.legacy || i.direction !== 'out' || !i.number) return undefined
  if (i.annualVat !== undefined) return i.annualVat
  const rows = fileClosing(s)?.ausgangsrechnungen
  if (!Array.isArray(rows)) return undefined
  const hits = rows.filter((r) => r?.fest && String(r.nummer) === i.number && r.art !== 'STORNO')
  return hits.length > 1 ? null : hits.length ? annualVat(hits[0], i.cents) : undefined
}
