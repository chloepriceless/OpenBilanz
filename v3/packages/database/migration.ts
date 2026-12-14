import { z } from 'zod'
import legacy from '../accounting/legacy.cjs'
import { empty, check, id, schema, type State } from '../core/schema.ts'
import { balance } from '../accounting/index.ts'

const raw = z.record(z.string(), z.unknown())
const legacyRow = z.object({
  datum: z.iso.date(),
  soll: z.coerce.string(),
  haben: z.coerce.string(),
  text: z.string().optional(),
  betrag: z.number().positive(),
  fest: z.boolean().optional(),
  id: z.string().optional(),
  beleg: z.object({ name: z.string() }).nullish(),
})
export async function inspect(bytes: Uint8Array, password = '') {
  let input = JSON.parse(new TextDecoder().decode(bytes))
  if (input.format === 'obz') {
    check(
      !input.verschluesselt || input.kdf?.iterations === legacy.backup.ITERATIONEN,
      'Unbekannte Verschlüsselungsparameter'
    )
    input = await legacy.backup.entpacken(bytes, () => password)
  }
  if (input.version === 3) return [schema.parse(input)]
  if (input.art && input.buchungen) input = { unternehmen: null, abschluesse: [input] }
  const source = legacy.migrate.migriere(
    z
      .object({
        unternehmen: z.union([raw, z.array(raw)]).nullish(),
        abschluesse: z.array(raw).min(1),
        mandanten: z.array(raw).optional(),
      })
      .parse(input)
  )
  return source.abschluesse.map((a) => {
    const m = String(a.mandantId)
    const firms = source.unternehmen.filter((u) => u.mandantId === m)
    check(firms.length <= 1, 'Mehrdeutige Mandanten-ID')
    const firm = firms[0] || { mandantId: m }
    const year = Number(z.iso.date().parse(a.stichtag).slice(0, 4))
    const state = empty(String(firm.name || a.bezeichnung || m), year)
    const entries = z.array(raw).parse(a.buchungen ?? [])
    check(legacy.audit.pruefe(entries).ok, 'Prüfkette ist unterbrochen')
    state.entries = entries.map((e) => {
      const b = legacyRow.parse(e)
      check(
        Math.abs(b.betrag * 100 - Math.round(b.betrag * 100)) < 0.0001,
        'Ungültige Nachkommastellen'
      )
      return {
        id: id(),
        date: b.datum,
        debit: b.soll,
        credit: b.haben,
        text: b.text?.trim() || 'Übernahme',
        cents: Math.round(b.betrag * 100),
        locked: !!b.fest,
        legacyId: b.id,
        proof: b.beleg?.name,
      }
    })
    state.original = { firm, closing: a }
    return schema.parse(state)
  })
}
export function comparison(s: State) {
  const source = s.original?.closing
  if (!source) return null
  const before = legacy.calc.berechne(source),
    after = balance(s)
  return {
    previous: before.bilanz.summeAktiva,
    journal: after.bilanz.summeAktiva,
    profitBefore: before.guv.jahresergebnis,
    profitAfter: after.guv.jahresergebnis,
    unknown: after.unknown,
    equal:
      before.bilanz.summeAktiva === after.bilanz.summeAktiva &&
      before.bilanz.summePassiva === after.bilanz.summePassiva &&
      before.guv.jahresergebnis === after.guv.jahresergebnis &&
      !after.unknown.length,
  }
}
export async function originalBackup(s: State, password: string) {
  check(s.original, 'Kein Original importiert')
  return legacy.backup.packen(
    { unternehmen: [s.original.firm], abschluesse: [s.original.closing] },
    password
  )
}
