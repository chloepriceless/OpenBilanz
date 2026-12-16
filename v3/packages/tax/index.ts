import legacy from '../accounting/legacy.cjs'
import { balance } from '../accounting/index.ts'
import { today, type State } from '../core/schema.ts'
export function estimate(s: State) {
  if (s.profile === 'solo') return null
  const { closing, guv } = balance(s)
  return legacy.tax.berechne(closing, guv)
}
export function deadlines(s: State, day = today()) {
  if (s.profile === 'solo') return []
  const firm = s.original?.firm || {}
  // Die v3-Einstellung (§ 19 UStG) hat Vorrang vor den übernommenen v2-Stammdaten.
  const small = s.business ? s.business.small : firm.kleinunternehmer
  return legacy.dates.naechsteFristen(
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
}
