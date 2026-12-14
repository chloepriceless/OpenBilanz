import legacy from '../accounting/legacy.cjs'
import { balance } from '../accounting/index.ts'
import { today, type State } from '../core/schema.ts'
export function estimate(s: State) {
  if (s.profile === 'solo') return null
  const { closing, guv } = balance(s)
  return legacy.tax.berechne(closing, guv)
}
export function deadlines(s: State) {
  if (s.profile === 'solo') return []
  return legacy.dates.naechsteFristen(
    s.original?.firm || {},
    [
      {
        ...balance(s).closing,
        id: 'current',
        bezeichnung: String(s.year),
        buchungen: s.entries.map((e) => ({ datum: e.date, soll: e.debit, haben: e.credit })),
      },
    ],
    today()
  )
}
