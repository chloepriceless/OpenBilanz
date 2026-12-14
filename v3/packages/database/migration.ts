import { isEncryptedBackup, decryptBackup } from './encrypted-backup.ts'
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
type Issue = { row: number; reference: string; date: string; locked: boolean }
export type Candidate = {
  blocked?: boolean
  title: string
  details?: { year: number; entries: number; documents: number; invoices: number }
  issues: Issue[]
  prepare: (dates?: Record<number, string>) => State
}
function ready(state: State): Candidate {
  return {
    title: state.company,
    issues: [],
    prepare: () => state,
    details: {
      year: state.year,
      entries: state.entries.length,
      documents: state.documents.length,
      invoices: state.invoices.length,
    },
  }
}
export async function inspect(bytes: Uint8Array, password = '') {
  return (await preview(bytes, password)).map((c) => c.prepare())
}
export async function preview(bytes: Uint8Array, password = ''): Promise<Candidate[]> {
  if (isEncryptedBackup(bytes)) {
    const state = await decryptBackup(bytes, password)
    return [ready(state)]
  }
  let input = JSON.parse(new TextDecoder().decode(bytes))
  if (input.format === 'obz') {
    check(
      !input.verschluesselt || input.kdf?.iterations === legacy.backup.ITERATIONEN,
      'Unbekannte Verschlüsselungsparameter'
    )
    input = await legacy.backup.entpacken(bytes, () => password)
  }
  if (input.version === 3) {
    const state = schema.parse(input)
    return [ready(state)]
  }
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
  return source.abschluesse.map((a, index): Candidate => {
    try {
      const m = String(a.mandantId)
      const firms = source.unternehmen.filter((u) => u.mandantId === m)
      check(firms.length <= 1, 'Mehrdeutige Mandanten-ID')
      const firm = firms[0] || { mandantId: m }
      const year = Number(z.iso.date().parse(a.stichtag).slice(0, 4))
      const company = String(firm.name || a.bezeichnung || m)
      const entries = z.array(raw).parse(a.buchungen ?? [])
      const chain = legacy.audit.pruefe(entries)
      check(!chain.bruchId, 'Prüfkette ist unterbrochen')
      const issues = entries.flatMap((e, row) =>
        z.iso.date().safeParse(e.datum).success
          ? []
          : [
              {
                row,
                reference: String(e.id || row + 1) + ' · ' + String(e.text || ''),
                date: String(e.datum || 'fehlt'),
                locked: !!e.fest,
              },
            ]
      )
      const candidate: Candidate = {
        title:
          company +
          ' · ' +
          String(a.bezeichnung || year) +
          (chain.ohneHash ? ' · ' + chain.ohneHash + ' gesperrt ohne Prüfwert' : ''),
        issues,
        prepare(dates = {}) {
          const state = empty(company, year)
          const changes = new Map<number, string>()
          for (const issue of issues) {
            check(!issue.locked, 'Festgeschriebene Buchung mit ungültigem Datum. Original prüfen.')
            const replacement = dates[issue.row]
            check(
              replacement &&
                z.iso.date().safeParse(replacement).success &&
                replacement.startsWith(String(year) + '-'),
              'Gültiges Ersatzdatum im Geschäftsjahr wählen'
            )
            changes.set(issue.row, replacement)
            state.log.push({
              at: new Date().toISOString(),
              by: 'Import',
              action: 'Datum in Kopie korrigiert · ' + issue.date.slice(0, 20) + ' → ' + replacement,
              ref: issue.reference,
              revision: ++state.revision,
            })
          }
          state.entries = entries.map((e, row) => {
            const b = legacyRow.parse(changes.has(row) ? { ...e, datum: changes.get(row) } : e)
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
              legacy: true,
              legacyId: b.id,
              proof: b.beleg?.name,
            }
          })
          state.original = { firm, closing: a }
          return schema.parse(state)
        },
      }
      if (!issues.length) candidate.prepare()
      return candidate
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'Error' ? error.message : 'Abschlussdaten prüfen.'
      return {
        blocked: true,
        title: 'Abschluss ' + (index + 1) + ' gesperrt · ' + reason,
        issues: [],
        prepare() {
          throw Error(reason)
        },
      }
    }
  })
}
export function comparison(s: State) {
  const source = s.original?.closing
  if (!source) return null
  const before = legacy.calc.berechne(source),
    after = balance({
      ...s,
      entries: s.entries.slice(0, Array.isArray(source.buchungen) ? source.buchungen.length : 0),
    })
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
  check(password.trim().length >= 14, 'Mindestens 14 Zeichen verwenden.')
  check(s.original, 'Kein Original importiert')
  return legacy.backup.packen(
    { unternehmen: [s.original.firm], abschluesse: [s.original.closing] },
    password
  )
}
