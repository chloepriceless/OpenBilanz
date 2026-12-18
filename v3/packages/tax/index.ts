import legacy from '../fachlogik/index.cjs'
import { balance, fileFirm } from '../accounting/index.ts'
import { today, type State } from '../core/schema.ts'
import { periods, vatReturn } from './ustva.ts'
export function estimate(s: State) {
  if (s.profile === 'solo') return null
  const { closing, guv } = balance(s)
  return legacy.tax.berechne(closing, guv)
}
export function deadlines(s: State, day = today()) {
  if (s.profile === 'solo') return []
  const firm = fileFirm(s) ?? {}
  // Die v3-Einstellung (§ 19 UStG) hat Vorrang vor den übernommenen v2-Stammdaten.
  const small = s.business ? s.business.small : firm.kleinunternehmer
  const list = legacy.dates.naechsteFristen(
    { ...firm, kleinunternehmer: small === true || small === 'ja' },
    [
      {
        ...balance(s).closing,
        id: 'current',
        bezeichnung: String(s.year),
        buchungen: s.entries.map((e) => ({ datum: e.date, soll: e.debit, haben: e.credit })),
      },
    ],
    day
  )
  // Ohne eigene Einstellung und ohne erfasste Abgabe gilt die Frist der Fachlogik. Sobald eine
  // Abgabe erfasst ist, zählt sie - mit den Annahmen der Voranmeldung (monatlich).
  if (!s.business?.vat && !s.business?.filings?.length) return list
  // Quartal oder Monat, Dauerfristverlängerung und erfasste Abgaben.
  const filed = new Set((s.business.filings ?? []).map((f) => f.period))
  const next = periods(s)
    .filter((p) => !filed.has(p.key))
    .map((p) => vatReturn(s, p.key))
    .find((r) => r.required && r.deadline && r.deadline.date >= day)
  const rest = list.filter((f) => (f as { art?: string }).art !== 'ustva')
  if (!next?.deadline) return rest
  const days = Math.round(
    (Date.parse(next.deadline.date + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 86400000
  )
  return [
    ...rest,
    {
      titel:
        'UStVA für ' +
        next.period.label +
        (next.settings.small ? ' (§ 13b-/Erwerbsteuer trotz Kleinunternehmerregelung)' : ''),
      frist: next.deadline.date,
      restTage: days,
      ampel: days <= 30 ? 'gelb' : 'gruen',
      paragraph: next.deadline.paragraph,
      art: 'ustva',
      sprung: null,
      uebermittlung: legacy.dates.uebermittlungFuer('ustva'),
    },
  ].sort((a, b) => {
    // Wie die Fachlogik: drohende Fristen zuerst, danach nach Datum.
    const rank = (f: object) => ['rot', 'gelb', 'gruen'].indexOf((f as { ampel?: string }).ampel ?? '')
    return rank(a) - rank(b) || a.frist.localeCompare(b.frist)
  })
}
